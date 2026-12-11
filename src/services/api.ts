import {
  ResourceDef,
  ListaPaginada,
  FiltroAvancado,
  RegistroCrud,
  OpcaoRef,
  DbConnectionStatus,
  DashboardData,
  EmpresaAdmin,
  UsuarioAdmin,
} from '../types';

/** A sessão vai no cookie (entrada pelo Master): os headers só levam o Content-Type */
function headers(extra: Record<string, string> = {}): Record<string, string> {
  return { ...extra };
}

/** Preferências das listas do usuário (larguras e ordem das colunas) */
export async function fetchConfigListas(): Promise<Record<string, unknown>> {
  const res = await fetch('/api/admin/config-listas', { headers: headers() });
  return parseOrThrow(res);
}

export async function saveConfigListas(config: Record<string, unknown>): Promise<void> {
  await fetch('/api/admin/config-listas', {
    method: 'PUT',
    headers: headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(config),
  });
}

async function parseOrThrow(res: Response): Promise<any> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Falha na requisição (HTTP ${res.status}).`);
  }
  return data;
}

// ------------------------------------------------------------
// Sessão (aberta pelo Master em /api/entrar ou pela tela de login)
// ------------------------------------------------------------
/** Dados da barra de status do pé da tela */
export interface RodapeInfo {
  base: string;
  grupo: string;
  usuario: string;
}

/** Usuário e empresa da sessão; { erro } quando não há sessão (o painel mostra o login) */
export async function fetchSessao(): Promise<{ usuario: UsuarioAdmin; empresa: EmpresaAdmin; rodape: RodapeInfo } | { erro: string }> {
  try {
    const res = await fetch('/api/user');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { erro: data?.error || 'Sessão encerrada. Abra o B2B pelo Master.' };
    return data;
  } catch {
    return { erro: 'Servidor indisponível. Tente novamente.' };
  }
}

/** Login pela tela própria: sem filial escolhida e com mais de uma liberada, devolve a lista para escolher */
export async function entrar(
  login: string,
  senha: string,
  empresaId?: number,
  manter = false,
  lembrete?: string,
): Promise<{ success: true; lembrete: string } | { escolherFilial: true; filiais: { id: number; nome: string; grupo: string }[] }> {
  const res = await fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login, ...(lembrete ? { lembrete } : { senha }), empresa_id: empresaId, manter }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || 'Não foi possível entrar.');
  return data;
}

export async function sair(): Promise<void> {
  await fetch('/api/logout', { method: 'POST' }).catch(() => {});
}

// ------------------------------------------------------------
// Metadados e painel
// ------------------------------------------------------------
export async function fetchResources(): Promise<ResourceDef[]> {
  const res = await fetch('/api/meta/resources', { headers: headers() });
  return parseOrThrow(res);
}

export async function fetchDbStatus(): Promise<DbConnectionStatus> {
  try {
    const res = await fetch('/api/db/status', { headers: headers() });
    return await res.json();
  } catch (err: any) {
    return { connected: false, latencyMs: 0, error: err.message || 'Falha ao conectar com a API' };
  }
}

export async function fetchDashboard(): Promise<DashboardData> {
  const res = await fetch('/api/admin/dashboard', { headers: headers() });
  return parseOrThrow(res);
}

// ------------------------------------------------------------
// CRUD genérico
// ------------------------------------------------------------
export async function listRecords(
  resource: string,
  params: {
    page?: number;
    limit?: number;
    search?: string;
    sort?: string;
    dir?: 'asc' | 'desc';
    filterField?: string;
    filterValue?: string;
    filters?: FiltroAvancado[];
  } = {},
): Promise<ListaPaginada> {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.search) qs.set('search', params.search);
  if (params.sort) qs.set('sort', params.sort);
  if (params.dir) qs.set('dir', params.dir);
  if (params.filterField && params.filterValue) {
    qs.set('filter_field', params.filterField);
    qs.set('filter_value', params.filterValue);
  }
  if (params.filters && params.filters.length) {
    qs.set('filters', JSON.stringify(params.filters));
  }

  const res = await fetch(`/api/crud/${resource}?${qs.toString()}`, { headers: headers() });
  return parseOrThrow(res);
}

export async function getRecord(resource: string, id: string): Promise<RegistroCrud> {
  const res = await fetch(`/api/crud/${resource}/${encodeURIComponent(id)}`, { headers: headers() });
  return parseOrThrow(res);
}

export async function createRecord(
  resource: string,
  payload: RegistroCrud,
): Promise<{ success: boolean; id: string }> {
  const res = await fetch(`/api/crud/${resource}`, {
    method: 'POST',
    headers: headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return parseOrThrow(res);
}

export async function updateRecord(
  resource: string,
  id: string,
  payload: RegistroCrud,
): Promise<{ success: boolean }> {
  const res = await fetch(`/api/crud/${resource}/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return parseOrThrow(res);
}

