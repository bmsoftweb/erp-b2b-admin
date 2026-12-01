import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import type { PoolConnection } from 'mysql2/promise';
import { pool } from './db';
import { ctxDe, Contexto } from './acesso';
import {
  RESOURCES,
  FieldDef,
  ResourceDef,
  getResource,
  writableFields,
  columnNames,
  comTenant,
  fonte,
} from './schema';

/** Separador usado para chaves primárias compostas na URL: /api/crud/x/12~34 */
const PK_SEPARATOR = '~';

/** Converte o valor recebido do formulário para o tipo esperado pela coluna do MySQL */
function coerceValue(field: FieldDef, raw: any): any {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') {
    return field.required && (field.type === 'text' || field.type === 'cnpj') ? '' : null;
  }

  switch (field.type) {
    case 'number': {
      const n = Number(raw);
      return Number.isFinite(n) ? Math.trunc(n) : null;
    }
    case 'decimal': {
      const n = typeof raw === 'string' ? Number(raw.replace(',', '.')) : Number(raw);
      return Number.isFinite(n) ? n : null;
    }
    case 'boolean':
      return raw === true || raw === 1 || raw === '1' || raw === 'true' ? 1 : 0;
    case 'cnpj':
      return String(raw).replace(/\D/g, '').slice(0, 14);
    case 'json':
      if (typeof raw === 'string') {
        try {
          JSON.parse(raw);
          return raw;
        } catch {
          throw new Error(`O campo "${field.label}" não contém um JSON válido.`);
        }
      }
      return JSON.stringify(raw);
    case 'date':
      return String(raw).slice(0, 10);
    case 'datetime':
      return String(raw).replace('T', ' ').slice(0, 19);
    default:
      return String(raw);
  }
}

/**
 * Monta o payload de gravação a partir do corpo da requisição, aplicando a whitelist de colunas.
 * Devolve separado o que vai para a tabela principal e o que vai para b2b_produtos / cad_produtos_imagens.
 */
function buildWritePayload(resource: ResourceDef, body: Record<string, any>, isUpdate: boolean) {
  const principal: Record<string, any> = {};
  const lado: Record<string, any> = {};
  const fotos: Record<number, string | null> = {};

  for (const field of writableFields(resource)) {
    if (!(field.name in body)) continue;

    // Senha: texto puro informado é convertido em bcrypt; em branco mantém a senha atual
    if (field.type === 'password') {
      const plain = String(body[field.name] ?? '');
      if (plain.trim() === '') {
        if (!isUpdate) principal[field.name] = '';
        continue;
      }
      principal[field.name] = /^\$2[aby]\$/.test(plain) ? plain : bcrypt.hashSync(plain, bcrypt.genSaltSync(10));
      continue;
    }

    const valor = coerceValue(field, body[field.name]);
    if (field.side === 'foto') fotos[field.uploadSlot as number] = valor ? String(valor).slice(0, 500) : null;
    else if (field.side) lado[field.name] = valor;
    else principal[field.name] = valor;
  }

  return { principal, lado, fotos };
}

/** Valida os campos obrigatórios antes de tocar no banco, para devolver mensagem amigável */
function validateRequired(resource: ResourceDef, payload: Record<string, any>, isUpdate: boolean) {
  const faltando: string[] = [];
  for (const field of writableFields(resource)) {
    if (!field.required || field.type === 'password') continue;
    if (isUpdate && !(field.name in payload)) continue;
    const value = payload[field.name];
    if (value === null || value === undefined || value === '') faltando.push(field.label);
  }
  if (faltando.length) throw new Error(`Preencha os campos obrigatórios: ${faltando.join(', ')}.`);
}

/**
 * Chave estrangeira informada precisa estar no escopo da sessão (ex.: produto do grupo, comprador da empresa):
 * a FK do banco só garante que o registro existe, não que é desta empresa.
 */
async function conferirRefs(resource: ResourceDef, payload: Record<string, any>, ctx: Contexto) {
  for (const f of resource.fields) {
    if (!f.ref || payload[f.name] === null || payload[f.name] === undefined) continue;
    const alvo = getResource(f.ref.resource);
    if (!alvo) continue;
    const [rows] = await pool.query<any[]>(
      `SELECT 1 FROM ${alvo.table} t WHERE ${comTenant(alvo.scopeSql, ctx)} AND t.${alvo.pk[0]} = ? LIMIT 1`,
      [payload[f.name]],
    );
    if (!rows.length) throw new Error(`${f.label}: o registro escolhido não existe nesta empresa.`);
  }
}

