// Preferências do login neste navegador (localStorage): "Manter Conectado", último usuário e senha lembrada.
const CHAVE_MANTER = 'b2b_admin_manter';
const CHAVE_LOGIN = 'b2b_admin_ultimo_login';
const CHAVE_LEMBRETE = 'b2b_admin_lembrete';

/** O acesso ao storage pode lançar exceção (modo privado, bloqueio de cookies) */
function seguro<T>(fn: () => T, padrao: T): T {
  try {
    return fn();
  } catch {
    return padrao;
  }
}

/** Última escolha do "Manter Conectado" (o toggle do login começa nela) */
export const manterConectado = () => seguro(() => localStorage.getItem(CHAVE_MANTER) === '1', false);

export const escolherManter = (v: boolean) => seguro(() => localStorage.setItem(CHAVE_MANTER, v ? '1' : '0'), undefined);

/** Último usuário que entrou neste navegador: o login já vem com ele (o navegador embutido não guarda senhas) */
export const ultimoLogin = () => seguro(() => localStorage.getItem(CHAVE_LOGIN) || '', '');

export const guardarLogin = (login: string) => seguro(() => localStorage.setItem(CHAVE_LOGIN, login), undefined);

/**
 * Senha lembrada: o que o servidor devolve no login (a senha cifrada por ele, presa ao login). Não se lê aqui; o login
 * manda isto no lugar da senha. Some ao entrar com outra senha ou quando o servidor recusar.
 */
export const lembreteDe = (login: string): string =>
  seguro(() => {
    const l = JSON.parse(localStorage.getItem(CHAVE_LEMBRETE) || 'null') as { login: string; lembrete: string } | null;
    return l && l.login === login.trim().toLowerCase() ? l.lembrete : '';
  }, '');

export function guardarLembrete(login: string, lembrete: string | null) {
  seguro(() => {
    if (lembrete) localStorage.setItem(CHAVE_LEMBRETE, JSON.stringify({ login: login.trim().toLowerCase(), lembrete }));
    else localStorage.removeItem(CHAVE_LEMBRETE);
    // Versão antiga: usuário e senha só em base64 (não é cifra)
    localStorage.removeItem('b2b_admin_lembrar_login');
  }, undefined);
}
