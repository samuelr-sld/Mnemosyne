import { useCallback, useEffect, useState } from 'react';

export type PrimaryRoute = 'home' | 'brain' | 'inbox';
export type LegacyAppRoute = 'capture' | 'vault' | 'ask' | 'synthesize' | 'constellation';
export type AppRoute = PrimaryRoute | LegacyAppRoute;

export type HomeIntent = 'ask' | 'capture';
export type BrainViewMode = 'constellation' | 'list';
export type BrainIntent = 'synthesize';

export interface PrimaryRouteMeta {
  id: PrimaryRoute;
  path: string;
  label: string;
  description: string;
}

export const PRIMARY_ROUTES: PrimaryRouteMeta[] = [
  {
    id: 'home',
    path: '/',
    label: 'Home',
    description: 'Ask your memory or capture something new',
  },
  {
    id: 'brain',
    path: '/brain',
    label: 'Brain',
    description: 'Explore your memory map, list, and synthesis',
  },
  {
    id: 'inbox',
    path: '/inbox',
    label: 'Inbox',
    description: 'Extension captures waiting for your memory',
  },
];

export interface RouteMeta {
  id: LegacyAppRoute | 'inbox';
  path: string;
  label: string;
  description: string;
}

/**
 * Legacy route table kept aligned with firebase.json hosting rewrites
 * (tools/model-files.test.ts verifies every path here exists in firebase.json).
 * BE adds /brain and /home rewrites separately.
 */
export const ROUTES: RouteMeta[] = [
  { id: 'capture', path: '/capture', label: 'Capture', description: 'Redirects to Home capture' },
  { id: 'vault', path: '/vault', label: 'Vault', description: 'Redirects to Brain list view' },
  { id: 'inbox', path: '/inbox', label: 'Inbox', description: 'Extension outbox captures with provenance' },
  { id: 'ask', path: '/ask', label: 'Ask', description: 'Redirects to Home ask' },
  { id: 'synthesize', path: '/synthesize', label: 'Synthesize', description: 'Redirects to Brain synthesis' },
  { id: 'constellation', path: '/constellation', label: 'Constellation', description: 'Redirects to Brain map' },
];

export interface ResolvedRoute {
  route: PrimaryRoute;
  canonicalPath: string;
  redirectedFrom?: string;
  homeIntent?: HomeIntent;
  brainView?: BrainViewMode;
  brainIntent?: BrainIntent;
}

export function resolveRoute(pathname: string): ResolvedRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  switch (clean) {
    case '/':
      return { route: 'home', canonicalPath: '/' };
    case '/home':
      return { route: 'home', canonicalPath: '/', redirectedFrom: '/home' };
    case '/capture':
      return { route: 'home', canonicalPath: '/', redirectedFrom: '/capture', homeIntent: 'capture' };
    case '/ask':
      return { route: 'home', canonicalPath: '/', redirectedFrom: '/ask', homeIntent: 'ask' };
    case '/brain':
      return { route: 'brain', canonicalPath: '/brain', brainView: 'constellation' };
    case '/vault':
      return {
        route: 'brain',
        canonicalPath: '/brain',
        redirectedFrom: '/vault',
        brainView: 'list',
      };
    case '/synthesize':
      return {
        route: 'brain',
        canonicalPath: '/brain',
        redirectedFrom: '/synthesize',
        brainView: 'constellation',
        brainIntent: 'synthesize',
      };
    case '/constellation':
      return {
        route: 'brain',
        canonicalPath: '/brain',
        redirectedFrom: '/constellation',
        brainView: 'constellation',
      };
    case '/inbox':
      return { route: 'inbox', canonicalPath: '/inbox' };
    default:
      return { route: 'home', canonicalPath: '/', redirectedFrom: clean };
  }
}

export function resolveAppRoute(target: AppRoute): ResolvedRoute {
  switch (target) {
    case 'home':
      return { route: 'home', canonicalPath: '/' };
    case 'capture':
      return { route: 'home', canonicalPath: '/', homeIntent: 'capture' };
    case 'ask':
      return { route: 'home', canonicalPath: '/', homeIntent: 'ask' };
    case 'brain':
    case 'constellation':
      return { route: 'brain', canonicalPath: '/brain', brainView: 'constellation' };
    case 'vault':
      return { route: 'brain', canonicalPath: '/brain', brainView: 'list' };
    case 'synthesize':
      return {
        route: 'brain',
        canonicalPath: '/brain',
        brainView: 'constellation',
        brainIntent: 'synthesize',
      };
    case 'inbox':
      return { route: 'inbox', canonicalPath: '/inbox' };
  }
}

