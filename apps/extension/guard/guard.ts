import type { GuardFinding } from '../../../packages/contracts/src';
import {
  analyzeGuardInput,
  buildSafeClipboardText,
  extractGuardSnippet,
  formatGuardBreakdown,
  GUARD_DEBOUNCE_MS,
  type GuardSummary,
} from './guardHelpers';

// E2 Input Guard content script (card P2-FE-07, spec Sections 4.1 & 5.4, Spike 3 D14: https://claude.ai).
// Never edits the host page's input, never blocks sending, and renders strictly inside a Shadow DOM root.

const HOST_ID = 'hsb-e2-guard-host';
const PASTE_OBSERVER_WINDOW_MS = 600;

const EMPTY_SUMMARY: GuardSummary = {
  findings: [],
  hardCount: 0,
  softCount: 0,
  injectionCount: 0,
  hasFindings: false,
  badgeLabel: '',
};

function buildStyles(): string {
  return `
    :host {
      all: initial;
    }
    .guard-root {
      position: fixed;
      right: 16px;
      bottom: 16px;
      z-index: 2147483647;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 8px;
      font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      color: #f8fafc;
    }
    .popover {
      width: 340px;
      max-width: calc(100vw - 32px);
      max-height: 60vh;
      display: flex;
      flex-direction: column;
      border-radius: 10px;
      border: 1px solid #334155;
      background: #0f172a;
      box-shadow: 0 12px 30px rgba(2, 6, 23, 0.65);
      overflow: hidden;
    }
    .pop-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 12px;
      background: #1e293b;
      border-bottom: 1px solid #334155;
    }
    .pop-title-wrap {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .pop-title {
      font-size: 12px;
      font-weight: 700;
      color: #f8fafc;
    }
    .pop-count {
      border-radius: 9999px;
      background: rgba(244, 63, 94, 0.2);
      border: 1px solid rgba(251, 113, 133, 0.45);
      color: #fecdd3;
      padding: 1px 7px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 10px;
      font-weight: 600;
    }
    .pop-count.soft-only {
      background: rgba(168, 85, 247, 0.2);
      border-color: rgba(192, 132, 252, 0.45);
      color: #e9d5ff;
    }
    .close-btn {
      appearance: none;
      border: 1px solid #475569;
      background: #0f172a;
      color: #cbd5e1;
      border-radius: 5px;
      padding: 3px 8px;
      font-size: 11px;
      cursor: pointer;
    }
    .close-btn:hover {
      background: #334155;
    }
    .pop-body {
      padding: 10px 12px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .pop-breakdown {
      font-size: 11px;
      color: #94a3b8;
    }
    .finding-list {
      margin: 0;
      padding: 0;
      list-style: none;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .finding-item {
      border-radius: 6px;
      border: 1px solid #1e293b;
      background: #020617;
      padding: 7px 9px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 11px;
    }
    .finding-item.injection {
      border-color: rgba(244, 63, 94, 0.5);
      background: rgba(76, 5, 25, 0.45);
    }
    .finding-top {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .cat-pill {
      border-radius: 4px;
      padding: 1px 5px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 10px;
      font-weight: 600;
      background: rgba(245, 158, 11, 0.2);
      color: #fde68a;
    }
    .cat-pill.soft {
      background: rgba(168, 85, 247, 0.2);
      color: #e9d5ff;
    }
    .cat-pill.injection {
      background: rgba(244, 63, 94, 0.25);
      color: #fecdd3;
    }
    .tier-label {
      font-size: 10px;
      color: #94a3b8;
    }
    .snippet-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
    }
    .snippet {
      color: #e2e8f0;
      word-break: break-all;
    }
    .alias {
      color: #6ee7b7;
    }
    .actions {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding-top: 2px;
    }
    .copy-btn {
      appearance: none;
      width: 100%;
      border: 0;
      border-radius: 6px;
      background: #10b981;
      color: #022c22;
      padding: 7px 10px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .copy-btn:hover {
      background: #34d399;
    }
    .copy-status {
      font-size: 11px;
      color: #6ee7b7;
    }
    .copy-status.err {
      color: #fda4af;
    }
    .pop-footer {
      border-top: 1px solid #1e293b;
      padding: 7px 12px;
      font-size: 10px;
      color: #94a3b8;
      background: #020617;
    }
    .badge-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      border-radius: 9999px;
      border: 1px solid rgba(251, 113, 133, 0.6);
      background: #881337;
      color: #ffe4e6;
      padding: 6px 12px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      box-shadow: 0 6px 20px rgba(2, 6, 23, 0.55);
    }
    .badge-btn:hover {
      background: #9f1239;
    }
    .badge-btn.soft-only {
      border-color: rgba(192, 132, 252, 0.6);
      background: #4c1d95;
      color: #f3e8ff;
    }
    .badge-btn.soft-only:hover {
      background: #5b21b6;
    }
    .dot {
      width: 7px;
      height: 7px;
      border-radius: 9999px;
      background: #fb7185;
    }
    .badge-btn.soft-only .dot {
      background: #c084fc;
    }
  `;
}

