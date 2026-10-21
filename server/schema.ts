/**
 * Registro central de metadados das tabelas do banco b2bweb.
 *
 * Este arquivo é a ÚNICA fonte de verdade do módulo administrativo:
 *  - o backend usa para montar SQL com whitelist de colunas (evita SQL injection);
 *  - o frontend consome via GET /api/meta/resources para desenhar as telas de CRUD.
 *
 * Regra de multi-tenant: o administrador autenticado pertence a uma "empresa"
 * (tabela empresas). Todo recurso declara como é feito o isolamento pelo empresa_id.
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
  /** Nome da coluna no MySQL */
  name: string;
  /** Rótulo exibido na interface */
  label: string;
  type: FieldType;
  /** Texto auxiliar exibido abaixo do campo no formulário */
  hint?: string;
  placeholder?: string;
  required?: boolean;
  /** Campo apenas leitura (gerado pelo banco): nunca vai em INSERT/UPDATE */
  readOnly?: boolean;
  /** Exibido na grade de listagem */
  listed?: boolean;
  /** Participa da busca textual (LIKE) da barra de busca rápida */
  searchable?: boolean;
  /**
   * Aparece no painel de busca avançada. O controle é derivado do tipo:
   * texto -> "contém", enum/boolean/ref -> seleção, número/data -> faixa de/até.
   */
  filterable?: boolean;
  /** Opções para type === 'enum' */
  options?: { value: string; label: string }[];
  /** Chave estrangeira: carrega o combo a partir de outro recurso */
  ref?: { resource: string; labelField: string };
  /** Casas decimais para type === 'decimal' */
  scale?: number;
  maxLength?: number;
  /**
   * Coluna usada quando esta estiver vazia, na exibição (nunca na gravação).
   * Reproduz o COALESCE(NULLIF(foto1_url,''), foto1) aplicado pelo app cliente.
   */
  fallbackField?: string;
  /**
   * Desabilita o campo no formulário (e zera o valor) quando outro campo tem o
   * valor indicado. Ex.: grupo econômico desabilitado para usuário do tipo 'admin'.
   */
  disabledWhen?: { field: string; equals: string };
  /** Slot (1 a 4) da foto do produto: habilita o upload para o Vercel Blob */
  uploadSlot?: number;
  /** Campo numérico que aceita valor negativo (o sinal alterna ao digitar "-") */
  allowNegative?: boolean;
  /** Largura sugerida da coluna na grade */
  width?: 'xs' | 'sm' | 'md' | 'lg';
}

/**
 * Grade filha exibida no rodapé da listagem quando uma linha é selecionada
 * (mestre-detalhe). Ex.: os itens de um pedido.
 */
export interface DetailDef {
  /** Recurso filho, ex.: 'pedido_itens' */
  resource: string;
  /** Coluna do filho que aponta para a PK do pai, ex.: 'pedido_id' */
  foreignKey: string;
  label: string;
  /** Campo decimal do filho totalizado no rodapé do painel */
  totalField?: string;
}

