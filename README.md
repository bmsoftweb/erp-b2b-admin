# Painel Administrativo BM-B2B

Módulo administrativo do Portal BM-B2B: a **empresa** (indústria / fornecedora) faz aqui a
manutenção completa dos seus próprios dados. Usa o mesmo layout, tema e identidade visual do
app do cliente em `../../client/code`, e o mesmo banco MySQL `b2bweb`.

## Diferença central em relação ao portal do cliente

No portal do cliente, o CNPJ do login é o do **cliente comprador** (`clientes.cnpj`).
Aqui, o CNPJ do login é o da **empresa** (`empresas.cnpj`): ele identifica o tenant cujos
dados serão administrados. O usuário informado precisa pertencer a essa empresa
(`usuarios.empresa_id`).

Esse `empresa_id` acompanha toda requisição no header `x-empresa-id` e é aplicado em
**todas** as consultas do backend, de modo que uma empresa nunca enxerga ou altera dados de
outra.

## Como rodar

```bash
npm install
npm run dev
```

O painel sobe em <http://localhost:3001> (o portal do cliente usa a 3000, então os dois
podem rodar simultaneamente). Para mudar a porta, defina `ADMIN_PORT`.

Build de produção:

```bash
npm run build
npm start
```

## Telas de manutenção (CRUD)

O menu lateral é montado a partir do registro de metadados em
[`server/schema.ts`](server/schema.ts), agrupado por domínio:

| Grupo | Telas |
| --- | --- |
| Cadastros Básicos | Minha Empresa, Grupos Econômicos, Clientes |
| Política Comercial | Tabelas de Preço, Produtos, Descontos por Volume |
| Acesso & Permissões | Usuários, Permissões de Acesso |
| Movimentação | Pedidos, Itens de Pedido, Histórico de Status, Títulos Financeiros, Carrinhos Abertos |

Todas as 13 tabelas do banco têm listagem com busca, ordenação e paginação, formulário de
inclusão e alteração, e exclusão com confirmação.

## Arquitetura

O módulo é **dirigido por metadados**: `server/schema.ts` descreve cada tabela (colunas,
tipos, rótulos, obrigatoriedade, chaves estrangeiras, permissões e regra de isolamento por
empresa) e é a única fonte de verdade.

- O backend ([`server/crud.ts`](server/crud.ts)) usa esse registro como whitelist de colunas
  para montar o SQL — nenhum nome de coluna vem do cliente HTTP.
- O frontend consome o mesmo registro via `GET /api/meta/resources` e desenha as telas
  genericamente ([`src/components/CrudView.tsx`](src/components/CrudView.tsx) e
  [`RecordFormModal.tsx`](src/components/RecordFormModal.tsx)).

Para expor uma nova tabela, basta acrescentar um item em `RESOURCES`: menu, grade e
formulário aparecem sozinhos.

```
server.ts              login administrativo, indicadores do painel, Vite/SPA
server/schema.ts       registro de metadados das tabelas (fonte de verdade)
server/crud.ts         CRUD genérico com isolamento por empresa
server/db.ts           pool MySQL e verificação de saúde
src/App.tsx            sessão, navegação e layout
src/components/        Sidebar, Header, LoginView, Dashboard, CrudView, RecordFormModal
src/services/api.ts    cliente HTTP (injeta o header x-empresa-id)
```

## API

| Método | Rota | Descrição |
| --- | --- | --- |
| POST | `/api/admin/login` | Autenticação por CNPJ da empresa + usuário + senha |
| GET | `/api/meta/resources` | Metadados de todas as tabelas administráveis |
| GET | `/api/admin/dashboard` | Indicadores consolidados da empresa |
| GET | `/api/db/status` | Saúde da conexão MySQL e volumetria |
| GET | `/api/options/:recurso` | Opções para os combos de chave estrangeira |
| GET | `/api/crud/:recurso` | Listagem paginada (`page`, `limit`, `search`, `sort`, `dir`) |
| GET | `/api/crud/:recurso/:id` | Leitura de um registro |
| POST | `/api/crud/:recurso` | Inclusão |
| PUT | `/api/crud/:recurso/:id` | Alteração |
| DELETE | `/api/crud/:recurso/:id` | Exclusão |

Tabelas de chave composta (`usuarios_clientes_acesso`) usam `~` no `:id`, por exemplo
`/api/crud/usuarios_clientes_acesso/1~2`.

## Senhas

O campo **Senha** da tela de Usuários recebe texto puro e grava o hash **bcrypt**. Em branco
na alteração, a senha atual é mantida. No login, senhas em formato legado (texto puro, MD5,
SHA-1, SHA-256) são aceitas uma única vez e reescritas em bcrypt; senha em branco no banco
caracteriza primeiro acesso e registra a senha digitada.

## Configuração

Copie `.env.example` para `.env` e ajuste as variáveis `MYSQL_*` e `ADMIN_PORT`. Sem `.env`,
valem os mesmos valores padrão do portal do cliente.
