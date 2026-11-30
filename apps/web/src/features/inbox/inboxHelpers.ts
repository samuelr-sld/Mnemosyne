import type {
  InboxService,
  InboxStatus,
  MemoryItem,
  MemoryType,
  PendingDecision,
} from '@hybrid/contracts';

export type InboxFilter = 'all' | 'selection' | 'web_page' | 'rules_only' | 'flagged';

export const SAFE_ABSENT_STATUS: InboxStatus = { installed: false, pending: 0 };

/**
 * Query InboxService.status() safely without throwing or logging errors when
 * the companion extension is absent or unreachable.
 */
export async function safeReadInboxStatus(
  inbox: Pick<InboxService, 'status'>
): Promise<InboxStatus> {
  try {
    const status = await inbox.status();
    if (!status.installed) {
      return SAFE_ABSENT_STATUS;
    }
    const pending =
      Number.isFinite(status.pending) && status.pending > 0 ? Math.floor(status.pending) : 0;
    return { installed: true, pending };
  } catch {
    return SAFE_ABSENT_STATUS;
  }
}

export function shouldShowInbox(status: InboxStatus): boolean {
  return status.installed;
}

export function shouldShowInboxRoute(status: InboxStatus, pendingDecisionsCount: number): boolean {
  return shouldShowInbox(status) || pendingDecisionsCount > 0;
}

/**
 * Query InboxService.pendingDecisions() safely, returning an empty list when unimplemented or unavailable.
 */
export async function safeReadPendingDecisions(
  inbox: Pick<InboxService, 'pendingDecisions'>
): Promise<PendingDecision[]> {
  if (!inbox.pendingDecisions) {
    return [];
  }
  try {
    const items = await inbox.pendingDecisions();
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

/**
 * Return the page title or first non-empty line of a captured note for compact decision cards.
 */
export function getDecisionTitle(title: string, text: string): string {
  const cleanTitle = title.replace(/\s+/g, ' ').trim();
  if (cleanTitle) {
    return cleanTitle;
  }
  const firstLine = text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .find(Boolean);
  if (!firstLine) {
    return 'Web capture';
  }
  if (firstLine.length <= 80) {
    return firstLine;
  }
  return firstLine.slice(0, 77) + '...';
}

/**
 * Filter memories to extension-channel captures sorted newest first by provenance capturedAt.
 */
export function normalizeInboxMemories(items: readonly MemoryItem[]): MemoryItem[] {
  return items
    .filter((item) => item.provenance.channel === 'extension')
    .slice()
    .sort(
      (a, b) => b.provenance.capturedAt - a.provenance.capturedAt || b.createdAt - a.createdAt
    );
}

export interface SiteOriginInfo {
  host: string;
  fullUrl: string;
  isSafeHttpUrl: boolean;
}

/**
 * Format a captured page URL for display without ever fetching it or creating unsafe links.
 */
export function formatSiteOrigin(siteUrl?: string): SiteOriginInfo {
  const trimmed = siteUrl?.trim() ?? '';
  if (!trimmed) {
    return { host: 'Unknown source', fullUrl: '', isSafeHttpUrl: false };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return { host: parsed.host, fullUrl: trimmed, isSafeHttpUrl: true };
    }
    const protocolLabel = parsed.protocol ? parsed.protocol.replace(/:$/, '') : 'Local source';
    return { host: protocolLabel, fullUrl: trimmed, isSafeHttpUrl: false };
  } catch {
    return { host: 'Unparsed URL', fullUrl: trimmed, isSafeHttpUrl: false };
  }
}

export function countInboxCategories(items: readonly MemoryItem[]): {
  all: number;
  selection: number;
  webPage: number;
  rulesOnly: number;
  flagged: number;
} {
  let selection = 0;
  let webPage = 0;
  let rulesOnly = 0;
  let flagged = 0;
  for (const item of items) {
    if (item.type === 'selection') {
      selection++;
    } else if (item.type === 'web_page') {
      webPage++;
    }
    if (item.protection === 'rules_only') {
      rulesOnly++;
    }
    if (item.injectionFlag) {
      flagged++;
    }
  }
  return {
    all: items.length,
    selection,
    webPage,
    rulesOnly,
    flagged,
  };
}

export function filterInboxMemories(
  items: readonly MemoryItem[],
  filter: InboxFilter,
  query: string
): MemoryItem[] {
  const needle = query.trim().toLowerCase();
  return items.filter((item) => {
    if (filter === 'selection' && item.type !== 'selection') {
      return false;
    }
    if (filter === 'web_page' && item.type !== 'web_page') {
      return false;
    }
    if (filter === 'rules_only' && item.protection !== 'rules_only') {
      return false;
    }
    if (filter === 'flagged' && !item.injectionFlag) {
      return false;
    }
    if (!needle) {
      return true;
    }
    const haystack = [
      item.title,
      item.id,
      item.type,
      item.summary,
      item.tags.join(' '),
      item.provenance.siteUrl ?? '',
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(needle);
  });
}

export function formatPendingBadge(pending: number): string {
  const count = Number.isFinite(pending) && pending > 0 ? Math.floor(pending) : 0;
  if (count === 0) {
    return '0 pending';
  }
  if (count === 1) {
    return '1 pending item';
  }
  return count + ' pending items';
}

export function formatInboxTypeLabel(type: MemoryType): string {
  if (type === 'selection') {
    return 'Selection';
  }
  if (type === 'web_page') {
    return 'Web page';
  }
  return type;
}

export function getInboxPreviewText(item: MemoryItem): string {
  const summary = item.summary.trim();
  if (summary) {
    return summary;
  }
  const sanitized = String(item.sanitizedText).trim();
  if (sanitized.length <= 180) {
    return sanitized;
  }
  return sanitized.slice(0, 177) + '...';
}
