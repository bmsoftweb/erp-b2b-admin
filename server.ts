import 'dotenv/config';
import express, { Request, Response } from 'express';
import http from 'node:http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { pool, checkDbHealth } from './server/db';
import { createCrudRouter } from './server/crud';
import { bancoDaSessao, createAcessoRouter, exigirSessao, ctxDe } from './server/acesso';
import { getResource, fonte, SQL_LIMITE_UTILIZADO, SQL_TITULO_CLIENTE, comTenant } from './server/schema';

const PORT = Number(process.env.ADMIN_PORT) || 3010;

export async function criarApp() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', bancoDaSessao);
  // Entrada pelo Master (/api/entrar), sair e usuário da sessão; o resto da API exige a sessão
  app.use('/api', createAcessoRouter());
  app.use('/api', exigirSessao);

  app.get('/api/db/status', async (_req: Request, res: Response) => {
    res.json(await checkDbHealth());
  });

  // ==========================================================
  // 2. Indicadores do painel, sempre isolados pela empresa logada
  // ==========================================================
  app.get('/api/admin/dashboard', async (req: Request, res: Response) => {
    try {
      const ctx = ctxDe(req);
      // Contagens com o mesmo escopo das telas (scopeSql de cada recurso)
      const contar = async (recurso: string, extra = '') => {
        const r = getResource(recurso)!;
        const [rows] = await pool.query<any[]>(`SELECT COUNT(*) c FROM ${r.table} t WHERE ${comTenant(r.scopeSql, ctx)} ${extra}`);
        return Number(rows[0]?.c || 0);
      };
      const nomes = ['clientes', 'produtos', 'usuarios', 'pedidos', 'titulos_financeiros',
        'carrinho_itens', 'pedido_itens', 'pedido_historico_status', 'usuarios_clientes_acesso'];
      const counts: Record<string, number> = {};
      for (const n of nomes) counts[n] = await contar(n).catch(() => 0);
      counts.clientes_ativos = await contar('clientes', 'AND t.ativo = 1').catch(() => 0);
      counts.produtos_ativos = await contar('produtos', 'AND t.ativo = 1').catch(() => 0);

      const [pedidosPorStatus] = await pool.query<any[]>(
        `SELECT status, COUNT(*) AS quantidade, COALESCE(SUM(valor_total), 0) AS valor
           FROM b2b_pedidos WHERE empresa_id = ? GROUP BY status ORDER BY quantidade DESC`,
        [ctx.empresaId],
      );

      // Parcelas a receber do financeiro do ERP: em aberto pelo saldo, liquidado pelo principal já baixado
      const [financeiro] = await pool.query<any[]>(
        `SELECT
            COALESCE(SUM(CASE WHEN r.status <> 'quitada' AND r.vencimento >= CURDATE() THEN r.saldo ELSE 0 END), 0) AS total_aberto,
            COALESCE(SUM(CASE WHEN r.status <> 'quitada' AND r.vencimento < CURDATE() THEN r.saldo ELSE 0 END), 0) AS total_vencido,
            COALESCE(SUM(r.valor_original - r.saldo), 0) AS total_liquidado,
            COALESCE(SUM(r.status <> 'quitada' AND r.vencimento < CURDATE()), 0) AS qtd_vencidos
           FROM fin_receber_parcelas r
           JOIN fin_receber_titulos ti ON ti.id = r.titulo_id
           JOIN cad_pessoas p ON p.id = ti.pessoa_id
          WHERE p.grupo_id = ? AND ${SQL_TITULO_CLIENTE} AND r.status IN ('aberta', 'parcial', 'quitada')`,
        [ctx.grupoId],
      );

      const [credito] = await pool.query<any[]>(
        `SELECT COALESCE(SUM(p.limite_credito), 0) AS limite_total,
                COALESCE(SUM(${SQL_LIMITE_UTILIZADO}), 0) AS limite_utilizado,
                COALESCE(SUM(p.bloqueado), 0) AS clientes_restritos
           FROM cad_pessoas p
          WHERE p.grupo_id = ? AND p.is_cliente = 1 AND p.ativo = 1 AND p.date_delete IS NULL`,
        [ctx.grupoId],
      );

      const [estoqueCritico] = await pool.query<any[]>(
        `SELECT t.id, t.sku, t.nome AS descricao, t.estoque_disponivel, t.estoque_minimo
           FROM ${fonte(getResource('produtos')!, ctx)}
          WHERE t.ativo = 1 AND t.publicado = 1 AND t.estoque_disponivel <= t.estoque_minimo
          ORDER BY (t.estoque_disponivel - t.estoque_minimo) ASC
          LIMIT 8`,
      );

      const [ultimosPedidos] = await pool.query<any[]>(
        `SELECT bp.id, bp.numero_pedido, bp.status, bp.valor_total, bp.data_emissao,
                COALESCE(NULLIF(p.nome_fantasia, ''), p.nome) AS cliente_nome
           FROM b2b_pedidos bp LEFT JOIN cad_pessoas p ON p.id = bp.pessoa_id
          WHERE bp.empresa_id = ?
          ORDER BY bp.data_emissao DESC
          LIMIT 8`,
        [ctx.empresaId],
      );

      res.json({
        counts,
        pedidosPorStatus: pedidosPorStatus.map((r) => ({ status: r.status, quantidade: Number(r.quantidade), valor: Number(r.valor) })),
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
          numero_pedido: String(p.numero_pedido),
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
  app.use('/api', createCrudRouter());

  // ==========================================================
  // VITE / SPA
  // ==========================================================
  // Na Vercel os arquivos do dist são servidos pela CDN, não por aqui
  if (process.env.VERCEL) {
    // nada a fazer
  } else if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: process.env.DISABLE_HMR === 'true' ? false : { server: servidorLocal } },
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

/** Servidor da porta local; o HMR do Vite usa o mesmo (nada de porta extra disputada com os outros projetos) */
const servidorLocal = http.createServer();

// Na Vercel quem chama é api/index.ts (função serverless); aqui só sobe a porta local.
if (!process.env.VERCEL) {
  criarApp()
    .then((app) =>
      servidorLocal.on('request', app).listen(PORT, '0.0.0.0', () => {
        console.log(`Admin BM-B2B rodando em http://0.0.0.0:${PORT}`);
        console.log(`MySQL: ${process.env.MYSQL_HOST} / ${process.env.MYSQL_DATABASE || 'bmerp_000000'}`);
      }),
    )
    .catch((err) => {
      console.error('Falha crítica ao iniciar o servidor administrativo:', err);
      process.exit(1);
    });
}
