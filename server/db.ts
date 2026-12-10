import mysql from 'mysql2/promise';
import { bancoAtual, poolPorBanco } from './banco';

// Banco do ERP (bmerp_000000), o mesmo do Master e dos módulos. Credenciais só pelo .env.
for (const nome of ['MYSQL_HOST', 'MYSQL_USER', 'MYSQL_PASSWORD']) {
  if (!process.env[nome]) throw new Error(`${nome} não definido no .env.`);
}

const dbConfig: mysql.PoolOptions = {
  host: process.env.MYSQL_HOST,
  port: Number(process.env.MYSQL_PORT) || 3306,
  user: process.env.MYSQL_USER,
  password: process.env.MYSQL_PASSWORD,
  database: process.env.MYSQL_DATABASE || 'bmerp_000000',
  waitForConnections: true,
  connectionLimit: 10,
  connectTimeout: 20000,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  dateStrings: true,
};

/** Vai para o banco do usuário da requisição (server/banco.ts); fora dela, o padrão (MYSQL_DATABASE) */
export const pool = poolPorBanco((database) => {
  const p = mysql.createPool({ ...dbConfig, database });
  // O sistema opera no horário de Brasília (UTC-3), qualquer que seja o fuso do servidor MySQL
  p.pool.on('connection', (conn: any) => {
    conn.query("SET time_zone = '-03:00'");
  });
  return p;
});

export const DB_TABLES = [
  'sys_empresas',
  'cad_pessoas',
  'cad_produtos',
  'pre_listas',
  'b2b_produtos',
  'b2b_descontos_volume',
  'b2b_usuarios',
  'b2b_usuarios_clientes',
  'b2b_carrinho_itens',
  'b2b_pedidos',
  'b2b_pedido_itens',
  'b2b_pedido_historico',
  'fin_receber_parcelas',
];

export async function checkDbHealth() {
  const startTime = Date.now();
  try {
    const conn = await pool.getConnection();
    const [verResult] = await conn.query<any[]>('SELECT VERSION() as version, DATABASE() as db');
    const latency = Date.now() - startTime;

    const counts: Record<string, number> = {};
    for (const t of DB_TABLES) {
      try {
        const [res] = await conn.query<any[]>(`SELECT COUNT(*) as cnt FROM ${t}`);
        counts[t] = res[0]?.cnt ?? 0;
      } catch {
        counts[t] = 0;
      }
    }

    conn.release();

    return {
      connected: true,
      latencyMs: latency,
      version: verResult[0]?.version || 'MySQL 8.0',
      database: verResult[0]?.db || bancoAtual(),
      host: dbConfig.host,
      port: dbConfig.port,
      user: dbConfig.user,
      tableCounts: counts,
    };
  } catch (err: any) {
    return {
      connected: false,
      latencyMs: Date.now() - startTime,
      error: err.message || 'Falha de conexão com MySQL',
      code: err.code || 'UNKNOWN',
      host: dbConfig.host,
      port: dbConfig.port,
      user: dbConfig.user,
      database: bancoAtual(),
      tableCounts: {},
    };
  }
}
