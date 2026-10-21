import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Search, Loader2, AlertCircle, ImageOff, ExternalLink, TriangleAlert } from 'lucide-react';
import { buscarFotosWeb, baixarFotoWeb, FotoWeb } from '../services/api';
import { INPUT_CLASS } from '../utils/formStyles';

interface PhotoSearchModalProps {
  /** Texto usado como ponto de partida da busca (normalmente a descrição do produto) */
  consultaInicial: string;
  titulo: string;
  onClose: () => void;
  /** Recebe a imagem escolhida já baixada; quem chama redimensiona e envia */
  onEscolher: (arquivo: File, aviso?: string) => void;
}

/** Abreviações de embalagem das descrições do ERP que só atrapalham a busca */
const RUIDO = new Set(['env', 'hib', 'pct', 'emb', 'und']);

/**
 * Sugere o termo de busca a partir da descrição do produto. No Google, quanto mais
 * específico melhor — variedade e marca ajudam a achar a embalagem certa. Saem só o
 * código inicial, gramaturas/quantidades e abreviações de embalagem:
 *   "ALFACE CRESPA VERDE LIRICE 250 MX - VILMORIN" -> "alface crespa verde lirice vilmorin"
 */
export function sugerirConsulta(descricao: string): string {
  return descricao
    .replace(/^\s*\d+\s*-\s*/, '')
    .split(/[\s/]+|\s-\s/)
    .map((p) => p.trim().toLowerCase())
    .filter((p) => p.length > 2 && p !== '-' && !/\d/.test(p) && !RUIDO.has(p))
    .join(' ');
}

