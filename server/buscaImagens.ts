import { Router, Request, Response } from 'express';
import http from 'http';
import https from 'https';
import dns from 'dns';
import net from 'net';

/**
 * Busca de fotos de produto no Google Imagens e download da foto escolhida.
 *
 * A API oficial do Google (Custom Search JSON API) está fechada para novos clientes
 * e será desligada em 01/01/2027, por isso a busca usa o Serper (google.serper.dev),
 * que devolve os resultados do Google Imagens. A chave fica só no servidor.
 *
 * As fotos encontradas vêm de sites de terceiros (fabricantes, lojas). A maioria não
 * libera leitura por outro domínio, então o download da escolhida passa por aqui —
 * com proteções para que esta rota não possa ser usada para acessar a rede interna.
 */

const SERPER_IMAGENS = 'https://google.serper.dev/images';
const POR_PAGINA = 20;
const CACHE_BUSCA_MS = 24 * 60 * 60 * 1000; // cada busca consome crédito do Serper
const CACHE_BUSCA_MAX = 500;
const cacheBusca = new Map<string, { em: number; dados: unknown }>();

const TAMANHO_MAXIMO = 5 * 1024 * 1024;
const TIMEOUT_MS = 12000;
const MAX_REDIRECIONAMENTOS = 3;

// ------------------------------------------------------------
// Proteção contra SSRF: só endereços públicos da internet
// ------------------------------------------------------------

/** IPv4 em faixa privada, local, reservada ou multicast */
function ipv4Bloqueado(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number);
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||   // CGNAT
    (a === 169 && b === 254) ||             // link-local (metadados de nuvem)
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224                                // multicast e reservados
  );
}

function ipBloqueado(ip: string): boolean {
  if (net.isIPv4(ip)) return ipv4Bloqueado(ip);
  const v6 = ip.toLowerCase();
  const mapeado = v6.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapeado) return ipv4Bloqueado(mapeado[1]);
  return (
    v6 === '::' || v6 === '::1' ||
    v6.startsWith('fc') || v6.startsWith('fd') ||   // endereços únicos locais
    v6.startsWith('fe8') || v6.startsWith('fe9') || v6.startsWith('fea') || v6.startsWith('feb') || // link-local
    v6.startsWith('ff')                               // multicast
  );
}

/**
 * Resolução de DNS usada na própria conexão: o IP é validado no momento de conectar,
 * o que impede o truque de o domínio resolver para um IP público na checagem e para
 * um interno na hora do download.
 */
const lookupSeguro: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, enderecos) => {
    if (err) return callback(err, '', 0);
    const lista = (Array.isArray(enderecos) ? enderecos : [enderecos]) as dns.LookupAddress[];
    const publico = lista.find((e) => !ipBloqueado(e.address));
    if (!publico || lista.some((e) => ipBloqueado(e.address))) {
      return callback(new Error('Endereço não permitido.'), '', 0);
    }
    if ((options as dns.LookupOptions).all) {
      (callback as any)(null, [publico]);
    } else {
      callback(null, publico.address, publico.family);
    }
  });
};

interface Download {
  bytes: Buffer;
  tipo: string;
}

/** Baixa uma imagem pública, seguindo poucos redirecionamentos e revalidando cada destino */
function baixarImagem(endereco: string, redirecionamentos = 0): Promise<Download> {
  return new Promise((resolve, reject) => {
    let url: URL;
    try {
      url = new URL(endereco);
    } catch {
      return reject(new Error('URL inválida.'));
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return reject(new Error('Só é permitido baixar por http ou https.'));
    }
    if (url.username || url.password) {
      return reject(new Error('URL com credenciais não é permitida.'));
    }
    if (net.isIP(url.hostname.replace(/^\[|\]$/g, '')) && ipBloqueado(url.hostname.replace(/^\[|\]$/g, ''))) {
      return reject(new Error('Endereço não permitido.'));
    }

    const cliente = url.protocol === 'https:' ? https : http;
    const req = cliente.get(
      url,
      {
        lookup: lookupSeguro,
        timeout: TIMEOUT_MS,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; b2bweb-admin/1.0; +busca de fotos de produto)',
          Accept: 'image/avif,image/webp,image/jpeg,image/png,image/*;q=0.8',
        },
      },
      (res) => {
        const status = res.statusCode || 0;

        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          if (redirecionamentos >= MAX_REDIRECIONAMENTOS) {
            return reject(new Error('Redirecionamentos demais.'));
          }
          const proximo = new URL(res.headers.location, url).toString();
          return baixarImagem(proximo, redirecionamentos + 1).then(resolve, reject);
        }

        const tipo = String(res.headers['content-type'] || '').split(';')[0].trim();
        if (status !== 200) {
          res.resume();
          return reject(new Error(`O site da imagem respondeu HTTP ${status}.`));
        }
        if (!tipo.startsWith('image/')) {
          res.resume();
          return reject(new Error('O endereço não devolveu uma imagem.'));
        }
        const declarado = Number(res.headers['content-length'] || 0);
        if (declarado > TAMANHO_MAXIMO) {
          res.resume();
          return reject(new Error('A imagem passou de 5 MB.'));
        }

        const partes: Buffer[] = [];
        let total = 0;
        res.on('data', (parte: Buffer) => {
          total += parte.length;
          if (total > TAMANHO_MAXIMO) {
            req.destroy(new Error('A imagem passou de 5 MB.'));
            return;
          }
          partes.push(parte);
        });
        res.on('end', () => resolve({ bytes: Buffer.concat(partes), tipo }));
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new Error('O site da imagem demorou demais para responder.')));
    req.on('error', reject);
  });
}

