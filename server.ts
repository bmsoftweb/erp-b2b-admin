import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { createServer as createViteServer } from 'vite';
import { pool, checkDbHealth } from './server/db';
import { createCrudRouter } from './server/crud';
import { createFotosRouter } from './server/fotos';
import { createBuscaImagensRouter } from './server/buscaImagens';

const PORT = Number(process.env.ADMIN_PORT) || 3001;

/**
 * Validação de senha tolerante a bases legadas: bcrypt, texto puro, MD5, SHA-256 e SHA-1.
 * Ao autenticar com sucesso por um formato legado, a senha é reescrita em bcrypt.
 */
function verifyPasswordMatch(inputPassword: string, storedHash: string): boolean {
  if (!storedHash || storedHash.trim() === '') return false;

  if (/^\$2[aby]\$/.test(storedHash)) {
    try {
      if (bcrypt.compareSync(inputPassword, storedHash)) return true;
    } catch {
      // segue para os demais formatos
    }
  }

  if (inputPassword === storedHash) return true;

  const md5 = crypto.createHash('md5').update(inputPassword).digest('hex');
  if (md5.toLowerCase() === storedHash.toLowerCase()) return true;

  const sha256 = crypto.createHash('sha256').update(inputPassword).digest('hex');
  if (sha256.toLowerCase() === storedHash.toLowerCase()) return true;

  const sha1 = crypto.createHash('sha1').update(inputPassword).digest('hex');
  if (sha1.toLowerCase() === storedHash.toLowerCase()) return true;

  return false;
}

function formatCnpj(cnpj: string): string {
  if (!cnpj || cnpj.length !== 14) return cnpj || '';
  return `${cnpj.slice(0, 2)}.${cnpj.slice(2, 5)}.${cnpj.slice(5, 8)}/${cnpj.slice(8, 12)}-${cnpj.slice(12)}`;
}

