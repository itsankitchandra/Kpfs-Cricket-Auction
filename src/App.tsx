import React, { useEffect, useState } from 'react';
import { ArrowLeft, LogOut, ShieldAlert } from 'lucide-react';
import { ToastProvider } from './context/ToastContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { CaptainProfileSetupScreen } from './components/CaptainProfileSetupScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginPage } from './pages/LoginPage';
import { PlayerRegisterPage } from './pages/PlayerRegisterPage';

const portalLoaders = {
  admin: () => import('./pages/AdminPortal').then(m => ({ default: m.AdminPortal })),
  captain: () => import('./pages/BidderPortal').then(m => ({ default: m.BidderPortal })),
  roulette: () => import('./pages/RouletteOperatorPortal').then(m => ({ default: m.RouletteOperatorPortal })),
};
const AdminPortal = React.lazy(portalLoaders.admin);
const BidderPortal = React.lazy(portalLoaders.captain);
const RouletteOperatorPortal = React.lazy(portalLoaders.roulette);
const ProjectorPage = React.lazy(() => import('./pages/ProjectorPage').then(m => ({ default: m.ProjectorPage })));

const ROLE_ALLOWED_ROUTES: Record<'admin' | 'roulette' | 'user', Set<string>> = {
  admin: new Set(['admin', 'projector', 'player-registration']),
  roulette: new Set(['roulette', 'projector', 'player-registration']),
  user: new Set(['captain', 'player-registration']),
};

const ROLE_CANONICAL_PATH: Record<'admin' | 'roulette' | 'user', string> = {
  admin: '/admin',
  roulette: '/roulette',
  user: '/captain',
};

const ROLE_LABEL: Record<'admin' | 'roulette' | 'user', string> = {
  admin: 'Admin Host',
  roulette: 'Roulette Handler',
  user: 'Team Captain',
};

const KNOWN_AUTH_LOGIN_PATHS = new Set(['admin', 'captain', 'roulette']);

function normalizeRouteToken(raw: string): string | null {
  const token = raw.trim().toLowerCase();
  if (!token || token === 'index.html' || token === 'login') return null;
  if (token === 'register' || token === 'player-registration') return 'player-registration';
  if (token === 'bidder' || token === 'captain') return 'captain';
  return token;
}

function getRequestedRoute(): string | null {
  if (typeof window === 'undefined') return null;
  const view = new URLSearchParams(window.location.search).get('view');
  if (view) return normalizeRouteToken(view);
  const path = window.location.pathname.replace(/^\/+|\/+$/g, '');
  return normalizeRouteToken(path);
}

