import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { pool } from './db';
import {
  RESOURCES,
  FieldDef,
  ResourceDef,
  getResource,
  writableFields,
  columnNames,
} from './schema';

/** Separador usado para chaves primárias compostas na URL: /api/crud/x/12~34 */
const PK_SEPARATOR = '~';

/** Converte o valor recebido do formulário para o tipo esperado pela coluna do MySQL */
function coerceValue(field: FieldDef, raw: any): any {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') {
    // Campos obrigatórios em branco viram string vazia; opcionais viram NULL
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

/** Monta o payload de gravação a partir do corpo da requisição, aplicando a whitelist de colunas */
async function buildWritePayload(
  resource: ResourceDef,
  body: Record<string, any>,
  isUpdate: boolean,
): Promise<Record<string, any>> {
  const payload: Record<string, any> = {};

  for (const field of writableFields(resource)) {
    if (!(field.name in body)) continue;

    // Senha: texto puro informado é convertido em bcrypt; em branco mantém a senha atual
    if (field.type === 'password') {
      const plain = String(body[field.name] ?? '');
      if (plain.trim() === '') {
        if (!isUpdate) payload[field.name] = '';
        continue;
      }
      const alreadyHashed = /^\$2[aby]\$/.test(plain);
      payload[field.name] = alreadyHashed ? plain : bcrypt.hashSync(plain, bcrypt.genSaltSync(10));
      continue;
    }

    payload[field.name] = coerceValue(field, body[field.name]);
  }

  // UUID da empresa é gerado na criação quando não informado
  if (!isUpdate && resource.name === 'empresas' && !payload.uuid) {
    payload.uuid = crypto.randomUUID();
  }

  return payload;
}

/**
 * Regras de negócio aplicadas antes de gravar.
 * usuarios: administrador pertence à empresa, mas não a um grupo econômico; e a
 * coluna grupo_economico_id é NOT NULL, então "sem grupo" é gravado como 0.
 */
function aplicarRegras(resource: ResourceDef, payload: Record<string, any>) {
  if (resource.name === 'usuarios') {
    if (payload.tipo === 'admin') {
      payload.grupo_economico_id = 0;
    } else if ('grupo_economico_id' in payload && (payload.grupo_economico_id === null || payload.grupo_economico_id === undefined)) {
      payload.grupo_economico_id = 0;
    }
  }
}

/** Valida os campos obrigatórios antes de tocar no banco, para devolver mensagem amigável */
function validateRequired(resource: ResourceDef, payload: Record<string, any>, isUpdate: boolean) {
  const faltando: string[] = [];

  for (const field of writableFields(resource)) {
    if (!field.required) continue;
    if (field.type === 'password') continue;
    if (isUpdate && !(field.name in payload)) continue;

    const value = payload[field.name];
    if (value === null || value === undefined || value === '') {
      faltando.push(field.label);
    }
  }

  if (faltando.length) {
    throw new Error(`Preencha os campos obrigatórios: ${faltando.join(', ')}.`);
  }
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
    throw new Error(
      `Identificador inválido: ${resource.labelSingular} usa chave ${resource.pk.join(' + ')}.`,
    );
  }
  return {
    sql: resource.pk.map((c) => `t.${c} = ?`).join(' AND '),
    params: parts,
  };
}

