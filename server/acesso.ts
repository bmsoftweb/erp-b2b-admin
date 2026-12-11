import { Router, Request, Response, NextFunction } from 'express';
import { getIronSession, SessionOptions } from 'iron-session';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { bancoAtual, bancoDeQuemEntra, comBanco } from './banco';
import { pool } from './db';
import { empresasComModulo, moduloLiberado, NAO_LIBERADO, opcoesDoPerfil } from './moduloLiberado';

/**
 * Acesso do admin B2B com o usuário do ERP (sys_usuarios), de dois jeitos:
 *   pelo Master:      GET /api/entrar?user=base64(login:senha)&e=<empresa>&tema=<light|dark>&volta=<endereço do Master>
 *   pela tela própria: POST /api/login { login, senha, empresa_id? } (com mais de uma filial, devolve a lista para escolher)
 * Cópia enxuta do acessoErp.ts/auth.ts do erp-compras: mudou lá, confira aqui.
 */

export interface SessionData {
  userId?: number;
  userName?: string;
  /** Filial (sys_empresas.id): pedidos, compradores e estoque são dela */
  empresaId?: number;
  /** Grupo da filial (sys_grupos.id): clientes, produtos e tabelas de preço são do grupo */
  grupoId?: number;
  role?: string;
  /** Banco do usuário (server/banco.ts) */
  banco?: string;
  isLoggedIn: boolean;
}

// Sem segredo no .env o app não sobe: um valor padrão no código permitiria forjar o cookie de sessão
const secret = process.env.SESSION_SECRET;
if (!secret || secret.length < 32) {
  throw new Error('SESSION_SECRET não definido (ou com menos de 32 caracteres) no .env.');
}

const sessionOptions: SessionOptions = {
  password: secret,
  cookieName: 'bm_b2b_admin_sessao',
  // Aberto dentro do iframe do Master: SameSite=None exige Secure
  cookieOptions: { secure: true, sameSite: 'none', httpOnly: true, path: '/' },
};

/** "Manter Conectado" no login: o cookie dura 30 dias (sem ele, o padrão do iron-session) */
const TTL_MANTER = 30 * 24 * 60 * 60;

