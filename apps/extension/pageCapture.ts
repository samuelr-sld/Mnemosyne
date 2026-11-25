// E1 page reading (card P2-BE-05, spec 4.2 step 2, Spike 2: docs/spikes/02-newline.md). Used by the service worker for the
// context menu and by the popup for "Save this page". Runs only under activeTab, after a user gesture on that tab.
import type { CaptureMessage } from '../../packages/contracts/src';

export type Capture = Omit<CaptureMessage, 'type'>;

// Injected into the page by executeScript, so each function must be self-contained.
// toString() of the live selection keeps line breaks. A selection inside a textarea or input may not be part of it.
function selectionInPage(): string {
  const text = window.getSelection()?.toString() ?? '';
  if (text.trim()) return text;
  const f = document.activeElement as HTMLInputElement | null;
  if (!f || f.type === 'password' || typeof f.value !== 'string' || typeof f.selectionStart !== 'number') return '';
  return f.value.slice(f.selectionStart, f.selectionEnd ?? f.selectionStart);
}

function textOfPage(): string {
  return document.body?.innerText ?? '';
}

async function run(target: chrome.scripting.InjectionTarget, func: () => string): Promise<string> {
  const [first] = await chrome.scripting.executeScript({ target, func });
  return typeof first?.result === 'string' ? first.result : '';
}

// Spike 2 newline fallback: info.selectionText can lose line breaks, so the selection is read in the page. If the page
// cannot be scripted (restricted page, cross-origin frame) or returns nothing, selectionText is better than losing it.
export async function readSelection(tabId: number | undefined, frameId: number | undefined, selectionText: string): Promise<string> {
  if (tabId === undefined || tabId < 0) return selectionText;
  try {
    const text = await run({ tabId, ...(frameId ? { frameIds: [frameId] } : {}) }, selectionInPage);
    return text.trim() ? text : selectionText;
  } catch {
    return selectionText;
  }
}

// Throws when the page cannot be scripted (chrome://, the Web Store) or has no text.
export async function readPage(tab: { id?: number; url?: string; title?: string }): Promise<Capture> {
  if (tab.id === undefined) throw new Error('No active tab');
  const text = await run({ tabId: tab.id }, textOfPage);
  if (!text.trim()) throw new Error('This page has no text to save');
  return { kind: 'web_page', text, siteUrl: tab.url ?? '', title: tab.title ?? '' };
}
