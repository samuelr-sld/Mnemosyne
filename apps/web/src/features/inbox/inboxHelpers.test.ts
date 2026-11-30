import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InboxStatus, MemoryItem } from '@hybrid/contracts';
import { mockSanitized } from '@hybrid/shield/testing';
import { pathToRoute } from '../../app/router';
import { createMockServices, resetMockScenarios, updateMockScenarios } from '../../mocks';
import {
  countInboxCategories,
  filterInboxMemories,
  formatInboxTypeLabel,
  formatPendingBadge,
  formatSiteOrigin,
  getDecisionTitle,
  getInboxPreviewText,
  normalizeInboxMemories,
  safeReadInboxStatus,
  safeReadPendingDecisions,
  shouldShowInbox,
  shouldShowInboxRoute,
} from './inboxHelpers';

function makeMemory(overrides: Partial<MemoryItem> & { id: string }): MemoryItem {
  return {
    type: 'selection',
    title: 'Sample clip',
    rawText: 'Sample raw',
    sanitizedText: mockSanitized('Sample sanitized'),
    protection: 'full',
    injectionFlag: false,
    provenance: {
      channel: 'extension',
      siteUrl: 'https://claude.ai/chat/session',
      capturedAt: 1795060000000,
    },
    summary: 'Sample summary',
    tags: ['extension'],
    createdAt: 1795060000000,
    ...overrides,
  };
}

