import React from 'react';
import { RefreshCw } from 'lucide-react';
import { RodapeInfo } from '../services/api';

/** Cabeçalho da tela no desenho do erp-compras: empresa • título, subtítulo e o botão de recarregar */
export const Header: React.FC<{ titulo: string; subtitulo: string; empresaNome?: string; onRefresh?: () => void }> = ({
  titulo,
  subtitulo,
  empresaNome,
  onRefresh,
}) => (
  <header className="h-[var(--altura-topo)] shrink-0 z-20 bg-white dark:bg-stone-900 border-b border-stone-200 dark:border-stone-800">
    <div className="h-full pl-14 pr-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-base sm:text-lg font-bold text-stone-900 dark:text-stone-100 leading-tight truncate">
          {empresaNome && (
            <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider mr-2 hidden sm:inline">{empresaNome} •</span>
          )}
          {titulo}
        </h2>
        <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate hidden sm:block">{subtitulo}</p>
      </div>
      {onRefresh && (
        <button
          type="button"
          id="btn-atualizar"
          onClick={onRefresh}
          title="Recarregar os dados desta tela"
          className="p-2 rounded-xl border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer shrink-0"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
      )}
    </div>
  </header>
);

/** Barra de status do pé da tela, igual à do erp-compras: versão, base, grupo, filial e usuário */
export const RodapeSistema: React.FC<{ info: RodapeInfo | null; filial?: string }> = ({ info, filial }) => (
  <footer className="h-6 shrink-0 px-4 flex items-center gap-4 overflow-hidden whitespace-nowrap border-t border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 text-[10px] text-stone-500 dark:text-stone-400">
    <span>Versão {__APP_VERSION__}</span>
    {info?.base && <span>Base: {info.base}</span>}
    {info?.grupo && <span className="truncate">Grupo: {info.grupo}</span>}
    {filial && <span className="truncate">Filial: {filial}</span>}
    {info?.usuario && <span className="truncate">Usuário: {info.usuario}</span>}
  </footer>
);