export function createCrudRouter() {
  const router = Router();

  /** O empresa_id do administrador autenticado, enviado pelo frontend no header */
  function tenantId(req: Request): number {
    const raw = req.header('x-empresa-id') || (req.query.empresa_id as string) || '';
    const id = Number(raw);
    if (!Number.isFinite(id) || id <= 0) {
      throw new Error('Sessão administrativa inválida: empresa não identificada. Faça login novamente.');
    }
    return id;
  }

  function resolveResource(req: Request): ResourceDef {
    const resource = getResource(req.params.resource);
    if (!resource) {
      throw new Error(`Recurso "${req.params.resource}" não existe no módulo administrativo.`);
    }
    return resource;
  }

  // --------------------------------------------------------
  // Metadados: alimenta as telas genéricas de CRUD
  // --------------------------------------------------------
  router.get('/meta/resources', (_req: Request, res: Response) => {
    res.json(RESOURCES);
  });

  // --------------------------------------------------------
  // Opções de chave estrangeira (combos dos formulários)
  // --------------------------------------------------------
  router.get('/options/:resource', async (req: Request, res: Response) => {
    try {
      const empresaId = tenantId(req);
      const resource = resolveResource(req);
      const labelField = String(req.query.label_field || resource.labelField);

      if (!columnNames(resource).includes(labelField)) {
        throw new Error(`Campo de rótulo "${labelField}" inválido.`);
      }

      const pkCol = resource.pk[0];
      const [rows] = await pool.query<any[]>(
        `SELECT t.${pkCol} AS value, t.${labelField} AS label
           FROM ${resource.table} t
          WHERE ${resource.scopeSql}
          ORDER BY t.${labelField} ASC
          LIMIT 1000`,
        [empresaId],
      );

      res.json(rows.map((r) => ({ value: String(r.value), label: String(r.label ?? r.value) })));
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // --------------------------------------------------------
  // Listagem paginada com busca e ordenação
  // --------------------------------------------------------
  router.get('/crud/:resource', async (req: Request, res: Response) => {
    try {
      const empresaId = tenantId(req);
      const resource = resolveResource(req);

      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 25));
      const offset = (page - 1) * limit;

      const sortField = columnNames(resource).includes(String(req.query.sort))
        ? String(req.query.sort)
        : resource.defaultSort.field;
      const sortDir = String(req.query.dir).toLowerCase() === 'asc' ? 'ASC' : String(req.query.dir).toLowerCase() === 'desc' ? 'DESC' : resource.defaultSort.dir.toUpperCase();

      const where: string[] = [resource.scopeSql];
      const params: any[] = [empresaId];

      // Busca textual nos campos marcados como searchable
      const search = String(req.query.search || '').trim();
      if (search) {
        const searchable = resource.fields.filter((f) => f.searchable);
        if (searchable.length) {
          where.push(`(${searchable.map((f) => `t.${f.name} LIKE ?`).join(' OR ')})`);
          searchable.forEach(() => params.push(`%${search}%`));
        }
      }

      // Filtro exato por coluna: ?filter_field=status&filter_value=aberto
      // (usado pelo painel mestre-detalhe)
      const filterField = String(req.query.filter_field || '');
      const filterValue = req.query.filter_value;
      if (filterField && filterValue !== undefined && filterValue !== '' && columnNames(resource).includes(filterField)) {
        where.push(`t.${filterField} = ?`);
        params.push(filterValue);
      }

      // Busca avançada: ?filters=[{"field":"categoria","op":"contains","value":"semente"}]
      // Coluna e operador passam por whitelist; o valor vai sempre como parâmetro.
      const filtersRaw = String(req.query.filters || '').trim();
      if (filtersRaw) {
        let parsed: any[];
        try {
          parsed = JSON.parse(filtersRaw);
        } catch {
          throw new Error('Parâmetro "filters" não contém um JSON válido.');
        }
        if (!Array.isArray(parsed)) {
          throw new Error('Parâmetro "filters" deve ser uma lista.');
        }
        if (parsed.length > 20) {
          throw new Error('São aceitos no máximo 20 filtros por consulta.');
        }

        const colunas = columnNames(resource);
        for (const f of parsed) {
          const campo = String(f?.field || '');
          const op = String(f?.op || '');
          const valor = f?.value;

          if (!colunas.includes(campo)) {
            throw new Error(`Filtro inválido: a coluna "${campo}" não existe em ${resource.label}.`);
          }
          // Filtrar por hash de senha (LIKE '%a%', '%ab%'...) permitiria reconstruí-lo aos poucos
          if (resource.fields.find((d) => d.name === campo)?.type === 'password') {
            throw new Error(`Filtro inválido: a coluna "${campo}" não pode ser pesquisada.`);
          }
          if (valor === undefined || valor === null || valor === '') continue;

          switch (op) {
            case 'contains':
              where.push(`t.${campo} LIKE ?`);
              params.push(`%${valor}%`);
              break;
            case 'eq':
              where.push(`t.${campo} = ?`);
              params.push(valor);
              break;
            case 'ne':
              where.push(`t.${campo} <> ?`);
              params.push(valor);
              break;
            case 'gte':
              where.push(`t.${campo} >= ?`);
              params.push(valor);
              break;
            case 'lte':
              where.push(`t.${campo} <= ?`);
              params.push(valor);
              break;
            default:
              throw new Error(`Filtro inválido: operador "${op}" não é suportado.`);
          }
        }
      }

      const whereSql = where.join(' AND ');

      const [countRows] = await pool.query<any[]>(
        `SELECT COUNT(*) AS total FROM ${resource.table} t WHERE ${whereSql}`,
        params,
      );
      const total = Number(countRows[0]?.total || 0);

      const [rows] = await pool.query<any[]>(
        `SELECT t.* FROM ${resource.table} t
          WHERE ${whereSql}
          ORDER BY t.${sortField} ${sortDir}
          LIMIT ? OFFSET ?`,
        [...params, limit, offset],
      );

      res.json({
        data: rows,
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // --------------------------------------------------------
  // Leitura de um registro
  // --------------------------------------------------------
  router.get('/crud/:resource/:id', async (req: Request, res: Response) => {
    try {
      const empresaId = tenantId(req);
      const resource = resolveResource(req);
      const cond = pkCondition(resource, req.params.id);

      const [rows] = await pool.query<any[]>(
        `SELECT t.* FROM ${resource.table} t WHERE ${resource.scopeSql} AND ${cond.sql} LIMIT 1`,
        [empresaId, ...cond.params],
      );

      if (!rows.length) {
        return res.status(404).json({ error: `${resource.labelSingular} não encontrado.` });
      }
      res.json(rows[0]);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // --------------------------------------------------------
  // Criação
  // --------------------------------------------------------
  router.post('/crud/:resource', async (req: Request, res: Response) => {
    try {
      const empresaId = tenantId(req);
      const resource = resolveResource(req);

      if (!resource.canCreate) {
        return res.status(403).json({ error: `Não é permitido incluir registros em ${resource.label}.` });
      }

      const payload = await buildWritePayload(resource, req.body || {}, false);
      aplicarRegras(resource, payload);
      validateRequired(resource, payload, false);

      if (resource.tenantColumn) {
        payload[resource.tenantColumn] = empresaId;
      }

      const cols = Object.keys(payload);
      if (!cols.length) {
        return res.status(400).json({ error: 'Nenhum campo foi informado para gravação.' });
      }

      const [result] = await pool.query<any>(
        `INSERT INTO ${resource.table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
        cols.map((c) => payload[c]),
      );

      const newId = resource.autoIncrement
        ? String(result.insertId)
        : resource.pk.map((c) => payload[c]).join(PK_SEPARATOR);

      res.json({ success: true, id: newId });
    } catch (err: any) {
      res.status(400).json({ error: friendlyDbError(err, resolveResourceSafe(req)) });
    }
  });

  // --------------------------------------------------------
  // Alteração
  // --------------------------------------------------------
  router.put('/crud/:resource/:id', async (req: Request, res: Response) => {
    try {
      const empresaId = tenantId(req);
      const resource = resolveResource(req);

      if (!resource.canUpdate) {
        return res.status(403).json({ error: `Não é permitido alterar registros em ${resource.label}.` });
      }

      const payload = await buildWritePayload(resource, req.body || {}, true);
      aplicarRegras(resource, payload);
      validateRequired(resource, payload, true);

      const cols = Object.keys(payload);
      if (!cols.length) {
        return res.status(400).json({ error: 'Nenhuma alteração foi informada.' });
      }

      const cond = pkCondition(resource, req.params.id);
      const [result] = await pool.query<any>(
        `UPDATE ${resource.table} t
            SET ${cols.map((c) => `t.${c} = ?`).join(', ')}
          WHERE ${resource.scopeSql} AND ${cond.sql}`,
        [...cols.map((c) => payload[c]), empresaId, ...cond.params],
      );

      if (result.affectedRows === 0) {
        return res.status(404).json({ error: `${resource.labelSingular} não encontrado nesta empresa.` });
      }

      res.json({ success: true });
    } catch (err: any) {
      res.status(400).json({ error: friendlyDbError(err, resolveResourceSafe(req)) });
    }
  });

  // --------------------------------------------------------
  // Exclusão
  // --------------------------------------------------------
  router.delete('/crud/:resource/:id', async (req: Request, res: Response) => {
    try {
      const empresaId = tenantId(req);
      const resource = resolveResource(req);

      if (!resource.canDelete) {
        return res.status(403).json({ error: `Não é permitido excluir registros em ${resource.label}.` });
      }

      const cond = pkCondition(resource, req.params.id);
      const [result] = await pool.query<any>(
        `DELETE t FROM ${resource.table} t WHERE ${resource.scopeSql} AND ${cond.sql}`,
        [empresaId, ...cond.params],
      );

      if (result.affectedRows === 0) {
        return res.status(404).json({ error: `${resource.labelSingular} não encontrado nesta empresa.` });
      }

      res.json({ success: true });
    } catch (err: any) {
      res.status(400).json({ error: friendlyDbError(err, resolveResourceSafe(req)) });
    }
  });

  /** Versão tolerante usada apenas na formatação de erros */
  function resolveResourceSafe(req: Request): ResourceDef {
    return (
      getResource(req.params.resource) ||
      ({ labelSingular: 'registro', label: 'recurso' } as ResourceDef)
    );
  }

  return router;
}
