import React from 'react';
import {
  Store,
  Package,
  ClipboardList,
  Receipt,
  Users,
  Database,
  AlertTriangle,
  TrendingUp,
  Loader2,
  ArrowRight,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { DashboardData, DbConnectionStatus, EmpresaAdmin } from '../types';
import {
  formatCurrencyBRL,
  formatNumberBR,
  formatDateTimeBR,
  formatCNPJ,
  STATUS_COLORS,
} from '../utils/formatters';

interface DashboardProps {
  empresa: EmpresaAdmin;
  data: DashboardData | null;
  dbStatus: DbConnectionStatus | null;
  isLoading: boolean;
  error: string | null;
  onNavigate: (resourceName: string) => void;
}

const STATUS_LABELS: Record<string, string> = {
  aberto: 'Aberto',
  fechado: 'Fechado',
  bloqueado: 'Bloqueado',
  faturado: 'Faturado',
  enviado: 'Enviado',
  entregue: 'Entregue',
  cancelado_cliente: 'Cancelado (Cliente)',
  cancelado_loja: 'Cancelado (Loja)',
};

export const Dashboard: React.FC<DashboardProps> = ({
  empresa,
  data,
  dbStatus,
  isLoading,
  error,
  onNavigate,
}) => {
  if (isLoading && !data) {
    return (
      <div className="flex items-center justify-center py-24 text-stone-500 dark:text-stone-400 gap-2">
        <Loader2 className="w-5 h-5 animate-spin" />
        <span className="text-sm">Carregando indicadores…</span>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-sm text-rose-700 dark:text-rose-300">
        {error}
      </div>
    );
  }

  if (!data) return null;

  const { counts, pedidosPorStatus, financeiro, credito, estoqueCritico, ultimosPedidos } = data;
  const creditoDisponivel = Math.max(0, credito.limite_total - credito.limite_utilizado);
  const pctCreditoUsado =
    credito.limite_total > 0 ? (credito.limite_utilizado / credito.limite_total) * 100 : 0;
  const maxPedidos = Math.max(1, ...pedidosPorStatus.map((p) => p.quantidade));

  const kpis = [
    {
      resource: 'clientes',
      label: 'Clientes',
      value: formatNumberBR(counts.clientes || 0),
      detail: `${formatNumberBR(counts.clientes_ativos || 0)} ativos`,
      icon: Store,
      color: 'text-blue-600 dark:text-blue-400',
      bg: 'bg-blue-50 dark:bg-blue-950/40',
      border: 'border-blue-200 dark:border-blue-900',
    },
    {
      resource: 'produtos',
      label: 'Produtos',
      value: formatNumberBR(counts.produtos || 0),
      detail: `${formatNumberBR(counts.produtos_ativos || 0)} ativos no catálogo`,
      icon: Package,
      color: 'text-emerald-600 dark:text-emerald-400',
      bg: 'bg-emerald-50 dark:bg-emerald-950/40',
      border: 'border-emerald-200 dark:border-emerald-900',
    },
    {
      resource: 'pedidos',
      label: 'Pedidos',
      value: formatNumberBR(counts.pedidos || 0),
      detail: `${formatNumberBR(counts.pedido_itens || 0)} itens lançados`,
      icon: ClipboardList,
      color: 'text-purple-600 dark:text-purple-400',
      bg: 'bg-purple-50 dark:bg-purple-950/40',
      border: 'border-purple-200 dark:border-purple-900',
    },
    {
      resource: 'titulos_financeiros',
      label: 'Títulos',
      value: formatNumberBR(counts.titulos_financeiros || 0),
      detail: `${formatNumberBR(financeiro.qtd_vencidos)} vencido(s)`,
      icon: Receipt,
      color: financeiro.qtd_vencidos > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-stone-600 dark:text-stone-300',
      bg: financeiro.qtd_vencidos > 0 ? 'bg-rose-50 dark:bg-rose-950/40' : 'bg-stone-50 dark:bg-stone-800/50',
      border: financeiro.qtd_vencidos > 0 ? 'border-rose-200 dark:border-rose-900' : 'border-stone-200 dark:border-stone-700',
    },
  ];

  return (
    <div className="space-y-5">
      {/* Identificação da empresa administrada */}
      <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-400 mb-1">
              Empresa Administrada
            </div>
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 truncate">
              {empresa.razao_social}
            </h2>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-stone-500 dark:text-stone-400">
              <span className="font-mono">{formatCNPJ(empresa.cnpj)}</span>
              <span className="text-stone-300 dark:text-stone-700">•</span>
              <span>{empresa.segmento}</span>
              <span className="text-stone-300 dark:text-stone-700">•</span>
              <span>
                {empresa.cidade}/{empresa.uf}
              </span>
            </div>
          </div>

          <div
            className={`flex items-center gap-2.5 px-3.5 py-2 rounded-xl border text-xs ${
              dbStatus?.connected
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-900 dark:text-emerald-300'
                : 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/40 dark:border-rose-900 dark:text-rose-300'
            }`}
          >
            {dbStatus?.connected ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <XCircle className="w-4 h-4" />
            )}
            <div>
              <div className="font-semibold">
                {dbStatus?.connected ? 'MySQL conectado' : 'MySQL indisponível'}
              </div>
              <div className="text-[10px] opacity-80 font-mono">
                {dbStatus?.connected
                  ? `${dbStatus.database} • ${dbStatus.host}:${dbStatus.port} • ${dbStatus.latencyMs}ms`
                  : dbStatus?.error || 'Verificando…'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Indicadores principais */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <button
              key={kpi.resource}
              onClick={() => onNavigate(kpi.resource)}
              className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl p-4 shadow-xs text-left hover:border-blue-300 dark:hover:border-blue-800 hover:shadow-md transition-all cursor-pointer group"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wide">
                    {kpi.label}
                  </div>
                  <div className="text-2xl font-bold text-stone-900 dark:text-stone-100 mt-1 font-mono">
                    {kpi.value}
                  </div>
                  <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5 truncate">
                    {kpi.detail}
                  </div>
                </div>
                <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${kpi.bg} ${kpi.border}`}>
                  <Icon className={`w-5 h-5 ${kpi.color}`} />
                </div>
              </div>
              <div className="mt-3 text-[11px] font-semibold text-blue-600 dark:text-blue-400 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                <span>Abrir manutenção</span>
                <ArrowRight className="w-3 h-3" />
              </div>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Pedidos por status */}
        <div className="lg:col-span-2 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl p-5 shadow-xs">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                Pedidos por Status
              </h3>
              <p className="text-[11px] text-stone-500 dark:text-stone-400">
                Distribuição da carteira na máquina de estados
              </p>
            </div>
            <button
              onClick={() => onNavigate('pedidos')}
              className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer shrink-0"
            >
              Ver pedidos
            </button>
          </div>

          {pedidosPorStatus.length === 0 ? (
            <p className="text-xs text-stone-400 py-6 text-center">Nenhum pedido registrado.</p>
          ) : (
            <div className="space-y-2.5">
              {pedidosPorStatus.map((p) => (
                <div key={p.status} className="flex items-center gap-3">
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap w-40 text-center shrink-0 ${
                      STATUS_COLORS[p.status] ||
                      'bg-stone-100 text-stone-700 border-stone-300 dark:bg-stone-800 dark:text-stone-300 dark:border-stone-700'
                    }`}
                  >
                    {STATUS_LABELS[p.status] || p.status}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="w-full bg-stone-100 dark:bg-stone-800 h-2 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-500 dark:bg-blue-600 rounded-full transition-all"
                        style={{ width: `${(p.quantidade / maxPedidos) * 100}%` }}
                      />
                    </div>
                  </div>
                  <div className="text-right shrink-0 w-32">
                    <div className="text-xs font-bold text-stone-900 dark:text-stone-100 font-mono">
                      {formatNumberBR(p.quantidade)}
                    </div>
                    <div className="text-[10px] text-stone-500 dark:text-stone-400 font-mono">
                      {formatCurrencyBRL(p.valor)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Financeiro e crédito */}
        <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl p-5 shadow-xs space-y-4">
          <div>
            <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
              Financeiro & Crédito
            </h3>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">
              Posição consolidada da carteira
            </p>
          </div>

          <div className="space-y-2">
            {[
              { label: 'Títulos em aberto', value: financeiro.total_aberto, color: 'text-amber-600 dark:text-amber-400' },
              { label: 'Títulos vencidos', value: financeiro.total_vencido, color: 'text-rose-600 dark:text-rose-400' },
              { label: 'Títulos liquidados', value: financeiro.total_liquidado, color: 'text-emerald-600 dark:text-emerald-400' },
            ].map((row) => (
              <div
                key={row.label}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-stone-50 dark:bg-stone-800/50 border border-stone-200 dark:border-stone-700/60"
              >
                <span className="text-[11px] text-stone-600 dark:text-stone-400">{row.label}</span>
                <span className={`text-xs font-bold font-mono ${row.color}`}>
                  {formatCurrencyBRL(row.value)}
                </span>
              </div>
            ))}
          </div>

          <div className="pt-3 border-t border-stone-200 dark:border-stone-800">
            <div className="flex items-center justify-between text-[11px] mb-1.5">
              <span className="text-stone-600 dark:text-stone-400">Crédito utilizado</span>
              <span className="font-mono font-semibold text-stone-800 dark:text-stone-200">
                {pctCreditoUsado.toFixed(1)}%
              </span>
            </div>
            <div className="w-full bg-stone-200 dark:bg-stone-700 h-2 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full ${
                  pctCreditoUsado > 85 ? 'bg-rose-500' : pctCreditoUsado > 60 ? 'bg-amber-500' : 'bg-emerald-500'
                }`}
                style={{ width: `${Math.min(100, pctCreditoUsado)}%` }}
              />
            </div>
            <div className="flex items-center justify-between mt-2 text-[11px] text-stone-500 dark:text-stone-400">
              <span>Disponível</span>
              <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                {formatCurrencyBRL(creditoDisponivel)}
              </span>
            </div>
            {credito.clientes_restritos > 0 && (
              <div className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-lg px-2 py-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {credito.clientes_restritos} cliente(s) com crédito restrito
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Últimos pedidos */}
        <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl p-5 shadow-xs">
          <div className="flex items-center gap-2 mb-3">
            <TrendingUp className="w-4 h-4 text-blue-500" />
            <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">Últimos Pedidos</h3>
          </div>

          {ultimosPedidos.length === 0 ? (
            <p className="text-xs text-stone-400 py-6 text-center">Nenhum pedido registrado.</p>
          ) : (
            <div className="space-y-1.5">
              {ultimosPedidos.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl hover:bg-stone-50 dark:hover:bg-stone-800/50 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate">
                      {p.numero_pedido}
                    </div>
                    <div className="text-[10px] text-stone-500 dark:text-stone-400 truncate">
                      {p.cliente_nome} • {formatDateTimeBR(p.data_emissao)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${
                        STATUS_COLORS[p.status] ||
                        'bg-stone-100 text-stone-700 border-stone-300 dark:bg-stone-800 dark:text-stone-300'
                      }`}
                    >
                      {STATUS_LABELS[p.status] || p.status}
                    </span>
                    <span className="text-xs font-mono font-bold text-stone-800 dark:text-stone-200 w-24 text-right">
                      {formatCurrencyBRL(p.valor_total)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Estoque crítico */}
        <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                Estoque Crítico
              </h3>
            </div>
            <button
              onClick={() => onNavigate('produtos')}
              className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Ver produtos
            </button>
          </div>

          {estoqueCritico.length === 0 ? (
            <p className="text-xs text-stone-400 py-6 text-center">
              Nenhum produto abaixo do estoque mínimo.
            </p>
          ) : (
            <div className="space-y-1.5">
              {estoqueCritico.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl hover:bg-stone-50 dark:hover:bg-stone-800/50 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate">
                      {p.descricao}
                    </div>
                    <div className="text-[10px] text-stone-500 dark:text-stone-400 font-mono">
                      {p.sku}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-bold font-mono text-rose-600 dark:text-rose-400">
                      {formatNumberBR(p.estoque_disponivel)}
                    </div>
                    <div className="text-[10px] text-stone-400 font-mono">
                      mín. {formatNumberBR(p.estoque_minimo)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Volumetria das tabelas */}
      <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl p-5 shadow-xs">
        <div className="flex items-center gap-2 mb-3">
          <Database className="w-4 h-4 text-stone-400" />
          <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
            Volumetria das Tabelas
          </h3>
          <span className="text-[11px] text-stone-500 dark:text-stone-400">
            (somente os dados desta empresa)
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {[
            { key: 'grupos_economicos', label: 'Grupos Econômicos' },
            { key: 'tabelas_preco', label: 'Tabelas de Preço' },
            { key: 'regras_desconto_volume', label: 'Regras de Desconto' },
            { key: 'usuarios', label: 'Usuários' },
            { key: 'usuarios_clientes_acesso', label: 'Permissões' },
            { key: 'pedido_historico_status', label: 'Histórico de Status' },
            { key: 'pedido_itens', label: 'Itens de Pedido' },
            { key: 'carrinho_itens', label: 'Itens em Carrinho' },
          ].map((t) => (
            <button
              key={t.key}
              onClick={() => onNavigate(t.key)}
              className="px-3 py-2.5 rounded-xl bg-stone-50 dark:bg-stone-800/50 border border-stone-200 dark:border-stone-700/60 text-left hover:border-blue-300 dark:hover:border-blue-800 transition-colors cursor-pointer"
            >
              <div className="text-base font-bold font-mono text-stone-900 dark:text-stone-100">
                {formatNumberBR(counts[t.key] || 0)}
              </div>
              <div className="text-[10px] text-stone-500 dark:text-stone-400 truncate">{t.label}</div>
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-2 text-[11px] text-stone-400 px-1">
        <Users className="w-3.5 h-3.5" />
        <span>
          Todos os números acima já respeitam o isolamento por empresa (empresa_id ={' '}
          <strong className="font-mono">{empresa.id}</strong>).
        </span>
      </div>
    </div>
  );
};
