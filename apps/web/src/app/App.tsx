import { useCallback, useEffect, useState } from 'react';
import type { InboxStatus, LocalStatus } from '@hybrid/contracts';
import { MockScenarioControls } from '../mocks';
import { AskView } from '../features/ask/AskView';
import { CaptureView } from '../features/capture/CaptureView';
import { ConstellationView } from '../features/constellation/ConstellationView';
import { SynthesizeView } from '../features/synthesize/SynthesizeView';
import { VaultView } from '../features/vault/VaultView';
import { ROUTES, useAppRouter } from './router';
import { ServicesContext, services } from './services';

export function App() {
  const { route, navigate, initialAskQuery, clearAskFragment } = useAppRouter();
  const [localStatus, setLocalStatus] = useState<LocalStatus>('ready');
  const [inboxStatus, setInboxStatus] = useState<InboxStatus>({ installed: false, pending: 0 });
  const [isOffline, setIsOffline] = useState<boolean>(() => !navigator.onLine);
  const [refreshKey, setRefreshKey] = useState(0);

  const handleScenarioChange = useCallback(() => {
    setRefreshKey((prev) => prev + 1);
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    let active = true;
    void services.ask.localStatus().then((status) => {
      if (active) {
        setLocalStatus(status);
      }
    });
    void services.inbox.status().then((status) => {
      if (active) {
        setInboxStatus(status);
      }
    });
    return () => {
      active = false;
    };
  }, [refreshKey]);

  const isRulesOnly = localStatus !== 'ready';

  return (
    <ServicesContext.Provider value={services}>
      <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100">
        <header className="border-b border-slate-800 bg-slate-900/90">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3">
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/20 text-sm font-bold text-sky-300 ring-1 ring-sky-500/40">
                HS
              </div>
              <div>
                <h1 className="text-sm font-semibold tracking-tight text-slate-100">
                  hybrid-second-brain
                </h1>
                <p className="text-[11px] text-slate-400">Local privacy firewall & memory</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className={
                  isRulesOnly
                    ? 'rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 font-medium text-amber-300'
                    : 'rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 font-medium text-emerald-300'
                }
              >
                {isRulesOnly ? 'Rules only (' + localStatus + ')' : 'Full protection (Nano ready)'}
              </span>

              {inboxStatus.installed && (
                <button
                  type="button"
                  onClick={() => navigate('vault')}
                  className="rounded-full border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 font-medium text-sky-300 hover:bg-sky-500/25"
                >
                  Inbox: {inboxStatus.pending} pending
                </button>
              )}

              <span
                className={
                  isOffline
                    ? 'rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-amber-300'
                    : 'rounded-full border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-300'
                }
              >
                {isOffline ? 'Browser offline' : 'Browser online'}
              </span>
            </div>
          </div>

          <nav aria-label="Primary routes" className="mx-auto flex max-w-6xl gap-1 px-4 pb-2">
            {ROUTES.map((item) => {
              const active = route === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  className={
                    active
                      ? 'rounded-md bg-slate-800 px-3 py-1.5 text-xs font-semibold text-sky-300 ring-1 ring-slate-700'
                      : 'rounded-md px-3 py-1.5 text-xs font-medium text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                  }
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
          {route === 'capture' && <CaptureView />}
          {route === 'vault' && <VaultView refreshKey={refreshKey} />}
          {route === 'ask' && (
            <AskView
              refreshKey={refreshKey}
              initialAskQuery={initialAskQuery}
              onConsumeAskFragment={clearAskFragment}
              isOffline={isOffline}
            />
          )}
          {route === 'synthesize' && (
            <SynthesizeView refreshKey={refreshKey} isOffline={isOffline} />
          )}
          {route === 'constellation' && <ConstellationView refreshKey={refreshKey} />}
        </main>

        <MockScenarioControls onChange={handleScenarioChange} />

        <footer className="border-t border-slate-800 bg-slate-950 px-4 py-3 text-center text-xs text-slate-400">
          Nothing leaves the device without local scrubbing and user approval.
        </footer>
      </div>
    </ServicesContext.Provider>
  );
}
