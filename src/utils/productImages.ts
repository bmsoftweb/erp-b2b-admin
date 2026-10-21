/**
 * Normalização de imagens de produto — mesma regra aplicada no app cliente
 * (b2b-client, src/utils/productImages.ts).
 *
 * As fotos são gravadas pelo integrador no Vercel Blob Storage e a URI pública
 * fica em produtos.foto1_url..foto4_url. As colunas legadas produtos.foto1..foto4
 * (mediumtext) guardavam a imagem em base64 e seguem como fallback, exatamente
 * como o cliente faz no SQL: COALESCE(NULLIF(foto1_url, ''), foto1).
 */
export function normalizeProductImage(rawFoto?: string | null): string | null {
  if (!rawFoto) return null;
  const trimmed = String(rawFoto).trim();
  if (!trimmed || trimmed === 'null' || trimmed === 'undefined') return null;

  // Já é Data URI, URL remota (inclusive o Blob da Vercel) ou blob local
  if (
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('blob:')
  ) {
    return trimmed;
  }

  // Base64 puro: deduz o mime pela assinatura
  let mime = 'image/jpeg';
  if (trimmed.startsWith('/9j/')) {
    mime = 'image/jpeg';
  } else if (trimmed.startsWith('iVBORw0KGgo')) {
    mime = 'image/png';
  } else if (trimmed.startsWith('R0lGO')) {
    mime = 'image/gif';
  } else if (trimmed.startsWith('UklGR')) {
    mime = 'image/webp';
  } else if (trimmed.startsWith('PHN2Zy') || trimmed.startsWith('PD94bWw')) {
    mime = 'image/svg+xml';
  }

  return `data:${mime};base64,${trimmed}`;
}

/**
 * Valor efetivo de um campo de imagem: usa a coluna principal e, se vazia,
 * cai para a coluna de fallback declarada no metadado (o COALESCE do cliente).
 */
export function resolveImageValue(
  row: Record<string, any>,
  fieldName: string,
  fallbackField?: string,
): string | null {
  const principal = row?.[fieldName];
  if (principal !== null && principal !== undefined && String(principal).trim() !== '') {
    return normalizeProductImage(String(principal));
  }
  if (fallbackField) {
    return normalizeProductImage(row?.[fallbackField]);
  }
  return null;
}