export function pathToRoute(pathname: string): PrimaryRoute {
  return resolveRoute(pathname).route;
}

export function routeToPath(route: AppRoute): string {
  return resolveAppRoute(route).canonicalPath;
}

function readAskFragment(hash: string = window.location.hash): string {
  if (!hash.startsWith('#q=')) {
    return '';
  }
  try {
    return decodeURIComponent(hash.slice(3)).slice(0, 2000);
  } catch {
    return '';
  }
}

export function readMemoryFragment(hash: string = window.location.hash): string | null {
  if (!hash.startsWith('#memory=')) {
    return null;
  }
  try {
    const id = decodeURIComponent(hash.slice(8)).trim();
    return id ? id.slice(0, 128) : null;
  } catch {
    return null;
  }
}

export function useAppRouter() {
  const [initialResolved] = useState<ResolvedRoute>(() => resolveRoute(window.location.pathname));
  const [route, setRoute] = useState<PrimaryRoute>(initialResolved.route);
  const [initialAskQuery, setInitialAskQuery] = useState<string>(() => readAskFragment());
  const [initialMemoryId, setInitialMemoryId] = useState<string | null>(() =>
    readMemoryFragment()
  );
  const [homeIntent, setHomeIntent] = useState<HomeIntent | undefined>(initialResolved.homeIntent);
  const [brainView, setBrainView] = useState<BrainViewMode>(
    initialResolved.brainView ?? 'constellation'
  );
  const [brainIntent, setBrainIntent] = useState<BrainIntent | undefined>(
    initialResolved.brainIntent
  );

  useEffect(() => {
    if (initialResolved.redirectedFrom) {
      const nextUrl =
        initialResolved.canonicalPath + window.location.search + window.location.hash;
      window.history.replaceState(null, '', nextUrl);
    }
  }, [initialResolved]);

  useEffect(() => {
    const onPopState = () => {
      const resolved = resolveRoute(window.location.pathname);
      setRoute(resolved.route);
      if (resolved.homeIntent) {
        setHomeIntent(resolved.homeIntent);
      }
      if (resolved.brainView) {
        setBrainView(resolved.brainView);
      }
      if (resolved.brainIntent) {
        setBrainIntent(resolved.brainIntent);
      }
      if (resolved.redirectedFrom) {
        const nextUrl = resolved.canonicalPath + window.location.search + window.location.hash;
        window.history.replaceState(null, '', nextUrl);
      }
      const frag = readAskFragment();
      if (frag) {
        setInitialAskQuery(frag);
      }
      const memFrag = readMemoryFragment();
      if (memFrag) {
        setInitialMemoryId(memFrag);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const applyResolved = useCallback((resolved: ResolvedRoute, replace: boolean, hash = '') => {
    const targetPath = resolved.canonicalPath + hash;
    if (window.location.pathname + window.location.hash !== targetPath) {
      if (replace) {
        window.history.replaceState(null, '', targetPath);
      } else {
        window.history.pushState(null, '', targetPath);
      }
    }
    setRoute(resolved.route);
    setHomeIntent(resolved.homeIntent);
    if (resolved.brainView) {
      setBrainView(resolved.brainView);
    }
    setBrainIntent(resolved.brainIntent);
    const askFrag = readAskFragment(hash);
    if (askFrag) {
      setInitialAskQuery(askFrag);
    }
  }, []);

  const navigate = useCallback(
    (nextRoute: AppRoute, hash = '') => {
      applyResolved(resolveAppRoute(nextRoute), false, hash);
    },
    [applyResolved]
  );

  const replaceRoute = useCallback(
    (nextRoute: AppRoute, hash = '') => {
      applyResolved(resolveAppRoute(nextRoute), true, hash);
    },
    [applyResolved]
  );

  const clearAskFragment = useCallback(() => {
    setInitialAskQuery('');
    if (window.location.hash.startsWith('#q=')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }, []);

  const clearMemoryFragment = useCallback(() => {
    setInitialMemoryId(null);
    if (window.location.hash.startsWith('#memory=')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }, []);

  const clearHomeIntent = useCallback(() => setHomeIntent(undefined), []);
  const clearBrainIntent = useCallback(() => setBrainIntent(undefined), []);

  return {
    route,
    navigate,
    replaceRoute,
    initialAskQuery,
    clearAskFragment,
    initialMemoryId,
    clearMemoryFragment,
    homeIntent,
    clearHomeIntent,
    brainView,
    setBrainView,
    brainIntent,
    clearBrainIntent,
  };
}