const AccessDeniedScreen: React.FC<{
  title?: string;
  reason: string;
  showHomeButton?: boolean;
  onGoHome: () => void;
}> = ({ title = '403 • Access Denied', reason, showHomeButton = true, onGoHome }) => {
  const { signOut } = useAuth();
  return (
    <div className="min-h-screen stadium-bg flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-[460px] glass-card rounded-3xl border border-rose-500/40 p-7 text-center shadow-2xl space-y-5">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-rose-500/40 bg-rose-500/15 text-rose-400">
          <ShieldAlert className="h-7 w-7" />
        </div>
        <div className="space-y-1.5">
          <h1 className="font-geo text-2xl font-extrabold uppercase text-white">{title}</h1>
          <p className="text-xs text-slate-300 leading-relaxed">{reason}</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
          {showHomeButton && (
            <button
              type="button"
              onClick={onGoHome}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl kpfs-gradient px-4 py-2.5 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110"
            >
              <ArrowLeft className="h-4 w-4" />
              Go to My Portal
            </button>
          )}
          <button
            type="button"
            onClick={() => void signOut()}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-bold text-slate-200 hover:bg-white/10"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
};

const AppRouter: React.FC = () => {
  const { profile, loading } = useAuth();
  const [, setRouteVersion] = useState(0);

  useEffect(() => {
    const onPop = () => setRouteVersion((v) => v + 1);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const requestedRoute = getRequestedRoute();

  const signedIn = Boolean(profile);
  useEffect(() => {
    // Download portal code while Supabase checks the session or the user is still typing a password.
    const portal =
      requestedRoute === 'admin' || requestedRoute === 'captain' || requestedRoute === 'roulette'
        ? requestedRoute
        : null;
    if (portal) {
      void portalLoaders[portal]().catch(() => {});
      return undefined;
    }
    if (requestedRoute !== null || signedIn) return undefined;
    const timer = window.setTimeout(() => {
      for (const load of Object.values(portalLoaders)) void load().catch(() => {});
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [requestedRoute, signedIn]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Normalize canonical public URLs (preserving query params like ?name, ?email, ?theme; dropping legacy ?view=)
    if (requestedRoute === 'player-registration' || requestedRoute === 'projector') {
      const targetPath = `/${requestedRoute}`;
      const params = new URLSearchParams(window.location.search);
      if (window.location.pathname !== targetPath || params.has('view')) {
        params.delete('view');
        const qs = params.toString();
        window.history.replaceState(null, '', `${targetPath}${qs ? `?${qs}` : ''}${window.location.hash}`);
        setRouteVersion((v) => v + 1);
      }
      return;
    }

    if (loading) return;

    if (!profile) {
      if (requestedRoute === null && window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase() === 'login') {
        window.history.replaceState(null, '', `/${window.location.search}${window.location.hash}`);
        setRouteVersion((v) => v + 1);
      } else if (requestedRoute === 'captain' && window.location.pathname !== '/captain') {
        window.history.replaceState(null, '', `/captain${window.location.search}${window.location.hash}`);
        setRouteVersion((v) => v + 1);
      }
      return;
    }

    const canonicalPath = ROLE_CANONICAL_PATH[profile.role];
    const allowed = ROLE_ALLOWED_ROUTES[profile.role];
    if (
      requestedRoute === null ||
      (allowed?.has(requestedRoute) && requestedRoute !== 'projector' && requestedRoute !== 'player-registration')
    ) {
      const params = new URLSearchParams(window.location.search);
      params.delete('invite');
      params.delete('view');
      const qs = params.toString();
      const targetSearch = qs ? `?${qs}` : '';
      if (window.location.pathname !== canonicalPath || window.location.search !== targetSearch) {
        window.history.replaceState(null, '', `${canonicalPath}${targetSearch}${window.location.hash}`);
        setRouteVersion((v) => v + 1);
      }
    }
  }, [requestedRoute, loading, profile?.id, profile?.role]);

  // Public Shareable Views (Projector Big-Screen & Player Registration — no login required)
  if (requestedRoute === 'projector') {
    return <ProjectorPage />;
  }
  if (requestedRoute === 'player-registration') {
    return <PlayerRegisterPage />;
  }

  if (loading) {
    return (
      <div className="min-h-screen stadium-bg flex items-center justify-center text-slate-400 text-sm">
        Initializing KPFS Auction Session...
      </div>
    );
  }

  // Unauthenticated users cannot open unauthorized/custom routes directly; known role login paths show clean sign-in
  if (!profile) {
    const accessNotice =
      requestedRoute && !KNOWN_AUTH_LOGIN_PATHS.has(requestedRoute)
        ? `Sign in with an authorized account to access "/${requestedRoute}". Direct URL access is disabled.`
        : null;
    return <LoginPage accessNotice={accessNotice} />;
  }

  const returnToAuthorizedHome = () => {
    window.history.replaceState(null, '', ROLE_CANONICAL_PATH[profile.role]);
    setRouteVersion((v) => v + 1);
  };

  if (!profile.approved) {
    return (
      <AccessDeniedScreen
        title="Account Not Authorized"
        reason="Your account is pending approval or has been deactivated by the Admin Host."
        showHomeButton={false}
        onGoHome={returnToAuthorizedHome}
      />
    );
  }

  // Enforce strict URL + Role matrix: changing words in the URL cannot escalate or switch roles
  if (requestedRoute !== null) {
    const allowed = ROLE_ALLOWED_ROUTES[profile.role];
    if (!allowed || !allowed.has(requestedRoute)) {
      return (
        <AccessDeniedScreen
          reason={`Your signed-in role (${ROLE_LABEL[profile.role]}) does not have permission to access "/${requestedRoute}".`}
          onGoHome={returnToAuthorizedHome}
        />
      );
    }
  }

  // Strict role-based default portal separation
  if (profile.role === 'admin') {
    return <AdminPortal />;
  }
  if (profile.role === 'roulette') {
    return <RouletteOperatorPortal />;
  }

  if (profile.role === 'user' && profile.profileCompleted === false) {
    return <CaptainProfileSetupScreen />;
  }

  return <BidderPortal />;
};

export function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <ErrorBoundary fullScreen>
            <React.Suspense fallback={<div className="min-h-screen stadium-bg grid place-items-center text-slate-400">Loading portal...</div>}>
              <AppRouter />
            </React.Suspense>
          </ErrorBoundary>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

export default App;
