/**
 * Prepara a foto do produto antes do upload, reduzida para caber em 400×400 em JPEG
 * (RedimensionarFoto em uIntegraCore.pas):
 *  - reduz para caber na caixa de 400×400 pelo lado que estoura primeiro;
 *  - nunca amplia;
 *  - JPEG que já cabe vai com os bytes originais, sem recompactar;
 *  - o resto vira JPEG qualidade 90, com fundo branco (JPEG não tem transparência).
 */

export const LARGURA_MAX_FOTO = 400;
export const ALTURA_MAX_FOTO = 400;

function carregarImagem(arquivo: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(arquivo);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('O arquivo escolhido não é uma imagem que o navegador consiga abrir.'));
    };
    img.src = url;
  });
}

export async function prepararFotoProduto(
  arquivo: File,
  larguraMax = LARGURA_MAX_FOTO,
  alturaMax = ALTURA_MAX_FOTO,
): Promise<Blob> {
  if (!arquivo.type.startsWith('image/')) {
    throw new Error('Escolha um arquivo de imagem (JPG, PNG, WebP…).');
  }

  const img = await carregarImagem(arquivo);
  const largura = img.naturalWidth;
  const altura = img.naturalHeight;
  if (!largura || !altura) throw new Error('Imagem vazia ou em formato não reconhecido.');

  // Reduz pelo lado que estoura primeiro; nunca amplia
  let fator = 1;
  if (larguraMax > 0 && largura > larguraMax) fator = larguraMax / largura;
  if (alturaMax > 0 && altura > alturaMax) fator = Math.min(fator, alturaMax / altura);

  // Já cabe e já é JPEG: sobe os bytes originais
  if (fator >= 1 && arquivo.type === 'image/jpeg') return arquivo;

  const w = Math.max(1, Math.round(largura * fator));
  const h = Math.max(1, Math.round(altura * fator));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('O navegador não conseguiu processar a imagem.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Falha ao converter a imagem para JPEG.'))),
      'image/jpeg',
      0.9,
    );
  });
}
