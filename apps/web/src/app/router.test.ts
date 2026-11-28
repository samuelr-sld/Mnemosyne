import { describe, expect, it } from 'vitest';
import { pathToRoute, readMemoryFragment, resolveAppRoute, resolveRoute, routeToPath } from './router';

describe('app/router (Home, Brain, Inbox + legacy redirects)', () => {
  it('resolves primary routes and canonical paths', () => {
    expect(resolveRoute('/')).toEqual({ route: 'home', canonicalPath: '/' });
    expect(resolveRoute('/brain')).toEqual({
      route: 'brain',
      canonicalPath: '/brain',
      brainView: 'constellation',
    });
    expect(resolveRoute('/inbox')).toEqual({ route: 'inbox', canonicalPath: '/inbox' });
    expect(pathToRoute('/inbox')).toBe('inbox');
    expect(pathToRoute('/brain')).toBe('brain');
    expect(routeToPath('home')).toBe('/');
    expect(routeToPath('brain')).toBe('/brain');
    expect(routeToPath('inbox')).toBe('/inbox');
  });

  it('redirects all legacy routes to Home or Brain with preserved intent', () => {
    expect(resolveRoute('/home')).toEqual({
      route: 'home',
      canonicalPath: '/',
      redirectedFrom: '/home',
    });
    expect(resolveRoute('/capture')).toEqual({
      route: 'home',
      canonicalPath: '/',
      redirectedFrom: '/capture',
      homeIntent: 'capture',
    });
    expect(resolveRoute('/ask')).toEqual({
      route: 'home',
      canonicalPath: '/',
      redirectedFrom: '/ask',
      homeIntent: 'ask',
    });
    expect(resolveRoute('/vault')).toEqual({
      route: 'brain',
      canonicalPath: '/brain',
      redirectedFrom: '/vault',
      brainView: 'list',
    });
    expect(resolveRoute('/synthesize')).toEqual({
      route: 'brain',
      canonicalPath: '/brain',
      redirectedFrom: '/synthesize',
      brainView: 'constellation',
      brainIntent: 'synthesize',
    });
    expect(resolveRoute('/constellation')).toEqual({
      route: 'brain',
      canonicalPath: '/brain',
      redirectedFrom: '/constellation',
      brainView: 'constellation',
    });
  });

  it('resolves programmatic navigate targets for both primary and legacy route names', () => {
    expect(resolveAppRoute('vault').brainView).toBe('list');
    expect(resolveAppRoute('capture').homeIntent).toBe('capture');
    expect(resolveAppRoute('synthesize').brainIntent).toBe('synthesize');
    expect(routeToPath('vault')).toBe('/brain');
    expect(routeToPath('capture')).toBe('/');
  });

  it('parses #memory=<id> deep-link hash fragments cleanly', () => {
    expect(readMemoryFragment('#memory=mem-42')).toBe('mem-42');
    expect(readMemoryFragment('#memory=mem%2042')).toBe('mem 42');
    expect(readMemoryFragment('#q=hello')).toBeNull();
    expect(readMemoryFragment('')).toBeNull();
  });
});
