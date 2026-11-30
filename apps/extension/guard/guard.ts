import type { GuardFinding } from '../../../packages/contracts/src';
import {
  analyzeGuardInput,
  buildSafeClipboardText,
  extractGuardSnippet,
  filterIgnoredFindings,
  findingIgnoreKey,
  formatGuardBreakdown,
  GUARD_DEBOUNCE_MS,
  isExcludedAppOrigin,
  isSensitiveFieldMeta,
  isSiteDisabled,
  plainGuardCategoryLabel,
  SITE_DISABLED_STORAGE_KEY,
  siteKeyFromUrl,
  summarizeGuardFindings,
  type GuardSummary,
} from './guardHelpers';
import { HighlightEngine, toneForFinding, type MarkTone } from './highlightEngine';

// Addendum 2 Grammarly-style Input Guard content script (renders strictly inside a Shadow DOM root).
// Uses CSS Custom Highlight API for contenteditable (no passive DOM edits) and a Shadow DOM mirror for inputs/textareas.

const HOST_ID = 'hsb-e2-guard-host';
const PASTE_OBSERVER_WINDOW_MS = 600;
const HOVER_OPEN_DELAY_MS = 120;
const HOVER_CLOSE_DELAY_MS = 260;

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
      --mn-bg: #FCFBF7;
      --mn-surface: #F3EFE6;
      --mn-surface-elevated: #FFFFFF;
      --mn-surface-hover: #EAE4D6;
      --mn-text: #1A1814;
      --mn-muted: #6E6A61;
      --mn-primary: #85621F;
      --mn-primary-hover: #6F5119;
      --mn-on-primary: #FCFBF7;
      --mn-accent: #D4AF37;
      --mn-border: #DFD8C8;
      --mn-border-strong: #8C8577;
      --mn-danger: #A32A29;
      --mn-danger-bg: #FBECEB;
      --mn-danger-border: #D98C8B;
      --mn-soft: #85621F;
      --mn-soft-bg: #F7F1DF;
      --mn-soft-border: rgba(212, 175, 55, 0.35);
      --mn-success: #236345;
      --mn-success-bg: #E8F3EC;
      --mn-shadow: 0 10px 30px rgba(26, 24, 20, 0.14), 0 2px 6px rgba(26, 24, 20, 0.08);
    }
    @media (prefers-color-scheme: dark) {
      :host {
        --mn-bg: #14120F;
        --mn-surface: #1D1A16;
        --mn-surface-elevated: #26221C;
        --mn-surface-hover: #2E2922;
        --mn-text: #FCFBF7;
        --mn-muted: #B5AFA4;
        --mn-primary: #D4AF37;
        --mn-primary-hover: #E2C15A;
        --mn-on-primary: #14120F;
        --mn-accent: #D4AF37;
        --mn-border: #312C24;
        --mn-border-strong: #6E6658;
        --mn-danger: #F28B82;
        --mn-danger-bg: #331A19;
        --mn-danger-border: #8F3A38;
        --mn-soft: #D4AF37;
        --mn-soft-bg: #372F1B;
        --mn-soft-border: rgba(212, 175, 55, 0.35);
        --mn-success: #6FC99A;
        --mn-success-bg: #152B20;
        --mn-shadow: 0 12px 32px rgba(0, 0, 0, 0.55), 0 2px 6px rgba(0, 0, 0, 0.35);
      }
    }
    *, *::before, *::after {
      box-sizing: border-box;
    }
    .mirror-layer {
      position: fixed;
      inset: 0;
      z-index: 2147483645;
      pointer-events: none;
    }
    .mirror-clip {
      position: fixed;
      overflow: hidden;
      pointer-events: none;
    }
    .mirror-content {
      margin: 0;
      color: transparent;
      background: transparent;
      -webkit-text-fill-color: transparent;
      pointer-events: none;
    }
    .mn-mark {
      color: transparent;
      -webkit-text-fill-color: transparent;
      border-radius: 3px;
    }
    .mn-mark-hard {
      background: rgba(163, 42, 41, 0.22);
      text-decoration: underline wavy #A32A29 1.5px;
      text-underline-offset: 2px;
    }
    .mn-mark-soft {
      background: rgba(212, 175, 55, 0.28);
      text-decoration: underline dotted #85621F 2px;
      text-underline-offset: 2px;
    }
    .mn-mark-injection {
      background: rgba(163, 42, 41, 0.28);
      text-decoration: underline solid #A32A29 2px;
      text-underline-offset: 2px;
    }
    .ui-layer {
      font-family: "Inter", "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
      color: var(--mn-text);
      font-size: 12px;
      line-height: 1.45;
    }
    .focus-ring:focus-visible {
      outline: 2px solid var(--mn-primary);
      outline-offset: 2px;
    }
    .pressable {
      transition: transform 150ms cubic-bezier(0.22, 1, 0.36, 1), background-color 150ms cubic-bezier(0.22, 1, 0.36, 1), border-color 150ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .pressable:active:not(:disabled) {
      transform: scale(0.97);
    }
    .mark-card {
      position: fixed;
      z-index: 2147483647;
      width: 280px;
      max-width: calc(100vw - 24px);
      border-radius: 12px;
      border: 1px solid var(--mn-accent);
      background: var(--mn-surface-elevated);
      color: var(--mn-text);
      box-shadow: var(--mn-shadow);
      padding: 11px 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      animation: mn-pop 150ms cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    @keyframes mn-pop {
      from {
        opacity: 0;
        transform: scale(0.95);
      }
      to {
        opacity: 1;
        transform: scale(1);
      }
    }
    .mark-card-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .mark-card-title {
      font-family: "Iowan Old Style", "Palatino Linotype", Georgia, serif;
      font-size: 13px;
      font-weight: 700;
      color: var(--mn-text);
    }
    .mark-pill {
      border-radius: 9999px;
      padding: 2px 7px;
      font-size: 10px;
      font-weight: 600;
      border: 1px solid var(--mn-danger-border);
      background: var(--mn-danger-bg);
      color: var(--mn-danger);
      white-space: nowrap;
    }
    .mark-pill.soft {
      border-color: var(--mn-soft-border);
      background: var(--mn-soft-bg);
      color: var(--mn-soft);
    }
    .mark-preview {
      border-radius: 8px;
      border: 1px solid var(--mn-border);
      background: var(--mn-surface);
      padding: 6px 8px;
      font-size: 11px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .mark-snippet {
      font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      color: var(--mn-text);
      word-break: break-all;
    }
    .mark-replacement {
      color: var(--mn-muted);
      font-size: 11px;
    }
    .mark-replacement strong {
      font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
      color: var(--mn-primary);
      font-weight: 600;
    }
    .mark-actions {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .btn-primary {
      appearance: none;
      flex: 1;
      min-height: 28px;
      border: 0;
      border-radius: 8px;
      background: var(--mn-primary);
      color: var(--mn-on-primary);
      padding: 5px 10px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-primary:hover {
      background: var(--mn-primary-hover);
    }
    .btn-secondary {
      appearance: none;
      min-height: 28px;
      border: 1px solid var(--mn-border-strong);
      border-radius: 8px;
      background: var(--mn-surface);
      color: var(--mn-text);
      padding: 5px 10px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .btn-secondary:hover {
      background: var(--mn-surface-hover);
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
    }
    .popover {
      width: 340px;
      max-width: calc(100vw - 32px);
      max-height: 60vh;
      display: flex;
      flex-direction: column;
      border-radius: 14px;
      border: 1px solid var(--mn-border);
      background: var(--mn-surface-elevated);
      box-shadow: var(--mn-shadow);
      overflow: hidden;
      animation: mn-pop 150ms cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    .pop-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 12px;
      background: var(--mn-surface);
      border-bottom: 1px solid var(--mn-border);
    }
    .pop-title-wrap {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .pop-title {
      font-family: "Iowan Old Style", "Palatino Linotype", Georgia, serif;
      font-size: 13px;
      font-weight: 700;
      color: var(--mn-text);
    }
    .pop-count {
      font-variant-numeric: tabular-nums;
      border-radius: 9999px;
      background: var(--mn-danger-bg);
      border: 1px solid var(--mn-danger-border);
      color: var(--mn-danger);
      padding: 1px 7px;
      font-size: 10px;
      font-weight: 600;
    }
    .pop-count.soft-only {
      background: var(--mn-soft-bg);
      border-color: var(--mn-soft-border);
      color: var(--mn-soft);
    }
    .close-btn {
      appearance: none;
      min-height: 24px;
      border: 1px solid var(--mn-border-strong);
      background: var(--mn-surface-elevated);
      color: var(--mn-text);
      border-radius: 8px;
      padding: 2px 8px;
      font-size: 11px;
      font-weight: 500;
      cursor: pointer;
    }
    .close-btn:hover {
      background: var(--mn-surface-hover);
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
      color: var(--mn-muted);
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
      border-radius: 10px;
      border: 1px solid var(--mn-border);
      background: var(--mn-bg);
      padding: 8px 9px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 11px;
    }
    .finding-item.injection {
      border-color: var(--mn-danger-border);
      background: var(--mn-danger-bg);
    }
    .finding-top {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .cat-pill {
      border-radius: 9999px;
      padding: 1px 7px;
      font-size: 10px;
      font-weight: 600;
      border: 1px solid var(--mn-danger-border);
      background: var(--mn-danger-bg);
      color: var(--mn-danger);
    }
    .cat-pill.soft {
      border-color: var(--mn-soft-border);
      background: var(--mn-soft-bg);
      color: var(--mn-soft);
    }
    .cat-pill.injection {
      border-color: var(--mn-danger-border);
      background: var(--mn-danger-bg);
      color: var(--mn-danger);
    }
    .tier-label {
      font-size: 10px;
      color: var(--mn-muted);
    }
    .snippet-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
    }
    .snippet {
      color: var(--mn-text);
      word-break: break-all;
    }
    .alias {
      color: var(--mn-primary);
      font-weight: 600;
    }
    .item-actions {
      display: flex;
      gap: 6px;
      margin-top: 2px;
    }
    .mini-btn {
      appearance: none;
      min-height: 24px;
      border-radius: 6px;
      border: 1px solid var(--mn-border-strong);
      background: var(--mn-surface);
      color: var(--mn-text);
      padding: 2px 8px;
      font-size: 11px;
      font-weight: 500;
      cursor: pointer;
    }
    .mini-btn.primary {
      border-color: transparent;
      background: var(--mn-primary);
      color: var(--mn-on-primary);
      font-weight: 600;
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
      min-height: 32px;
      border: 0;
      border-radius: 8px;
      background: var(--mn-primary);
      color: var(--mn-on-primary);
      padding: 7px 10px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .copy-btn:hover {
      background: var(--mn-primary-hover);
    }
    .copy-status {
      font-size: 11px;
      color: var(--mn-success);
    }
    .copy-status.err {
      color: var(--mn-danger);
    }
    .pop-footer {
      border-top: 1px solid var(--mn-border);
      padding: 7px 12px;
      font-size: 10px;
      color: var(--mn-muted);
      background: var(--mn-surface);
    }
    .badge-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 30px;
      border-radius: 9999px;
      border: 1px solid var(--mn-danger-border);
      background: var(--mn-danger-bg);
      color: var(--mn-danger);
      padding: 5px 12px;
      font-size: 12px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      cursor: pointer;
      box-shadow: var(--mn-shadow);
    }
    .badge-btn:hover {
      filter: brightness(0.97);
    }
    .badge-btn.soft-only {
      border-color: var(--mn-soft-border);
      background: var(--mn-soft-bg);
      color: var(--mn-soft);
    }
    .dot {
      width: 7px;
      height: 7px;
      border-radius: 9999px;
      background: currentColor;
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation-duration: 0.01ms !important;
        transition-duration: 0.01ms !important;
      }
      .pressable:active {
        transform: none !important;
      }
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
  const formControl = targetEl.closest('textarea, input');
  if (formControl instanceof HTMLElement) {
    if (
      isSensitiveFieldMeta({
        tagName: formControl.tagName,
        inputType: formControl instanceof HTMLInputElement ? formControl.type : undefined,
        autocomplete: formControl.getAttribute('autocomplete'),
      })
    ) {
      return null;
    }
    return formControl;
  }
  if (targetEl instanceof HTMLElement && targetEl.isContentEditable) {
    let root: HTMLElement = targetEl;
    while (root.parentElement && root.parentElement.isContentEditable) {
      root = root.parentElement;
    }
    if (
      isSensitiveFieldMeta({
        tagName: root.tagName,
        autocomplete: root.getAttribute('autocomplete'),
      })
    ) {
      return null;
    }
    return root;
  }
  const editable = targetEl.closest(
    '[contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"], [role="textbox"]'
  );
  if (!(editable instanceof HTMLElement)) {
    return null;
  }
  if (
    isSensitiveFieldMeta({
      tagName: editable.tagName,
      autocomplete: editable.getAttribute('autocomplete'),
    })
  ) {
    return null;
  }
  return editable;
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
    return 'Suspicious instruction';
  }
  return finding.tier === 'soft' ? 'Possible private info' : 'Secret';
}

function severityPillClass(tone: MarkTone): string {
  return tone === 'soft' ? 'mark-pill soft' : 'mark-pill';
}

function sameFinding(a: GuardFinding | null, b: GuardFinding | null): boolean {
  if (!a || !b) {
    return false;
  }
  return a.category === b.category && a.start === b.start && a.end === b.end;
}

function initGuard(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  if (isExcludedAppOrigin(window.location.origin)) {
    return;
  }
  if (document.getElementById(HOST_ID)) {
    return;
  }

  const currentSiteHost = siteKeyFromUrl(window.location.href);
  const engine = new HighlightEngine();

  let hostEl: HTMLDivElement | null = null;
  let shadowRoot: ShadowRoot | null = null;
  let mirrorLayerEl: HTMLDivElement | null = null;
  let uiLayerEl: HTMLDivElement | null = null;
  let useAdoptedStyles = false;

  let siteDisabled = false;
  let debounceTimer: number | null = null;
  let pasteObserver: MutationObserver | null = null;
  let pasteObserverTimer: number | null = null;
  let activeFindingsObserver: MutationObserver | null = null;
  let observedEditable: HTMLElement | null = null;
  let fieldResizeObserver: ResizeObserver | null = null;
  let resizedEditable: HTMLElement | null = null;
  let syncRafId: number | null = null;

  let activeEditable: HTMLElement | null = null;
  let lastRawText = '';
  let currentSummary: GuardSummary = EMPTY_SUMMARY;
  const ignoredKeys = new Set<string>();

  let isPopoverOpen = false;
  let copyStatusText = '';
  let copyStatusIsError = false;

  let activeMarkFinding: GuardFinding | null = null;
  let activeMarkRect: DOMRect | null = null;
  let hoverOpenTimer: number | null = null;
  let hoverCloseTimer: number | null = null;
  let isPointerInsideCard = false;

  function clearHoverTimers(): void {
    if (hoverOpenTimer !== null) {
      window.clearTimeout(hoverOpenTimer);
      hoverOpenTimer = null;
    }
    if (hoverCloseTimer !== null) {
      window.clearTimeout(hoverCloseTimer);
      hoverCloseTimer = null;
    }
  }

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

      if (!useAdoptedStyles) {
        const style = document.createElement('style');
        style.textContent = buildStyles();
        shadowRoot.appendChild(style);
      }

      mirrorLayerEl = document.createElement('div');
      mirrorLayerEl.className = 'mirror-layer';
      mirrorLayerEl.setAttribute('aria-hidden', 'true');

      uiLayerEl = document.createElement('div');
      uiLayerEl.className = 'ui-layer';

      shadowRoot.appendChild(mirrorLayerEl);
      shadowRoot.appendChild(uiLayerEl);
    }

    if (!hostEl.isConnected) {
      document.documentElement.appendChild(hostEl);
    }
    return true;
  }

  function closeMarkCard(): void {
    clearHoverTimers();
    if (!activeMarkFinding) {
      return;
    }
    activeMarkFinding = null;
    activeMarkRect = null;
    isPointerInsideCard = false;
    renderUI();
  }

  function handleIgnoreFinding(finding: GuardFinding): void {
    ignoredKeys.add(findingIgnoreKey(lastRawText, finding));
    if (sameFinding(activeMarkFinding, finding)) {
      activeMarkFinding = null;
      activeMarkRect = null;
      isPointerInsideCard = false;
    }
    if (activeEditable) {
      runScan(activeEditable, true);
    }
  }

  function handleRedactFinding(finding: GuardFinding): void {
    if (!activeEditable || !activeEditable.isConnected) {
      return;
    }
    const ok = engine.redactMatch(activeEditable, lastRawText, finding);
    if (ok) {
      activeMarkFinding = null;
      activeMarkRect = null;
      isPointerInsideCard = false;
      runScan(activeEditable, true);
    }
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
    renderUI();
  }

  function renderMarkCard(target: HTMLElement): void {
    if (!activeMarkFinding || !activeMarkRect || siteDisabled) {
      return;
    }
    const stillActive = currentSummary.findings.find((f) => sameFinding(f, activeMarkFinding));
    if (!stillActive) {
      activeMarkFinding = null;
      activeMarkRect = null;
      return;
    }

    const tone = toneForFinding(stillActive);
    const card = document.createElement('section');
    card.className = 'mark-card';
    card.setAttribute('aria-label', 'Privacy mark action');

    const cardWidth = Math.min(280, Math.max(200, window.innerWidth - 24));
    const left = Math.max(12, Math.min(activeMarkRect.left, window.innerWidth - cardWidth - 12));
    const preferTop = activeMarkRect.top - 134;
    const top =
      preferTop >= 12
        ? preferTop
        : Math.min(Math.max(12, activeMarkRect.bottom + 8), Math.max(12, window.innerHeight - 150));

    card.style.left = left + 'px';
    card.style.top = top + 'px';

    card.addEventListener('mouseenter', () => {
      isPointerInsideCard = true;
      if (hoverCloseTimer !== null) {
        window.clearTimeout(hoverCloseTimer);
        hoverCloseTimer = null;
      }
    });
    card.addEventListener('mouseleave', () => {
      isPointerInsideCard = false;
      if (hoverCloseTimer !== null) {
        window.clearTimeout(hoverCloseTimer);
      }
      hoverCloseTimer = window.setTimeout(() => {
        hoverCloseTimer = null;
        if (!isPointerInsideCard) {
          closeMarkCard();
        }
      }, HOVER_CLOSE_DELAY_MS);
    });

    const topRow = document.createElement('div');
    topRow.className = 'mark-card-top';

    const title = document.createElement('span');
    title.className = 'mark-card-title';
    title.textContent = plainGuardCategoryLabel(stillActive.category);

    const pill = document.createElement('span');
    pill.className = severityPillClass(tone);
    pill.textContent = tierDisplayLabel(stillActive);

    topRow.appendChild(title);
    topRow.appendChild(pill);
    card.appendChild(topRow);

    const preview = document.createElement('div');
    preview.className = 'mark-preview';

    const snippetText = extractGuardSnippet(lastRawText, stillActive, 44);
    if (snippetText) {
      const snippetEl = document.createElement('span');
      snippetEl.className = 'mark-snippet';
      snippetEl.textContent = snippetText;
      preview.appendChild(snippetEl);
    }

    const repEl = document.createElement('span');
    repEl.className = 'mark-replacement';
    if (stillActive.category === 'prompt_injection') {
      repEl.textContent = 'Instruction override detected. Review before sending.';
    } else {
      const strong = document.createElement('strong');
      strong.textContent = stillActive.suggestion;
      repEl.append('Replace with ', strong);
    }
    preview.appendChild(repEl);
    card.appendChild(preview);

    const actions = document.createElement('div');
    actions.className = 'mark-actions';

    if (stillActive.category !== 'prompt_injection') {
      const redactBtn = document.createElement('button');
      redactBtn.type = 'button';
      redactBtn.className = 'btn-primary pressable focus-ring';
      redactBtn.textContent = 'Redact';
      redactBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        handleRedactFinding(stillActive);
      });
      actions.appendChild(redactBtn);
    }

    const ignoreBtn = document.createElement('button');
    ignoreBtn.type = 'button';
    ignoreBtn.className = 'btn-secondary pressable focus-ring';
    ignoreBtn.textContent = 'Ignore';
    ignoreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      handleIgnoreFinding(stillActive);
    });
    actions.appendChild(ignoreBtn);

    card.appendChild(actions);
    target.appendChild(card);
  }

  function renderUI(): void {
    if (siteDisabled || !currentSummary.hasFindings) {
      isPopoverOpen = false;
      copyStatusText = '';
      copyStatusIsError = false;
      activeMarkFinding = null;
      activeMarkRect = null;
      if (uiLayerEl) {
        uiLayerEl.textContent = '';
      }
      return;
    }

    if (!ensureShadowHost() || !uiLayerEl) {
      return;
    }

    uiLayerEl.textContent = '';

    renderMarkCard(uiLayerEl);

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
      title.textContent = 'Privacy Check';

      const countPill = document.createElement('span');
      countPill.className = softOnly ? 'pop-count soft-only' : 'pop-count';
      countPill.textContent = String(currentSummary.findings.length);

      titleWrap.appendChild(title);
      titleWrap.appendChild(countPill);

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'close-btn pressable focus-ring';
      closeBtn.textContent = 'Close';
      closeBtn.addEventListener('click', () => {
        isPopoverOpen = false;
        renderUI();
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
        catPill.textContent = plainGuardCategoryLabel(finding.category);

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

        const itemActions = document.createElement('div');
        itemActions.className = 'item-actions';
        if (!isInjection) {
          const rowRedact = document.createElement('button');
          rowRedact.type = 'button';
          rowRedact.className = 'mini-btn primary pressable focus-ring';
          rowRedact.textContent = 'Redact';
          rowRedact.addEventListener('click', () => handleRedactFinding(finding));
          itemActions.appendChild(rowRedact);
        }
        const rowIgnore = document.createElement('button');
        rowIgnore.type = 'button';
        rowIgnore.className = 'mini-btn pressable focus-ring';
        rowIgnore.textContent = 'Ignore';
        rowIgnore.addEventListener('click', () => handleIgnoreFinding(finding));
        itemActions.appendChild(rowIgnore);
        item.appendChild(itemActions);

        list.appendChild(item);
      }

      body.appendChild(list);

      const actions = document.createElement('div');
      actions.className = 'actions';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'copy-btn pressable focus-ring';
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
      footer.textContent = 'Rules run locally on-device. Nothing leaves without your action.';
      popover.appendChild(footer);

      root.appendChild(popover);
    }

    const badgeBtn = document.createElement('button');
    badgeBtn.type = 'button';
    badgeBtn.className = softOnly ? 'badge-btn soft-only pressable focus-ring' : 'badge-btn pressable focus-ring';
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
      renderUI();
    });

    root.appendChild(badgeBtn);
    uiLayerEl.appendChild(root);
  }

  function renderHighlights(): void {
    if (siteDisabled || !currentSummary.hasFindings || !activeEditable) {
      engine.clear(mirrorLayerEl);
      return;
    }
    if (!ensureShadowHost()) {
      return;
    }
    engine.render(activeEditable, lastRawText, currentSummary.findings, mirrorLayerEl);
    if (activeMarkFinding) {
      activeMarkRect = engine.findMatchRect(activeMarkFinding);
      if (!activeMarkRect) {
        activeMarkFinding = null;
      }
    }
  }

  function scheduleGeometrySync(): void {
    if (siteDisabled || !activeEditable || !currentSummary.hasFindings) {
      return;
    }
    if (syncRafId !== null) {
      return;
    }
    syncRafId = window.requestAnimationFrame(() => {
      syncRafId = null;
      if (siteDisabled || !activeEditable || !activeEditable.isConnected) {
        return;
      }
      if (activeEditable instanceof HTMLTextAreaElement || activeEditable instanceof HTMLInputElement) {
        renderHighlights();
      } else if (activeMarkFinding) {
        activeMarkRect = engine.findMatchRect(activeMarkFinding);
      }
      if (activeMarkFinding) {
        renderUI();
      }
    });
  }

  function syncActiveFindingsObserver(editable: HTMLElement | null): void {
    if (siteDisabled || !currentSummary.hasFindings || !editable || !editable.isConnected) {
      if (activeFindingsObserver) {
        activeFindingsObserver.disconnect();
        activeFindingsObserver = null;
      }
      observedEditable = null;
    } else if (observedEditable !== editable && typeof MutationObserver === 'function') {
      if (activeFindingsObserver) {
        activeFindingsObserver.disconnect();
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

    if (siteDisabled || !currentSummary.hasFindings || !editable || !editable.isConnected) {
      if (fieldResizeObserver) {
        fieldResizeObserver.disconnect();
        fieldResizeObserver = null;
      }
      resizedEditable = null;
    } else if (resizedEditable !== editable && typeof ResizeObserver === 'function') {
      if (fieldResizeObserver) {
        fieldResizeObserver.disconnect();
      }
      fieldResizeObserver = new ResizeObserver(() => {
        scheduleGeometrySync();
      });
      fieldResizeObserver.observe(editable);
      resizedEditable = editable;
    }
  }

  function runScan(editable: HTMLElement, force = false): void {
    if (siteDisabled || !editable.isConnected) {
      currentSummary = EMPTY_SUMMARY;
      lastRawText = '';
      syncActiveFindingsObserver(null);
      renderHighlights();
      renderUI();
      return;
    }
    const rawText = readEditableText(editable);
    if (!force && rawText === lastRawText && currentSummary === EMPTY_SUMMARY && !rawText.trim()) {
      return;
    }
    lastRawText = rawText;
    copyStatusText = '';
    copyStatusIsError = false;

    const rawAnalysis = analyzeGuardInput(rawText);
    const filtered = filterIgnoredFindings(rawText, rawAnalysis.findings, ignoredKeys);
    currentSummary = summarizeGuardFindings(filtered);

    syncActiveFindingsObserver(editable);
    renderHighlights();
    renderUI();
  }

  function scheduleScan(editable: HTMLElement): void {
    activeEditable = editable;
    if (siteDisabled) {
      return;
    }
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
    }
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      if (activeEditable && !siteDisabled) {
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

  function applySiteDisabledState(disabledSites: unknown): void {
    const list = Array.isArray(disabledSites)
      ? disabledSites.filter((v): v is string => typeof v === 'string')
      : [];
    const nextDisabled = isSiteDisabled(list, currentSiteHost);
    if (nextDisabled === siteDisabled) {
      return;
    }
    siteDisabled = nextDisabled;
    if (siteDisabled) {
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      currentSummary = EMPTY_SUMMARY;
      syncActiveFindingsObserver(null);
      renderHighlights();
      renderUI();
    } else if (activeEditable && activeEditable.isConnected) {
      runScan(activeEditable, true);
    }
  }

  function syncSitePreference(): void {
    try {
      const storage = typeof chrome !== 'undefined' ? chrome.storage?.local : undefined;
      if (storage?.get) {
        void Promise.resolve(storage.get([SITE_DISABLED_STORAGE_KEY])).then(
          (res: Record<string, unknown>) => {
            applySiteDisabledState(res?.[SITE_DISABLED_STORAGE_KEY]);
          }
        );
      }
      chrome?.storage?.onChanged?.addListener((changes, areaName) => {
        if (areaName === 'local' && SITE_DISABLED_STORAGE_KEY in changes) {
          applySiteDisabledState(changes[SITE_DISABLED_STORAGE_KEY]?.newValue);
        }
      });
    } catch {
      // Extension storage unavailable outside Chrome extension context.
    }
  }

  function clearActiveState(): void {
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    clearHoverTimers();
    activeEditable = null;
    lastRawText = '';
    currentSummary = EMPTY_SUMMARY;
    activeMarkFinding = null;
    activeMarkRect = null;
    isPopoverOpen = false;
    syncActiveFindingsObserver(null);
    renderHighlights();
    renderUI();
  }

  function onCaptureEvent(event: Event): void {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    if (hostEl && (event.target === hostEl || path.includes(hostEl))) {
      return;
    }

    const targetEl = getElementFromEvent(event);
    const editable = findEditable(targetEl);
    if (!editable) {
      if (event.type === 'focusin') {
        clearActiveState();
      }
      return;
    }

    if (event.type === 'focusin' && editable !== activeEditable) {
      clearActiveState();
    }

    scheduleScan(editable);
    if (event.type === 'paste') {
      watchAsyncPaste(editable);
    }
  }

  function onDocumentMouseMove(event: MouseEvent): void {
    if (siteDisabled || !currentSummary.hasFindings || engine.getActiveCount() === 0) {
      return;
    }
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    if (hostEl && (event.target === hostEl || path.includes(hostEl))) {
      return;
    }

    const hit = engine.hitTest(event.clientX, event.clientY);
    if (hit) {
      if (hoverCloseTimer !== null) {
        window.clearTimeout(hoverCloseTimer);
        hoverCloseTimer = null;
      }
      if (sameFinding(activeMarkFinding, hit.finding)) {
        return;
      }
      if (hoverOpenTimer !== null) {
        window.clearTimeout(hoverOpenTimer);
      }
      hoverOpenTimer = window.setTimeout(() => {
        hoverOpenTimer = null;
        activeMarkFinding = hit.finding;
        activeMarkRect = hit.rect;
        renderUI();
      }, HOVER_OPEN_DELAY_MS);
    } else if (activeMarkFinding && !isPointerInsideCard) {
      if (hoverOpenTimer !== null) {
        window.clearTimeout(hoverOpenTimer);
        hoverOpenTimer = null;
      }
      if (hoverCloseTimer === null) {
        hoverCloseTimer = window.setTimeout(() => {
          hoverCloseTimer = null;
          if (!isPointerInsideCard) {
            closeMarkCard();
          }
        }, HOVER_CLOSE_DELAY_MS);
      }
    } else if (hoverOpenTimer !== null) {
      window.clearTimeout(hoverOpenTimer);
      hoverOpenTimer = null;
    }
  }

  function onDocumentClick(event: MouseEvent): void {
    if (siteDisabled || !currentSummary.hasFindings) {
      return;
    }
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    if (hostEl && (event.target === hostEl || path.includes(hostEl))) {
      return;
    }

    const hit = engine.hitTest(event.clientX, event.clientY);
    if (hit) {
      clearHoverTimers();
      activeMarkFinding = hit.finding;
      activeMarkRect = hit.rect;
      renderUI();
    } else if (activeMarkFinding) {
      closeMarkCard();
    }
  }

  syncSitePreference();

  document.addEventListener('input', onCaptureEvent, true);
  document.addEventListener('paste', onCaptureEvent, true);
  document.addEventListener('focusin', onCaptureEvent, true);
  document.addEventListener('scroll', scheduleGeometrySync, true);
  window.addEventListener('resize', scheduleGeometrySync, { passive: true });
  document.addEventListener('mousemove', onDocumentMouseMove, { passive: true });
  document.addEventListener('click', onDocumentClick, true);
  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      let changed = false;
      if (activeMarkFinding) {
        closeMarkCard();
        changed = true;
      }
      if (isPopoverOpen) {
        isPopoverOpen = false;
        renderUI();
        changed = true;
      }
      if (changed) {
        e.stopPropagation();
      }
    }
  });
}

initGuard();