function getElementFromEvent(event: Event): Element | null {
  const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
  const firstNode = path.length > 0 ? path[0] : event.target;
  if (!firstNode) {
    return null;
  }
  if (firstNode instanceof Element) {
    return firstNode;
  }
  return firstNode instanceof Node ? firstNode.parentElement : null;
}

function findEditable(targetEl: Element | null): HTMLElement | null {
  if (!targetEl) {
    return null;
  }
  const formControl = targetEl.closest(
    'textarea, input:not([type="hidden"]):not([type="button"]):not([type="submit"])'
  );
  if (formControl instanceof HTMLElement) {
    if (formControl instanceof HTMLInputElement && formControl.type === 'password') {
      return null;
    }
    return formControl;
  }
  if (targetEl instanceof HTMLElement && targetEl.isContentEditable) {
    let root: HTMLElement = targetEl;
    while (root.parentElement && root.parentElement.isContentEditable) {
      root = root.parentElement;
    }
    return root;
  }
  const editable = targetEl.closest(
    '[contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"], [role="textbox"]'
  );
  return editable instanceof HTMLElement ? editable : null;
}

function readEditableText(editable: HTMLElement | null): string {
  if (!editable) {
    return '';
  }
  if (editable instanceof HTMLTextAreaElement || editable instanceof HTMLInputElement) {
    return editable.value ?? '';
  }
  return editable.innerText ?? '';
}

function tierDisplayLabel(finding: GuardFinding): string {
  if (finding.category === 'prompt_injection') {
    return 'Prompt injection (fail closed)';
  }
  return finding.tier === 'soft' ? 'Confirm (soft)' : 'Warning (hard)';
}

