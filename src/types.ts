export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'decimal'
  | 'date'
  | 'datetime'
  | 'enum'
  | 'boolean'
  | 'password'
  | 'json'
  | 'cnpj'
  | 'image';

export interface FieldDef {
  name: string;
  label: string;
  type: FieldType;
  hint?: string;
  placeholder?: string;
  required?: boolean;
  readOnly?: boolean;
  listed?: boolean;
  searchable?: boolean;
  /** Aparece no painel de busca avançada */
  filterable?: boolean;
  options?: { value: string; label: string }[];
  ref?: { resource: string; labelField: string };
  scale?: number;
  maxLength?: number;
  /** Coluna usada na exibição quando esta estiver vazia (COALESCE do app cliente) */
  fallbackField?: string;
  /** Desabilita (e zera) o campo quando outro campo tiver o valor indicado */
  disabledWhen?: { field: string; equals: string };
  /** Slot (1 a 4) da foto do produto: habilita o upload para o Vercel Blob */
  uploadSlot?: number;
  /** Campo numérico que aceita valor negativo */
  allowNegative?: boolean;
  width?: 'xs' | 'sm' | 'md' | 'lg';
}

export type ResourceGroup = 'cadastros' | 'comercial' | 'movimento' | 'acesso';

/** Grade filha exibida ao selecionar uma linha da listagem (mestre-detalhe) */
export interface DetailDef {
  resource: string;
  foreignKey: string;
  label: string;
  totalField?: string;
  icon?: string;
}

export interface ResourceDef {
  name: string;
  table: string;
  label: string;
  labelSingular: string;
  description: string;
  icon: string;
  group: ResourceGroup;
  pk: string[];
  autoIncrement: boolean;
  labelField: string;
  defaultSort: { field: string; dir: 'asc' | 'desc' };
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  scopeSql: string;
  tenantColumn?: string;
  details?: DetailDef[];
  acoes?: DetailDef[];
  fields: FieldDef[];
}

export interface EmpresaAdmin {
  id: string;
  uuid: string;
  razao_social: string;
  nome_fantasia: string;
  cnpj: string;
  cnpj_formatado: string;
  inscricao_estadual: string;
  segmento: string;
  email_contato: string;
  telefone: string;
  cidade: string;
  uf: string;
}

export interface UsuarioAdmin {
  id: string;
  empresa_id: string;
  nome: string;
  email: string;
  cargo: string;
  tipo?: 'admin' | 'client';
  /** Opções do menu liberadas pelo perfil do BM-Master (chaves '/<tela>'); null = todas */
  opcoes?: string[] | null;
}

export type RegistroCrud = Record<string, any>;

/** Operadores aceitos pela busca avançada */
export type FiltroOp = 'contains' | 'eq' | 'ne' | 'gte' | 'lte';

export interface FiltroAvancado {
  field: string;
  op: FiltroOp;
  value: string;
}

export interface ListaPaginada {
  data: RegistroCrud[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface OpcaoRef {
  value: string;
  label: string;
}

export interface DbConnectionStatus {
  connected: boolean;
  latencyMs: number;
  version?: string;
  database?: string;
  host?: string;
  port?: number;
  user?: string;
  error?: string;
  tableCounts?: Record<string, number>;
}

export interface DashboardData {
  counts: Record<string, number>;
  pedidosPorStatus: { status: string; quantidade: number; valor: number }[];
  financeiro: {
    total_aberto: number;
    total_vencido: number;
    total_liquidado: number;
    qtd_vencidos: number;
  };
  credito: {
    limite_total: number;
    limite_utilizado: number;
    clientes_restritos: number;
  };
  estoqueCritico: {
    id: string;
    sku: string;
    descricao: string;
    estoque_disponivel: number;
    estoque_minimo: number;
  }[];
  ultimosPedidos: {
    id: string;
    numero_pedido: string;
    status: string;
    valor_total: number;
    data_emissao: string;
    cliente_nome: string;
  }[];
}
