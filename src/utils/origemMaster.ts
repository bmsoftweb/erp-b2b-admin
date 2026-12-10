// B2B aberto pelo BM-Master (entrada automática, /api/entrar → /?master=1): ao Sair, fecha a aba do Master em
// vez de ir para o login. Marca guardada no sessionStorage desta aba; aberto direto, o Sair segue normal.
const CHAVE = 'bm_origem_master';
const CHAVE_TELA = 'bm_tela_inicial';

try {
  const url = new URL(window.location.href);
  if (url.searchParams.get('master') === '1') {
    sessionStorage.setItem(CHAVE, '1');
    const tela = url.searchParams.get('tela');
    // Cada entrada pelo Master troca a tela inicial (sem tela pedida, apaga a anterior)
    if (tela && /^[a-z0-9_]{1,40}$/.test(tela)) sessionStorage.setItem(CHAVE_TELA, tela);
    else sessionStorage.removeItem(CHAVE_TELA);
    url.searchParams.delete('master');
    url.searchParams.delete('tela');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }
} catch {
  // sem storage: o Sair vai para o login
}

/**
 * Opção do menu pedida pelo Master (card de tela do organograma: /api/entrar?ir=/<opção> → ?tela=<opção>): a tela
 * começa nela; sem pedido, a padrão. Só lê (o React pode chamar o valor inicial duas vezes): quem troca é a entrada.
 */
export function telaInicial(padrao: string): string {
  try {
    return sessionStorage.getItem(CHAVE_TELA) || padrao;
  } catch {
    return padrao;
  }
}

/**
 * Depois do logout: dentro do Master (iframe) pede para ele fechar a aba; numa aba do navegador aberta pelo Master,
 * fecha a aba. Devolve false quando o B2B não veio do Master.
 */
export function fecharNoMaster(): boolean {
  try {
    if (sessionStorage.getItem(CHAVE) !== '1') return false;
  } catch {
    return false;
  }
  if (window.parent !== window) {
    window.parent.postMessage({ tipo: 'bm:fechar-modulo' }, '*'); // sem dado sigiloso: só o pedido de fechar
    return true;
  }
  // Aba do navegador aberta pelo Master: fecha; se o navegador não deixar, o chamador segue para o login
  if (window.opener) window.close();
  return false;
}
