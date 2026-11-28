import { useCallback, useEffect, useState } from 'react';
import type { InboxStatus } from '@hybrid/contracts';
import { MockScenarioControls } from '../mocks';
import { EvalSlideModal } from '../components/EvalSlideModal';
import { AskView } from '../features/ask/AskView';
import { CaptureView } from '../features/capture/CaptureView';
import { ConstellationView } from '../features/constellation/ConstellationView';
import {
  SAFE_ABSENT_STATUS,
  safeReadInboxStatus,
  shouldShowInbox,
} from '../features/inbox/inboxHelpers';
import { InboxView } from '../features/inbox/InboxView';
import { SynthesizeView } from '../features/synthesize/SynthesizeView';
import { VaultView } from '../features/vault/VaultView';
import { getOnDeviceAIStatusCopy, useOnDeviceAI } from './onDeviceAI';
import {
  PRIVACY_CLAIM,
  PRODUCT_MONIKER,
  PRODUCT_NAME,
  PRODUCT_TAGLINE,
  STORAGE_POSITIONING_DETAIL,
  STORAGE_POSITIONING_SHORT,
} from './branding';
import { ROUTES, useAppRouter } from './router';
import { ServicesContext, isMockMode, services } from './services';

export function App() {
  const { route, navigate, replaceRoute, initialAskQuery, clearAskFragment } = useAppRouter();
  const [inboxStatus, setInboxStatus] = useState<InboxStatus>(SAFE_ABSENT_STATUS);
  const [inboxChecked, setInboxChecked] = useState(false);
  const [vaultSelectedMemoryId, setVaultSelectedMemoryId] = useState<string | null>(null);
  const [lastAskCitedIds, setLastAskCitedIds] = useState<string[]>([]);
  const [isOffline, setIsOffline] = useState<boolean>(() => !navigator.onLine);
  const [refreshKey, setRefreshKey] = useState(0);
  const [showEvalSlide, setShowEvalSlide] = useState(false);
  const onDeviceAI = useOnDeviceAI(services.ask, refreshKey);
  const refreshOnDeviceAI = onDeviceAI.refreshStatus;

  const handleScenarioChange = useCallback(() => {
    setLastAskCitedIds([]);
    setRefreshKey((prev) => prev + 1);
  }, []);

  const inspectMemoryInVault = useCallback(
    (memoryId: string) => {
      setVaultSelectedMemoryId(memoryId);
      navigate('vault');
    },
    [navigate]
  );

  useEffect(() => {
    // Contract 009: also offline for a while after a cloud call fails at the network level.
    const { network } = services;
    if (network) {
      setIsOffline(network.isOffline());
      return network.subscribe(() => setIsOffline(network.isOffline()));
    }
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
    const syncInboxStatus = () => {
      void safeReadInboxStatus(services.inbox).then((status) => {
        if (active) {
          setInboxStatus(status);
          setInboxChecked(true);
        }
      });
    };
    syncInboxStatus();
    window.addEventListener('focus', syncInboxStatus);
    const unsubscribe = services.memory.subscribe(() => {
      syncInboxStatus();
      void refreshOnDeviceAI();
    });
    return () => {
      active = false;
      window.removeEventListener('focus', syncInboxStatus);
      unsubscribe();
    };
  }, [refreshKey, refreshOnDeviceAI]);

  useEffect(() => {
    void refreshOnDeviceAI();
  }, [refreshOnDeviceAI, route]);

  useEffect(() => {
    if (inboxChecked && !shouldShowInbox(inboxStatus) && route === 'inbox') {
      replaceRoute('capture');
    }
  }, [inboxChecked, inboxStatus, replaceRoute, route]);

  const statusCopy = getOnDeviceAIStatusCopy(onDeviceAI.status, onDeviceAI.downloadFraction);

  return (
    <ServicesContext.Provider value={services}>
      <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100">
        <header className="border-b border-slate-800 bg-slate-900/90">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3">
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/20 text-sm font-bold text-sky-300 ring-1 ring-sky-500/40">
                {PRODUCT_MONIKER}
              </div>
              <div>
                <h1 className="text-sm font-semibold tracking-tight text-slate-100">
                  {PRODUCT_NAME}
                </h1>
                <p className="text-[11px] text-slate-400">{PRODUCT_TAGLINE}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              {onDeviceAI.status === null && (
                <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-1 font-medium text-slate-300">
                  {statusCopy.chipLabel}
                </span>
              )}

              {onDeviceAI.status === 'ready' && (
                <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 font-medium text-emerald-300">
                  {statusCopy.chipLabel}
                </span>
              )}

              {onDeviceAI.status === 'needs_download' && (
                <>
                  <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 font-medium text-amber-300">
                    {statusCopy.chipLabel}
                  </span>
                  {statusCopy.showEnableButton && (
                    <button
                      type="button"
                      disabled={onDeviceAI.isEnabling}
                      onClick={() => void onDeviceAI.enableLocal()}
                      className="rounded-full bg-sky-500 px-2.5 py-1 font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                    >
                      Enable on-device AI
                    </button>
                  )}
                </>
              )}

              {onDeviceAI.status === 'downloading' && (
                <>
                  <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 font-medium text-amber-300">
                    {statusCopy.chipLabel}
                  </span>
                  {statusCopy.progressLabel && (
                    <span className="rounded-full border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 font-medium text-sky-300">
                      {statusCopy.progressLabel}
                    </span>
                  )}
                </>
              )}

              {onDeviceAI.status === 'unavailable' && (
                <>
                  <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 font-medium text-amber-300">
                    {statusCopy.chipLabel}
                  </span>
                  {statusCopy.showAskWithCloudAction && (
                    <button
                      type="button"
                      onClick={() => navigate('ask')}
                      className="rounded-full border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 font-medium text-sky-300 hover:bg-sky-500/25"
                    >
                      Ask with cloud
                    </button>
                  )}
                </>
              )}

              {shouldShowInbox(inboxStatus) && (
                <button
                  type="button"
                  onClick={() => navigate('inbox')}
                  className="rounded-full border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 font-medium text-sky-300 hover:bg-sky-500/25"
                >
                  {inboxStatus.pending > 0 ? 'Inbox: ' + inboxStatus.pending + ' pending' : 'Inbox'}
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
            {ROUTES.filter((item) => item.id !== 'inbox' || shouldShowInbox(inboxStatus)).map(
              (item) => {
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
                    {item.id === 'inbox' && inboxStatus.pending > 0 && (
                      <span className="ml-1.5 rounded-full bg-sky-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-sky-200">
                        {inboxStatus.pending}
                      </span>
                    )}
                  </button>
                );
              }
            )}
          </nav>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
          {onDeviceAI.error && route !== 'ask' && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
              <span>On-device AI error: {onDeviceAI.error}</span>
              <div className="flex flex-wrap gap-2">
                {onDeviceAI.status === 'needs_download' ? (
                  <button
                    type="button"
                    onClick={() => void onDeviceAI.enableLocal()}
                    className="rounded border border-rose-400/50 bg-rose-900/40 px-2.5 py-1 font-medium text-rose-100 hover:bg-rose-800/50"
                  >
                    Try again
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void onDeviceAI.refreshStatus()}
                    className="rounded border border-rose-400/50 bg-rose-900/40 px-2.5 py-1 font-medium text-rose-100 hover:bg-rose-800/50"
                  >
                    Check status
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigate('ask')}
                  className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700"
                >
                  Open Ask
                </button>
              </div>
            </div>
          )}

          {route === 'capture' && (
            <CaptureView
              onNavigate={navigate}
              onDeviceAI={onDeviceAI}
              onInspectMemory={inspectMemoryInVault}
            />
          )}
          {route === 'vault' && (
            <VaultView
              refreshKey={refreshKey}
              initialSelectedId={vaultSelectedMemoryId}
              onConsumeInitialSelection={() => setVaultSelectedMemoryId(null)}
              onDeviceAI={onDeviceAI}
              onNavigate={navigate}
            />
          )}
          {route === 'inbox' && shouldShowInbox(inboxStatus) && (
            <InboxView
              refreshKey={refreshKey}
              inboxStatus={inboxStatus}
              onStatusUpdated={setInboxStatus}
              onInspectMemory={inspectMemoryInVault}
              onNavigate={navigate}
            />
          )}
          {route === 'ask' && (
            <AskView
              initialAskQuery={initialAskQuery}
              onConsumeAskFragment={clearAskFragment}
              isOffline={isOffline}
              onDeviceAI={onDeviceAI}
              onNavigate={navigate}
              onInspectMemory={inspectMemoryInVault}
              onLastAskCitationsChange={setLastAskCitedIds}
            />
          )}
          {route === 'synthesize' && (
            <SynthesizeView refreshKey={refreshKey} isOffline={isOffline} onNavigate={navigate} />
          )}
          {route === 'constellation' && (
            <ConstellationView
              refreshKey={refreshKey}
              highlightedMemoryIds={lastAskCitedIds}
              onInspectMemory={inspectMemoryInVault}
              onNavigate={navigate}
            />
          )}
        </main>

        {isMockMode && <MockScenarioControls onChange={handleScenarioChange} />}

        <footer className="border-t border-slate-800 bg-slate-950 px-4 py-3 text-center text-xs text-slate-400">
          <div className="mx-auto max-w-6xl space-y-1.5">
            <p>{PRIVACY_CLAIM}</p>
            <p className="text-[11px] text-slate-500">{STORAGE_POSITIONING_SHORT}</p>
            <div className="flex flex-wrap items-center justify-center gap-3 text-[11px] text-slate-400">
              <button
                type="button"
                onClick={() => setShowEvalSlide(true)}
                className="text-sky-400 underline-offset-2 hover:text-sky-300 hover:underline"
              >
                Shield evaluation slide
              </button>
            </div>
            <details className="mx-auto max-w-3xl text-[11px] text-slate-400">
              <summary className="cursor-pointer text-slate-400 hover:text-slate-200">
                Local storage & security model
              </summary>
              <p className="mt-1.5 rounded border border-slate-800 bg-slate-900/70 px-3 py-2 text-left text-slate-300">
                {STORAGE_POSITIONING_DETAIL}
              </p>
            </details>
          </div>
        </footer>

        {showEvalSlide && <EvalSlideModal onClose={() => setShowEvalSlide(false)} />}
      </div>
    </ServicesContext.Provider>
  );
}