export const PhotoSearchModal: React.FC<PhotoSearchModalProps> = ({
  consultaInicial,
  titulo,
  onClose,
  onEscolher,
}) => {
  const [consulta, setConsulta] = useState(consultaInicial);
  const [fotos, setFotos] = useState<FotoWeb[]>([]);
  const [temMais, setTemMais] = useState(false);
  const [pagina, setPagina] = useState(1);
  const [buscando, setBuscando] = useState(false);
  const [baixandoId, setBaixandoId] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [jaBuscou, setJaBuscou] = useState(false);

  const buscar = useCallback(async (texto: string, pag: number) => {
    const termo = texto.trim();
    if (!termo) return;
    setBuscando(true);
    setErro(null);
    try {
      const r = await buscarFotosWeb(termo, pag);
      setFotos((atual) => (pag === 1 ? r.fotos : [...atual, ...r.fotos]));
      setTemMais(r.temMais);
      setPagina(pag);
    } catch (e: any) {
      setErro(e.message || 'Falha na busca.');
      if (pag === 1) setFotos([]);
    } finally {
      setBuscando(false);
      setJaBuscou(true);
    }
  }, []);

  // Busca automaticamente ao abrir, com a sugestão tirada da descrição
  useEffect(() => {
    if (consultaInicial.trim()) buscar(consultaInicial, 1);
  }, [consultaInicial, buscar]);

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && baixandoId === null) onClose();
    };
    document.addEventListener('keydown', aoTeclar);
    return () => document.removeEventListener('keydown', aoTeclar);
  }, [onClose, baixandoId]);

  const escolher = async (foto: FotoWeb) => {
    setBaixandoId(foto.id);
    setErro(null);
    try {
      const { arquivo, baixaResolucao } = await baixarFotoWeb(foto);
      onEscolher(
        arquivo,
        baixaResolucao
          ? `O site ${foto.origem || 'de origem'} bloqueou o download; foi usada a miniatura do Google, em resolução menor.`
          : undefined,
      );
      onClose();
    } catch (e: any) {
      setErro(`Não foi possível usar essa foto (${e.message || 'o site bloqueou o download'}). Escolha outra.`);
    } finally {
      setBaixandoId(null);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 sm:p-8">
      <div
        className="fixed inset-0 bg-stone-950/80 backdrop-blur-xs"
        onClick={baixandoId === null ? onClose : undefined}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-4xl max-h-full flex flex-col bg-white dark:bg-stone-900 rounded-2xl shadow-2xl overflow-hidden">
        {/* Cabeçalho */}
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-stone-200 dark:border-stone-800 shrink-0">
          <div className="min-w-0">
            <div className="text-sm font-bold text-stone-900 dark:text-stone-100 truncate">{titulo}</div>
            <div className="text-[11px] text-stone-500 dark:text-stone-400">
              Resultados do Google Imagens. A foto escolhida é reduzida para 400×400 e enviada ao Vercel Blob.
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={baixandoId !== null}
            title="Fechar (Esc)"
            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-900 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer disabled:opacity-40 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Aviso de direitos */}
        <div className="flex items-start gap-2 px-4 py-2 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900/60 text-[11px] text-amber-800 dark:text-amber-300 shrink-0">
          <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            As imagens pertencem aos sites de origem (fabricantes, lojas). Prefira fotos do próprio fabricante do produto e
            confirme se vocês podem usá-las.
          </span>
        </div>

        {/* Campo de busca */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            // A janela é renderizada num portal, mas o React propaga eventos pela árvore de
            // componentes: sem isto, o submit sobe até o formulário do produto e o salva.
            e.stopPropagation();
            buscar(consulta, 1);
          }}
          className="flex items-center gap-2 px-4 py-3 border-b border-stone-200 dark:border-stone-800 shrink-0"
        >
          <input
            type="text"
            value={consulta}
            onChange={(e) => setConsulta(e.target.value)}
            placeholder="Ex.: alface crespa verde lirice vilmorin"
            maxLength={200}
            autoFocus
            className={`${INPUT_CLASS} flex-1 min-w-0`}
          />
          <button
            type="submit"
            disabled={buscando || !consulta.trim()}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors cursor-pointer disabled:opacity-50 shrink-0"
          >
            {buscando && pagina === 1 ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
            <span>Buscar</span>
          </button>
        </form>

        {/* Resultados */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4">
          {erro && (
            <div className="mb-3 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{erro}</span>
            </div>
          )}

          {buscando && fotos.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-16 text-xs text-stone-500 dark:text-stone-400">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Buscando no Google Imagens…</span>
            </div>
          ) : jaBuscou && fotos.length === 0 && !erro ? (
            <div className="flex flex-col items-center gap-2 py-16 text-stone-400">
              <ImageOff className="w-8 h-8" />
              <span className="text-xs text-stone-600 dark:text-stone-300">Nenhuma foto encontrada.</span>
              <span className="text-[11px]">Tente tirar a variedade ou a marca, ou usar só o nome do produto.</span>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {fotos.map((f) => (
                  <div key={f.id} className="min-w-0">
                    <button
                      type="button"
                      onClick={() => escolher(f)}
                      disabled={baixandoId !== null}
                      title={`Usar esta foto — ${f.titulo}${f.largura ? ` (${f.largura}×${f.altura})` : ''}`}
                      className="relative block w-full aspect-square rounded-lg overflow-hidden border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 hover:ring-2 hover:ring-blue-500 transition-all cursor-pointer disabled:cursor-wait"
                    >
                      <img
                        src={f.miniatura}
                        alt={f.titulo}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                      {baixandoId === f.id && (
                        <span className="absolute inset-0 bg-white/70 dark:bg-stone-900/70 flex items-center justify-center">
                          <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
                        </span>
                      )}
                    </button>
                    <div className="flex items-center justify-between gap-1 mt-1 text-[10px] text-stone-500 dark:text-stone-400">
                      <span className="truncate" title={f.titulo}>
                        {f.origem || '—'}
                      </span>
                      {f.pagina && (
                        <a
                          href={f.pagina}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Abrir a página de origem"
                          className="shrink-0 hover:text-blue-600 dark:hover:text-blue-400"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {fotos.length > 0 && temMais && (
                <div className="flex justify-center mt-4">
                  <button
                    type="button"
                    onClick={() => buscar(consulta, pagina + 1)}
                    disabled={buscando}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold border border-stone-300 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {buscando && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Mais fotos</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