function initGuard(): void {
  if (document.getElementById(HOST_ID)) {
    return;
  }

  let hostEl: HTMLDivElement | null = null;
  let shadowRoot: ShadowRoot | null = null;
  let useAdoptedStyles = false;
  let debounceTimer: number | null = null;
  let pasteObserver: MutationObserver | null = null;
  let pasteObserverTimer: number | null = null;
  let activeFindingsObserver: MutationObserver | null = null;
  let observedEditable: HTMLElement | null = null;
  let activeEditable: HTMLElement | null = null;
  let lastRawText = '';
  let currentSummary: GuardSummary = EMPTY_SUMMARY;
  let isPopoverOpen = false;
  let copyStatusText = '';
  let copyStatusIsError = false;

  function ensureShadowHost(): boolean {
    if (!document.documentElement) {
      return false;
    }
    if (!hostEl) {
      hostEl = document.createElement('div');
      hostEl.id = HOST_ID;
      shadowRoot = hostEl.attachShadow({ mode: 'open' });
      try {
        if ('adoptedStyleSheets' in shadowRoot && typeof CSSStyleSheet === 'function') {
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(buildStyles());
          shadowRoot.adoptedStyleSheets = [sheet];
          useAdoptedStyles = true;
        }
      } catch {
        useAdoptedStyles = false;
      }
    }
    if (!hostEl.isConnected) {
      document.documentElement.appendChild(hostEl);
    }
    return true;
  }

  async function handleCopySafe(): Promise<void> {
    const safeText = buildSafeClipboardText(lastRawText);
    if (!safeText) {
      return;
    }
    try {
      await navigator.clipboard.writeText(safeText);
      copyStatusText = 'Copied safe version to clipboard.';
      copyStatusIsError = false;
    } catch {
      copyStatusText = 'Clipboard write blocked by browser.';
      copyStatusIsError = true;
    }
    render();
  }

  function render(): void {
    if (!currentSummary.hasFindings) {
      isPopoverOpen = false;
      copyStatusText = '';
      copyStatusIsError = false;
      if (shadowRoot) {
        shadowRoot.textContent = '';
      }
      return;
    }

    if (!ensureShadowHost() || !shadowRoot) {
      return;
    }

    shadowRoot.textContent = '';
    if (!useAdoptedStyles) {
      const style = document.createElement('style');
      style.textContent = buildStyles();
      shadowRoot.appendChild(style);
    }

    const root = document.createElement('div');
    root.className = 'guard-root';

    const softOnly = currentSummary.hardCount === 0 && currentSummary.injectionCount === 0;

    if (isPopoverOpen) {
      const popover = document.createElement('section');
      popover.className = 'popover';
      popover.setAttribute('aria-label', 'Shield input guard findings');

      const header = document.createElement('div');
      header.className = 'pop-header';

      const titleWrap = document.createElement('div');
      titleWrap.className = 'pop-title-wrap';

      const title = document.createElement('span');
      title.className = 'pop-title';
      title.textContent = 'Shield Input Guard';

      const countPill = document.createElement('span');
      countPill.className = softOnly ? 'pop-count soft-only' : 'pop-count';
      countPill.textContent = String(currentSummary.findings.length);

      titleWrap.appendChild(title);
      titleWrap.appendChild(countPill);

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'close-btn';
      closeBtn.textContent = 'Close';
      closeBtn.addEventListener('click', () => {
        isPopoverOpen = false;
        render();
      });

      header.appendChild(titleWrap);
      header.appendChild(closeBtn);
      popover.appendChild(header);

      const body = document.createElement('div');
      body.className = 'pop-body';

      const breakdownText = formatGuardBreakdown(currentSummary);
      if (breakdownText) {
        const breakdown = document.createElement('div');
        breakdown.className = 'pop-breakdown';
        breakdown.textContent = breakdownText;
        body.appendChild(breakdown);
      }

      const list = document.createElement('ul');
      list.className = 'finding-list';

      for (const finding of currentSummary.findings) {
        const item = document.createElement('li');
        const isInjection = finding.category === 'prompt_injection';
        item.className = isInjection ? 'finding-item injection' : 'finding-item';

        const top = document.createElement('div');
        top.className = 'finding-top';

        const catPill = document.createElement('span');
        catPill.className = isInjection
          ? 'cat-pill injection'
          : finding.tier === 'soft'
            ? 'cat-pill soft'
            : 'cat-pill';
        catPill.textContent = finding.category;

        const tierLabel = document.createElement('span');
        tierLabel.className = 'tier-label';
        tierLabel.textContent = tierDisplayLabel(finding);

        top.appendChild(catPill);
        top.appendChild(tierLabel);
        item.appendChild(top);

        const snippetRow = document.createElement('div');
        snippetRow.className = 'snippet-row';

        const snippetText = extractGuardSnippet(lastRawText, finding);
        if (snippetText) {
          const snippet = document.createElement('span');
          snippet.className = 'snippet';
          snippet.textContent = '"' + snippetText + '"';
          snippetRow.appendChild(snippet);
        }

        const alias = document.createElement('span');
        alias.className = 'alias';
        alias.textContent = '-> ' + finding.suggestion;
        snippetRow.appendChild(alias);

        item.appendChild(snippetRow);
        list.appendChild(item);
      }

      body.appendChild(list);

      const actions = document.createElement('div');
      actions.className = 'actions';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'copy-btn';
      copyBtn.textContent = 'Copy safe version';
      copyBtn.addEventListener('click', () => {
        void handleCopySafe();
      });
      actions.appendChild(copyBtn);

      if (copyStatusText) {
        const status = document.createElement('div');
        status.className = copyStatusIsError ? 'copy-status err' : 'copy-status';
        status.textContent = copyStatusText;
        actions.appendChild(status);
      }

      body.appendChild(actions);
      popover.appendChild(body);

      const footer = document.createElement('div');
      footer.className = 'pop-footer';
      footer.textContent = 'Never edits your input or blocks sending. Rules run locally on-device.';
      popover.appendChild(footer);

      root.appendChild(popover);
    }

    const badgeBtn = document.createElement('button');
    badgeBtn.type = 'button';
    badgeBtn.className = softOnly ? 'badge-btn soft-only' : 'badge-btn';
    badgeBtn.setAttribute('aria-expanded', String(isPopoverOpen));

    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.setAttribute('aria-hidden', 'true');

    const label = document.createElement('span');
    label.textContent = currentSummary.badgeLabel;

    badgeBtn.appendChild(dot);
    badgeBtn.appendChild(label);
    badgeBtn.addEventListener('click', () => {
      isPopoverOpen = !isPopoverOpen;
      copyStatusText = '';
      copyStatusIsError = false;
      render();
    });

    root.appendChild(badgeBtn);
    shadowRoot.appendChild(root);
  }

  function syncActiveFindingsObserver(editable: HTMLElement | null): void {
    if (!currentSummary.hasFindings || !editable || !editable.isConnected) {
      if (activeFindingsObserver) {
        activeFindingsObserver.disconnect();
        activeFindingsObserver = null;
      }
      observedEditable = null;
      return;
    }
    if (observedEditable === editable && activeFindingsObserver) {
      return;
    }
    if (activeFindingsObserver) {
      activeFindingsObserver.disconnect();
      activeFindingsObserver = null;
    }
    if (typeof MutationObserver !== 'function') {
      return;
    }
    activeFindingsObserver = new MutationObserver(() => {
      scheduleScan(editable);
    });
    activeFindingsObserver.observe(editable, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    observedEditable = editable;
  }

  function runScan(editable: HTMLElement): void {
    if (!editable.isConnected) {
      currentSummary = EMPTY_SUMMARY;
      lastRawText = '';
      syncActiveFindingsObserver(null);
      render();
      return;
    }
    const rawText = readEditableText(editable);
    if (rawText === lastRawText && currentSummary === EMPTY_SUMMARY && !rawText.trim()) {
      return;
    }
    lastRawText = rawText;
    copyStatusText = '';
    copyStatusIsError = false;
    currentSummary = analyzeGuardInput(rawText);
    syncActiveFindingsObserver(editable);
    render();
  }

  function scheduleScan(editable: HTMLElement): void {
    activeEditable = editable;
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
    }
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      if (activeEditable) {
        runScan(activeEditable);
      }
    }, GUARD_DEBOUNCE_MS);
  }

  function stopPasteObserver(): void {
    if (pasteObserver) {
      pasteObserver.disconnect();
      pasteObserver = null;
    }
    if (pasteObserverTimer !== null) {
      window.clearTimeout(pasteObserverTimer);
      pasteObserverTimer = null;
    }
  }

  function watchAsyncPaste(editable: HTMLElement): void {
    stopPasteObserver();
    if (typeof MutationObserver !== 'function') {
      return;
    }
    pasteObserver = new MutationObserver(() => {
      scheduleScan(editable);
    });
    pasteObserver.observe(editable, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    pasteObserverTimer = window.setTimeout(stopPasteObserver, PASTE_OBSERVER_WINDOW_MS);
  }

  function onCaptureEvent(event: Event): void {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    if (hostEl && (event.target === hostEl || path.includes(hostEl))) {
      return;
    }

    const targetEl = getElementFromEvent(event);
    const editable = findEditable(targetEl);
    if (!editable) {
      return;
    }

    scheduleScan(editable);
    if (event.type === 'paste') {
      watchAsyncPaste(editable);
    }
  }

  document.addEventListener('input', onCaptureEvent, true);
  document.addEventListener('paste', onCaptureEvent, true);
  document.addEventListener('focusin', onCaptureEvent, true);
  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape' && isPopoverOpen) {
      isPopoverOpen = false;
      render();
    }
  });
}

initGuard();
