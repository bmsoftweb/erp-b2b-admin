import React, { useState } from 'react';
import {
  Building2,
  Lock,
  ArrowRight,
  AlertCircle,
  Eye,
  EyeOff,
  CheckCircle,
  Mail,
} from 'lucide-react';
import { EmpresaAdmin, UsuarioAdmin } from '../types';
import { cleanCNPJ, maskCNPJ } from '../utils/formatters';
import { ThemeMode } from '../utils/theme';
import { ThemeToggle } from './ThemeToggle';
import { Toggle } from './Toggle';
import { adminLogin } from '../services/api';
import { INPUT_CLASS_LG, LABEL_CLASS } from '../utils/formStyles';
import { lerLembrete, salvarLembrete, limparLembrete } from '../utils/session';

interface LoginViewProps {
  /** Mensagem mostrada ao abrir a tela, ex.: sessão recusada pelo servidor */
  avisoInicial?: string | null;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
  /** lembrar = "Lembrar neste dispositivo" marcado */
  onLoginSuccess: (usuario: UsuarioAdmin, empresa: EmpresaAdmin, lembrar: boolean) => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  avisoInicial,
  theme = 'light',
  onToggleTheme,
  onLoginSuccess,
}) => {
  // Um lembrete salvo pré-preenche CNPJ e e-mail e já deixa a opção marcada
  const [lembrete] = useState(() => lerLembrete());
  const [cnpj, setCnpj] = useState(() => (lembrete ? maskCNPJ(lembrete.cnpj) : ''));
  const [usuarioEmail, setUsuarioEmail] = useState(() => lembrete?.email ?? '');
  const [lembrar, setLembrar] = useState(() => Boolean(lembrete));
  const [senha, setSenha] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(avisoInicial ?? null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const handleCnpjChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setCnpj(maskCNPJ(e.target.value));
    setErrorMessage(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = cleanCNPJ(cnpj);
    const emailLimpo = usuarioEmail.trim().toLowerCase();

    if (cleaned.length !== 14) {
      setErrorMessage('Informe o CNPJ completo da empresa (14 dígitos).');
      return;
    }
    if (!emailLimpo) {
      setErrorMessage('Informe o seu usuário / e-mail cadastrado.');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setInfoMessage(null);

    try {
      const data = await adminLogin({ cnpj: cleaned, email: emailLimpo, senha });

      // Só guarda os dados de acesso depois de um login válido
      if (lembrar) salvarLembrete({ cnpj: cleaned, email: emailLimpo });
      else limparLembrete();

      if (data.primeiroAcesso) {
        setInfoMessage(data.message || 'Senha cadastrada com sucesso via bcrypt.');
        setTimeout(() => onLoginSuccess(data.usuario, data.empresa, lembrar), 900);
        return;
      }

      onLoginSuccess(data.usuario, data.empresa, lembrar);
    } catch (err: any) {
      setErrorMessage(err.message || 'Não foi possível validar o acesso. Tente novamente.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-stone-100 dark:bg-stone-950 flex flex-col items-center p-4 sm:p-6 select-none relative">
      {onToggleTheme && (
        <div className="absolute top-4 right-4 z-20">
          <ThemeToggle theme={theme} onToggle={onToggleTheme} variant="login" />
        </div>
      )}

      <div className="w-full max-w-md my-auto">
        {/* Identidade visual */}
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center h-14 px-6 min-w-20 rounded-2xl bg-blue-700 text-white font-black text-xl tracking-widest shadow-lg shadow-blue-700/20 mb-3 border border-blue-600">
            ADMIN
          </div>

          <div>
            <h1 className="text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
              Painel Administrativo BM-B2B
            </h1>
          </div>
        </div>

        {/* Formulário */}
        <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl shadow-xl p-6 sm:p-8">
          <div className="mb-5">
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">Acesso Restrito</h2>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
              Informe o CNPJ da sua empresa, seu usuário administrador e a senha
            </p>
          </div>

          {errorMessage && (
            <div className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{errorMessage}</span>
            </div>
          )}

          {infoMessage && (
            <div className="mb-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 flex items-start gap-2.5 text-xs text-emerald-700 dark:text-emerald-300">
              <CheckCircle className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{infoMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* 1. CNPJ da EMPRESA (tenant), não do cliente comprador */}
            <div>
              <label
                htmlFor="input-login-cnpj"
                className={`block ${LABEL_CLASS} mb-1.5`}
              >
                CNPJ da Empresa
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-stone-400">
                  <Building2 className="w-4 h-4" />
                </div>
                <input
                  id="input-login-cnpj"
                  type="text"
                  value={cnpj}
                  onChange={handleCnpjChange}
                  placeholder="00.000.000/0000-00"
                  maxLength={18}
                  autoComplete="username"
                  required
                  className={`${INPUT_CLASS_LG} w-full font-mono pl-10`}
                />
              </div>
            </div>

            {/* 2. Usuário */}
            <div>
              <label
                htmlFor="input-login-usuario"
                className={`block ${LABEL_CLASS} mb-1.5`}
              >
                Usuário / E-mail
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-stone-400">
                  <Mail className="w-4 h-4" />
                </div>
                <input
                  id="input-login-usuario"
                  type="email"
                  value={usuarioEmail}
                  onChange={(e) => {
                    setUsuarioEmail(e.target.value);
                    setErrorMessage(null);
                  }}
                  placeholder="ex: admin@suaempresa.com.br"
                  autoComplete="email"
                  required
                  className={`${INPUT_CLASS_LG} w-full pl-10`}
                />
              </div>
            </div>

            {/* 3. Senha */}
            <div>
              <label
                htmlFor="input-login-senha"
                className={`block ${LABEL_CLASS} mb-1.5`}
              >
                Senha
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-stone-400">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  id="input-login-senha"
                  type={showPassword ? 'text' : 'password'}
                  value={senha}
                  onChange={(e) => {
                    setSenha(e.target.value);
                    setErrorMessage(null);
                  }}
                  placeholder="Digite sua senha de acesso"
                  autoComplete="current-password"
                  required
                  className={`${INPUT_CLASS_LG} w-full pl-10 pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 cursor-pointer"
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <Toggle
              id="input-login-lembrar"
              checked={lembrar}
              onChange={setLembrar}
              size="sm"
              label="Lembrar neste dispositivo"
              title="Mantém a sessão ativa ao fechar o navegador e preenche o CNPJ e o e-mail no próximo acesso. A senha nunca é guardada."
            />

            <button
              id="btn-login-submit"
              type="submit"
              disabled={isLoading}
              className="w-full mt-2 flex items-center justify-center gap-2 bg-blue-700 hover:bg-blue-800 active:bg-blue-900 text-white font-semibold py-3 px-4 rounded-xl text-sm transition-all shadow-md shadow-blue-700/20 disabled:opacity-50 cursor-pointer"
            >
              {isLoading ? (
                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <>
                  <span>Entrar no Painel</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