// ------------------------------------------------------------
// Rotas
// ------------------------------------------------------------
export function createBuscaImagensRouter() {
  const router = Router();

  router.get('/admin/fotos/busca', async (req: Request, res: Response) => {
    try {
      const chave = process.env.SERPER_API_KEY;
      if (!chave) {
        return res.status(503).json({
          error: 'Busca indisponível: configure SERPER_API_KEY no .env do servidor (chave em serper.dev).',
        });
      }

      const q = String(req.query.q || '').trim().slice(0, 200);
      const pagina = Math.max(1, Math.min(10, Number(req.query.pagina) || 1));
      if (!q) return res.status(400).json({ error: 'Informe o que procurar.' });

      const chaveCache = `${q.toLowerCase()}|${pagina}`;
      const emCache = cacheBusca.get(chaveCache);
      if (emCache && Date.now() - emCache.em < CACHE_BUSCA_MS) return res.json(emCache.dados);

      const resposta = await fetch(SERPER_IMAGENS, {
        method: 'POST',
        headers: { 'X-API-KEY': chave, 'Content-Type': 'application/json' },
        body: JSON.stringify({ q, gl: 'br', hl: 'pt-br', num: POR_PAGINA, page: pagina }),
      });

      if (resposta.status === 401 || resposta.status === 403) {
        return res.status(502).json({ error: 'O Serper recusou a chave (SERPER_API_KEY inválida ou sem créditos).' });
      }
      if (resposta.status === 429) {
        return res.status(429).json({ error: 'Limite de buscas do Serper atingido. Aguarde um pouco.' });
      }
      if (!resposta.ok) {
        const texto = await resposta.text().catch(() => '');
        return res.status(502).json({ error: `Serper respondeu HTTP ${resposta.status}: ${texto.slice(0, 200)}` });
      }

      const corpo: any = await resposta.json();
      const imagens: any[] = Array.isArray(corpo.images) ? corpo.images : [];
      const dados = {
        consulta: q,
        pagina,
        temMais: imagens.length >= POR_PAGINA && pagina < 10,
        creditos: typeof corpo.credits === 'number' ? corpo.credits : undefined,
        fotos: imagens
          .filter((i) => i.imageUrl)
          .map((i, idx) => ({
            id: `${pagina}-${i.position ?? idx}`,
            miniatura: i.thumbnailUrl || i.imageUrl,
            imagem: i.imageUrl,
            largura: Number(i.imageWidth) || 0,
            altura: Number(i.imageHeight) || 0,
            titulo: String(i.title || ''),
            origem: String(i.domain || i.source || ''),
            pagina: String(i.link || ''),
          })),
      };

      if (cacheBusca.size >= CACHE_BUSCA_MAX) {
        const maisAntiga = cacheBusca.keys().next().value;
        if (maisAntiga !== undefined) cacheBusca.delete(maisAntiga);
      }
      cacheBusca.set(chaveCache, { em: Date.now(), dados });
      res.json(dados);
    } catch (err: any) {
      res.status(502).json({ error: `Falha ao consultar o Google Imagens: ${err?.message || err}` });
    }
  });

  /** Repassa a imagem escolhida ao navegador, que a reduz para 400×400 antes do upload */
  router.get('/admin/fotos/imagem', async (req: Request, res: Response) => {
    try {
      const empresaId = Number(req.header('x-empresa-id'));
      if (!Number.isInteger(empresaId) || empresaId <= 0) {
        return res.status(400).json({ error: 'Empresa não identificada na sessão.' });
      }
      const { bytes, tipo } = await baixarImagem(String(req.query.url || ''));
      res.setHeader('Content-Type', tipo);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(bytes);
    } catch (err: any) {
      res.status(502).json({ error: err?.message || 'Não foi possível baixar a imagem.' });
    }
  });

  return router;
}

/** Exportado para teste */
export const __teste = { ipBloqueado, baixarImagem };