export interface ResourceDef {
  /** Identificador usado nas rotas: /api/crud/:resource */
  name: string;
  table: string;
  label: string;
  labelSingular: string;
  description: string;
  /** Ícone lucide-react renderizado na sidebar */
  icon: string;
  /** Agrupamento na sidebar */
  group: 'cadastros' | 'comercial' | 'movimento' | 'acesso';
  /** Chave primária (array = chave composta) */
  pk: string[];
  /** Se a PK é AUTO_INCREMENT (não é enviada no INSERT) */
  autoIncrement: boolean;
  /** Campo usado como rótulo em combos de chave estrangeira */
  labelField: string;
  /** Ordenação padrão da listagem */
  defaultSort: { field: string; dir: 'asc' | 'desc' };
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  /**
   * Fragmento SQL de isolamento do tenant, com um placeholder "?" para o empresa_id.
   * A tabela sempre recebe o alias "t" nas consultas.
   */
  scopeSql: string;
  /** Coluna empresa_id preenchida automaticamente no INSERT */
  tenantColumn?: string;
  /** Grades filhas abertas ao selecionar uma linha da listagem */
  details?: DetailDef[];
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

export const RESOURCES: ResourceDef[] = [
  // ============================================================
  // CADASTROS
  // ============================================================
  {
    name: 'empresas',
    table: 'empresas',
    label: 'Minha Empresa',
    labelSingular: 'Empresa',
    description: 'Dados cadastrais da indústria / fornecedor (tenant)',
    icon: 'Building2',
    group: 'cadastros',
    pk: ['id'],
    autoIncrement: true,
    labelField: 'nome_fantasia',
    defaultSort: { field: 'razao_social', dir: 'asc' },
    canCreate: false,
    canUpdate: true,
    canDelete: false,
    scopeSql: 't.id = ?',
    fields: [
      { name: 'id', label: 'ID', type: 'number', readOnly: true, listed: true, width: 'xs' },
      { name: 'razao_social', label: 'Razão Social', type: 'text', required: true, listed: true, searchable: true, maxLength: 255 },
      { name: 'nome_fantasia', label: 'Nome Fantasia', type: 'text', required: true, listed: true, searchable: true, maxLength: 255 },
      { name: 'cnpj', label: 'CNPJ', type: 'cnpj', required: true, listed: true, searchable: true, maxLength: 14, hint: 'Somente os 14 dígitos, sem pontuação' },
      { name: 'inscricao_estadual', label: 'Inscrição Estadual', type: 'text', maxLength: 30 },
      { name: 'segmento', label: 'Segmento', type: 'text', required: true, listed: true, searchable: true, maxLength: 100 },
      { name: 'email_contato', label: 'E-mail de Contato', type: 'text', required: true, searchable: true, maxLength: 150 },
      { name: 'telefone', label: 'Telefone', type: 'text', maxLength: 20 },
      { name: 'cidade', label: 'Cidade', type: 'text', required: true, listed: true, maxLength: 100 },
      { name: 'uf', label: 'UF', type: 'text', required: true, listed: true, maxLength: 2, width: 'xs' },
      { name: 'ativo', label: 'Ativo', type: 'boolean', listed: true, width: 'xs', filterable: true },
      { name: 'uuid', label: 'UUID', type: 'text', readOnly: true, hint: 'Gerado automaticamente na criação' },
      { name: 'created_at', label: 'Criado em', type: 'datetime', readOnly: true },
      { name: 'updated_at', label: 'Atualizado em', type: 'datetime', readOnly: true },
    ],
  },
  {
    name: 'grupos_economicos',
    table: 'grupos_economicos',
    label: 'Grupos Econômicos',
    labelSingular: 'Grupo Econômico',
    description: 'Agrupadores de matriz e filiais dos clientes',
    icon: 'Network',
    group: 'cadastros',
    pk: ['id'],
    autoIncrement: true,
    labelField: 'nome_grupo',
    defaultSort: { field: 'nome_grupo', dir: 'asc' },
    canCreate: true,
    canUpdate: true,
    canDelete: true,
    scopeSql: 't.empresa_id = ?',
    tenantColumn: 'empresa_id',
    fields: [
      { name: 'id', label: 'ID', type: 'number', readOnly: true, listed: true, width: 'xs' },
      { name: 'codigo_grupo', label: 'Código do Grupo', type: 'text', required: true, listed: true, searchable: true, maxLength: 50, hint: 'Único dentro da empresa' },
      { name: 'nome_grupo', label: 'Nome do Grupo', type: 'text', required: true, listed: true, searchable: true, maxLength: 255 },
      { name: 'created_at', label: 'Criado em', type: 'datetime', readOnly: true, listed: true },
      { name: 'update_at', label: 'Atualizado em', type: 'datetime', readOnly: true },
    ],
  },
  {
    name: 'clientes',
    table: 'clientes',
    label: 'Clientes',
    labelSingular: 'Cliente',
    description: 'CNPJs compradores, endereço e política de crédito',
    icon: 'Store',
    group: 'cadastros',
    pk: ['id'],
    autoIncrement: true,
    labelField: 'nome_fantasia',
    defaultSort: { field: 'nome_fantasia', dir: 'asc' },
    canCreate: true,
    canUpdate: true,
    canDelete: true,
    scopeSql: 't.empresa_id = ?',
    tenantColumn: 'empresa_id',
    fields: [
      { name: 'id', label: 'ID', type: 'number', readOnly: true, listed: true, width: 'xs' },
      { name: 'cnpj', label: 'CNPJ', type: 'cnpj', required: true, listed: true, searchable: true, maxLength: 14, hint: 'Somente os 14 dígitos, sem pontuação' },
      { name: 'razao_social', label: 'Razão Social', type: 'text', required: true, listed: true, searchable: true, maxLength: 255 },
      { name: 'nome_fantasia', label: 'Nome Fantasia', type: 'text', required: true, listed: true, searchable: true, maxLength: 255 },
      { name: 'tipo_unidade', label: 'Tipo de Unidade', type: 'enum', required: true, listed: true, width: 'sm', options: [
        { value: 'matriz', label: 'Matriz' },
        { value: 'filial', label: 'Filial' },
      ] },
      { name: 'grupo_economico_id', label: 'Grupo Econômico', type: 'number', ref: { resource: 'grupos_economicos', labelField: 'nome_grupo' }, listed: true, hint: 'Opcional: vincula matriz e filiais' },
      { name: 'tabela_preco_id', label: 'Tabela de Preço', type: 'number', required: true, ref: { resource: 'tabelas_preco', labelField: 'nome' }, listed: true },
      { name: 'inscricao_estadual', label: 'Inscrição Estadual', type: 'text', maxLength: 30 },
      { name: 'endereco_logradouro', label: 'Logradouro', type: 'text', required: true, maxLength: 255 },
      { name: 'endereco_numero', label: 'Número', type: 'text', required: true, maxLength: 20 },
      { name: 'endereco_bairro', label: 'Bairro', type: 'text', required: true, maxLength: 100 },
      { name: 'endereco_cidade', label: 'Cidade', type: 'text', required: true, listed: true, maxLength: 100 },
      { name: 'endereco_uf', label: 'UF', type: 'text', required: true, listed: true, maxLength: 2, width: 'xs' },
      { name: 'endereco_cep', label: 'CEP', type: 'text', required: true, maxLength: 8, hint: 'Somente os 8 dígitos' },
      { name: 'limite_credito_total', label: 'Limite de Crédito Total', type: 'decimal', scale: 2, listed: true, hint: 'Limite concedido pelo financeiro' },
      { name: 'limite_credito_utilizado', label: 'Limite Utilizado', type: 'decimal', scale: 2, listed: true, hint: 'Saldo comprometido em pedidos abertos e títulos pendentes' },
      { name: 'status_credito', label: 'Status de Crédito', type: 'enum', listed: true, width: 'sm', options: [
        { value: 'aprovado', label: 'Aprovado' },
        { value: 'em_analise', label: 'Em Análise' },
        { value: 'suspenso', label: 'Suspenso' },
        { value: 'bloqueado', label: 'Bloqueado' },
      ] },
      { name: 'ativo', label: 'Ativo', type: 'boolean', listed: true, width: 'xs', filterable: true },
      { name: 'created_at', label: 'Criado em', type: 'datetime', readOnly: true },
      { name: 'updated_at', label: 'Atualizado em', type: 'datetime', readOnly: true },
    ],
  },

  // ============================================================
  // COMERCIAL
  // ============================================================
  {
    name: 'tabelas_preco',
    table: 'tabelas_preco',
    label: 'Tabelas de Preço',
    labelSingular: 'Tabela de Preço',
    description: 'Políticas comerciais vinculadas aos clientes',
    icon: 'Tags',
    group: 'comercial',
    pk: ['id'],
    autoIncrement: true,
    labelField: 'nome',
    defaultSort: { field: 'codigo', dir: 'asc' },
    canCreate: true,
    canUpdate: true,
    canDelete: true,
    scopeSql: 't.empresa_id = ?',
    tenantColumn: 'empresa_id',
    fields: [
      { name: 'id', label: 'ID', type: 'number', readOnly: true, listed: true, width: 'xs' },
      { name: 'codigo', label: 'Código', type: 'text', required: true, listed: true, searchable: true, maxLength: 50 },
      { name: 'nome', label: 'Nome', type: 'text', required: true, listed: true, searchable: true, maxLength: 150 },
      { name: 'descricao', label: 'Descrição', type: 'textarea', searchable: true },
      { name: 'fator_multiplicador', label: 'Fator Multiplicador', type: 'decimal', scale: 4, required: true, listed: true, hint: 'Ex.: 0,8500 aplica 15% de desconto sobre o preço base' },
      { name: 'ativo', label: 'Ativa', type: 'boolean', listed: true, width: 'xs', filterable: true },
      { name: 'created_at', label: 'Criada em', type: 'datetime', readOnly: true },
    ],
  },
  {
    name: 'produtos',
    table: 'produtos',
    label: 'Produtos',
    labelSingular: 'Produto',
    description: 'Catálogo industrial, estoque e preço base',
    icon: 'Package',
    group: 'comercial',
    pk: ['id'],
    autoIncrement: true,
    labelField: 'descricao',
    defaultSort: { field: 'sku', dir: 'asc' },
    canCreate: true,
    canUpdate: true,
    canDelete: true,
    scopeSql: 't.empresa_id = ?',
    tenantColumn: 'empresa_id',
    fields: [
      { name: 'id', label: 'ID', type: 'number', readOnly: true, listed: true, width: 'xs' },
      { name: 'foto1_url', label: 'Foto 1', type: 'image', uploadSlot: 1, listed: true, width: 'xs', fallbackField: 'foto1', hint: 'Clique na foto para ampliar. Os botões ao lado da URI buscam no Google Imagens ou enviam um arquivo para o Vercel Blob (reduzida para 400×400 em JPEG, como o integrador); salve o produto para gravar' },
      { name: 'sku', label: 'SKU', type: 'text', required: true, listed: true, searchable: true, maxLength: 60, hint: 'Único dentro da empresa', filterable: true },
      { name: 'ean', label: 'EAN', type: 'text', searchable: true, maxLength: 14, filterable: true },
      { name: 'descricao', label: 'Descrição', type: 'text', required: true, listed: true, searchable: true, maxLength: 255, width: 'lg', filterable: true },
      { name: 'categoria', label: 'Categoria', type: 'text', required: true, listed: true, searchable: true, maxLength: 100, filterable: true },
      { name: 'aplicacao', label: 'Aplicação', type: 'text', required: true, searchable: true, maxLength: 150, filterable: true },
      { name: 'ncm', label: 'NCM', type: 'text', required: true, maxLength: 8, hint: '8 dígitos', filterable: true },
      { name: 'unidade_medida', label: 'Unidade', type: 'enum', required: true, listed: true, width: 'xs', filterable: true, options: [
        { value: 'UN', label: 'UN — Unidade' },
        { value: 'CX', label: 'CX — Caixa' },
        { value: 'PC', label: 'PC — Peça' },
        { value: 'KG', label: 'KG — Quilo' },
        { value: 'MT', label: 'MT — Metro' },
        { value: 'LT', label: 'LT — Litro' },
      ] },
      { name: 'multiplo_venda', label: 'Múltiplo de Venda', type: 'number', hint: 'Ex.: 10 para caixas fechadas com 10 unidades' },
      { name: 'preco_base', label: 'Preço Base', type: 'decimal', scale: 2, required: true, listed: true, filterable: true },
      { name: 'preco_promocao', label: 'Preço Promocional', type: 'decimal', scale: 2, listed: true, hint: 'Zero ou em branco quando não há promoção vigente', filterable: true },
      { name: 'estoque_disponivel', label: 'Estoque Disponível', type: 'number', allowNegative: true, listed: true, filterable: true },
      { name: 'estoque_minimo', label: 'Estoque Mínimo', type: 'number', filterable: true },
      { name: 'status_estoque', label: 'Status de Estoque', type: 'enum', listed: true, width: 'sm', filterable: true, options: [
        { value: 'pronta_entrega', label: 'Pronta Entrega' },
        { value: 'sob_encomenda', label: 'Sob Encomenda' },
        { value: 'baixo_estoque', label: 'Baixo Estoque' },
      ] },
      { name: 'ativo', label: 'Ativo', type: 'boolean', listed: true, width: 'xs', filterable: true },
      // As fotos vivem no Vercel Blob Storage; fotoN guarda o base64 legado e serve de fallback
      { name: 'foto2_url', label: 'Foto 2', type: 'image', uploadSlot: 2, fallbackField: 'foto2' },
      { name: 'foto3_url', label: 'Foto 3', type: 'image', uploadSlot: 3, fallbackField: 'foto3' },
      { name: 'foto4_url', label: 'Foto 4', type: 'image', uploadSlot: 4, fallbackField: 'foto4' },
      // Controle da integração com o ERP — preenchido pelo integrador
      { name: 'id_bm', label: 'ID no ERP', type: 'number', readOnly: true },
      { name: 'id_bm_referencia', label: 'Referência no ERP', type: 'number', readOnly: true },
      { name: 'hash_integracao', label: 'Hash da Integração', type: 'text', readOnly: true },
      { name: 'hash_fotos', label: 'Hash das Fotos', type: 'text', readOnly: true },
      { name: 'sincronizado_em', label: 'Sincronizado em', type: 'datetime', readOnly: true },
      { name: 'created_at', label: 'Criado em', type: 'datetime', readOnly: true },
      { name: 'updated_at', label: 'Atualizado em', type: 'datetime', readOnly: true },
    ],
  },
  {
    name: 'regras_desconto_volume',
    table: 'regras_desconto_volume',
    label: 'Descontos por Volume',
    labelSingular: 'Regra de Desconto',
    description: 'Escalonamento progressivo de desconto por quantidade',
    icon: 'Percent',
    group: 'comercial',
    pk: ['id'],
    autoIncrement: true,
    labelField: 'id',
    defaultSort: { field: 'produto_id', dir: 'asc' },
    canCreate: true,
    canUpdate: true,
    canDelete: true,
    scopeSql: 't.empresa_id = ?',
    tenantColumn: 'empresa_id',
    fields: [
      { name: 'id', label: 'ID', type: 'number', readOnly: true, listed: true, width: 'xs' },
      { name: 'produto_id', label: 'Produto', type: 'number', required: true, ref: { resource: 'produtos', labelField: 'descricao' }, listed: true, width: 'lg' },
      { name: 'qtd_minima', label: 'Quantidade Mínima', type: 'number', required: true, listed: true, hint: 'A partir de quantas unidades a regra passa a valer' },
      { name: 'desconto_percentual', label: 'Desconto (%)', type: 'decimal', scale: 2, required: true, listed: true, hint: 'Ex.: 10,00 para 10%' },
    ],
  },

  // ============================================================
  // ACESSO
  // ============================================================
  {
    name: 'usuarios',
    table: 'usuarios',
    label: 'Usuários',
    labelSingular: 'Usuário',
    description: 'Compradores e administradores com acesso ao portal',
    icon: 'Users',
    group: 'acesso',
    pk: ['id'],
    autoIncrement: true,
    labelField: 'nome',
    defaultSort: { field: 'nome', dir: 'asc' },
    canCreate: true,
    canUpdate: true,
    canDelete: true,
    scopeSql: 't.empresa_id = ?',
    tenantColumn: 'empresa_id',
    fields: [
      { name: 'id', label: 'ID', type: 'number', readOnly: true, listed: true, width: 'xs' },
      { name: 'nome', label: 'Nome', type: 'text', required: true, listed: true, searchable: true, maxLength: 150 },
      { name: 'email', label: 'E-mail', type: 'text', required: true, listed: true, searchable: true, maxLength: 150, hint: 'Usado como login. Único dentro da empresa' },
      { name: 'senha_hash', label: 'Senha', type: 'password', maxLength: 255, hint: 'Digite a senha em texto puro: ela será criptografada em bcrypt ao salvar. Deixe em branco para manter a senha atual' },
      { name: 'tipo', label: 'Tipo de Usuário', type: 'enum', required: true, listed: true, filterable: true, width: 'sm', hint: 'Somente "Administrador" entra neste painel. "Cliente" acessa o portal de compras', options: [
        { value: 'client', label: 'Cliente' },
        { value: 'admin', label: 'Administrador' },
      ] },
      { name: 'cargo', label: 'Cargo', type: 'text', listed: true, searchable: true, maxLength: 80 },
      { name: 'grupo_economico_id', label: 'Grupo Econômico', type: 'number', ref: { resource: 'grupos_economicos', labelField: 'nome_grupo' }, listed: true, disabledWhen: { field: 'tipo', equals: 'admin' }, hint: 'Restringe o cliente às unidades do grupo. Administradores não têm grupo econômico' },
      { name: 'ativo', label: 'Ativo', type: 'boolean', listed: true, width: 'xs', filterable: true },
      { name: 'created_at', label: 'Criado em', type: 'datetime', readOnly: true },
    ],
  },
  {
    name: 'usuarios_clientes_acesso',
    table: 'usuarios_clientes_acesso',
    label: 'Permissões de Acesso',
    labelSingular: 'Permissão de Acesso',
    description: 'Quais CNPJs cada usuário pode operar (N:N)',
    icon: 'KeyRound',
    group: 'acesso',
    pk: ['usuario_id', 'cliente_id'],
    autoIncrement: false,
    labelField: 'usuario_id',
    defaultSort: { field: 'usuario_id', dir: 'asc' },
    canCreate: true,
    canUpdate: true,
    canDelete: true,
    scopeSql: 't.cliente_id IN (SELECT c.id FROM clientes c WHERE c.empresa_id = ?)',
    fields: [
      { name: 'usuario_id', label: 'Usuário', type: 'number', required: true, ref: { resource: 'usuarios', labelField: 'nome' }, listed: true },
      { name: 'cliente_id', label: 'Cliente (CNPJ)', type: 'number', required: true, ref: { resource: 'clientes', labelField: 'nome_fantasia' }, listed: true },
      { name: 'pode_emitir_pedido', label: 'Pode Emitir Pedido', type: 'boolean', listed: true },
      { name: 'pode_aprovar_orcamento', label: 'Pode Aprovar Orçamento', type: 'boolean', listed: true },
      { name: 'created_at', label: 'Criado em', type: 'datetime', readOnly: true, listed: true },
    ],
  },

  // ============================================================
  // MOVIMENTO
  // ============================================================
  {
    name: 'pedidos',
    table: 'pedidos',
    label: 'Pedidos',
    labelSingular: 'Pedido',
    description: 'Cabeçalho dos pedidos e máquina de estados',
    icon: 'ClipboardList',
    group: 'movimento',
    pk: ['id'],
    autoIncrement: true,
    labelField: 'numero_pedido',
    defaultSort: { field: 'data_emissao', dir: 'desc' },
    canCreate: true,
    canUpdate: true,
    canDelete: true,
    scopeSql: 't.empresa_id = ?',
    tenantColumn: 'empresa_id',
    details: [
      {
        resource: 'pedido_itens',
        foreignKey: 'pedido_id',
        label: 'Itens do Pedido',
        totalField: 'valor_total',
      },
      {
        resource: 'pedido_historico_status',
        foreignKey: 'pedido_id',
        label: 'Histórico de Status',
      },
    ],
    fields: [
      { name: 'id', label: 'ID', type: 'number', readOnly: true, listed: true, width: 'xs' },
      { name: 'numero_pedido', label: 'Número do Pedido', type: 'text', required: true, listed: true, searchable: true, maxLength: 40 },
      { name: 'cliente_id', label: 'Cliente', type: 'number', required: true, ref: { resource: 'clientes', labelField: 'nome_fantasia' }, listed: true, width: 'lg' },
      { name: 'status', label: 'Status', type: 'enum', required: true, listed: true, width: 'sm', options: STATUS_PEDIDO },
      { name: 'condicao_pagamento', label: 'Condição de Pagamento', type: 'text', required: true, searchable: true, maxLength: 100, hint: 'Ex.: Boleto 30/60/90 dias' },
      { name: 'tipo_frete', label: 'Tipo de Frete', type: 'enum', required: true, options: [
        { value: 'CIF', label: 'CIF — Por conta do remetente' },
        { value: 'FOB_REDESPACHO', label: 'FOB / Redespacho' },
        { value: 'RETIRADA_FABRICA', label: 'Retirada na Fábrica' },
      ] },
      { name: 'transportadora_nome', label: 'Transportadora', type: 'text', required: true, searchable: true, maxLength: 150 },
      { name: 'valor_produtos', label: 'Valor dos Produtos', type: 'decimal', scale: 2 },
      { name: 'valor_frete', label: 'Valor do Frete', type: 'decimal', scale: 2 },
      { name: 'valor_descontos', label: 'Valor dos Descontos', type: 'decimal', scale: 2 },
      { name: 'valor_total', label: 'Valor Total', type: 'decimal', scale: 2, listed: true },
      { name: 'limite_credito_momento', label: 'Limite na Emissão', type: 'decimal', scale: 2, required: true, hint: 'Limite de crédito disponível registrado na data da emissão' },
      { name: 'excedeu_limite', label: 'Excedeu o Limite', type: 'boolean', listed: true },
      { name: 'chave_nfe', label: 'Chave da NF-e', type: 'text', searchable: true, maxLength: 44, hint: '44 dígitos da chave SEFAZ' },
      { name: 'codigo_rastreio', label: 'Código de Rastreio', type: 'text', searchable: true, maxLength: 60 },
      { name: 'observacoes', label: 'Observações', type: 'textarea' },
      { name: 'data_emissao', label: 'Data de Emissão', type: 'datetime', listed: true },
      { name: 'data_previsao_entrega', label: 'Previsão de Entrega', type: 'date', listed: true },
      { name: 'create_at', label: 'Criado em', type: 'datetime', readOnly: true },
      { name: 'updated_at', label: 'Atualizado em', type: 'datetime', readOnly: true },
    ],
  },
  {
    name: 'pedido_itens',
    table: 'pedido_itens',
    label: 'Itens de Pedido',
    labelSingular: 'Item de Pedido',
    description: 'Precificação congelada de cada linha do pedido',
    icon: 'ListOrdered',
    group: 'movimento',
    pk: ['id'],
    autoIncrement: true,
    labelField: 'descricao',
    defaultSort: { field: 'pedido_id', dir: 'desc' },
    canCreate: true,
    canUpdate: true,
    canDelete: true,
    scopeSql: 't.pedido_id IN (SELECT p.id FROM pedidos p WHERE p.empresa_id = ?)',
    fields: [
      { name: 'id', label: 'ID', type: 'number', readOnly: true, listed: true, width: 'xs' },
      { name: 'pedido_id', label: 'Pedido', type: 'number', required: true, ref: { resource: 'pedidos', labelField: 'numero_pedido' }, listed: true },
      { name: 'produto_id', label: 'Produto', type: 'number', required: true, ref: { resource: 'produtos', labelField: 'descricao' }, listed: true, width: 'lg' },
      { name: 'sku', label: 'SKU', type: 'text', required: true, listed: true, searchable: true, maxLength: 60 },
      { name: 'descricao', label: 'Descrição', type: 'text', required: true, searchable: true, maxLength: 255 },
      { name: 'unidade', label: 'Unidade', type: 'text', required: true, maxLength: 6, width: 'xs' },
      { name: 'quantidade', label: 'Quantidade', type: 'number', required: true, listed: true },
      { name: 'preco_tabela', label: 'Preço de Tabela', type: 'decimal', scale: 2, required: true },
      { name: 'desconto_aplicado_pct', label: 'Desconto (%)', type: 'decimal', scale: 2 },
      { name: 'preco_praticado', label: 'Preço Praticado', type: 'decimal', scale: 2, required: true, listed: true },
      { name: 'valor_total', label: 'Valor Total', type: 'decimal', scale: 2, required: true, listed: true },
    ],
  },
  {
    name: 'pedido_historico_status',
    table: 'pedido_historico_status',
    label: 'Histórico de Status',
    labelSingular: 'Transição de Status',
    description: 'Trilha de auditoria das mudanças de estado dos pedidos',
    icon: 'History',
    group: 'movimento',
    pk: ['id'],
    autoIncrement: true,
    labelField: 'id',
    defaultSort: { field: 'data_hora', dir: 'desc' },
    canCreate: true,
    canUpdate: true,
    canDelete: true,
    scopeSql: 't.pedido_id IN (SELECT p.id FROM pedidos p WHERE p.empresa_id = ?)',
    fields: [
      { name: 'id', label: 'ID', type: 'number', readOnly: true, listed: true, width: 'xs' },
      { name: 'pedido_id', label: 'Pedido', type: 'number', required: true, ref: { resource: 'pedidos', labelField: 'numero_pedido' }, listed: true },
      { name: 'status_anterior', label: 'Status Anterior', type: 'enum', listed: true, width: 'sm', options: STATUS_PEDIDO },
      { name: 'status_novo', label: 'Status Novo', type: 'enum', required: true, listed: true, width: 'sm', options: STATUS_PEDIDO },
      { name: 'autor_tipo', label: 'Tipo do Autor', type: 'enum', required: true, listed: true, width: 'sm', options: [
        { value: 'cliente', label: 'Cliente' },
        { value: 'sistema', label: 'Sistema' },
        { value: 'financeiro', label: 'Financeiro' },
        { value: 'logistica', label: 'Logística' },
        { value: 'gestor_loja', label: 'Gestor da Loja' },
      ] },
      { name: 'autor_nome', label: 'Nome do Autor', type: 'text', required: true, listed: true, searchable: true, maxLength: 150 },
      { name: 'motivo_justificativa', label: 'Motivo / Justificativa', type: 'textarea', searchable: true, hint: 'Obrigatório para os status "bloqueado" e "cancelado pela loja"' },
      { name: 'detalhes', label: 'Detalhes (JSON)', type: 'json', hint: 'Metadados da transição, ex.: {"nfe":"...","rastreio":"..."}' },
      { name: 'data_hora', label: 'Data e Hora', type: 'datetime', listed: true },
    ],
  },
  {
    name: 'titulos_financeiros',
    table: 'titulos_financeiros',
    label: 'Títulos Financeiros',
    labelSingular: 'Título Financeiro',
    description: 'Contas a receber e controle de inadimplência',
    icon: 'Receipt',
    group: 'movimento',
    pk: ['id'],
    autoIncrement: true,
    labelField: 'numero_documento',
    defaultSort: { field: 'data_vencimento', dir: 'desc' },
    canCreate: true,
    canUpdate: true,
    canDelete: true,
    scopeSql: 't.empresa_id = ?',
    tenantColumn: 'empresa_id',
    fields: [
      { name: 'id', label: 'ID', type: 'number', readOnly: true, listed: true, width: 'xs' },
      { name: 'numero_documento', label: 'Nº do Documento', type: 'text', required: true, listed: true, searchable: true, maxLength: 60 },
      { name: 'cliente_id', label: 'Cliente', type: 'number', required: true, ref: { resource: 'clientes', labelField: 'nome_fantasia' }, listed: true, width: 'lg' },
      { name: 'pedido_id', label: 'Pedido de Origem', type: 'number', ref: { resource: 'pedidos', labelField: 'numero_pedido' }, hint: 'Opcional' },
      { name: 'parcela', label: 'Parcela', type: 'text', listed: true, maxLength: 10, width: 'xs', hint: 'Ex.: 1/3' },
      { name: 'valor', label: 'Valor', type: 'decimal', scale: 2, required: true, listed: true },
      { name: 'data_emissao', label: 'Data de Emissão', type: 'date', required: true },
      { name: 'data_vencimento', label: 'Data de Vencimento', type: 'date', required: true, listed: true },
      { name: 'data_pagamento', label: 'Data de Pagamento', type: 'date', listed: true },
      { name: 'status', label: 'Status', type: 'enum', required: true, listed: true, width: 'sm', options: [
        { value: 'aberto', label: 'Aberto' },
        { value: 'vencido', label: 'Vencido' },
        { value: 'liquidado', label: 'Liquidado' },
      ] },
      { name: 'linha_digitavel', label: 'Linha Digitável', type: 'text', searchable: true, maxLength: 60 },
      { name: 'created_at', label: 'Criado em', type: 'datetime', readOnly: true },
    ],
  },
  {
    name: 'carrinho_itens',
    table: 'carrinho_itens',
    label: 'Carrinhos Abertos',
    labelSingular: 'Item de Carrinho',
    description: 'Itens que os compradores deixaram em carrinho',
    icon: 'ShoppingCart',
    group: 'movimento',
    pk: ['id'],
    autoIncrement: true,
    labelField: 'id',
    defaultSort: { field: 'updated_at', dir: 'desc' },
    canCreate: false,
    canUpdate: true,
    canDelete: true,
    scopeSql: 't.empresa_id = ?',
    tenantColumn: 'empresa_id',
    fields: [
      { name: 'id', label: 'ID', type: 'number', readOnly: true, listed: true, width: 'xs' },
      { name: 'usuario_id', label: 'Usuário', type: 'number', required: true, ref: { resource: 'usuarios', labelField: 'nome' }, listed: true },
      { name: 'cliente_id', label: 'Cliente', type: 'number', required: true, ref: { resource: 'clientes', labelField: 'nome_fantasia' }, listed: true },
      { name: 'produto_id', label: 'Produto', type: 'number', required: true, ref: { resource: 'produtos', labelField: 'descricao' }, listed: true, width: 'lg' },
      { name: 'quantidade', label: 'Quantidade', type: 'number', required: true, listed: true },
      { name: 'preco_unitario_tabela', label: 'Preço de Tabela', type: 'decimal', scale: 4 },
      { name: 'desconto_volume_pct', label: 'Desconto por Volume (%)', type: 'decimal', scale: 2 },
      { name: 'preco_unitario_liquido', label: 'Preço Líquido', type: 'decimal', scale: 4, listed: true },
      { name: 'subtotal', label: 'Subtotal', type: 'decimal', scale: 4, listed: true },
      { name: 'created_at', label: 'Criado em', type: 'datetime', readOnly: true },
      { name: 'updated_at', label: 'Atualizado em', type: 'datetime', readOnly: true, listed: true },
    ],
  },
];

export const RESOURCE_MAP: Record<string, ResourceDef> = Object.fromEntries(
  RESOURCES.map((r) => [r.name, r]),
);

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

/** Todas as colunas conhecidas — whitelist de ordenação */
export function columnNames(resource: ResourceDef): string[] {
  return resource.fields.map((f) => f.name);
}