export async function deleteRecord(
  resource: string,
  id: string,
  /** Vínculo da aba filha (ex.: { pessoa_id: '12' }), vai na query */
  extra?: Record<string, string>,
): Promise<{ success: boolean }> {
  const qs = extra ? `?${new URLSearchParams(extra)}` : '';
  const res = await fetch(`/api/crud/${resource}/${encodeURIComponent(id)}${qs}`, {
    method: 'DELETE',
    headers: headers(),
  });
  return parseOrThrow(res);
}

/**
 * Envia uma foto de produto (já preparada em JPEG) para o Vercel Blob.
 * Devolve a URL com ?v=, que o formulário grava em fotoN_url ao salvar.
 */
export async function uploadFotoProduto(
  produtoId: string,
  slot: number,
  jpeg: Blob,
): Promise<{ url: string; pathname: string; bytes: number }> {
  const res = await fetch(`/api/admin/produtos/${encodeURIComponent(produtoId)}/fotos/${slot}`, {
    method: 'POST',
    headers: headers({ 'Content-Type': 'image/jpeg' }),
    body: jpeg,
  });
  return parseOrThrow(res);
}

export interface FotoWeb {
  id: string;
  miniatura: string;
  imagem: string;
  largura: number;
  altura: number;
  titulo: string;
  /** Site de onde a imagem vem, ex.: sakata.com.br */
  origem: string;
  /** Página onde a imagem aparece */
  pagina: string;
}

/** Busca fotos no Google Imagens (via Serper) pelo servidor, que guarda a chave */
export async function buscarFotosWeb(
  consulta: string,
  pagina = 1,
): Promise<{ consulta: string; pagina: number; temMais: boolean; fotos: FotoWeb[] }> {
  const qs = new URLSearchParams({ q: consulta, pagina: String(pagina) });
  const res = await fetch(`/api/admin/fotos/busca?${qs.toString()}`, { headers: headers() });
  return parseOrThrow(res);
}

async function baixarPeloServidor(url: string): Promise<File> {
  const res = await fetch(`/api/admin/fotos/imagem?url=${encodeURIComponent(url)}`, { headers: headers() });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error || `Falha ao baixar a imagem (HTTP ${res.status}).`);
  }
  const blob = await res.blob();
  return new File([blob], 'google-imagens', { type: blob.type || 'image/jpeg' });
}

/**
 * Baixa a foto escolhida pelo servidor (os sites de origem não liberam o navegador).
 * Se o site bloquear o download, usa a miniatura do Google, em resolução menor.
 */
export async function baixarFotoWeb(foto: FotoWeb): Promise<{ arquivo: File; baixaResolucao: boolean }> {
  try {
    return { arquivo: await baixarPeloServidor(foto.imagem), baixaResolucao: false };
  } catch (erroOriginal) {
    if (!foto.miniatura || foto.miniatura === foto.imagem) throw erroOriginal;
    return { arquivo: await baixarPeloServidor(foto.miniatura), baixaResolucao: true };
  }
}

// ------------------------------------------------------------
// Combos de chave estrangeira, com cache em memória
// ------------------------------------------------------------
const optionsCache = new Map<string, OpcaoRef[]>();

export async function fetchOptions(resource: string, labelField: string): Promise<OpcaoRef[]> {
  const key = `${resource}:${labelField}`;
  const cached = optionsCache.get(key);
  if (cached) return cached;

  const res = await fetch(
    `/api/options/${resource}?label_field=${encodeURIComponent(labelField)}`,
    { headers: headers() },
  );
  const data = await parseOrThrow(res);
  optionsCache.set(key, data);
  return data;
}

/** Invalida o cache de combos após gravações que alteram listas de referência */
export function invalidateOptions(resource?: string) {
  if (!resource) {
    optionsCache.clear();
    return;
  }
  for (const key of Array.from(optionsCache.keys())) {
    if (key.startsWith(`${resource}:`)) optionsCache.delete(key);
  }
}