/** Produtos: dados do portal (b2b_produtos) e fotos (cad_produtos_imagens, ordem = slot) */
async function gravarLados(c: PoolConnection, produtoId: number, lado: Record<string, any>, fotos: Record<number, string | null>) {
  const cols = Object.keys(lado);
  if (cols.length) {
    if ('multiplo_venda' in lado) lado.multiplo_venda = Math.max(1, Number(lado.multiplo_venda) || 1);
    if ('estoque_minimo' in lado) lado.estoque_minimo = Number(lado.estoque_minimo) || 0;
    if ('publicado' in lado && lado.publicado === null) lado.publicado = 1;
    await c.query(
      `INSERT INTO b2b_produtos (produto_id, ${cols.join(', ')}) VALUES (?, ${cols.map(() => '?').join(', ')})
       ON DUPLICATE KEY UPDATE ${cols.map((k) => `${k} = VALUES(${k})`).join(', ')}`,
      [produtoId, ...cols.map((k) => lado[k])],
    );
  }
  for (const [slot, url] of Object.entries(fotos)) {
    const ordem = Number(slot);
    await c.query('DELETE FROM cad_produtos_imagens WHERE produto_id = ? AND variante_id IS NULL AND ordem = ?', [produtoId, ordem]);
    if (url) {
      await c.query('INSERT INTO cad_produtos_imagens (produto_id, url, principal, ordem) VALUES (?, ?, ?, ?)', [produtoId, url, ordem === 1 ? 1 : 0, ordem]);
    }
  }
}

/** Aba Compradores do cliente: o cliente do vínculo vem do navegador, então confere se é desta sessão */
async function conferirCliente(valor: any, ctx: Contexto): Promise<number> {
  const id = Math.trunc(Number(valor));
  const cli = getResource('clientes')!;
  const [rows] = await pool.query<any[]>(
    `SELECT 1 FROM ${cli.table} t WHERE ${comTenant(cli.scopeSql, ctx)} AND t.id = ? LIMIT 1`,
    [id],
  );
  if (!id || !rows.length) throw new Error('Cliente não encontrado nesta empresa.');
  return id;
}

/** Vínculo comprador × cliente com as permissões (side 'vinculo'): cria ou atualiza */
async function gravarVinculo(c: PoolConnection, usuarioId: number, pessoaId: number, lado: Record<string, any>) {
  const cols = Object.keys(lado);
  await c.query(
    `INSERT INTO b2b_usuarios_clientes (usuario_id, pessoa_id${cols.map((k) => `, ${k}`).join('')})
     VALUES (?, ?${cols.map(() => ', ?').join('')})
     ON DUPLICATE KEY UPDATE ${cols.length ? cols.map((k) => `${k} = VALUES(${k})`).join(', ') : 'usuario_id = usuario_id'}`,
    [usuarioId, pessoaId, ...cols.map((k) => lado[k])],
  );
}

/** Traduz erros do MySQL para mensagens legíveis ao operador */
function friendlyDbError(err: any, resource: ResourceDef): string {
  switch (err?.code) {
    case 'ER_DUP_ENTRY':
      return `Já existe um registro de ${resource.labelSingular} com esse valor único (${err.sqlMessage?.match(/for key '(.+?)'/)?.[1] || 'chave duplicada'}).`;
    case 'ER_ROW_IS_REFERENCED_2':
    case 'ER_ROW_IS_REFERENCED':
      return `Este ${resource.labelSingular} não pode ser excluído porque existem registros vinculados a ele.`;
    case 'ER_NO_REFERENCED_ROW_2':
    case 'ER_NO_REFERENCED_ROW':
      return 'Um dos vínculos informados (chave estrangeira) não existe. Verifique os campos de seleção.';
    case 'ER_DATA_TOO_LONG':
      return `Um dos campos excedeu o tamanho permitido: ${err.sqlMessage || ''}`;
    case 'ER_BAD_NULL_ERROR':
      return `Um campo obrigatório ficou em branco: ${err.sqlMessage || ''}`;
    case 'WARN_DATA_TRUNCATED':
      return 'Um dos valores selecionados não é aceito por esta coluna. Verifique os campos de seleção.';
    default:
      return err?.sqlMessage || err?.message || 'Erro inesperado ao acessar o banco de dados.';
  }
}