describe('inboxHelpers (P2-FE-05)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetMockScenarios();
  });

  it('safeReadInboxStatus hides absent or rejecting extension with zero console errors', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const rejected = await safeReadInboxStatus({
      status: async () => {
        throw new Error('Could not establish connection. Receiving end does not exist.');
      },
    });
    expect(rejected).toEqual({ installed: false, pending: 0 });
    expect(shouldShowInbox(rejected)).toBe(false);

    const absentWithCount = await safeReadInboxStatus({
      status: async (): Promise<InboxStatus> => ({ installed: false, pending: 4 }),
    });
    expect(absentWithCount).toEqual({ installed: false, pending: 0 });
    expect(shouldShowInbox(absentWithCount)).toBe(false);

    const installed = await safeReadInboxStatus({
      status: async () => ({ installed: true, pending: 3 }),
    });
    expect(installed).toEqual({ installed: true, pending: 3 });
    expect(shouldShowInbox(installed)).toBe(true);

    const negativeCount = await safeReadInboxStatus({
      status: async () => ({ installed: true, pending: Number.NaN }),
    });
    expect(negativeCount).toEqual({ installed: true, pending: 0 });

    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('normalizeInboxMemories keeps extension channel only and sorts newest first by capturedAt', () => {
    const appNote = makeMemory({
      id: 'app-1',
      type: 'note',
      provenance: { channel: 'app', capturedAt: 9999 },
      createdAt: 9999,
    });
    const olderClip = makeMemory({
      id: 'ext-1',
      provenance: { channel: 'extension', siteUrl: 'https://claude.ai/a', capturedAt: 1000 },
      createdAt: 1000,
    });
    const newerPage = makeMemory({
      id: 'ext-2',
      type: 'web_page',
      provenance: { channel: 'extension', siteUrl: 'https://claude.ai/b', capturedAt: 2000 },
      createdAt: 2000,
    });

    const result = normalizeInboxMemories([appNote, olderClip, newerPage]);
    expect(result.map((item) => item.id)).toEqual(['ext-2', 'ext-1']);
  });

  it('formatSiteOrigin handles https urls, empty urls, non-http schemes, and malformed values', () => {
    expect(formatSiteOrigin('https://claude.ai/chat/123')).toEqual({
      host: 'claude.ai',
      fullUrl: 'https://claude.ai/chat/123',
      isSafeHttpUrl: true,
    });
    expect(formatSiteOrigin(undefined)).toEqual({
      host: 'Unknown source',
      fullUrl: '',
      isSafeHttpUrl: false,
    });
    expect(formatSiteOrigin('chrome://settings/privacy')).toEqual({
      host: 'chrome',
      fullUrl: 'chrome://settings/privacy',
      isSafeHttpUrl: false,
    });
    expect(formatSiteOrigin('not a valid url')).toEqual({
      host: 'Unparsed URL',
      fullUrl: 'not a valid url',
      isSafeHttpUrl: false,
    });
  });

  it('counts and filters inbox items across kind, protection, flag, and provenance URL search', () => {
    const items: MemoryItem[] = [
      makeMemory({
        id: 'm-1',
        type: 'selection',
        protection: 'full',
        injectionFlag: false,
        title: 'MiniLM embeddings note',
        provenance: { channel: 'extension', siteUrl: 'https://claude.ai/chat/arch', capturedAt: 300 },
      }),
      makeMemory({
        id: 'm-2',
        type: 'web_page',
        protection: 'rules_only',
        injectionFlag: true,
        title: 'Flagged prompt clip',
        provenance: { channel: 'extension', siteUrl: 'https://docs.acmecorp.io/deploy', capturedAt: 200 },
      }),
    ];

    expect(countInboxCategories(items)).toEqual({
      all: 2,
      selection: 1,
      webPage: 1,
      rulesOnly: 1,
      flagged: 1,
    });

    expect(filterInboxMemories(items, 'selection', '').map((m) => m.id)).toEqual(['m-1']);
    expect(filterInboxMemories(items, 'web_page', '').map((m) => m.id)).toEqual(['m-2']);
    expect(filterInboxMemories(items, 'rules_only', '').map((m) => m.id)).toEqual(['m-2']);
    expect(filterInboxMemories(items, 'flagged', '').map((m) => m.id)).toEqual(['m-2']);
    expect(filterInboxMemories(items, 'all', 'docs.acmecorp.io').map((m) => m.id)).toEqual([
      'm-2',
    ]);
  });

  it('formats badges, types, fallback preview text, and /inbox route matching', () => {
    expect(formatPendingBadge(0)).toBe('0 pending');
    expect(formatPendingBadge(1)).toBe('1 pending item');
    expect(formatPendingBadge(2)).toBe('2 pending items');
    expect(formatInboxTypeLabel('selection')).toBe('Selection');
    expect(formatInboxTypeLabel('web_page')).toBe('Web page');
    expect(pathToRoute('/inbox')).toBe('inbox');

    const noSummary = makeMemory({
      id: 'm-nosum',
      summary: '   ',
      sanitizedText: mockSanitized('x'.repeat(200)),
    });
    const preview = getInboxPreviewText(noSummary);
    expect(preview.length).toBe(180);
    expect(preview.endsWith('...')).toBe(true);
  });

  it('createMockServices().inbox hides when absent and drains pending captures with provenance when installed', async () => {
    updateMockScenarios({ extensionInstalled: false, inboxPendingCount: 3 });
    const servicesAbsent = createMockServices();
    expect(await servicesAbsent.inbox.status()).toEqual({ installed: false, pending: 0 });
    expect(await servicesAbsent.inbox.sync()).toEqual([]);

    updateMockScenarios({ extensionInstalled: true, inboxPendingCount: 2, localStatus: 'ready' });
    const servicesInstalled = createMockServices();
    expect(await servicesInstalled.inbox.status()).toEqual({ installed: true, pending: 2 });

    const drained = await servicesInstalled.inbox.sync();
    expect(drained).toHaveLength(2);
    expect(drained.every((item) => item.provenance.channel === 'extension')).toBe(true);
    expect(drained[0].type).toBe('selection');
    expect(drained[1].type).toBe('web_page');
    expect(drained[0].provenance.siteUrl).toBe('https://claude.ai/chat/session');
    expect(drained[1].provenance.siteUrl).toBe('https://docs.internal.acmecorp.io/runbooks/deploy');
    expect(await servicesInstalled.inbox.status()).toEqual({ installed: true, pending: 0 });

    const listed = normalizeInboxMemories(await servicesInstalled.inbox.list());
    expect(listed.length).toBeGreaterThanOrEqual(4);
    expect(listed.slice(0, 2).map((m) => m.id)).toEqual(drained.map((m) => m.id));
  });

  it('safeReadPendingDecisions, getDecisionTitle, and shouldShowInboxRoute handle edge cases', async () => {
    expect(await safeReadPendingDecisions({})).toEqual([]);
    expect(
      await safeReadPendingDecisions({
        pendingDecisions: async () => {
          throw new Error('decisions unavailable');
        },
      })
    ).toEqual([]);

    expect(getDecisionTitle('  Page Title  ', 'Body line')).toBe('Page Title');
    expect(getDecisionTitle('   ', '\n  First capture line\nSecond line')).toBe(
      'First capture line'
    );
    expect(getDecisionTitle('', 'x'.repeat(90))).toBe('x'.repeat(77) + '...');
    expect(getDecisionTitle(' ', '\n  ')).toBe('Web capture');

    expect(shouldShowInboxRoute({ installed: false, pending: 0 }, 0)).toBe(false);
    expect(shouldShowInboxRoute({ installed: false, pending: 0 }, 2)).toBe(true);
    expect(shouldShowInboxRoute({ installed: true, pending: 0 }, 0)).toBe(true);
  });

  it('createMockServices().inbox resolves, keeps unlisted findings hidden, preserves flags, and discards with live notifications', async () => {
    const services = createMockServices();
    const events: number[] = [];
    const unsubscribe = services.inbox.subscribe!(() => {
      events.push(Date.now());
    });

    const initial = await services.inbox.pendingDecisions!();
    expect(initial).toHaveLength(2);
    expect(initial[0].id).toBe('ext-decision-1');
    expect(initial[1].id).toBe('ext-decision-2');
    expect(initial[1].flagged).toBe(true);
    expect(initial[1].findings).toEqual([]);

    // Keep Maria Lopez; omit phone so unlisted finding stays hidden.
    const saved = await services.inbox.resolve!('ext-decision-1', [
      { text: 'Maria Lopez', hide: false },
    ]);
    expect(saved.id).toBe('ext-decision-1');
    expect(saved.injectionFlag).toBe(false);
    expect(String(saved.sanitizedText)).toContain('Maria Lopez');
    expect(String(saved.sanitizedText)).not.toContain('09170000000');

    const afterResolve = await services.inbox.pendingDecisions!();
    expect(afterResolve.map((d) => d.id)).toEqual(['ext-decision-2']);
    expect(events).toHaveLength(1);

    await services.inbox.discard!('ext-decision-2');
    expect(await services.inbox.pendingDecisions!()).toEqual([]);
    expect(events).toHaveLength(2);

    unsubscribe();
  });
});
