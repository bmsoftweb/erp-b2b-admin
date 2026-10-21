import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, ExternalLink, ImageOff } from 'lucide-react';

interface ImageModalProps {
  src: string;
  titulo: string;
  onClose: () => void;
}

/** Visualização ampliada de uma imagem; fecha no X, com Esc ou clicando fora */
export const ImageModal: React.FC<ImageModalProps> = ({ src, titulo, onClose }) => {
  const [falhou, setFalhou] = useState(false);
  const [dimensoes, setDimensoes] = useState<string | null>(null);
  const ehBase64 = src.startsWith('data:');

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', aoTeclar);
    return () => document.removeEventListener('keydown', aoTeclar);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 sm:p-8">
      <div className="fixed inset-0 bg-stone-950/80 backdrop-blur-xs" onClick={onClose} aria-hidden="true" />

      <div className="relative z-10 max-w-4xl w-full max-h-full flex flex-col bg-white dark:bg-stone-900 rounded-2xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-stone-200 dark:border-stone-800 shrink-0">
          <div className="min-w-0">
            <div className="text-sm font-bold text-stone-900 dark:text-stone-100 truncate">{titulo}</div>
            <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate font-mono">
              {dimensoes ? `${dimensoes} • ` : ''}
              {ehBase64 ? 'imagem em base64 (legado)' : src}
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {!ehBase64 && (
              <a
                href={src}
                target="_blank"
                rel="noopener noreferrer"
                title="Abrir em nova guia"
                className="p-1.5 rounded-lg text-stone-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:text-blue-400 dark:hover:bg-blue-950/40 transition-colors"
              >
                <ExternalLink className="w-4 h-4" />
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              title="Fechar (Esc)"
              className="p-1.5 rounded-lg text-stone-400 hover:text-stone-900 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-auto flex items-center justify-center bg-stone-100 dark:bg-stone-950 p-4">
          {falhou ? (
            <div className="flex flex-col items-center gap-2 py-16 text-stone-400">
              <ImageOff className="w-8 h-8" />
              <span className="text-xs">Não foi possível carregar a imagem.</span>
            </div>
          ) : (
            <img
              src={src}
              alt={titulo}
              className="max-w-full max-h-[75vh] object-contain"
              onLoad={(e) => {
                const img = e.currentTarget;
                setDimensoes(`${img.naturalWidth}×${img.naturalHeight}px`);
              }}
              onError={() => setFalhou(true)}
            />
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
