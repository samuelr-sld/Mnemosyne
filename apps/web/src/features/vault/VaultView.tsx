import { useCallback, useEffect, useState } from 'react';
import type { Detection, InboxStatus, MemoryItem } from '@hybrid/contracts';
import { useServices } from '../../app/services';

export function VaultView({ refreshKey }: { refreshKey: number }) {
  const { memory, inbox } = useServices();
  const [items, setItems] = useState<MemoryItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detections, setDetections] = useState<Detection[]>([]);
  const [inboxStatus, setInboxStatus] = useState<InboxStatus | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const loadVault = useCallback(async () => {
    const [status, list] = await Promise.all([inbox.status(), memory.list()]);
    setInboxStatus(status);
    setItems(list);
  }, [inbox, memory]);

  useEffect(() => {
    void loadVault();
    return memory.subscribe(() => {
      void loadVault();
    });
  }, [loadVault, memory, refreshKey]);

  async function inspectDetections(id: string) {
    setSelectedId(id);
    setActionNotice(null);
    const hits = await memory.detections(id);
    setDetections(hits);
  }

  async function handleClearFlag(id: string) {
    await memory.clearInjectionFlag(id);
    setActionNotice('Cleared injectionFlag on ' + id + '.');
  }

  async function handleRemove(id: string) {
    await memory.remove(id);
    if (selectedId === id) {
      setSelectedId(null);
      setDetections([]);
    }
    setActionNotice('Removed ' + id + ' from mock store.');
  }

  async function handleSyncInbox() {
    setActionNotice(null);
    const drained = await inbox.sync();
    setActionNotice('Synced ' + drained.length + ' extension outbox item(s).');
    await loadVault();
  }

  const inspectedItem = items.find((item) => item.id === selectedId) ?? null;

  return (
    <div className="space-y-6">
      {inboxStatus?.installed && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900/70 p-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">Extension Inbox</h3>
            <p className="text-xs text-slate-400">
              Pending outbox items: <strong className="text-slate-200">{inboxStatus.pending}</strong>
            </p>
          </div>
          <button
            type="button"
            disabled={inboxStatus.pending === 0}
            onClick={() => void handleSyncInbox()}
            className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
          >
            Drain inbox
          </button>
        </div>
      )}

      {actionNotice && (
        <div className="rounded border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200">
          {actionNotice}
        </div>
      )}

      <div className="space-y-4">
        {items.map((item) => (
          <article
            key={item.id}
            className="rounded-lg border border-slate-800 bg-slate-900/70 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">{item.title}</h3>
                <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                  {item.id} | {item.type} | channel: {item.provenance.channel}
                  {item.provenance.siteUrl ? ' (' + item.provenance.siteUrl + ')' : ''}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={
                    item.protection === 'full'
                      ? 'rounded-full bg-emerald-500/20 px-2 py-0.5 text-emerald-300'
                      : 'rounded-full bg-amber-500/20 px-2 py-0.5 text-amber-300'
                  }
                >
                  {item.protection}
                </span>
                {item.injectionFlag && (
                  <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-rose-300">
                    injectionFlag
                  </span>
                )}
              </div>
            </div>

            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <div className="space-y-1">
                <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                  Raw Text (local only)
                </div>
                <pre className="max-h-36 overflow-auto whitespace-pre-wrap rounded border border-slate-800 bg-slate-950 p-2.5 font-mono text-xs text-slate-300">
                  {item.rawText}
                </pre>
              </div>
              <div className="space-y-1">
                <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                  Sanitized Copy
                </div>
                <pre className="max-h-36 overflow-auto whitespace-pre-wrap rounded border border-slate-800 bg-slate-950 p-2.5 font-mono text-xs text-emerald-200">
                  {item.sanitizedText}
                </pre>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void inspectDetections(item.id)}
                className={
                  selectedId === item.id
                    ? 'rounded bg-sky-500/20 px-2.5 py-1 text-xs text-sky-300 ring-1 ring-sky-500/50'
                    : 'rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800'
                }
              >
                Inspect detections
              </button>
              {item.injectionFlag && (
                <button
                  type="button"
                  onClick={() => void handleClearFlag(item.id)}
                  className="rounded border border-emerald-700/60 bg-emerald-950/50 px-2.5 py-1 text-xs text-emerald-300 hover:bg-emerald-900/50"
                >
                  Review and Clear Flag
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleRemove(item.id)}
                className="rounded border border-rose-700/60 bg-rose-950/50 px-2.5 py-1 text-xs text-rose-300 hover:bg-rose-900/50"
              >
                Remove
              </button>
            </div>

            {inspectedItem?.id === item.id && (
              <div className="mt-3 border-t border-slate-800 pt-3">
                <div className="text-xs font-medium text-slate-300">
                  Shield Detections ({detections.length}):
                </div>
                {detections.length === 0 ? (
                  <p className="mt-1 text-xs text-slate-500">No entities detected.</p>
                ) : (
                  <ul className="mt-2 space-y-1.5">
                    {detections.map((d, idx) => (
                      <li
                        key={idx}
                        className="flex flex-wrap items-center gap-2 rounded border border-slate-800 bg-slate-950 px-3 py-1.5 font-mono text-xs"
                      >
                        <span className="text-sky-300">{d.placeholder}</span>
                        <span className="text-slate-400">
                          [{d.start}..{d.end}] &quot;{item.rawText.slice(d.start, d.end)}&quot;
                        </span>
                        <span className="text-slate-200">{d.category}</span>
                        <span
                          className={
                            d.tier === 'hard'
                              ? 'rounded bg-rose-500/20 px-1.5 py-0.5 text-rose-300'
                              : 'rounded bg-purple-500/20 px-1.5 py-0.5 text-purple-300'
                          }
                        >
                          {d.tier}
                        </span>
                        <span className="text-slate-400">via {d.source}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
