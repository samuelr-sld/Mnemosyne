import { readPage } from '../pageCapture';

type CaptureResponse = { ok: true } | { ok: false; error: string };

const pendingBadgeEl = document.getElementById('pending-badge');
const savePageBtnEl = document.getElementById('save-page-btn') as HTMLButtonElement | null;
const statusMsgEl = document.getElementById('status-msg');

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
      setStatus('Saved to local outbox. Open the app to drain through the Shield.', 'ok');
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

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'session' || !('outbox' in changes)) {
    return;
  }
  const next = changes.outbox?.newValue;
  if (Array.isArray(next)) {
    renderPendingCount(next.length);
  } else {
    void refreshPendingCount();
  }
});

savePageBtnEl?.addEventListener('click', () => {
  void handleSavePage();
});

void refreshPendingCount();
