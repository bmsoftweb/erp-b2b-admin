/**
 * Registro central das telas do admin, agora sobre as tabelas do ERP (bmerp_000000).
 *
 * Este arquivo é a ÚNICA fonte de verdade do módulo administrativo:
 *  - o backend usa para montar SQL com whitelist de colunas (evita SQL injection);
 *  - o frontend consome via GET /api/meta/resources para desenhar as telas de CRUD.
 *
 * Isolamento: scopeSql e fromSql usam os marcadores {empresa} (sys_empresas.id da sessão) e {grupo}
 * (sys_grupos.id da filial), trocados no servidor pelos números da sessão. A tabela sempre tem o alias "t".
 * Clientes e produtos são cadastros do ERP: aqui só se mexe no que é do B2B (tabela de preço, crédito,
 * publicação…); incluir e excluir é no ERP.
 */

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
  /** Nome da coluna (da tabela ou do fromSql) */
  name: string;
  label: string;
  type: FieldType;
  hint?: string;
  placeholder?: string;
  required?: boolean;
  /** Campo apenas leitura: nunca vai em INSERT/UPDATE */
  readOnly?: boolean;
  listed?: boolean;
  searchable?: boolean;
  filterable?: boolean;
  options?: { value: string; label: string }[];
  /** Chave estrangeira: carrega o combo e é conferida no servidor (precisa estar no escopo da sessão) */
  ref?: { resource: string; labelField: string };
  scale?: number;
  maxLength?: number;
  disabledWhen?: { field: string; equals: string };
  /** Slot (1 a 4) da foto do produto: habilita o upload para o Vercel Blob */
  uploadSlot?: number;
  allowNegative?: boolean;
  width?: 'xs' | 'sm' | 'md' | 'lg';
  /** Gravado fora da tabela principal: b2b_produtos (dados do portal) ou foto (cad_produtos_imagens, ordem = slot) */
  side?: 'b2b_produtos' | 'foto' | 'vinculo';
}

export interface DetailDef {
  resource: string;
  foreignKey: string;
  label: string;
  totalField?: string;
  /** Ícone (nome do lucide, como em `icon`) do botão na coluna Ações que abre esta tela numa aba do pai */
  icon?: string;
}

export interface ResourceDef {
  name: string;
  /** Tabela gravada (UPDATE/INSERT/DELETE) */
  table: string;
  /** Consulta das listagens quando a tela junta dados de outras tabelas; sem ela, a própria tabela */
  fromSql?: string;
  label: string;
  labelSingular: string;
  description: string;
  icon: string;
  group: 'cadastros' | 'comercial' | 'movimento' | 'acesso';
  pk: string[];
  autoIncrement: boolean;
  labelField: string;
  defaultSort: { field: string; dir: 'asc' | 'desc' };
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  scopeSql: string;
  /** Coluna preenchida no INSERT com o valor da sessão */
  tenantColumn?: string;
  tenantValue?: 'empresa' | 'grupo';
  details?: DetailDef[];
  /** Telas filhas abertas por um ícone na coluna Ações, numa aba do pai, filtradas e vinculadas pela foreignKey */
  acoes?: DetailDef[];
  fields: FieldDef[];
}

const STATUS_PEDIDO = [
  { value: 'aberto', label: 'Aberto' },
  { value: 'fechado', label: 'Fechado' },
  { value: 'bloqueado', label: 'Bloqueado' },
  { value: 'faturado', label: 'Faturado' },
  { value: 'enviado', label: 'Enviado' },
  { value: 'entregue', label: 'Entregue' },
  { value: 'cancelado_cliente', label: 'Cancelado pelo Cliente' },
  { value: 'cancelado_loja', label: 'Cancelado pela Loja' },
];

/** Saldo (quantidade - reservado) nas localizações da filial (fora virtuais e de terceiros), somando lotes e variantes */
export const SQL_ESTOQUE = `(SELECT COALESCE(SUM(s.quantidade - s.reservado), 0)
    FROM est_estoque_saldo s
    JOIN cad_produtos_lotes l ON l.id = s.lote_id
    JOIN cad_produtos_localizacoes lc ON lc.id = s.localizacao_id
   WHERE l.produto_id = p.id AND lc.empresa_id = {empresa} AND lc.tipo NOT IN ('virtual', 'terceiros'))`;

/** Títulos (ti) que são dívida do cliente: fora previsões e recebíveis da operadora de cartão (mesma regra da cobrança do erp-financ) */
export const SQL_TITULO_CLIENTE = `ti.provisorio = 0 AND ti.origem <> 'cartao_adquirente'`;

