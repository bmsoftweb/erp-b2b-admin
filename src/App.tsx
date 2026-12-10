import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { EmpresaAdmin, UsuarioAdmin, ResourceDef, DbConnectionStatus, DashboardData } from './types';
import {
  fetchResources,
  fetchDbStatus,
  fetchDashboard,
  invalidateOptions,
  fetchSessao,
  sair,
  RodapeInfo,
} from './services/api';
import { fecharNoMaster, telaInicial } from './utils/origemMaster';
import { LoginView } from './components/LoginView';
import { limparConfigListas } from './utils/configListas';
import { Sidebar, opcaoLiberada, primeiraLiberada } from './components/Sidebar';
import { Header, RodapeSistema } from './components/Header';
import { Dashboard } from './components/Dashboard';
import { CrudView } from './components/CrudView';
import { ThemeMode, getInitialTheme, applyTheme } from './utils/theme';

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
  // Sessão: aberta pelo Master (/api/entrar) ou pela tela de login, guardada no cookie do servidor
  // ----------------------------------------------------------
  const [empresa, setEmpresa] = useState<EmpresaAdmin | null>(null);
  const [usuario, setUsuario] = useState<UsuarioAdmin | null>(null);
  const [rodape, setRodape] = useState<RodapeInfo | null>(null);
  /** Já conferiu a sessão no servidor (antes disso, "Carregando…"; depois, sem sessão, a tela de login) */
  const [sessaoConferida, setSessaoConferida] = useState(false);

  const carregarSessao = useCallback(async () => {
    const r = await fetchSessao();
    if (!('erro' in r)) {
      setUsuario(r.usuario);
      setEmpresa(r.empresa);
      setRodape(r.rodape);
    }
    setSessaoConferida(true);
  }, []);

  useEffect(() => {
    // Tira o ?tema= do endereço (o tema já foi aplicado)
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('tema')) {
        url.searchParams.delete('tema');
        window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      }
    } catch {
      // segue com o endereço como está
    }
    carregarSessao();
  }, [carregarSessao]);

  // ----------------------------------------------------------
  // Navegação e estado geral
  // ----------------------------------------------------------
  const [activeTab, setActiveTab] = useState<string>(() => telaInicial('dashboard'));
  const [resources, setResources] = useState<ResourceDef[]>([]);
  const [dbStatus, setDbStatus] = useState<DbConnectionStatus | null>(null);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [isDashboardLoading, setIsDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  const [refreshToken, setRefreshToken] = useState(0);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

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

  // Tela que o perfil do Master não libera (endereço, ?tela= ou estado): vai para a primeira liberada
  const telaLiberada = opcaoLiberada(usuario, activeTab);
  useEffect(() => {
    if (!telaLiberada) {
      const p = primeiraLiberada(usuario);
      if (p) setActiveTab(p);
    }
  }, [telaLiberada, usuario]);

  const handleCountChange = useCallback(() => {}, []);

  const handleLogout = useCallback(async () => {
    await sair();
    invalidateOptions();
    limparConfigListas();
    setUsuario(null);
    setEmpresa(null);
    setResources([]);
    setDashboard(null);
    setActiveTab('dashboard');
    // Aberto pelo Master: fecha a aba dele; senão, volta para a tela de login
    fecharNoMaster();
  }, []);

  const activeResource = useMemo(
    () => resources.find((r) => r.name === activeTab) || null,
    [resources, activeTab],
  );

  // ----------------------------------------------------------
  // 1. Sem sessão: tela de login (quem vem pelo Master já chega com a sessão aberta)
  // ----------------------------------------------------------
  if (!usuario || !empresa) {
    if (!sessaoConferida) {
      return (
        <div className="h-screen flex items-center justify-center bg-stone-100/70 dark:bg-stone-950 text-stone-600 dark:text-stone-300 text-sm px-4 text-center">
          Carregando…
        </div>
      );
    }
    return <LoginView theme={theme} onToggleTheme={handleToggleTheme} onEntrou={carregarSessao} />;
  }

  // ----------------------------------------------------------
  // 2. Painel administrativo
  // ----------------------------------------------------------
  const headerTitle = activeResource ? activeResource.label : 'Painel';
  const headerSubtitle = activeResource
    ? activeResource.description
    : 'Indicadores do portal B2B e atalhos de manutenção';

  return (
    <div className="min-h-screen bg-stone-100/70 dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-sans antialiased selection:bg-blue-600 selection:text-white">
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
        usuario={usuario}
        onLogout={handleLogout}
        theme={theme}
        onToggleTheme={handleToggleTheme}
      />

      <div className="lg:ml-[var(--larg-menu)] h-screen flex flex-col min-w-0 overflow-hidden">
        <Header
          titulo={headerTitle}
          subtitulo={headerSubtitle}
          empresaNome={empresa.nome_fantasia || empresa.razao_social}
          onRefresh={() => setRefreshToken((t) => t + 1)}
        />

        {/* As telas de CRUD ocupam toda a área útil, sem container centralizado */}
        {!telaLiberada ? (
          <main className="flex-1 flex items-center justify-center text-sm text-stone-500 dark:text-stone-400">
            {primeiraLiberada(usuario) ? 'Carregando…' : 'Nenhuma opção deste módulo liberada para o seu perfil'}
          </main>
        ) : activeResource ? (
          <main className="flex-1 flex flex-col min-h-0 w-full">
            <CrudView
              key={activeResource.name}
              resource={activeResource}
              allResources={resources}
              refreshToken={refreshToken}
              createToken={0}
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
          </main>
        )}

        <RodapeSistema info={rodape} filial={empresa.nome_fantasia || empresa.razao_social} />
      </div>
    </div>
  );
}
