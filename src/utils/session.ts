import { EmpresaAdmin, UsuarioAdmin } from '../types';

/**
 * Sessão do painel e opção "Lembrar neste dispositivo".
 *
 * - Marcada: a sessão fica no localStorage (sobrevive ao fechar o navegador) e o
 *   CNPJ e o e-mail são guardados para vir preenchidos no próximo login.
 * - Desmarcada: a sessão fica no sessionStorage (termina ao fechar o navegador) e
 *   nenhum dado de acesso é guardado.
 *
 * A senha nunca é armazenada.
 */

const SESSAO_USUARIO = 'admin_b2b_session_user';
const SESSAO_EMPRESA = 'admin_b2b_session_empresa';
const LEMBRETE = 'admin_b2b_lembrar_dispositivo';

export interface LembreteLogin {
  cnpj: string;
  email: string;
}

/** O acesso ao storage pode lançar exceção (modo privado, bloqueio de cookies) */
function seguro<T>(fn: () => T, padrao: T): T {
  try {
    return fn();
  } catch {
    return padrao;
  }
}

function lerJson<T>(chave: string): T | null {
  return seguro(() => {
    const bruto = localStorage.getItem(chave) ?? sessionStorage.getItem(chave);
    return bruto ? (JSON.parse(bruto) as T) : null;
  }, null);
}

export function lerSessao(): { usuario: UsuarioAdmin | null; empresa: EmpresaAdmin | null } {
  return {
    usuario: lerJson<UsuarioAdmin>(SESSAO_USUARIO),
    empresa: lerJson<EmpresaAdmin>(SESSAO_EMPRESA),
  };
}

export function salvarSessao(usuario: UsuarioAdmin, empresa: EmpresaAdmin, lembrar: boolean) {
  seguro(() => {
    const destino = lembrar ? localStorage : sessionStorage;
    const outro = lembrar ? sessionStorage : localStorage;
    destino.setItem(SESSAO_USUARIO, JSON.stringify(usuario));
    destino.setItem(SESSAO_EMPRESA, JSON.stringify(empresa));
    // Evita que sobre uma cópia no armazenamento que não foi escolhido
    outro.removeItem(SESSAO_USUARIO);
    outro.removeItem(SESSAO_EMPRESA);
  }, undefined);
}

export function limparSessao() {
  seguro(() => {
    for (const s of [localStorage, sessionStorage]) {
      s.removeItem(SESSAO_USUARIO);
      s.removeItem(SESSAO_EMPRESA);
    }
  }, undefined);
}

/** CNPJ e e-mail do último acesso com "Lembrar neste dispositivo" marcado */
export function lerLembrete(): LembreteLogin | null {
  return seguro(() => {
    const bruto = localStorage.getItem(LEMBRETE);
    return bruto ? (JSON.parse(bruto) as LembreteLogin) : null;
  }, null);
}

export function salvarLembrete(dados: LembreteLogin) {
  seguro(() => localStorage.setItem(LEMBRETE, JSON.stringify(dados)), undefined);
}

export function limparLembrete() {
  seguro(() => localStorage.removeItem(LEMBRETE), undefined);
}