/** Senha lembrada no navegador (ele embutido não tem cofre): a senha cifrada aqui, presa ao login */
const CHAVE_LEMBRETE = crypto.createHash('sha256').update(`b2badmin-lembrete:${secret}`).digest();
function cifrarLembrete(login: string, senha: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', CHAVE_LEMBRETE, iv);
  const dados = Buffer.concat([c.update(`lembrete:${login.trim().toLowerCase()}:${senha}`, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), dados]).toString('base64url');
}
/** A senha do lembrete, se ele for deste login; senão null */
function abrirLembrete(login: string, lembrete: string): string | null {
  try {
    const b = Buffer.from(lembrete, 'base64url');
    const d = crypto.createDecipheriv('aes-256-gcm', CHAVE_LEMBRETE, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    const t = Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
    const prefixo = `lembrete:${login.trim().toLowerCase()}:`;
    return t.startsWith(prefixo) ? t.slice(prefixo.length) : null;
  } catch {
    return null;
  }
}

export const sessao = (req: Request, res: Response) => getIronSession<SessionData>(req, res, sessionOptions);

/** Antes de tudo que consulta o banco: a requisição inteira roda no banco do usuário, que o login gravou na sessão */
export async function bancoDaSessao(req: Request, res: Response, next: NextFunction) {
  try {
    const s = await sessao(req, res);
    comBanco(s.isLoggedIn ? s.banco : null, next);
  } catch (err) {
    next(err);
  }
}

export class ErroAcesso extends Error {
  constructor(public status: number, mensagem: string) {
    super(mensagem);
  }
}

const ehBcrypt = (hash: string) => /^\$2[aby]\$/.test(hash);

function senhaConfere(digitada: string, gravada: string): boolean {
  if (!gravada.trim()) return false;
  if (ehBcrypt(gravada)) {
    try {
      if (bcrypt.compareSync(digitada, gravada)) return true;
    } catch {
      // segue para os demais formatos
    }
  }
  if (digitada === gravada) return true;
  return ['md5', 'sha256', 'sha1'].some((alg) => crypto.createHash(alg).update(digitada).digest('hex') === gravada.toLowerCase());
}

// edicao 'lite' (sys_grupos.config, marcada no Master em Grupos): o grupo usa o BM-ERP Lite (erp-all-in-one), não os módulos
const SQL_FILIAL = `SELECT e.id, e.grupo_id, COALESCE(NULLIF(e.nome_fantasia, ''), e.razao_social) AS nome, g.nome AS grupo_nome,
       JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(g.config), g.config, '{}'), '$.edicao')) AS edicao
  FROM sys_empresas e LEFT JOIN sys_grupos g ON g.id = e.grupo_id`;

/** Confere o usuário (senha em branco = primeiro acesso) e devolve as filiais liberadas */
async function autenticar(login: string, senha: string) {
  if (!login) throw new ErroAcesso(400, 'Acesso inválido: abra o módulo pelo Master.');
  const [rows]: any = await pool.query(
    'SELECT id, login, senha_hash, empresa_id, nivel FROM sys_usuarios WHERE ativo = 1 AND LOWER(TRIM(login)) = ? LIMIT 1',
    [login.toLowerCase()],
  );
  if (!rows.length) throw new ErroAcesso(401, `O usuário "${login}" não foi localizado ou está inativo.`);
  const u = rows[0];
  const gravada = String(u.senha_hash ?? '');
  if (!gravada.trim() || gravada.toUpperCase() === 'NULL') {
    if (senha.trim().length < 4) throw new ErroAcesso(401, 'Primeiro acesso: defina uma senha com pelo menos 4 caracteres.');
    await pool.query('UPDATE sys_usuarios SET senha_hash = ? WHERE id = ?', [bcrypt.hashSync(senha, 10), u.id]);
  } else {
    if (!senhaConfere(senha, gravada)) throw new ErroAcesso(401, 'Usuário/senha inválido(s).');
    if (!ehBcrypt(gravada)) await pool.query('UPDATE sys_usuarios SET senha_hash = ? WHERE id = ?', [bcrypt.hashSync(senha, 10), u.id]).catch(() => {});
  }
  // Filiais liberadas (sys_usuarios_empresas); sem nenhuma, a empresa do próprio usuário
  const [lista]: any = await pool.query(
    `${SQL_FILIAL} JOIN sys_usuarios_empresas ue ON ue.empresa_id = e.id WHERE ue.usuario_id = ? AND COALESCE(e.ativo, 1) = 1 ORDER BY e.id`,
    [u.id],
  );
  const todas = lista.length ? lista : (await pool.query(`${SQL_FILIAL} WHERE e.id = ? AND COALESCE(e.ativo, 1) = 1`, [u.empresa_id]) as any)[0];
  const pro = todas.filter((f: any) => f.edicao !== 'lite');
  if (todas.length && !pro.length) throw new ErroAcesso(403, 'Sua empresa usa o BM-ERP Lite: entre por ele.');
  if (!pro.length) throw new ErroAcesso(403, 'Nenhuma empresa liberada para este usuário.');
  // Só as filiais com o módulo liberado no BM-Master
  const comModulo = await empresasComModulo(Number(u.id), pro.map((f: any) => Number(f.id)));
  const filiais = pro.filter((f: any) => comModulo.includes(Number(f.id)));
  if (!filiais.length) throw new ErroAcesso(403, NAO_LIBERADO);
  return { u, filiais: filiais as { id: number; grupo_id: number; nome: string; grupo_nome: string | null }[] };
}

/** O endereço de volta só é aceito se for o do Master (MASTER_URL no .env; sem ele, localhost) */
function voltaPermitida(v: string | null): URL | null {
  if (!v) return null;
  try {
    const url = new URL(v);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    const permitidas = (process.env.MASTER_URL || '').split(',').map((s) => s.trim()).filter(Boolean);
    const ok = permitidas.length ? permitidas.some((p) => new URL(p).origin === url.origin) : ['localhost', '127.0.0.1'].includes(url.hostname);
    return ok ? url : null;
  } catch {
    return null;
  }
}

export type Contexto = { userId: number; empresaId: number; grupoId: number };

/** Sessão aberta e usuário ainda ativo no ERP (relido a cada requisição: desativado vale na hora) */
export async function exigirSessao(req: Request, res: Response, next: NextFunction) {
  try {
    const s = await sessao(req, res);
    if (!s.isLoggedIn || !s.userId || s.empresaId == null || s.grupoId == null) {
      return res.status(401).json({ error: 'Sessão encerrada. Entre novamente.' });
    }
    const [rows]: any = await pool.query('SELECT 1 FROM sys_usuarios WHERE id = ? AND ativo = 1', [s.userId]);
    if (!rows.length) {
      s.destroy();
      return res.status(401).json({ error: 'Usuário inativo no ERP.' });
    }
    if (!(await moduloLiberado(Number(s.userId), Number(s.empresaId)))) {
      s.destroy();
      return res.status(401).json({ error: NAO_LIBERADO });
    }
    (req as any).ctx = { userId: s.userId, empresaId: s.empresaId, grupoId: s.grupoId } satisfies Contexto;
    next();
  } catch (err: any) {
    res.status(503).json({ error: err.message });
  }
}

export const ctxDe = (req: Request): Contexto => (req as any).ctx;

// Preferências das listas: chave própria dentro de sys_usuarios.config_listas (compartilhado com os outros módulos)
const CHAVE_LISTAS = 'b2b_listas';

async function lerConfig(userId: number): Promise<Record<string, any>> {
  const [rows]: any = await pool.query('SELECT config_listas FROM sys_usuarios WHERE id = ? LIMIT 1', [userId]);
  try {
    const obj = JSON.parse(rows[0]?.config_listas || '{}');
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
  } catch {
    return {};
  }
}

/** Grava a sessão do usuário na filial escolhida (mesma coisa pelo Master e pela tela de login) */
async function abrirSessao(req: Request, res: Response, u: any, f: { id: number; grupo_id: number }, manter = false) {
  await pool.query('UPDATE sys_usuarios SET ultimo_acesso = NOW() WHERE id = ?', [u.id]).catch(() => {});
  const s = await sessao(req, res);
  s.userId = Number(u.id);
  s.userName = String(u.login);
  s.empresaId = Number(f.id);
  s.grupoId = Number(f.grupo_id);
  s.role = String(u.nivel || 'user');
  s.banco = bancoAtual();
  s.isLoggedIn = true;
  if (manter) s.updateConfig({ ...sessionOptions, ttl: TTL_MANTER });
  await s.save();
}

export function createAcessoRouter() {
  const router = Router();

  /** Tela de login própria: usuário e senha do ERP; com mais de uma filial, a primeira resposta pede a escolha */
  router.post('/login', bancoDeQuemEntra(pool), async (req: Request, res: Response) => {
    try {
      const login = String(req.body?.login || '').trim();
      // lembrete: a senha lembrada no navegador, no lugar da digitada
      const lembrete = typeof req.body?.lembrete === 'string' ? req.body.lembrete : '';
      const senha = lembrete ? abrirLembrete(login, lembrete) : typeof req.body?.senha === 'string' ? req.body.senha : '';
      if (senha === null) throw new ErroAcesso(401, 'A senha lembrada não vale mais: digite a senha.');
      if (!login) throw new ErroAcesso(400, 'Informe o usuário.');
      const { u, filiais } = await autenticar(login, senha);
      const pedida = req.body?.empresa_id;
      const f = pedida != null && pedida !== '' ? filiais.find((x) => Number(x.id) === Number(pedida)) : filiais.length === 1 ? filiais[0] : null;
      if (!f) {
        if (pedida != null && pedida !== '') throw new ErroAcesso(403, 'Filial não liberada para este usuário.');
        return res.json({ escolherFilial: true, filiais: filiais.map((x) => ({ id: Number(x.id), nome: x.nome, grupo: x.grupo_nome || '' })) });
      }
      await abrirSessao(req, res, u, f, req.body?.manter === true);
      res.json({ success: true, lembrete: cifrarLembrete(login, senha) });
    } catch (err: any) {
      if (!(err instanceof ErroAcesso)) console.error('Login do admin:', err);
      res.status(err instanceof ErroAcesso ? err.status : 500).json({ error: err instanceof ErroAcesso ? err.message : 'Erro ao entrar. Tente novamente.' });
    }
  });

  router.get('/entrar', bancoDeQuemEntra(pool), async (req: Request, res: Response) => {
    const q = new URL(req.originalUrl, 'http://localhost').searchParams;
    const volta = voltaPermitida(q.get('volta'));
    try {
      const credencial = Buffer.from(q.get('user') || '', 'base64').toString('utf8');
      const i = credencial.indexOf(':');
      if (i < 1) throw new ErroAcesso(400, 'Acesso inválido: abra o módulo pelo Master.');
      const { u, filiais } = await autenticar(credencial.slice(0, i).trim(), credencial.slice(i + 1));
      const pedida = Number(q.get('e'));
      const f = filiais.find((x) => q.get('e') !== null && Number(x.id) === pedida) ?? filiais[0];

      await abrirSessao(req, res, u, f);

      // ir=/<opção do menu> (card de tela do organograma do Master): abre direto nela (src/utils/origemMaster.ts)
      const tema = q.get('tema');
      const tela = /^\/([a-z0-9_]{1,40})$/.exec(q.get('ir') ?? '')?.[1];
      const extra = `${tema === 'light' || tema === 'dark' ? `&tema=${tema}` : ''}${tela ? `&tela=${tela}` : ''}`;
      return res.redirect(302, `/?master=1${extra}`);
    } catch (err: any) {
      const mensagem = err instanceof ErroAcesso ? err.message : 'Erro ao entrar no B2B. Tente novamente.';
      if (!(err instanceof ErroAcesso)) console.error('Entrada pelo Master:', err);
      if (volta) {
        volta.searchParams.set('erro', `B2B: ${mensagem}`);
        return res.redirect(302, volta.toString());
      }
      return res.status(err instanceof ErroAcesso ? err.status : 500).type('text/plain; charset=utf-8').send(mensagem);
    }
  });

  router.post('/logout', async (req: Request, res: Response) => {
    (await sessao(req, res)).destroy();
    res.json({ success: true });
  });

  /** Usuário e empresa da sessão, no formato que o painel já usava */
  router.get('/user', exigirSessao, async (req: Request, res: Response) => {
    try {
      const { userId, empresaId, grupoId } = ctxDe(req);
      const [[u]]: any = await pool.query('SELECT id, login, nome, email, cargo, nivel FROM sys_usuarios WHERE id = ?', [userId]);
      const [[e]]: any = await pool.query(
        'SELECT id, razao_social, nome_fantasia, cnpj, inscricao_estadual, tipo_atuacao, email, telefone, cidade, uf FROM sys_empresas WHERE id = ?',
        [empresaId],
      );
      const [[g]]: any = await pool.query('SELECT nome FROM sys_grupos WHERE id = ?', [grupoId]);
      if (!u || !e) return res.status(401).json({ error: 'Sessão encerrada. Entre novamente.' });
      const cnpj = String(e.cnpj || '');
      res.json({
        usuario: { id: String(u.id), empresa_id: String(e.id), nome: u.nome || u.login, email: u.email || '', cargo: u.cargo || u.nivel,
          // Opções do menu liberadas pelo perfil do BM-Master (null = todas)
          opcoes: await opcoesDoPerfil(userId) },
        // Barra de status do pé da tela (igual à do erp-compras)
        rodape: { base: bancoAtual(), grupo: g?.nome || `Grupo ${grupoId}`, usuario: u.login },
        empresa: {
          id: String(e.id),
          uuid: '',
          razao_social: e.razao_social,
          nome_fantasia: e.nome_fantasia || e.razao_social,
          cnpj,
          cnpj_formatado: cnpj.length === 14 ? `${cnpj.slice(0, 2)}.${cnpj.slice(2, 5)}.${cnpj.slice(5, 8)}/${cnpj.slice(8, 12)}-${cnpj.slice(12)}` : cnpj,
          inscricao_estadual: e.inscricao_estadual || '',
          segmento: e.tipo_atuacao || '',
          email_contato: e.email || '',
          telefone: e.telefone || '',
          cidade: e.cidade || '',
          uf: e.uf || '',
        },
      });
    } catch (err: any) {
      res.status(503).json({ error: err.message });
    }
  });

  router.get('/admin/config-listas', exigirSessao, async (req: Request, res: Response) => {
    try {
      const v = (await lerConfig(ctxDe(req).userId))[CHAVE_LISTAS];
      res.json(v && typeof v === 'object' && !Array.isArray(v) ? v : {});
    } catch (err: any) {
      res.status(503).json({ error: err.message });
    }
  });

  router.put('/admin/config-listas', exigirSessao, async (req: Request, res: Response) => {
    const corpo = req.body;
    if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) return res.status(400).json({ error: 'Configuração inválida.' });
    try {
      const { userId } = ctxDe(req);
      const obj = await lerConfig(userId);
      obj[CHAVE_LISTAS] = corpo;
      const texto = JSON.stringify(obj);
      if (texto.length > 60000) return res.status(413).json({ error: 'Configuração muito grande.' });
      await pool.query('UPDATE sys_usuarios SET config_listas = ? WHERE id = ?', [texto, userId]);
      res.json({ success: true });
    } catch (err: any) {
      res.status(503).json({ error: err.message });
    }
  });

  return router;
}
