import { useCallback, useEffect, useState } from 'react';

export type AppRoute = 'capture' | 'vault' | 'inbox' | 'ask' | 'synthesize' | 'constellation';

export interface RouteMeta {
  id: AppRoute;
  path: string;
  label: string;
  description: string;
}

export const ROUTES: RouteMeta[] = [
  { id: 'capture', path: '/capture', label: 'Capture', description: 'Ingest notes, code, files, and links locally' },
  { id: 'vault', path: '/vault', label: 'Vault', description: 'Inspect Shield detections, badges, and flags' },
  { id: 'inbox', path: '/inbox', label: 'Inbox', description: 'Extension outbox captures with provenance' },
  { id: 'ask', path: '/ask', label: 'Ask', description: 'Nano-first local Q&A and Trace strip' },
  { id: 'synthesize', path: '/synthesize', label: 'Synthesize', description: 'Gated cloud synthesis and Safe Copy' },
  { id: 'constellation', path: '/constellation', label: 'Constellation', description: 'Memory graph and channel links' },
];

export function pathToRoute(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/capture') {
    return 'capture';
  }
  const match = ROUTES.find((r) => r.path === clean);
  return match ? match.id : 'capture';
}

export function routeToPath(route: AppRoute): string {
  const match = ROUTES.find((r) => r.id === route);
  return match ? match.path : '/capture';
}

function readAskFragment(): string {
  const hash = window.location.hash;
  if (!hash.startsWith('#q=')) {
    return '';
  }
  try {
    return decodeURIComponent(hash.slice(3)).slice(0, 2000);
  } catch {
    return '';
  }
}

export function useAppRouter() {
  const [route, setRoute] = useState<AppRoute>(() => pathToRoute(window.location.pathname));
  const [initialAskQuery, setInitialAskQuery] = useState<string>(() => readAskFragment());

  useEffect(() => {
    const onPopState = () => {
      setRoute(pathToRoute(window.location.pathname));
      const frag = readAskFragment();
      if (frag) {
        setInitialAskQuery(frag);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((nextRoute: AppRoute) => {
    const targetPath = routeToPath(nextRoute);
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
    setRoute(nextRoute);
  }, []);

  const replaceRoute = useCallback((nextRoute: AppRoute) => {
    const targetPath = routeToPath(nextRoute);
    if (window.location.pathname !== targetPath) {
      window.history.replaceState(null, '', targetPath);
    }
    setRoute(nextRoute);
  }, []);

  const clearAskFragment = useCallback(() => {
    setInitialAskQuery('');
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }, []);

  return { route, navigate, replaceRoute, initialAskQuery, clearAskFragment };
}
