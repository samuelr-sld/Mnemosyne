import {
  isSiteDisabled,
  SITE_DISABLED_STORAGE_KEY,
  siteKeyFromUrl,
  toggleSiteDisabled,
} from '../guard/guardHelpers';
import { readPage } from '../pageCapture';

type CaptureResponse = { ok: true } | { ok: false; error: string };

const pendingBadgeEl = document.getElementById('pending-badge');
const siteToggleBtnEl = document.getElementById('site-guard-toggle') as HTMLButtonElement | null;
const siteHostEl = document.getElementById('site-guard-host');
const savePageBtnEl = document.getElementById('save-page-btn') as HTMLButtonElement | null;
const statusMsgEl = document.getElementById('status-msg');

let activeSiteHost: string | null = null;
let disabledSitesList: string[] = [];

function parsePendingCount(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) {
    return 0;
  }
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function renderPendingCount(count: number): void {
  if (!pendingBadgeEl) {
    return;
  }
  pendingBadgeEl.textContent = count + ' pending';
  pendingBadgeEl.classList.toggle('has-pending', count > 0);
}

function renderSiteToggle(): void {
  if (!siteToggleBtnEl || !siteHostEl) {
    return;
  }
  if (!activeSiteHost) {
    siteToggleBtnEl.disabled = true;
    siteToggleBtnEl.setAttribute('aria-checked', 'false');
    siteHostEl.textContent = 'Not active on this page';
    return;
  }

  const enabled = !isSiteDisabled(disabledSitesList, activeSiteHost);
  siteToggleBtnEl.disabled = false;
  siteToggleBtnEl.setAttribute('aria-checked', String(enabled));
  siteToggleBtnEl.setAttribute(
    'aria-label',
    (enabled ? 'Disable' : 'Enable') + ' private info highlights on ' + activeSiteHost
  );
  siteHostEl.textContent = enabled
    ? 'On for ' + activeSiteHost
    : 'Turned off on ' + activeSiteHost;
}

async function initSiteToggle(): Promise<void> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    activeSiteHost = siteKeyFromUrl(tab?.url ?? '');
    const stored = await chrome.storage.local.get([SITE_DISABLED_STORAGE_KEY]);
    const raw = stored?.[SITE_DISABLED_STORAGE_KEY];
    disabledSitesList = Array.isArray(raw)
      ? raw.filter((v): v is string => typeof v === 'string')
      : [];
  } catch {
    activeSiteHost = null;
    disabledSitesList = [];
  }
  renderSiteToggle();
}

async function handleToggleSite(): Promise<void> {
  if (!activeSiteHost || !siteToggleBtnEl) {
    return;
  }
  const currentlyEnabled = !isSiteDisabled(disabledSitesList, activeSiteHost);
  const nextDisabled = toggleSiteDisabled(disabledSitesList, activeSiteHost, currentlyEnabled);
  disabledSitesList = nextDisabled;
  renderSiteToggle();

  try {
    await chrome.storage.local.set({ [SITE_DISABLED_STORAGE_KEY]: nextDisabled });
  } catch {
    setStatus('Could not save site setting.', 'err');
  }
}

function setStatus(message: string, kind: 'idle' | 'ok' | 'err' = 'idle'): void {
  if (!statusMsgEl) {
    return;
  }
  statusMsgEl.textContent = message;
  statusMsgEl.classList.remove('ok', 'err');
  if (kind === 'ok' || kind === 'err') {
    statusMsgEl.classList.add(kind);
  }
}

async function refreshPendingCount(): Promise<void> {
  try {
    const badgeText = await chrome.action.getBadgeText({});
    renderPendingCount(parsePendingCount(badgeText));
  } catch {
    renderPendingCount(0);
  }
}

async function handleSavePage(): Promise<void> {
  if (!savePageBtnEl) {
    return;
  }
  savePageBtnEl.disabled = true;
  savePageBtnEl.textContent = 'Saving page...';
  setStatus('');

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) {
      throw new Error('No active tab found.');
    }
    const capture = await readPage(tab);
    const response = (await chrome.runtime.sendMessage({
      type: 'capture',
      ...capture,
    })) as CaptureResponse | undefined;

    if (response?.ok) {
      await refreshPendingCount();
      setStatus('Saved to local outbox. Open the app to inspect and save.', 'ok');
    } else {
      setStatus(response?.error ?? 'Could not save this page.', 'err');
    }
  } catch (err) {
    setStatus(err instanceof Error ? err.message : 'Could not save this page.', 'err');
  } finally {
    savePageBtnEl.disabled = false;
    savePageBtnEl.textContent = 'Save this page';
  }
}

chrome.storage?.onChanged?.addListener((changes, areaName) => {
  if (areaName === 'session' && 'outbox' in changes) {
    const next = changes.outbox?.newValue;
    if (Array.isArray(next)) {
      renderPendingCount(next.length);
    } else {
      void refreshPendingCount();
    }
  } else if (areaName === 'local' && SITE_DISABLED_STORAGE_KEY in changes) {
    const next = changes[SITE_DISABLED_STORAGE_KEY]?.newValue;
    disabledSitesList = Array.isArray(next)
      ? next.filter((v): v is string => typeof v === 'string')
      : [];
    renderSiteToggle();
  }
});

siteToggleBtnEl?.addEventListener('click', () => {
  void handleToggleSite();
});

savePageBtnEl?.addEventListener('click', () => {
  void handleSavePage();
});

void refreshPendingCount();
void initSiteToggle();