/** Limite utilizado: saldo das parcelas em aberto + pedidos do portal ainda não faturados */
export const SQL_LIMITE_UTILIZADO = `(COALESCE((SELECT SUM(r.saldo) FROM fin_receber_parcelas r JOIN fin_receber_titulos ti ON ti.id = r.titulo_id
      WHERE ti.pessoa_id = p.id AND ${SQL_TITULO_CLIENTE} AND r.status IN ('aberta', 'parcial')), 0)
   + COALESCE((SELECT SUM(bp.valor_total) FROM b2b_pedidos bp WHERE bp.pessoa_id = p.id AND bp.status IN ('aberto', 'fechado', 'bloqueado')), 0))`;

export const RESOURCES: ResourceDef[] = [
  // ============================================================
  // CADASTROS
  // ============================================================
  {
    name: 'empresas',
    table: 'sys_empresas',
    label: 'Minha Empresa',
    labelSingular: 'Empresa',
    description: 'Filial que vende pelo portal (cadastro no Master)',
    icon: 'Building2',
    group: 'cadastros',
    pk: ['id'],
    autoIncrement: true,
    labelField: 'nome_fantasia',
    defaultSort: { field: 'razao_social', dir: 'asc' },
    canCreate: false,
    canUpdate: false,
    canDelete: false,
    scopeSql: 't.id = {empresa}',
    fields: [
      { name: 'id', label: 'ID', type: 'number', readOnly: true, listed: true, width: 'xs' },
      { name: 'razao_social', label: 'Razão Social', type: 'text', readOnly: true, listed: true, searchable: true },
      { name: 'nome_fantasia', label: 'Nome Fantasia', type: 'text', readOnly: true, listed: true, searchable: true },
      { name: 'cnpj', label: 'CNPJ', type: 'cnpj', readOnly: true, listed: true, searchable: true },
      { name: 'inscricao_estadual', label: 'Inscrição Estadual', type: 'text', readOnly: true },
      { name: 'tipo_atuacao', label: 'Segmento', type: 'text', readOnly: true, listed: true },
      { name: 'email', label: 'E-mail', type: 'text', readOnly: true },
      { name: 'telefone', label: 'Telefone', type: 'text', readOnly: true },
      { name: 'cidade', label: 'Cidade', type: 'text', readOnly: true, listed: true },
      { name: 'uf', label: 'UF', type: 'text', readOnly: true, listed: true, width: 'xs' },
      { name: 'ativo', label: 'Ativo', type: 'boolean', readOnly: true, listed: true, width: 'xs' },
    ],
  },
  {
    name: 'clientes',
    table: 'cad_pessoas',
    fromSql: `(SELECT p.*,
                 CASE WHEN SUBSTRING(p.cpf_cnpj, 9, 4) = '0001' THEN 'matriz' ELSE 'filial' END AS tipo_unidade,
                 LEFT(p.cpf_cnpj, 8) AS raiz_cnpj,
                 ${SQL_LIMITE_UTILIZADO} AS limite_utilizado
               FROM cad_pessoas p
              WHERE p.grupo_id = {grupo} AND p.is_cliente = 1 AND p.date_delete IS NULL)`,
    label: 'Clientes',
    labelSingular: 'Cliente',
    description: 'Clientes do ERP: liberação no portal e política de crédito (o preço vem das listas de preço do erp-estoque)',
    icon: 'Store',
    group: 'cadastros',
    pk: ['id'],
    autoIncrement: true,
    labelField: 'nome',
    defaultSort: { field: 'nome', dir: 'asc' },
    canCreate: false,
    canUpdate: true,
    canDelete: false,
    scopeSql: 't.grupo_id = {grupo} AND t.is_cliente = 1 AND t.date_delete IS NULL',
    acoes: [{ resource: 'compradores_cliente', foreignKey: 'pessoa_id', label: 'Compradores', icon: 'Users' }],
    fields: [
      { name: 'id', label: 'ID', type: 'number', readOnly: true, listed: true, width: 'xs' },
      { name: 'cpf_cnpj', label: 'CNPJ/CPF', type: 'cnpj', readOnly: true, listed: true, searchable: true, filterable: true },
      { name: 'nome', label: 'Razão Social', type: 'text', readOnly: true, listed: true, searchable: true, width: 'lg', filterable: true },
      { name: 'nome_fantasia', label: 'Nome Fantasia', type: 'text', readOnly: true, listed: true, searchable: true, filterable: true },
      { name: 'tipo_unidade', label: 'Unidade', type: 'enum', readOnly: true, listed: true, width: 'sm', options: [
        { value: 'matriz', label: 'Matriz' },
        { value: 'filial', label: 'Filial' },
      ] },
      { name: 'raiz_cnpj', label: 'Grupo Econômico (raiz do CNPJ)', type: 'text', readOnly: true, filterable: true, hint: 'Matriz e filiais com a mesma raiz são o mesmo grupo' },
      { name: 'b2b_liberado', label: 'Liberado no B2B', type: 'boolean', listed: true, width: 'xs', filterable: true, hint: 'Desligado, o cliente não entra no portal, mesmo com comprador vinculado' },
      { name: 'ie', label: 'Inscrição Estadual', type: 'text', readOnly: true },
      { name: 'logradouro', label: 'Logradouro', type: 'text', readOnly: true },
      { name: 'numero', label: 'Número', type: 'text', readOnly: true },
      { name: 'bairro', label: 'Bairro', type: 'text', readOnly: true },
      { name: 'cidade_nome', label: 'Cidade', type: 'text', readOnly: true, listed: true, filterable: true },
      { name: 'cidade_uf', label: 'UF', type: 'text', readOnly: true, listed: true, width: 'xs', filterable: true },
      { name: 'cep', label: 'CEP', type: 'text', readOnly: true },
      { name: 'limite_credito', label: 'Limite de Crédito', type: 'decimal', scale: 2, listed: true, hint: 'Limite concedido pelo financeiro' },
      { name: 'limite_utilizado', label: 'Limite Utilizado', type: 'decimal', scale: 2, readOnly: true, listed: true, hint: 'Títulos em aberto + pedidos do portal ainda não faturados' },
      { name: 'bloqueado', label: 'Crédito Bloqueado', type: 'boolean', listed: true, width: 'xs', filterable: true },
      { name: 'motivo_bloqueio', label: 'Motivo do Bloqueio', type: 'text', maxLength: 200 },
      { name: 'ativo', label: 'Ativo', type: 'boolean', readOnly: true, listed: true, width: 'xs', filterable: true },
      { name: 'date_insert', label: 'Criado em', type: 'datetime', readOnly: true },
      { name: 'date_update', label: 'Atualizado em', type: 'datetime', readOnly: true },
    ],
  },

  // ============================================================
  // COMERCIAL
  // ============================================================
  {
    // Só consulta: o cadastro e os dados do B2B, descontos por volume inclusive (aba "B2B" do produto), ficam no
    // erp-estoque. Fica aqui para a busca de produto (itens de pedido, carrinho) e para o estoque crítico do painel.
    name: 'produtos',
    table: 'cad_produtos',
    fromSql: `(SELECT p.id, p.grupo_id, p.servico, p.sku, p.codigo_barras, p.nome, p.preco_venda, p.ativo,
                 COALESCE(c.nome, '') AS categoria, COALESCE(um.sigla, 'UN') AS unidade,
                 COALESCE(b.publicado, 1) AS publicado, COALESCE(b.estoque_minimo, 0) AS estoque_minimo,
                 ${SQL_ESTOQUE} AS estoque_disponivel
               FROM cad_produtos p
               LEFT JOIN b2b_produtos b ON b.produto_id = p.id
               LEFT JOIN cad_produtos_categorias c ON c.id = p.categoria_id
               LEFT JOIN cad_produtos_unidades_medida um ON um.id = p.unidade_id
              WHERE p.grupo_id = {grupo} AND p.servico = 0)`,
    label: 'Produtos',
    labelSingular: 'Produto',
    description: 'Produtos do ERP (consulta; o cadastro é no erp-estoque)',
    icon: 'Package',
    group: 'comercial',
    pk: ['id'],
    autoIncrement: true,
    labelField: 'nome',
    defaultSort: { field: 'sku', dir: 'asc' },
    canCreate: false,
    canUpdate: false,
    canDelete: false,
    scopeSql: 't.grupo_id = {grupo} AND t.servico = 0',
    fields: [
      { name: 'id', label: 'ID', type: 'number', readOnly: true, listed: true, width: 'xs' },
      { name: 'sku', label: 'SKU', type: 'text', readOnly: true, listed: true, searchable: true, filterable: true },
      { name: 'codigo_barras', label: 'EAN', type: 'text', readOnly: true, searchable: true, filterable: true },
      { name: 'nome', label: 'Descrição', type: 'text', readOnly: true, listed: true, searchable: true, width: 'lg', filterable: true },
      { name: 'categoria', label: 'Categoria', type: 'text', readOnly: true, listed: true, searchable: true, filterable: true },
      { name: 'unidade', label: 'Unidade', type: 'text', readOnly: true, listed: true, width: 'xs', filterable: true },
      { name: 'preco_venda', label: 'Preço de Venda', type: 'decimal', scale: 2, readOnly: true, listed: true, filterable: true },
      { name: 'estoque_disponivel', label: 'Estoque Disponível', type: 'decimal', scale: 2, readOnly: true, listed: true, filterable: true },
      { name: 'ativo', label: 'Ativo no ERP', type: 'boolean', readOnly: true, listed: true, width: 'xs', filterable: true },
      { name: 'publicado', label: 'Publicado no Portal', type: 'boolean', readOnly: true, listed: true, width: 'xs', filterable: true },
    ],
  },

  // ============================================================
  // ACESSO
  // ============================================================
  {
    name: 'usuarios',
    table: 'b2b_usuarios',
    label: 'Compradores',
    labelSingular: 'Comprador',
    description: 'Quem entra no portal de compras (não são usuários do ERP)',
    icon: 'Users',
    group: 'acesso',
    pk: ['id'],
    autoIncrement: true,
    labelField: 'nome',
    defaultSort: { field: 'nome', dir: 'asc' },
    canCreate: true,
    canUpdate: true,
    canDelete: true,
    scopeSql: 't.empresa_id = {empresa}',
    tenantColumn: 'empresa_id',
    tenantValue: 'empresa',
    fields: [
      { name: 'id', label: 'ID', type: 'number', readOnly: true, listed: true, width: 'xs' },
      { name: 'nome', label: 'Nome', type: 'text', required: true, listed: true, searchable: true, maxLength: 150 },
      { name: 'email', label: 'E-mail', type: 'text', required: true, listed: true, searchable: true, maxLength: 150, hint: 'Login do portal. Único nesta empresa' },
      { name: 'senha_hash', label: 'Senha', type: 'password', maxLength: 255, hint: 'Gravada em bcrypt. Em branco: na inclusão o comprador define no primeiro acesso; na alteração mantém a atual' },
      { name: 'cargo', label: 'Cargo', type: 'text', listed: true, searchable: true, maxLength: 80 },
      { name: 'ativo', label: 'Ativo', type: 'boolean', listed: true, width: 'xs', filterable: true },
      { name: 'criado_em', label: 'Criado em', type: 'datetime', readOnly: true },
    ],
  },
  {
    // Aba "Compradores" do cliente (ícone na coluna Ações de Clientes): o comprador e as permissões dele
    // naquele cliente. Sempre filtrada por pessoa_id; a gravação do vínculo é tratada no crud.ts.
    name: 'compradores_cliente',
    table: 'b2b_usuarios',
    fromSql: `(SELECT u.*, uc.pessoa_id, uc.pode_emitir_pedido, uc.pode_aprovar_orcamento
                 FROM b2b_usuarios u
                 JOIN b2b_usuarios_clientes uc ON uc.usuario_id = u.id
                WHERE u.empresa_id = {empresa})`,
    label: 'Compradores',
    labelSingular: 'Comprador',
    description: 'Compradores do cliente e o que cada um pode fazer nele',
    icon: 'Users',
    group: 'acesso',
    pk: ['id'],
    autoIncrement: true,
    labelField: 'nome',
    defaultSort: { field: 'nome', dir: 'asc' },
    canCreate: true,
    canUpdate: true,
    canDelete: true,
    scopeSql: 't.empresa_id = {empresa}',
    tenantColumn: 'empresa_id',
    tenantValue: 'empresa',
    fields: [
      { name: 'id', label: 'ID', type: 'number', readOnly: true, listed: true, width: 'xs' },
      { name: 'nome', label: 'Nome', type: 'text', required: true, listed: true, searchable: true, maxLength: 150 },
      { name: 'email', label: 'E-mail', type: 'text', required: true, listed: true, searchable: true, maxLength: 150, hint: 'Login do portal. Único nesta empresa' },
      { name: 'senha_hash', label: 'Senha', type: 'password', maxLength: 255, hint: 'Gravada em bcrypt. Em branco: na inclusão o comprador define no primeiro acesso; na alteração mantém a atual' },
      { name: 'cargo', label: 'Cargo', type: 'text', listed: true, searchable: true, maxLength: 80 },
      { name: 'pode_emitir_pedido', label: 'Pode Emitir Pedido', type: 'boolean', listed: true, side: 'vinculo' },
      { name: 'pode_aprovar_orcamento', label: 'Pode Aprovar Orçamento', type: 'boolean', listed: true, side: 'vinculo' },
      { name: 'ativo', label: 'Ativo', type: 'boolean', listed: true, width: 'xs', filterable: true },
      { name: 'pessoa_id', label: 'Cliente', type: 'number', readOnly: true },
      { name: 'criado_em', label: 'Criado em', type: 'datetime', readOnly: true },
    ],
  },
  {
    name: 'usuarios_clientes_acesso',
    table: 'b2b_usuarios_clientes',
    label: 'Permissões de Acesso',
    labelSingular: 'Permissão de Acesso',
    description: 'Quais clientes (CNPJs) cada comprador opera',
    icon: 'KeyRound',
    group: 'acesso',
    pk: ['usuario_id', 'pessoa_id'],
    autoIncrement: false,
    labelField: 'usuario_id',
    defaultSort: { field: 'usuario_id', dir: 'asc' },
    canCreate: true,
    canUpdate: true,
    canDelete: true,
    scopeSql: 't.usuario_id IN (SELECT id FROM b2b_usuarios WHERE empresa_id = {empresa})',
    fields: [
      { name: 'usuario_id', label: 'Comprador', type: 'number', required: true, ref: { resource: 'usuarios', labelField: 'nome' }, listed: true },
      { name: 'pessoa_id', label: 'Cliente (CNPJ)', type: 'number', required: true, ref: { resource: 'clientes', labelField: 'nome' }, listed: true, hint: 'O comprador só opera o cliente que estiver "Liberado no B2B" (tela Clientes)' },
      { name: 'pode_emitir_pedido', label: 'Pode Emitir Pedido', type: 'boolean', listed: true },
      { name: 'pode_aprovar_orcamento', label: 'Pode Aprovar Orçamento', type: 'boolean', listed: true },
      { name: 'criado_em', label: 'Criado em', type: 'datetime', readOnly: true, listed: true },
    ],
  },

  // ============================================================
  // MOVIMENTO
  // ============================================================
  {
    name: 'pedidos',
    table: 'b2b_pedidos',
    label: 'Pedidos',
    labelSingular: 'Pedido',
    description: 'Pedidos do portal; os fechados vão para o erp-vendas (Requisições Externas)',
    icon: 'ClipboardList',
    group: 'movimento',
    pk: ['id'],
    autoIncrement: true,
    labelField: 'numero_pedido',
    defaultSort: { field: 'data_emissao', dir: 'desc' },
    canCreate: false,
    canUpdate: true,
    canDelete: false,
    scopeSql: 't.empresa_id = {empresa}',
    details: [
      { resource: 'pedido_itens', foreignKey: 'pedido_id', label: 'Itens do Pedido', totalField: 'valor_total' },
      { resource: 'pedido_historico_status', foreignKey: 'pedido_id', label: 'Histórico de Status' },
    ],
    fields: [
      { name: 'id', label: 'ID', type: 'number', readOnly: true, listed: true, width: 'xs' },
      { name: 'numero_pedido', label: 'Número', type: 'number', readOnly: true, listed: true, searchable: true },
      { name: 'pessoa_id', label: 'Cliente', type: 'number', readOnly: true, ref: { resource: 'clientes', labelField: 'nome' }, listed: true, width: 'lg' },
      { name: 'usuario_id', label: 'Comprador', type: 'number', readOnly: true, ref: { resource: 'usuarios', labelField: 'nome' } },
      { name: 'status', label: 'Status', type: 'enum', required: true, listed: true, width: 'sm', options: STATUS_PEDIDO, filterable: true },
      { name: 'condicao_pagamento', label: 'Condição de Pagamento', type: 'text', required: true, searchable: true, maxLength: 100 },
      { name: 'tipo_frete', label: 'Tipo de Frete', type: 'enum', required: true, options: [
        { value: 'CIF', label: 'CIF — Por conta do remetente' },
        { value: 'FOB_REDESPACHO', label: 'FOB / Redespacho' },
        { value: 'RETIRADA_FABRICA', label: 'Retirada na Fábrica' },
      ] },
      { name: 'transportadora_nome', label: 'Transportadora', type: 'text', searchable: true, maxLength: 150 },
      { name: 'valor_produtos', label: 'Valor dos Produtos', type: 'decimal', scale: 2, readOnly: true },
      { name: 'valor_frete', label: 'Valor do Frete', type: 'decimal', scale: 2, readOnly: true },
      { name: 'valor_descontos', label: 'Valor dos Descontos', type: 'decimal', scale: 2, readOnly: true },
      { name: 'valor_total', label: 'Valor Total', type: 'decimal', scale: 2, readOnly: true, listed: true },
      { name: 'limite_credito_momento', label: 'Limite na Emissão', type: 'decimal', scale: 2, readOnly: true },
      { name: 'excedeu_limite', label: 'Excedeu o Limite', type: 'boolean', readOnly: true, listed: true },
      { name: 'obs_bloqueio', label: 'Motivo da Recusa no ERP', type: 'text', readOnly: true, hint: 'Preenchido quando o erp-vendas denega a requisição' },
      { name: 'chave_nfe', label: 'Chave da NF-e', type: 'text', searchable: true, maxLength: 44, hint: '44 dígitos da chave SEFAZ' },
      { name: 'codigo_rastreio', label: 'Código de Rastreio', type: 'text', searchable: true, maxLength: 60 },
      { name: 'observacoes', label: 'Observações', type: 'textarea' },
      { name: 'data_emissao', label: 'Data de Emissão', type: 'datetime', readOnly: true, listed: true },
      { name: 'data_previsao_entrega', label: 'Previsão de Entrega', type: 'date', listed: true },
      { name: 'criado_em', label: 'Criado em', type: 'datetime', readOnly: true },
      { name: 'atualizado_em', label: 'Atualizado em', type: 'datetime', readOnly: true },
    ],
  },
  {
    name: 'pedido_itens',
    table: 'b2b_pedido_itens',
    label: 'Itens de Pedido',
    labelSingular: 'Item de Pedido',
    description: 'Preço congelado de cada linha do pedido',
    icon: 'ListOrdered',
    group: 'movimento',
    pk: ['id'],
    autoIncrement: true,
    labelField: 'descricao',
    defaultSort: { field: 'pedido_id', dir: 'desc' },
    canCreate: false,
    canUpdate: false,
    canDelete: false,
    scopeSql: 't.pedido_id IN (SELECT id FROM b2b_pedidos WHERE empresa_id = {empresa})',
    fields: [
      { name: 'id', label: 'ID', type: 'number', readOnly: true, listed: true, width: 'xs' },
      { name: 'pedido_id', label: 'Pedido', type: 'number', readOnly: true, ref: { resource: 'pedidos', labelField: 'numero_pedido' }, listed: true },
      { name: 'produto_id', label: 'Produto', type: 'number', readOnly: true, ref: { resource: 'produtos', labelField: 'nome' } },
      { name: 'sku', label: 'SKU', type: 'text', readOnly: true, listed: true, searchable: true },
      { name: 'descricao', label: 'Descrição', type: 'text', readOnly: true, listed: true, searchable: true, width: 'lg' },
      { name: 'unidade', label: 'Unidade', type: 'text', readOnly: true, width: 'xs' },
      { name: 'quantidade', label: 'Quantidade', type: 'decimal', scale: 2, readOnly: true, listed: true },
      { name: 'preco_tabela', label: 'Preço de Tabela', type: 'decimal', scale: 2, readOnly: true },
      { name: 'desconto_aplicado_pct', label: 'Desconto (%)', type: 'decimal', scale: 2, readOnly: true },
      { name: 'preco_praticado', label: 'Preço Praticado', type: 'decimal', scale: 2, readOnly: true, listed: true },
      { name: 'valor_total', label: 'Valor Total', type: 'decimal', scale: 2, readOnly: true, listed: true },
    ],
  },
  {
    name: 'pedido_historico_status',
    table: 'b2b_pedido_historico',
    label: 'Histórico de Status',
    labelSingular: 'Transição de Status',
    description: 'Trilha de auditoria das mudanças de estado dos pedidos',
    icon: 'History',
    group: 'movimento',
    pk: ['id'],
    autoIncrement: true,
    labelField: 'id',
    defaultSort: { field: 'data_hora', dir: 'desc' },
    canCreate: false,
    canUpdate: false,
    canDelete: false,
    scopeSql: 't.pedido_id IN (SELECT id FROM b2b_pedidos WHERE empresa_id = {empresa})',
    fields: [
      { name: 'id', label: 'ID', type: 'number', readOnly: true, listed: true, width: 'xs' },
      { name: 'pedido_id', label: 'Pedido', type: 'number', readOnly: true, ref: { resource: 'pedidos', labelField: 'numero_pedido' }, listed: true },
      { name: 'status_anterior', label: 'Status Anterior', type: 'enum', readOnly: true, listed: true, width: 'sm', options: STATUS_PEDIDO },
      { name: 'status_novo', label: 'Status Novo', type: 'enum', readOnly: true, listed: true, width: 'sm', options: STATUS_PEDIDO },
      { name: 'autor_tipo', label: 'Tipo do Autor', type: 'enum', readOnly: true, listed: true, width: 'sm', options: [
        { value: 'cliente', label: 'Cliente' },
        { value: 'sistema', label: 'Sistema' },
        { value: 'financeiro', label: 'Financeiro' },
        { value: 'logistica', label: 'Logística' },
        { value: 'gestor_loja', label: 'Gestor da Loja' },
      ] },
      { name: 'autor_nome', label: 'Nome do Autor', type: 'text', readOnly: true, listed: true, searchable: true },
      { name: 'motivo_justificativa', label: 'Motivo / Justificativa', type: 'textarea', readOnly: true, searchable: true },
      { name: 'detalhes', label: 'Detalhes (JSON)', type: 'json', readOnly: true },
      { name: 'data_hora', label: 'Data e Hora', type: 'datetime', readOnly: true, listed: true },
    ],
  },
  {
    name: 'titulos_financeiros',
    table: 'fin_receber_parcelas',
    // Uma linha por parcela; vencida e em aberto aparece como atrasada
    fromSql: `(SELECT r.id, r.titulo_id, COALESCE(NULLIF(r.documento, ''), NULLIF(ti.numero_documento, ''), CONCAT('CR-', r.id)) AS descricao,
                 ti.pessoa_id AS cliente_id, r.valor_original AS valor, r.saldo, ti.data_emissao, r.vencimento AS data_vencimento,
                 (SELECT MAX(b.data_pagamento) FROM fin_receber_baixas b
                   WHERE b.parcela_id = r.id AND r.status = 'quitada' AND b.estornada_em IS NULL AND b.estorno_de_id IS NULL) AS data_recebimento,
                 (SELECT SUM(b.valor_pago) FROM fin_receber_baixas b
                   WHERE b.parcela_id = r.id AND b.estornada_em IS NULL AND b.estorno_de_id IS NULL) AS valor_recebido,
                 CASE WHEN r.status = 'quitada' THEN 'RECEBIDO' WHEN r.status = 'cancelada' THEN 'CANCELADO'
                      WHEN r.status = 'renegociada' THEN 'RENEGOCIADO' WHEN r.vencimento < CURDATE() THEN 'ATRASADO' ELSE 'PENDENTE' END AS status
               FROM fin_receber_parcelas r
               JOIN fin_receber_titulos ti ON ti.id = r.titulo_id
               JOIN cad_pessoas p ON p.id = ti.pessoa_id
              WHERE p.grupo_id = {grupo} AND ${SQL_TITULO_CLIENTE})`,
    label: 'Títulos Financeiros',
    labelSingular: 'Título Financeiro',
    description: 'Contas a receber dos clientes (financeiro do ERP)',
    icon: 'Receipt',
    group: 'movimento',
    pk: ['id'],
    autoIncrement: true,
    labelField: 'descricao',
    defaultSort: { field: 'data_vencimento', dir: 'desc' },
    canCreate: false,
    canUpdate: false,
    canDelete: false,
    scopeSql: `t.titulo_id IN (SELECT ti.id FROM fin_receber_titulos ti JOIN cad_pessoas p ON p.id = ti.pessoa_id WHERE p.grupo_id = {grupo} AND ${SQL_TITULO_CLIENTE})`,
    fields: [
      { name: 'id', label: 'ID', type: 'number', readOnly: true, listed: true, width: 'xs' },
      { name: 'descricao', label: 'Descrição', type: 'text', readOnly: true, listed: true, searchable: true },
      { name: 'cliente_id', label: 'Cliente', type: 'number', readOnly: true, ref: { resource: 'clientes', labelField: 'nome' }, listed: true, width: 'lg' },
      { name: 'valor', label: 'Valor', type: 'decimal', scale: 2, readOnly: true, listed: true },
      { name: 'saldo', label: 'Saldo em Aberto', type: 'decimal', scale: 2, readOnly: true, listed: true },
      { name: 'data_emissao', label: 'Data de Emissão', type: 'date', readOnly: true },
      { name: 'data_vencimento', label: 'Data de Vencimento', type: 'date', readOnly: true, listed: true },
      { name: 'data_recebimento', label: 'Data de Recebimento', type: 'date', readOnly: true, listed: true },
      { name: 'valor_recebido', label: 'Valor Recebido', type: 'decimal', scale: 2, readOnly: true },
      { name: 'status', label: 'Status', type: 'enum', readOnly: true, listed: true, width: 'sm', filterable: true, options: [
        { value: 'PENDENTE', label: 'Pendente' },
        { value: 'ATRASADO', label: 'Atrasado' },
        { value: 'RECEBIDO', label: 'Recebido' },
        { value: 'CANCELADO', label: 'Cancelado' },
        { value: 'RENEGOCIADO', label: 'Renegociado' },
      ] },
    ],
  },
  {
    name: 'carrinho_itens',
    table: 'b2b_carrinho_itens',
    label: 'Carrinhos Abertos',
    labelSingular: 'Item de Carrinho',
    description: 'Itens que os compradores deixaram em carrinho',
    icon: 'ShoppingCart',
    group: 'movimento',
    pk: ['id'],
    autoIncrement: true,
    labelField: 'id',
    defaultSort: { field: 'atualizado_em', dir: 'desc' },
    canCreate: false,
    canUpdate: false,
    canDelete: true,
    scopeSql: 't.usuario_id IN (SELECT id FROM b2b_usuarios WHERE empresa_id = {empresa})',
    fields: [
      { name: 'id', label: 'ID', type: 'number', readOnly: true, listed: true, width: 'xs' },
      { name: 'usuario_id', label: 'Comprador', type: 'number', readOnly: true, ref: { resource: 'usuarios', labelField: 'nome' }, listed: true },
      { name: 'pessoa_id', label: 'Cliente', type: 'number', readOnly: true, ref: { resource: 'clientes', labelField: 'nome' }, listed: true },
      { name: 'produto_id', label: 'Produto', type: 'number', readOnly: true, ref: { resource: 'produtos', labelField: 'nome' }, listed: true, width: 'lg' },
      { name: 'quantidade', label: 'Quantidade', type: 'decimal', scale: 2, readOnly: true, listed: true },
      { name: 'preco_unitario_tabela', label: 'Preço de Tabela', type: 'decimal', scale: 4, readOnly: true },
      { name: 'desconto_volume_pct', label: 'Desconto por Volume (%)', type: 'decimal', scale: 2, readOnly: true },
      { name: 'preco_unitario_liquido', label: 'Preço Líquido', type: 'decimal', scale: 4, readOnly: true, listed: true },
      { name: 'subtotal', label: 'Subtotal', type: 'decimal', scale: 2, readOnly: true, listed: true },
      { name: 'criado_em', label: 'Criado em', type: 'datetime', readOnly: true },
      { name: 'atualizado_em', label: 'Atualizado em', type: 'datetime', readOnly: true, listed: true },
    ],
  },
];

