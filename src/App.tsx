import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  EmpresaAdmin,
  UsuarioAdmin,
  ResourceDef,
  DbConnectionStatus,
  DashboardData,
} from './types';
import {
  setEmpresaSessao,
  setUsuarioSessao,
  fetchResources,
  fetchDbStatus,
  fetchDashboard,
  invalidateOptions,
  validarSessao,
} from './services/api';
import { limparConfigListas } from './utils/configListas';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { LoginView } from './components/LoginView';
import { Dashboard } from './components/Dashboard';
import { CrudView } from './components/CrudView';
import { ThemeMode, getInitialTheme, applyTheme } from './utils/theme';
import { lerSessao, salvarSessao, limparSessao } from './utils/session';

export default function App() {
  // ----------------------------------------------------------
  // Tema claro / escuro
  // ----------------------------------------------------------
  const [theme, setTheme] = useState<ThemeMode>(() => getInitialTheme());

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  // ----------------------------------------------------------
  // Sessão administrativa (persistida no navegador)
  // ----------------------------------------------------------
  // localStorage quando "Lembrar neste dispositivo" foi marcado; sessionStorage caso contrário
  const [empresa, setEmpresa] = useState<EmpresaAdmin | null>(() => lerSessao().empresa);
  const [usuario, setUsuario] = useState<UsuarioAdmin | null>(() => lerSessao().usuario);

  // O empresa_id precisa acompanhar toda chamada da API
  useEffect(() => {
    setEmpresaSessao(empresa?.id ?? null);
    setUsuarioSessao(usuario?.id ?? null);
  }, [empresa?.id, usuario?.id]);

  // ----------------------------------------------------------
  // Navegação e estado geral
  // ----------------------------------------------------------
  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [resources, setResources] = useState<ResourceDef[]>([]);
  const [recordCounts, setRecordCounts] = useState<Record<string, number>>({});
  const [dbStatus, setDbStatus] = useState<DbConnectionStatus | null>(null);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [isDashboardLoading, setIsDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  const [refreshToken, setRefreshToken] = useState(0);
  const [createToken, setCreateToken] = useState(0);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  /** Motivo exibido na tela de login quando uma sessão salva é recusada */
  const [avisoLogin, setAvisoLogin] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  }, []);

  // Metadados dos recursos e saúde do banco
  useEffect(() => {
    if (!empresa) return;
    let alive = true;

    (async () => {
      try {
        const list = await fetchResources();
        if (alive) setResources(list);
      } catch (err) {
        console.warn('Falha ao carregar os metadados dos recursos:', err);
      }

      const status = await fetchDbStatus();
      if (alive) setDbStatus(status);
    })();

    return () => {
      alive = false;
    };
  }, [empresa?.id]);

  // Indicadores do painel
  const loadDashboard = useCallback(async () => {
    if (!empresa) return;
    setIsDashboardLoading(true);
    setDashboardError(null);
    try {
      const data = await fetchDashboard();
      setDashboard(data);
      // Alimenta os contadores exibidos na sidebar
      setRecordCounts((prev) => ({ ...prev, ...data.counts }));
    } catch (err: any) {
      setDashboardError(err.message || 'Falha ao carregar os indicadores.');
    } finally {
      setIsDashboardLoading(false);
    }
  }, [empresa?.id]);

  useEffect(() => {
    if (activeTab === 'dashboard') {
      loadDashboard();
      fetchDbStatus().then(setDbStatus);
    }
  }, [activeTab, loadDashboard, refreshToken]);

  const handleCountChange = useCallback((resourceName: string, total: number) => {
    setRecordCounts((prev) => (prev[resourceName] === total ? prev : { ...prev, [resourceName]: total }));
  }, []);

  const handleLogout = useCallback(() => {
    setUsuario(null);
    setEmpresa(null);
    setResources([]);
    setDashboard(null);
    setRecordCounts({});
    setActiveTab('dashboard');
    invalidateOptions();
    setEmpresaSessao(null);
    setUsuarioSessao(null);
    limparConfigListas();
    limparSessao();
  }, []);

  // Uma sessão guardada no navegador é conferida ao abrir o painel: o usuário pode ter
  // deixado de ser 'admin', ter sido desativado, ou a sessão ser de antes desta regra.
  useEffect(() => {
    if (!usuario || !empresa) return;
    let alive = true;
    setEmpresaSessao(empresa.id);
    setUsuarioSessao(usuario.id);
    validarSessao(usuario.id).then(({ valida, error }) => {
      if (alive && valida === false) {
        handleLogout();
        setAvisoLogin(error || 'Sua sessão expirou. Entre novamente.');
      }
    });
    return () => {
      alive = false;
    };
  }, [usuario?.id, empresa?.id, handleLogout]);

  const activeResource = useMemo(
    () => resources.find((r) => r.name === activeTab) || null,
    [resources, activeTab],
  );

  // ----------------------------------------------------------
  // 1. Tela de login
  // ----------------------------------------------------------
  if (!usuario || !empresa) {
    return (
      <LoginView
        avisoInicial={avisoLogin}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onLoginSuccess={(novoUsuario, novaEmpresa, lembrar) => {
          setEmpresaSessao(novaEmpresa.id);
          setUsuarioSessao(novoUsuario.id);
          setUsuario(novoUsuario);
          setEmpresa(novaEmpresa);
          setActiveTab('dashboard');
          salvarSessao(novoUsuario, novaEmpresa, lembrar);
          setAvisoLogin(null);
          showToast(`Bem-vindo, ${novoUsuario.nome}!`);
        }}
      />
    );
  }

  // ----------------------------------------------------------
  // 2. Painel administrativo
  // ----------------------------------------------------------
  const headerTitle = activeResource ? activeResource.label : 'Painel Administrativo';
  const headerSubtitle = activeResource
    ? activeResource.description
    : 'Indicadores gerais, saúde do banco de dados e atalhos de manutenção';

  return (
    <div className="h-screen overflow-hidden bg-stone-100/70 dark:bg-stone-950 text-stone-900 dark:text-stone-100 flex font-sans antialiased selection:bg-blue-600 selection:text-white">
      {/* Notificação */}
      {toastMessage && (
        <div className="fixed bottom-5 right-5 z-50 bg-stone-900 text-white text-xs font-semibold py-3 px-4 rounded-xl shadow-2xl border border-stone-800 flex items-center gap-2.5">
          <span className="w-2 h-2 rounded-full bg-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        resources={resources}
        recordCounts={recordCounts}
        usuario={usuario}
        onLogout={handleLogout}
        isOpenMobile={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <Header
          title={headerTitle}
          subtitle={headerSubtitle}
          empresa={empresa}
          usuario={usuario}
          dbStatus={dbStatus}
          onOpenMobileSidebar={() => setIsMobileSidebarOpen(true)}
          onRefresh={() => setRefreshToken((t) => t + 1)}
          onCreate={
            activeResource?.canCreate ? () => setCreateToken((t) => t + 1) : undefined
          }
          createLabel={activeResource ? `Novo ${activeResource.labelSingular}` : undefined}
          theme={theme}
          onToggleTheme={handleToggleTheme}
        />

        {/* As telas de CRUD ocupam toda a área útil, sem container centralizado */}
        {activeResource ? (
          <main className="flex-1 flex flex-col min-h-0 w-full">
            <CrudView
              key={activeResource.name}
              resource={activeResource}
              allResources={resources}
              refreshToken={refreshToken}
              createToken={createToken}
              onToast={showToast}
              onCountChange={handleCountChange}
              onNavigate={setActiveTab}
            />
          </main>
        ) : (
          <main className="flex-1 overflow-y-auto min-h-0 w-full">
            <div className="px-4 sm:px-6 lg:px-8 py-6">
              {activeTab === 'dashboard' ? (
                <Dashboard
                  empresa={empresa}
                  data={dashboard}
                  dbStatus={dbStatus}
                  isLoading={isDashboardLoading}
                  error={dashboardError}
                  onNavigate={setActiveTab}
                />
              ) : (
                /* Recurso ainda não carregado (metadados em trânsito) */
                <div className="py-24 text-center text-sm text-stone-500 dark:text-stone-400">
                  Carregando a estrutura da tela…
                </div>
              )}
            </div>

            <footer className="bg-white dark:bg-stone-900 border-t border-stone-200 dark:border-stone-800 text-stone-500 text-xs py-4 px-4">
              <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
                <div>
                  <strong>Painel Administrativo BM-B2B</strong> • Manutenção de Dados Corporativos
                </div>
                <div className="flex items-center gap-4">
                  <span>Isolamento por Empresa (Tenant)</span>
                  <span>•</span>
                  <span>Senhas em BCrypt</span>
                  <span>•</span>
                  <span>Auditoria de Status de Pedidos</span>
                </div>
              </div>
            </footer>
          </main>
        )}
      </div>
    </div>
  );
}