export async function criarApp() {
  const app = express();
  // Fotos de produto em base64 podem ser grandes; o limite padrão de 100kb é insuficiente
  app.use(express.json({ limit: '25mb' }));

  // ==========================================================
  // 0. Autenticação administrativa
  //    O CNPJ informado é o da EMPRESA (tabela empresas), não o do cliente comprador.
  //    O usuário precisa pertencer a essa empresa (usuarios.empresa_id).
  // ==========================================================
  app.post('/api/admin/login', async (req: Request, res: Response) => {
    try {
      const { cnpj, email, usuario, senha } = req.body || {};
      const userLogin = String(email || usuario || '').trim().toLowerCase();
      const passwordInput = typeof senha === 'string' ? senha : '';
      const cleanCnpj = String(cnpj || '').replace(/\D/g, '');

      if (!cleanCnpj || !userLogin) {
        return res.status(400).json({
          success: false,
          error: 'Informe o CNPJ da empresa e o seu usuário / e-mail.',
        });
      }

      if (cleanCnpj.length !== 14) {
        return res.status(400).json({ success: false, error: 'O CNPJ da empresa deve ter 14 dígitos.' });
      }

      // 1. Localizar a empresa (tenant) pelo CNPJ
      const [empresaRows] = await pool.query<any[]>(
        `SELECT id, uuid, razao_social, nome_fantasia, cnpj, inscricao_estadual,
                segmento, email_contato, telefone, cidade, uf, ativo
           FROM empresas
          WHERE REPLACE(REPLACE(REPLACE(REPLACE(cnpj, '.', ''), '/', ''), '-', ''), ' ', '') = ?
          LIMIT 1`,
        [cleanCnpj],
      );

      if (!empresaRows.length) {
        return res.status(401).json({
          success: false,
          error: 'Nenhuma empresa cadastrada com este CNPJ.',
        });
      }

      const empresa = empresaRows[0];
      if (!empresa.ativo) {
        return res.status(401).json({
          success: false,
          error: 'Esta empresa está inativa e não permite acesso administrativo.',
        });
      }

      // 2. Localizar o usuário dentro desta empresa
      const [userRows] = await pool.query<any[]>(
        `SELECT id, empresa_id, tipo, nome, email, senha_hash, cargo, ativo
           FROM usuarios
          WHERE empresa_id = ?
            AND (LOWER(TRIM(email)) = ? OR LOWER(TRIM(nome)) = ?)
            AND ativo = 1
          LIMIT 1`,
        [empresa.id, userLogin, userLogin],
      );

      if (!userRows.length) {
        return res.status(401).json({
          success: false,
          error: `O usuário "${userLogin}" não foi localizado (ou está inativo) nesta empresa.`,
        });
      }

      const foundUser = userRows[0];

      // 3. Somente usuários do tipo 'admin' entram no painel administrativo.
      //    A checagem vem antes da senha: um usuário 'client' com senha em branco
      //    não pode ter a senha gravada por uma tentativa de acesso aqui.
      if (foundUser.tipo !== 'admin') {
        return res.status(403).json({
          success: false,
          error: 'Este usuário não tem permissão de acesso ao painel administrativo.',
        });
      }

      // 4. Senha em branco no banco = primeiro acesso: grava o que foi digitado em bcrypt
      const senhaEmBranco =
        !foundUser.senha_hash ||
        String(foundUser.senha_hash).trim() === '' ||
        String(foundUser.senha_hash).toUpperCase() === 'NULL';
      let primeiroAcesso = false;

      if (senhaEmBranco) {
        if (passwordInput.trim().length < 4) {
          return res.status(401).json({
            success: false,
            error: 'Primeiro acesso: defina uma senha com pelo menos 4 caracteres.',
          });
        }
        const hash = bcrypt.hashSync(passwordInput, bcrypt.genSaltSync(10));
        await pool.query('UPDATE usuarios SET senha_hash = ? WHERE id = ?', [hash, foundUser.id]);
        primeiroAcesso = true;
      } else {
        if (!verifyPasswordMatch(passwordInput, foundUser.senha_hash)) {
          return res.status(401).json({
            success: false,
            error:
              passwordInput === ''
                ? 'Este usuário já possui senha cadastrada. Digite a sua senha de acesso.'
                : 'Senha incorreta para o usuário informado.',
          });
        }
        // Reescreve senhas em formato legado no padrão bcrypt
        if (!/^\$2[aby]\$/.test(String(foundUser.senha_hash))) {
          const hash = bcrypt.hashSync(passwordInput, bcrypt.genSaltSync(10));
          await pool
            .query('UPDATE usuarios SET senha_hash = ? WHERE id = ?', [hash, foundUser.id])
            .catch(() => {});
        }
      }

      res.json({
        success: true,
        primeiroAcesso,
        message: primeiroAcesso
          ? 'Primeiro acesso: sua senha foi registrada e criptografada com bcrypt.'
          : undefined,
        empresa: {
          id: String(empresa.id),
          uuid: empresa.uuid || '',
          razao_social: empresa.razao_social,
          nome_fantasia: empresa.nome_fantasia,
          cnpj: empresa.cnpj,
          cnpj_formatado: formatCnpj(empresa.cnpj),
          inscricao_estadual: empresa.inscricao_estadual || '',
          segmento: empresa.segmento,
          email_contato: empresa.email_contato || '',
          telefone: empresa.telefone || '',
          cidade: empresa.cidade,
          uf: empresa.uf,
        },
        usuario: {
          id: String(foundUser.id),
          empresa_id: String(foundUser.empresa_id),
          nome: foundUser.nome,
          email: foundUser.email,
          cargo: foundUser.cargo || 'Administrador',
          tipo: foundUser.tipo,
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==========================================================
  // 1. Saúde da conexão com o MySQL
  // ==========================================================
  // ==========================================================
  // 0.1 Revalidação da sessão guardada no navegador
  //     Uma sessão salva antes de o usuário deixar de ser 'admin' (ou de ser
  //     desativado) não pode continuar dando acesso ao painel.
  // ==========================================================
  app.get('/api/admin/sessao', async (req: Request, res: Response) => {
    try {
      const empresaId = Number(req.header('x-empresa-id'));
      const usuarioId = Number(req.header('x-usuario-id'));
      if (!Number.isFinite(empresaId) || empresaId <= 0 || !Number.isFinite(usuarioId) || usuarioId <= 0) {
        return res.status(401).json({ valida: false, error: 'Sessão incompleta.' });
      }

      const [rows] = await pool.query<any[]>(
        `SELECT u.id
           FROM usuarios u
           JOIN empresas e ON e.id = u.empresa_id
          WHERE u.id = ? AND u.empresa_id = ?
            AND u.tipo = 'admin' AND u.ativo = 1 AND e.ativo = 1
          LIMIT 1`,
        [usuarioId, empresaId],
      );

      if (!rows.length) {
        return res.status(401).json({
          valida: false,
          error: 'Sua sessão não é mais válida para o painel administrativo. Entre novamente.',
        });
      }
      res.json({ valida: true });
    } catch (err: any) {
      // Falha de banco não derruba a sessão: o painel já mostra o banco como indisponível
      res.status(503).json({ valida: null, error: err.message });
    }
  });

  // Preferências das listas (larguras e ordem das colunas), guardadas por usuário
  const usuarioDaRequisicao = (req: Request) => {
    const empresaId = Number(req.header('x-empresa-id'));
    const usuarioId = Number(req.header('x-usuario-id'));
    if (!Number.isFinite(empresaId) || empresaId <= 0 || !Number.isFinite(usuarioId) || usuarioId <= 0) {
      return null;
    }
    return { empresaId, usuarioId };
  };

  app.get('/api/admin/config-listas', async (req: Request, res: Response) => {
    const sessao = usuarioDaRequisicao(req);
    if (!sessao) return res.status(401).json({ error: 'Sessão incompleta.' });
    try {
      const [rows] = await pool.query<any[]>(
        'SELECT config_listas FROM usuarios WHERE id = ? AND empresa_id = ? LIMIT 1',
        [sessao.usuarioId, sessao.empresaId],
      );
      let config: Record<string, unknown> = {};
      try {
        config = JSON.parse(rows[0]?.config_listas || '{}') || {};
      } catch {
        // conteúdo inválido no banco não impede o painel de abrir
      }
      res.json(config);
    } catch (err: any) {
      res.status(503).json({ error: err.message });
    }
  });

  app.put('/api/admin/config-listas', async (req: Request, res: Response) => {
    const sessao = usuarioDaRequisicao(req);
    if (!sessao) return res.status(401).json({ error: 'Sessão incompleta.' });
    const corpo = req.body;
    if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
      return res.status(400).json({ error: 'Configuração inválida.' });
    }
    const texto = JSON.stringify(corpo);
    if (texto.length > 60000) return res.status(413).json({ error: 'Configuração muito grande.' });
    try {
      const [r] = await pool.query<any>(
        'UPDATE usuarios SET config_listas = ? WHERE id = ? AND empresa_id = ?',
        [texto, sessao.usuarioId, sessao.empresaId],
      );
      if (!r.affectedRows) return res.status(404).json({ error: 'Usuário da sessão não encontrado.' });
      res.json({ success: true });
    } catch (err: any) {
      res.status(503).json({ error: err.message });
    }
  });

  app.get('/api/db/status', async (_req: Request, res: Response) => {
    res.json(await checkDbHealth());
  });

  // ==========================================================
  // 2. Indicadores do painel, sempre isolados pela empresa logada
  // ==========================================================
  app.get('/api/admin/dashboard', async (req: Request, res: Response) => {
    try {
      const empresaId = Number(req.header('x-empresa-id') || req.query.empresa_id);
      if (!Number.isFinite(empresaId) || empresaId <= 0) {
        return res.status(400).json({ error: 'Empresa não identificada na sessão.' });
      }

      const scopedCounts: Record<string, string> = {
        clientes: 'SELECT COUNT(*) c FROM clientes WHERE empresa_id = ?',
        clientes_ativos: 'SELECT COUNT(*) c FROM clientes WHERE empresa_id = ? AND ativo = 1',
        produtos: 'SELECT COUNT(*) c FROM produtos WHERE empresa_id = ?',
        produtos_ativos: 'SELECT COUNT(*) c FROM produtos WHERE empresa_id = ? AND ativo = 1',
        usuarios: 'SELECT COUNT(*) c FROM usuarios WHERE empresa_id = ?',
        grupos_economicos: 'SELECT COUNT(*) c FROM grupos_economicos WHERE empresa_id = ?',
        tabelas_preco: 'SELECT COUNT(*) c FROM tabelas_preco WHERE empresa_id = ?',
        regras_desconto_volume: 'SELECT COUNT(*) c FROM regras_desconto_volume WHERE empresa_id = ?',
        pedidos: 'SELECT COUNT(*) c FROM pedidos WHERE empresa_id = ?',
        titulos_financeiros: 'SELECT COUNT(*) c FROM titulos_financeiros WHERE empresa_id = ?',
        carrinho_itens: 'SELECT COUNT(*) c FROM carrinho_itens WHERE empresa_id = ?',
        pedido_itens: 'SELECT COUNT(*) c FROM pedido_itens WHERE pedido_id IN (SELECT id FROM pedidos WHERE empresa_id = ?)',
        pedido_historico_status: 'SELECT COUNT(*) c FROM pedido_historico_status WHERE pedido_id IN (SELECT id FROM pedidos WHERE empresa_id = ?)',
        usuarios_clientes_acesso: 'SELECT COUNT(*) c FROM usuarios_clientes_acesso WHERE cliente_id IN (SELECT id FROM clientes WHERE empresa_id = ?)',
      };

      const counts: Record<string, number> = {};
      for (const [key, sql] of Object.entries(scopedCounts)) {
        try {
          const [rows] = await pool.query<any[]>(sql, [empresaId]);
          counts[key] = Number(rows[0]?.c || 0);
        } catch {
          counts[key] = 0;
        }
      }

      const [pedidosPorStatus] = await pool.query<any[]>(
        `SELECT status, COUNT(*) AS quantidade, COALESCE(SUM(valor_total), 0) AS valor
           FROM pedidos WHERE empresa_id = ?
          GROUP BY status ORDER BY quantidade DESC`,
        [empresaId],
      );

      const [financeiro] = await pool.query<any[]>(
        `SELECT
            COALESCE(SUM(CASE WHEN status = 'aberto' THEN valor ELSE 0 END), 0)    AS total_aberto,
            COALESCE(SUM(CASE WHEN status = 'vencido' THEN valor ELSE 0 END), 0)   AS total_vencido,
            COALESCE(SUM(CASE WHEN status = 'liquidado' THEN valor ELSE 0 END), 0) AS total_liquidado,
            COALESCE(SUM(CASE WHEN status = 'vencido' THEN 1 ELSE 0 END), 0)       AS qtd_vencidos
           FROM titulos_financeiros WHERE empresa_id = ?`,
        [empresaId],
      );

      const [credito] = await pool.query<any[]>(
        `SELECT
            COALESCE(SUM(limite_credito_total), 0)     AS limite_total,
            COALESCE(SUM(limite_credito_utilizado), 0) AS limite_utilizado,
            COALESCE(SUM(CASE WHEN status_credito <> 'aprovado' THEN 1 ELSE 0 END), 0) AS clientes_restritos
           FROM clientes WHERE empresa_id = ? AND ativo = 1`,
        [empresaId],
      );

      const [estoqueCritico] = await pool.query<any[]>(
        `SELECT id, sku, descricao, estoque_disponivel, estoque_minimo
           FROM produtos
          WHERE empresa_id = ? AND ativo = 1 AND estoque_disponivel <= estoque_minimo
          ORDER BY (estoque_disponivel - estoque_minimo) ASC
          LIMIT 8`,
        [empresaId],
      );

      const [ultimosPedidos] = await pool.query<any[]>(
        `SELECT p.id, p.numero_pedido, p.status, p.valor_total, p.data_emissao,
                c.nome_fantasia AS cliente_nome
           FROM pedidos p
           LEFT JOIN clientes c ON c.id = p.cliente_id
          WHERE p.empresa_id = ?
          ORDER BY p.data_emissao DESC
          LIMIT 8`,
        [empresaId],
      );

      res.json({
        counts,
        pedidosPorStatus: pedidosPorStatus.map((r) => ({
          status: r.status,
          quantidade: Number(r.quantidade),
          valor: Number(r.valor),
        })),
        financeiro: {
          total_aberto: Number(financeiro[0]?.total_aberto || 0),
          total_vencido: Number(financeiro[0]?.total_vencido || 0),
          total_liquidado: Number(financeiro[0]?.total_liquidado || 0),
          qtd_vencidos: Number(financeiro[0]?.qtd_vencidos || 0),
        },
        credito: {
          limite_total: Number(credito[0]?.limite_total || 0),
          limite_utilizado: Number(credito[0]?.limite_utilizado || 0),
          clientes_restritos: Number(credito[0]?.clientes_restritos || 0),
        },
        estoqueCritico: estoqueCritico.map((p) => ({
          id: String(p.id),
          sku: p.sku,
          descricao: p.descricao,
          estoque_disponivel: Number(p.estoque_disponivel),
          estoque_minimo: Number(p.estoque_minimo),
        })),
        ultimosPedidos: ultimosPedidos.map((p) => ({
          id: String(p.id),
          numero_pedido: p.numero_pedido,
          status: p.status,
          valor_total: Number(p.valor_total),
          data_emissao: p.data_emissao,
          cliente_nome: p.cliente_nome || '—',
        })),
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ==========================================================
  // 3. CRUD genérico dirigido pelo registro de metadados
  // ==========================================================
  // Upload das fotos de produto para o Vercel Blob (mesmo contrato do integrador)
  app.use('/api', createFotosRouter());
  // Busca de fotos no Google Imagens (via Serper) e download protegido da escolhida
  app.use('/api', createBuscaImagensRouter());
  app.use('/api', createCrudRouter());

  // ==========================================================
  // VITE / SPA
  // ==========================================================
  // Na Vercel os arquivos do dist são servidos pela CDN, não por aqui
  if (process.env.VERCEL) {
    // nada a fazer
  } else if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  return app;
}

// Na Vercel quem chama é api/index.ts (função serverless); aqui só sobe a porta local.
if (!process.env.VERCEL) {
  criarApp()
    .then((app) =>
      app.listen(PORT, '0.0.0.0', () => {
        console.log(`Admin BM-B2B rodando em http://0.0.0.0:${PORT}`);
        console.log(`MySQL: ${process.env.MYSQL_HOST || '45.224.130.145'} / ${process.env.MYSQL_DATABASE || 'b2bweb'}`);
      }),
    )
    .catch((err) => {
      console.error('Falha crítica ao iniciar o servidor administrativo:', err);
      process.exit(1);
    });
}