export const RESOURCE_MAP: Record<string, ResourceDef> = Object.fromEntries(RESOURCES.map((r) => [r.name, r]));

export function getResource(name: string): ResourceDef | null {
  return Object.prototype.hasOwnProperty.call(RESOURCE_MAP, name) ? RESOURCE_MAP[name] : null;
}

/** Colunas graváveis: exclui readOnly, PK auto-increment e a coluna do tenant */
export function writableFields(resource: ResourceDef): FieldDef[] {
  return resource.fields.filter((f) => {
    if (f.readOnly) return false;
    if (f.name === resource.tenantColumn) return false;
    if (resource.autoIncrement && resource.pk.includes(f.name)) return false;
    return true;
  });
}

/** Todas as colunas conhecidas — whitelist de ordenação e filtro */
export function columnNames(resource: ResourceDef): string[] {
  return resource.fields.map((f) => f.name);
}

/** Troca {empresa}/{grupo} pelos números da sessão (inteiros vindos do cookie assinado, nunca do navegador) */
export function comTenant(sql: string, ctx: { empresaId: number; grupoId: number }): string {
  const e = Math.trunc(Number(ctx.empresaId));
  const g = Math.trunc(Number(ctx.grupoId));
  if (!Number.isFinite(e) || !Number.isFinite(g)) throw new Error('Sessão sem empresa/grupo.');
  return sql.replace(/\{empresa\}/g, String(e)).replace(/\{grupo\}/g, String(g));
}

/** FROM das consultas: a tabela ou o fromSql, sempre com alias t */
export function fonte(resource: ResourceDef, ctx: { empresaId: number; grupoId: number }): string {
  return resource.fromSql ? `${comTenant(resource.fromSql, ctx)} t` : `${resource.table} t`;
}