/** Decompõe o parâmetro :id em condição WHERE respeitando chaves compostas */
function pkCondition(resource: ResourceDef, idParam: string): { sql: string; params: any[] } {
  const parts = String(idParam).split(PK_SEPARATOR);
  if (parts.length !== resource.pk.length) {
    throw new Error(`Identificador inválido: ${resource.labelSingular} usa chave ${resource.pk.join(' + ')}.`);
  }
  return { sql: resource.pk.map((c) => `t.${c} = ?`).join(' AND '), params: parts };
}

export function createCrudRouter() {
  const router = Router();

  function resolveResource(req: Request): ResourceDef {
    const resource = getResource(req.params.resource);
    if (!resource) throw new Error(`Recurso "${req.params.resource}" não existe no módulo administrativo.`);
    return resource;
  }

  /** Versão tolerante usada apenas na formatação de erros */
  function resolveResourceSafe(req: Request): ResourceDef {
    return getResource(req.params.resource) || ({ labelSingular: 'registro', label: 'recurso' } as ResourceDef);
  }

  router.get('/meta/resources', (_req: Request, res: Response) => {
    // scopeSql/fromSql são do servidor: o painel não precisa deles
    res.json(RESOURCES.map(({ scopeSql, fromSql, ...r }) => ({ ...r, scopeSql: '' })));
  });

  // Opções de chave estrangeira (combos dos formulários)
  router.get('/options/:resource', async (req: Request, res: Response) => {
    try {
      const ctx = ctxDe(req);
      const resource = resolveResource(req);
      const labelField = String(req.query.label_field || resource.labelField);
      if (!columnNames(resource).includes(labelField)) throw new Error(`Campo de rótulo "${labelField}" inválido.`);

      const pkCol = resource.pk[0];
      // Produtos: o rótulo leva o SKU, e a lista vem da tabela (sem os cálculos de estoque e fotos)
      const rotulo = resource.name === 'produtos' && labelField === 'nome' ? "CONCAT(t.sku, ' — ', t.nome)" : `t.${labelField}`;
      const de = resource.name === 'produtos' ? `${resource.table} t` : fonte(resource, ctx);
      const [rows] = await pool.query<any[]>(
        `SELECT t.${pkCol} AS value, ${rotulo} AS label FROM ${de}
          WHERE ${comTenant(resource.scopeSql, ctx)} ORDER BY label ASC LIMIT 1000`,
      );
      res.json(rows.map((r) => ({ value: String(r.value), label: String(r.label ?? r.value) })));
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Listagem paginada com busca e ordenação
  router.get('/crud/:resource', async (req: Request, res: Response) => {
    try {
      const ctx = ctxDe(req);
      const resource = resolveResource(req);

      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 25));
      const offset = (page - 1) * limit;

      const sortField = columnNames(resource).includes(String(req.query.sort)) ? String(req.query.sort) : resource.defaultSort.field;
      const dir = String(req.query.dir).toLowerCase();
      const sortDir = dir === 'asc' ? 'ASC' : dir === 'desc' ? 'DESC' : resource.defaultSort.dir.toUpperCase();

      const where: string[] = [comTenant(resource.scopeSql, ctx)];
      const params: any[] = [];

      const search = String(req.query.search || '').trim();
      if (search) {
        const searchable = resource.fields.filter((f) => f.searchable);
        if (searchable.length) {
          where.push(`(${searchable.map((f) => `t.${f.name} LIKE ?`).join(' OR ')})`);
          searchable.forEach(() => params.push(`%${search}%`));
        }
      }

      // Filtro exato por coluna (painel mestre-detalhe)
      const filterField = String(req.query.filter_field || '');
      const filterValue = req.query.filter_value;
      if (filterField && filterValue !== undefined && filterValue !== '' && columnNames(resource).includes(filterField)) {
        where.push(`t.${filterField} = ?`);
        params.push(filterValue);
      }

      // Busca avançada: coluna e operador passam por whitelist; o valor vai sempre como parâmetro
      const filtersRaw = String(req.query.filters || '').trim();
      if (filtersRaw) {
        let parsed: any[];
        try {
          parsed = JSON.parse(filtersRaw);
        } catch {
          throw new Error('Parâmetro "filters" não contém um JSON válido.');
        }
        if (!Array.isArray(parsed)) throw new Error('Parâmetro "filters" deve ser uma lista.');
        if (parsed.length > 20) throw new Error('São aceitos no máximo 20 filtros por consulta.');

        const colunas = columnNames(resource);
        const ops: Record<string, string> = { contains: 'LIKE', eq: '=', ne: '<>', gte: '>=', lte: '<=' };
        for (const f of parsed) {
          const campo = String(f?.field || '');
          const op = String(f?.op || '');
          const valor = f?.value;
          if (!colunas.includes(campo)) throw new Error(`Filtro inválido: a coluna "${campo}" não existe em ${resource.label}.`);
          if (resource.fields.find((d) => d.name === campo)?.type === 'password') {
            throw new Error(`Filtro inválido: a coluna "${campo}" não pode ser pesquisada.`);
          }
          if (valor === undefined || valor === null || valor === '') continue;
          if (!ops[op]) throw new Error(`Filtro inválido: operador "${op}" não é suportado.`);
          where.push(`t.${campo} ${ops[op]} ?`);
          params.push(op === 'contains' ? `%${valor}%` : valor);
        }
      }

      const whereSql = where.join(' AND ');
      const de = fonte(resource, ctx);
      const [countRows] = await pool.query<any[]>(`SELECT COUNT(*) AS total FROM ${de} WHERE ${whereSql}`, params);
      const total = Number(countRows[0]?.total || 0);

      const [rows] = await pool.query<any[]>(
        `SELECT t.* FROM ${de} WHERE ${whereSql} ORDER BY t.${sortField} ${sortDir} LIMIT ? OFFSET ?`,
        [...params, limit, offset],
      );
      // Hash de senha nunca sai do servidor
      for (const f of resource.fields) if (f.type === 'password') for (const r of rows) r[f.name] = '';

      res.json({ data: rows, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Leitura de um registro
  router.get('/crud/:resource/:id', async (req: Request, res: Response) => {
    try {
      const ctx = ctxDe(req);
      const resource = resolveResource(req);
      const cond = pkCondition(resource, req.params.id);
      const [rows] = await pool.query<any[]>(
        `SELECT t.* FROM ${fonte(resource, ctx)} WHERE ${comTenant(resource.scopeSql, ctx)} AND ${cond.sql} LIMIT 1`,
        cond.params,
      );
      if (!rows.length) return res.status(404).json({ error: `${resource.labelSingular} não encontrado.` });
      for (const f of resource.fields) if (f.type === 'password') rows[0][f.name] = '';
      res.json(rows[0]);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Criação
  router.post('/crud/:resource', async (req: Request, res: Response) => {
    const c = await pool.getConnection();
    try {
      const ctx = ctxDe(req);
      const resource = resolveResource(req);
      if (!resource.canCreate) return res.status(403).json({ error: `Não é permitido incluir registros em ${resource.label}.` });

      const { principal: payload, lado } = buildWritePayload(resource, req.body || {}, false);
      validateRequired(resource, payload, false);
      await conferirRefs(resource, payload, ctx);
      const pessoaId = resource.name === 'compradores_cliente' ? await conferirCliente(req.body?.pessoa_id, ctx) : null;
      if (resource.tenantColumn) payload[resource.tenantColumn] = resource.tenantValue === 'grupo' ? ctx.grupoId : ctx.empresaId;

      const cols = Object.keys(payload);
      if (!cols.length) return res.status(400).json({ error: 'Nenhum campo foi informado para gravação.' });

      await c.beginTransaction();
      const [result] = await c.query<any>(
        `INSERT INTO ${resource.table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
        cols.map((k) => payload[k]),
      );
      if (pessoaId) await gravarVinculo(c, result.insertId, pessoaId, lado);
      await c.commit();
      const newId = resource.autoIncrement ? String(result.insertId) : resource.pk.map((k) => payload[k]).join(PK_SEPARATOR);
      res.json({ success: true, id: newId });
    } catch (err: any) {
      await c.rollback().catch(() => {});
      res.status(400).json({ error: friendlyDbError(err, resolveResourceSafe(req)) });
    } finally {
      c.release();
    }
  });

  // Alteração
  router.put('/crud/:resource/:id', async (req: Request, res: Response) => {
    const c = await pool.getConnection();
    try {
      const ctx = ctxDe(req);
      const resource = resolveResource(req);
      if (!resource.canUpdate) return res.status(403).json({ error: `Não é permitido alterar registros em ${resource.label}.` });

      const { principal: payload, lado, fotos } = buildWritePayload(resource, req.body || {}, true);
      validateRequired(resource, payload, true);
      await conferirRefs(resource, payload, ctx);

      const cols = Object.keys(payload);
      if (!cols.length && !Object.keys(lado).length && !Object.keys(fotos).length) {
        return res.status(400).json({ error: 'Nenhuma alteração foi informada.' });
      }

      const cond = pkCondition(resource, req.params.id);
      const escopo = comTenant(resource.scopeSql, ctx);
      const pessoaId = resource.name === 'compradores_cliente' ? await conferirCliente(req.body?.pessoa_id, ctx) : null;
      await c.beginTransaction();
      const [[existe]] = await c.query<any[]>(`SELECT 1 AS ok FROM ${resource.table} t WHERE ${escopo} AND ${cond.sql} FOR UPDATE`, cond.params);
      if (!existe) {
        await c.rollback();
        return res.status(404).json({ error: `${resource.labelSingular} não encontrado nesta empresa.` });
      }
      if (cols.length) {
        await c.query(
          `UPDATE ${resource.table} t SET ${cols.map((k) => `t.${k} = ?`).join(', ')} WHERE ${escopo} AND ${cond.sql}`,
          [...cols.map((k) => payload[k]), ...cond.params],
        );
      }
      if (resource.name === 'produtos') await gravarLados(c, Number(cond.params[0]), lado, fotos);
      if (pessoaId) await gravarVinculo(c, Number(cond.params[0]), pessoaId, lado);
      await c.commit();
      res.json({ success: true });
    } catch (err: any) {
      await c.rollback().catch(() => {});
      res.status(400).json({ error: friendlyDbError(err, resolveResourceSafe(req)) });
    } finally {
      c.release();
    }
  });

  // Exclusão
  router.delete('/crud/:resource/:id', async (req: Request, res: Response) => {
    try {
      const ctx = ctxDe(req);
      const resource = resolveResource(req);
      if (!resource.canDelete) return res.status(403).json({ error: `Não é permitido excluir registros em ${resource.label}.` });

      const cond = pkCondition(resource, req.params.id);

      // Aba Compradores do cliente: tira o comprador deste cliente; sem outro cliente, sai do cadastro também
      if (resource.name === 'compradores_cliente') {
        const pessoaId = await conferirCliente(req.query.pessoa_id, ctx);
        const usuarioId = Number(cond.params[0]);
        const [del] = await pool.query<any>(
          `DELETE uc FROM b2b_usuarios_clientes uc JOIN b2b_usuarios u ON u.id = uc.usuario_id
            WHERE u.empresa_id = ? AND uc.usuario_id = ? AND uc.pessoa_id = ?`,
          [ctx.empresaId, usuarioId, pessoaId],
        );
        if (del.affectedRows === 0) return res.status(404).json({ error: 'Comprador não encontrado neste cliente.' });
        const [outros] = await pool.query<any[]>('SELECT 1 FROM b2b_usuarios_clientes WHERE usuario_id = ? LIMIT 1', [usuarioId]);
        if (!outros.length) {
          // Com pedidos feitos, o cadastro fica (só sem cliente), para não perder o histórico
          await pool
            .query('DELETE FROM b2b_usuarios WHERE id = ? AND empresa_id = ?', [usuarioId, ctx.empresaId])
            .catch((e) => {
              if (!String(e?.code).startsWith('ER_ROW_IS_REFERENCED')) throw e;
            });
        }
        return res.json({ success: true });
      }

      const [result] = await pool.query<any>(
        `DELETE t FROM ${resource.table} t WHERE ${comTenant(resource.scopeSql, ctx)} AND ${cond.sql}`,
        cond.params,
      );
      if (result.affectedRows === 0) return res.status(404).json({ error: `${resource.labelSingular} não encontrado nesta empresa.` });
      res.json({ success: true });
    } catch (err: any) {
      res.status(400).json({ error: friendlyDbError(err, resolveResourceSafe(req)) });
    }
  });

  return router;
}
