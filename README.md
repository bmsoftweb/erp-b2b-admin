# Painel Administrativo BM-B2B

Módulo do ERP BMsoft (`bmerp_000000`) onde a empresa que vende configura o portal B2B:
crédito dos clientes, compradores e pedidos. O preço vem das **listas de preço do erp-estoque** (canal
"B2B" ou sem canal). Os produtos (publicação no portal,
aplicação, múltiplo de venda, promoção, estoque mínimo, descontos por volume e fotos) são mantidos
no **erp-estoque**, nas ações "B2B" e "Imagens" do produto.
O portal do comprador fica em `../../client/code`. Não há mais integrador nem banco `b2bweb`:
os cadastros são os do ERP.

## Entrada

Com o usuário do ERP (`sys_usuarios`), de dois jeitos:

- pelo **Master**: módulo `B2B` do `sys_modulos`, abre por `GET /api/entrar` já na filial escolhida lá;
- pela **tela de login** do próprio admin (`POST /api/login`): usuário e senha; com mais de uma
  filial liberada (`sys_usuarios_empresas`), pede a filial.

Tudo é isolado pela sessão: cadastros pelo `grupo_id` (clientes, produtos, tabelas de preço)
e movimento pelo `empresa_id` (pedidos, compradores, estoque).

## Como rodar

```bash
npm install
npm run dev
```

Sobe em <http://localhost:3010> (`ADMIN_PORT`). O portal do comprador usa a 3011.

## Telas

| Grupo | Telas | Origem |
| --- | --- | --- |
| Cadastros | Minha Empresa, Clientes | `sys_empresas`, `cad_pessoas` (aqui só a liberação no B2B e o crédito são editáveis) |
| Acesso | Compradores, Clientes do Comprador | `b2b_usuarios`, `b2b_usuarios_clientes` |
| Movimentação | Pedidos, Títulos, Carrinhos | `b2b_pedidos`, `fin_receber_parcelas`, `b2b_carrinho_itens` |

Produtos ficam só como consulta interna (busca de produto e estoque crítico do painel), sem tela no
menu. Estoque = `est_estoque_saldo` da empresa (quantidade − reservado).

## Pedidos

O pedido fechado no portal vai para o **erp-vendas**, tela "Pedidos do CRM e B2B": lá vira
Requisição Externa (origem `BM-B2B`) e pedido de venda (DAV). Quando a nota é autorizada, o
pedido volta ao portal como **faturado**, com a chave da NF-e. Requisição denegada volta como
**bloqueado**, com o motivo.

## Arquitetura

Dirigido por metadados: [`server/schema.ts`](server/schema.ts) descreve cada recurso (tabela ou
`fromSql`, campos, chaves estrangeiras, permissões e escopo da sessão). O
[`server/crud.ts`](server/crud.ts) usa esse registro como whitelist de colunas e o front desenha
as telas a partir de `GET /api/meta/resources`.

```
server.ts              montagem, indicadores do painel, Vite/SPA
server/acesso.ts       entrada pelo Master, sessão (iron-session), /api/user
server/schema.ts       registro de metadados (fonte de verdade)
server/crud.ts         CRUD genérico no escopo da sessão
```

## Banco

Migrations em `../../extras/`: `2026-11-24_b2b_erp.sql` e `2026-11-24_b2b_cliente_liberado.sql`
(cada uma com a reversão em `..._reversao.sql`).

## Configuração

Copie `.env.example` para `.env`: `MYSQL_*`, `SESSION_SECRET`, `MASTER_URL`, `ADMIN_PORT`.
