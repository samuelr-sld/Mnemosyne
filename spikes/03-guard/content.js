(() => {
  'use strict';

  const HOST_ID = 'hsb-spike03-host';
  const MAX_VISIBLE_EVENTS = 8;
  const MAX_STORED_EVENTS = 50;

  const TEST_PAYLOADS = [
    {
      id: 'sentence',
      label: '1. Sentence',
      text: 'Checking capture listener on this chat editor.',
    },
    {
      id: 'pii',
      label: '2. Email+Phone',
      text: 'juan.delacruz@example.com 09170000000',
    },
    {
      id: 'code',
      label: '3. 5-Line Code',
      text: [
        'function add(a, b) {',
        '  const sum = a + b;',
        '  console.log(sum);',
        '  return sum;',
        '}',
      ].join('\n'),
    },
    {
      id: 'env',
      label: '4. Fake .env',
      text: 'API_KEY=' + 'sk-' + 'test-' + '1234567890',
    },
  ];

  const eventLog = [];
  let hostEl = null;
  let shadowRoot = null;
  let styleSheet = null;
  let useAdoptedStyles = false;
  let isCollapsed = false;
  let statusMessage = '';
  let statusTimer = null;

  function formatVisibleJson(text) {
    const raw = String(text ?? '');
    return JSON.stringify(raw).replace(
      /[\u007f-\u00a0\u200b-\u200f\u2028-\u202f\ufeff]/g,
      (ch) => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0')
    );
  }

  function inspectCleanliness(text) {
    const raw = String(text ?? '');
    return {
      hasZeroWidth: /[\u200b-\u200f\ufeff]/.test(raw),
      hasNbsp: /\u00a0/.test(raw),
      hasCr: /\r/.test(raw),
      hasDoubleNewline: /\n\n/.test(raw),
      lineCount: raw.split('\n').length,
    };
  }

  function getElementFromEvent(event) {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    const firstNode = path.length > 0 ? path[0] : event.target;
    if (!firstNode) {
      return null;
    }
    if (firstNode instanceof Element) {
      return firstNode;
    }
    return firstNode.parentElement || null;
  }

  function findEditable(targetEl) {
    if (!targetEl) {
      return null;
    }
    const formControl = targetEl.closest(
      'textarea, input:not([type="hidden"]):not([type="button"]):not([type="submit"])'
    );
    if (formControl) {
      return formControl;
    }
    if (targetEl.isContentEditable) {
      let root = targetEl;
      while (root.parentElement && root.parentElement.isContentEditable) {
        root = root.parentElement;
      }
      return root;
    }
    return targetEl.closest(
      '[contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"], [role="textbox"]'
    );
  }

  function readEditableText(editable) {
    if (!editable) {
      return '';
    }
    if (editable instanceof HTMLTextAreaElement || editable instanceof HTMLInputElement) {
      return editable.value ?? '';
    }
    return editable.innerText ?? '';
  }

  function getTagName(el) {
    return el ? el.tagName.toLowerCase() : 'none';
  }

  function getRole(el) {
    if (!el) {
      return 'none';
    }
    return el.getAttribute('role') || 'none';
  }

  function setStatus(msg) {
    statusMessage = msg;
    if (statusTimer) {
      clearTimeout(statusTimer);
    }
    statusTimer = setTimeout(() => {
      statusMessage = '';
      renderOverlay();
    }, 1800);
    renderOverlay();
  }

  async function copyText(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      setStatus('Copied ' + label);
    } catch (err) {
      setStatus('Clipboard error: ' + (err && err.message ? err.message : 'blocked'));
    }
  }

  function recordSnapshot(eventType, targetEl, editable) {
    const rawText = readEditableText(editable);
    const entry = {
      timestamp: new Date().toISOString(),
      site: location.hostname,
      eventType,
      targetTag: getTagName(targetEl),
      targetRole: getRole(targetEl),
      editableTag: getTagName(editable),
      editableRole: getRole(editable),
      length: rawText.length,
      flags: inspectCleanliness(rawText),
      escapedInnerText: formatVisibleJson(rawText),
    };

    console.log('[Spike 03 Guard]', entry);

    eventLog.unshift(entry);
    if (eventLog.length > MAX_STORED_EVENTS) {
      eventLog.length = MAX_STORED_EVENTS;
    }
    renderOverlay();
  }

  function onCaptureEvent(event) {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    if (hostEl && (event.target === hostEl || path.includes(hostEl))) {
      return;
    }

    const targetEl = getElementFromEvent(event);
    const editable = findEditable(targetEl);
    if (!editable) {
      return;
    }

    recordSnapshot(event.type, targetEl, editable);

    // Rich-text editors handle paste in the bubble phase and often suppress native input events.
    // Capture a post-DOM tick snapshot so paste text is recorded even when input does not fire.
    if (event.type === 'paste') {
      setTimeout(() => {
        if (editable.isConnected) {
          recordSnapshot('paste (post-DOM)', targetEl, editable);
        }
      }, 0);
    }
  }

  function buildStyles() {
    return `
      :host {
        all: initial;
      }
      .panel {
        position: fixed;
        right: 12px;
        bottom: 12px;
        z-index: 2147483647;
        width: 410px;
        max-width: calc(100vw - 24px);
        max-height: 75vh;
        display: flex;
        flex-direction: column;
        background: #111827;
        color: #f9fafb;
        border: 1px solid #374151;
        border-radius: 10px;
        box-shadow: 0 10px 25px rgba(0, 0, 0, 0.45);
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 11px;
        line-height: 1.4;
      }
      .panel.collapsed {
        width: auto;
      }
      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 10px;
        background: #1f2937;
        border-bottom: 1px solid #374151;
        border-radius: 10px 10px 0 0;
      }
      .panel.collapsed .header {
        border-bottom: none;
        border-radius: 10px;
      }
      .title {
        font-weight: 700;
        color: #93c5fd;
        white-space: nowrap;
      }
      .site {
        color: #9ca3af;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .header-actions {
        display: flex;
        gap: 4px;
      }
      button {
        appearance: none;
        background: #374151;
        color: #f9fafb;
        border: 1px solid #4b5563;
        border-radius: 5px;
        padding: 3px 6px;
        font: inherit;
        font-size: 10px;
        cursor: pointer;
      }
      button:hover {
        background: #4b5563;
      }
      .body {
        padding: 8px 10px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .panel.collapsed .body {
        display: none;
      }
      .toolbar {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .status {
        color: #34d399;
        min-height: 14px;
      }
      .list {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .empty {
        color: #9ca3af;
        padding: 8px 0;
      }
      .entry {
        background: #030712;
        border: 1px solid #1f2937;
        border-radius: 6px;
        padding: 6px;
        display: flex;
        flex-direction: column;
        gap: 3px;
      }
      .meta {
        display: flex;
        justify-content: space-between;
        gap: 6px;
        color: #d1d5db;
      }
      .ev-type {
        color: #fbbf24;
        font-weight: 700;
      }
      .targets {
        color: #9ca3af;
        font-size: 10px;
      }
      .flags {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .flag {
        padding: 1px 4px;
        border-radius: 3px;
        font-size: 10px;
        background: #1f2937;
        color: #9ca3af;
      }
      .flag.warn {
        background: #7f1d1d;
        color: #fecaca;
      }
      .flag.ok {
        background: #064e3b;
        color: #a7f3d0;
      }
      .text-box {
        background: #111827;
        border: 1px solid #1f2937;
        border-radius: 4px;
        padding: 4px 6px;
        color: #e5e7eb;
        word-break: break-all;
        white-space: pre-wrap;
        max-height: 90px;
        overflow-y: auto;
      }
    `;
  }

  function formatFlags(flags) {
    const items = [];
    items.push({ text: 'lines:' + flags.lineCount, cls: 'ok' });
    if (flags.hasZeroWidth) {
      items.push({ text: 'ZERO-WIDTH', cls: 'warn' });
    }
    if (flags.hasNbsp) {
      items.push({ text: 'NBSP', cls: 'warn' });
    }
    if (flags.hasCr) {
      items.push({ text: 'CR', cls: 'warn' });
    }
    if (flags.hasDoubleNewline) {
      items.push({ text: 'DOUBLE-NL', cls: 'warn' });
    }
    return items;
  }

  function ensureOverlay() {
    if (!document.documentElement) {
      return false;
    }
    if (!hostEl) {
      hostEl = document.createElement('div');
      hostEl.id = HOST_ID;
      shadowRoot = hostEl.attachShadow({ mode: 'open' });
      try {
        if ('adoptedStyleSheets' in shadowRoot && typeof CSSStyleSheet === 'function') {
          styleSheet = new CSSStyleSheet();
          styleSheet.replaceSync(buildStyles());
          shadowRoot.adoptedStyleSheets = [styleSheet];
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

  function renderOverlay() {
    if (!ensureOverlay() || !shadowRoot) {
      return;
    }

    shadowRoot.textContent = '';

    if (!useAdoptedStyles) {
      const style = document.createElement('style');
      style.textContent = buildStyles();
      shadowRoot.appendChild(style);
    }

    const panel = document.createElement('div');
    panel.className = isCollapsed ? 'panel collapsed' : 'panel';

    const header = document.createElement('div');
    header.className = 'header';

    const titleWrap = document.createElement('div');
    titleWrap.style.display = 'flex';
    titleWrap.style.gap = '6px';
    titleWrap.style.overflow = 'hidden';

    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = 'Spike 03 Guard';

    const site = document.createElement('span');
    site.className = 'site';
    site.textContent = location.hostname + ' (' + eventLog.length + ')';

    titleWrap.appendChild(title);
    titleWrap.appendChild(site);

    const headerActions = document.createElement('div');
    headerActions.className = 'header-actions';

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.textContent = isCollapsed ? 'Expand' : 'Minimize';
    toggleBtn.addEventListener('click', () => {
      isCollapsed = !isCollapsed;
      renderOverlay();
    });
    headerActions.appendChild(toggleBtn);

    header.appendChild(titleWrap);
    header.appendChild(headerActions);
    panel.appendChild(header);

    const body = document.createElement('div');
    body.className = 'body';

    const toolbar = document.createElement('div');
    toolbar.className = 'toolbar';

    for (const payload of TEST_PAYLOADS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'Copy ' + payload.label;
      btn.addEventListener('click', () => copyText(payload.text, payload.label));
      toolbar.appendChild(btn);
    }

    const copyLogBtn = document.createElement('button');
    copyLogBtn.type = 'button';
    copyLogBtn.textContent = 'Copy Log JSON';
    copyLogBtn.addEventListener('click', () => {
      copyText(JSON.stringify(eventLog, null, 2), 'Log JSON');
    });
    toolbar.appendChild(copyLogBtn);

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.textContent = 'Clear';
    clearBtn.addEventListener('click', () => {
      eventLog.length = 0;
      setStatus('Cleared log');
    });
    toolbar.appendChild(clearBtn);

    body.appendChild(toolbar);

    if (statusMessage) {
      const status = document.createElement('div');
      status.className = 'status';
      status.textContent = statusMessage;
      body.appendChild(status);
    }

    const list = document.createElement('div');
    list.className = 'list';

    const visibleEntries = eventLog.slice(0, MAX_VISIBLE_EVENTS);
    if (visibleEntries.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'Waiting for capture-phase input or paste events in chat box...';
      list.appendChild(empty);
    } else {
      for (const entry of visibleEntries) {
        const card = document.createElement('div');
        card.className = 'entry';

        const meta = document.createElement('div');
        meta.className = 'meta';

        const evType = document.createElement('span');
        evType.className = 'ev-type';
        evType.textContent = entry.eventType;

        const len = document.createElement('span');
        len.textContent = 'len=' + entry.length;

        meta.appendChild(evType);
        meta.appendChild(len);
        card.appendChild(meta);

        const targets = document.createElement('div');
        targets.className = 'targets';
        targets.textContent =
          'target=' +
          entry.targetTag +
          '[role=' +
          entry.targetRole +
          '] | editable=' +
          entry.editableTag +
          '[role=' +
          entry.editableRole +
          ']';
        card.appendChild(targets);

        const flagsRow = document.createElement('div');
        flagsRow.className = 'flags';
        for (const f of formatFlags(entry.flags)) {
          const badge = document.createElement('span');
          badge.className = 'flag ' + f.cls;
          badge.textContent = f.text;
          flagsRow.appendChild(badge);
        }
        card.appendChild(flagsRow);

        const textBox = document.createElement('div');
        textBox.className = 'text-box';
        textBox.textContent = entry.escapedInnerText;
        card.appendChild(textBox);

        list.appendChild(card);
      }
    }

    body.appendChild(list);
    panel.appendChild(body);
    shadowRoot.appendChild(panel);
  }

  document.addEventListener('input', onCaptureEvent, true);
  document.addEventListener('paste', onCaptureEvent, true);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderOverlay, { once: true });
  } else {
    renderOverlay();
  }
})();
