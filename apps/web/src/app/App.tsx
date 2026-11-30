import {
  useCallback,
  useEffect,
  useState,
  type CSSProperties,
  type MouseEvent,
} from 'react';
import type { InboxStatus } from '@hybrid/contracts';
import { EvalSlideModal } from '../components/EvalSlideModal';
import {
  Button,
  CodeIcon,
  FileTextIcon,
  LinkIcon,
  MOTION_DURATIONS,
  useAnimatedPresence,
} from '../components/ui';
import { useAskSlots } from '../features/ask/useAskSlots';
import { CaptureView } from '../features/capture/CaptureView';
import { useBrainSlots } from '../features/constellation/useBrainSlots';
import {
  SAFE_ABSENT_STATUS,
  safeReadInboxStatus,
  safeReadPendingDecisions,
  shouldShowInboxRoute,
} from '../features/inbox/inboxHelpers';
import { InboxView } from '../features/inbox/InboxView';
import { VaultDetailPanel } from '../features/vault/VaultDetailPanel';
import { VaultView } from '../features/vault/VaultView';
import { MockScenarioControls } from '../mocks';
import { AppShell } from './AppShell';
import { BrainContainer } from './BrainContainer';
import { HomeContainer } from './HomeContainer';
import { SettingsModal } from './SettingsModal';
import { useOnDeviceAI } from './onDeviceAI';
import { useAppRouter, type AppRoute } from './router';
import { ServicesContext, isMockMode, services } from './services';
import { useTheme } from './theme';

export function App() {
  const {
    route,
    navigate,
    replaceRoute,
    initialAskQuery,
    clearAskFragment,
    initialMemoryId,
    clearMemoryFragment,
    homeIntent,
    clearHomeIntent,
    brainView,
    setBrainView,
  } = useAppRouter();
  const { theme, toggleTheme } = useTheme();

  const [inboxStatus, setInboxStatus] = useState<InboxStatus>(SAFE_ABSENT_STATUS);
  const [inboxChecked, setInboxChecked] = useState(false);
  const [pendingDecisionsCount, setPendingDecisionsCount] = useState(0);
  const [decisionsChecked, setDecisionsChecked] = useState(false);
  const [focusedMemoryId, setFocusedMemoryId] = useState<string | null>(null);
  const [pendingFocusMemoryId, setPendingFocusMemoryId] = useState<string | null>(null);
  const [selectedMemoryIds, setSelectedMemoryIds] = useState<string[]>([]);
  const [highlightedMemoryIds, setHighlightedMemoryIds] = useState<string[]>([]);
  const [showCapture, setShowCapture] = useState(false);
  const [captureChannel, setCaptureChannel] = useState<'text' | 'file' | 'link'>('text');
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [isOffline, setIsOffline] = useState<boolean>(() => !navigator.onLine);
  const [refreshKey, setRefreshKey] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showEvalSlide, setShowEvalSlide] = useState(false);
  const [evalTriggerOrigin, setEvalTriggerOrigin] = useState<{ px: string; pct: string }>({
    px: '50% 50%',
    pct: 'center',
  });

  const onDeviceAI = useOnDeviceAI(services.ask, refreshKey);
  const refreshOnDeviceAI = onDeviceAI.refreshStatus;

  const handleScenarioChange = useCallback(() => {
    setFocusedMemoryId(null);
    setPendingFocusMemoryId(null);
    setSelectedMemoryIds([]);
    setHighlightedMemoryIds([]);
    setRefreshKey((prev) => prev + 1);
  }, []);

  const handleNavigate = useCallback(
    (nextRoute: AppRoute, hash?: string) => {
      navigate(nextRoute, hash);
    },
    [navigate]
  );

  const handleToggleTheme = useCallback(() => {
    toggleTheme();
  }, [toggleTheme]);

  const openMemoryInBrain = useCallback(
    (memoryId: string) => {
      setFocusedMemoryId(null);
      setPendingFocusMemoryId(memoryId);
      setBrainView('constellation');
      handleNavigate('brain', '#memory=' + encodeURIComponent(memoryId));
    },
    [handleNavigate, setBrainView]
  );

  const openMemoryInList = useCallback(
    (memoryId: string) => {
      setFocusedMemoryId(null);
      setPendingFocusMemoryId(memoryId);
      handleNavigate('vault', '#memory=' + encodeURIComponent(memoryId));
    },
    [handleNavigate]
  );

  const askAboutMemory = useCallback(
    (title: string) => {
      handleNavigate('home', '#q=' + encodeURIComponent('What do my notes say about "' + title + '"?'));
    },
    [handleNavigate]
  );

  useEffect(() => {
    if (initialMemoryId) {
      setFocusedMemoryId(null);
      setPendingFocusMemoryId(initialMemoryId);
      setBrainView('constellation');
      clearMemoryFragment();
    }
  }, [clearMemoryFragment, initialMemoryId, setBrainView]);

  useEffect(() => {
    if (homeIntent === 'capture') {
      setShowCapture(true);
      clearHomeIntent();
    } else if (homeIntent === 'ask') {
      clearHomeIntent();
    }
  }, [clearHomeIntent, homeIntent]);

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
    const syncPendingDecisions = () => {
      void safeReadPendingDecisions(services.inbox).then((list) => {
        if (active) {
          setPendingDecisionsCount(list.length);
          setDecisionsChecked(true);
        }
      });
    };
    syncInboxStatus();
    syncPendingDecisions();
    window.addEventListener('focus', syncInboxStatus);
    window.addEventListener('focus', syncPendingDecisions);
    const unsubscribe = services.memory.subscribe(() => {
      syncInboxStatus();
      syncPendingDecisions();
      void refreshOnDeviceAI();
    });
    const unsubscribeInbox =
      services.inbox.subscribe?.(() => {
        syncPendingDecisions();
      }) ?? (() => {});
    return () => {
      active = false;
      window.removeEventListener('focus', syncInboxStatus);
      window.removeEventListener('focus', syncPendingDecisions);
      unsubscribe();
      unsubscribeInbox();
    };
  }, [refreshKey, refreshOnDeviceAI]);

  useEffect(() => {
    void refreshOnDeviceAI();
  }, [refreshOnDeviceAI, route]);

  const canShowInbox = shouldShowInboxRoute(inboxStatus, pendingDecisionsCount);

  useEffect(() => {
    if (inboxChecked && decisionsChecked && !canShowInbox && route === 'inbox') {
      replaceRoute('home');
    }
  }, [canShowInbox, decisionsChecked, inboxChecked, replaceRoute, route]);

  const consumePendingFocus = useCallback(() => {
    setPendingFocusMemoryId(null);
  }, []);

  const ask = useAskSlots({
    isOffline,
    onDeviceAI,
    onNavigate: navigate,
    onOpenMemoryInBrain: openMemoryInBrain,
    onLastAskCitationsChange: setHighlightedMemoryIds,
    initialAskQuery,
    onConsumeAskFragment: clearAskFragment,
  });

  const brain = useBrainSlots({
    refreshKey,
    isOffline,
    onNavigate: navigate,
    onFocusMemory: setFocusedMemoryId,
    onOpenMemoryInList: openMemoryInList,
    onAskAboutMemory: askAboutMemory,
    selectedMemoryIds,
    onSelectedMemoryIdsChange: setSelectedMemoryIds,
    pendingFocusMemoryId,
    onFocusConsumed: consumePendingFocus,
    highlightedMemoryIds,
  });

  const handleOpenEvalSlide = useCallback((event?: MouseEvent<HTMLButtonElement>) => {
    if (event?.currentTarget) {
      const rect = event.currentTarget.getBoundingClientRect();
      const cx = Math.round(rect.left + rect.width / 2);
      const cy = Math.round(rect.top + rect.height / 2);
      const pctX =
        typeof window !== 'undefined' && window.innerWidth > 0
          ? Math.round((cx / window.innerWidth) * 100)
          : 50;
      const pctY =
        typeof window !== 'undefined' && window.innerHeight > 0
          ? Math.round((cy / window.innerHeight) * 100)
          : 50;
      setEvalTriggerOrigin({ px: `${cx}px ${cy}px`, pct: `${pctX}% ${pctY}%` });
    } else {
      setEvalTriggerOrigin({ px: '50% 50%', pct: 'center' });
    }
    setShowEvalSlide(true);
  }, []);

  const capturePresence = useAnimatedPresence(showCapture, MOTION_DURATIONS.exitBase);
  const evalPresence = useAnimatedPresence(showEvalSlide, MOTION_DURATIONS.exitFast);
  const homeCaptureSlot = capturePresence.mounted ? (
    <div
      className={
        capturePresence.state === 'exiting' ? 'animate-exit pointer-events-none' : 'animate-arc-enter'
      }
      style={{ '--arc-x': '-12px', '--arc-y': '12px' } as CSSProperties}
    >
      <CaptureView
        initialChannel={captureChannel}
        onClose={() => setShowCapture(false)}
        onNavigate={handleNavigate}
        onDeviceAI={onDeviceAI}
        onInspectMemory={openMemoryInBrain}
      />
    </div>
  ) : null;

  const toggleSelectedMemoryId = useCallback((memoryId: string) => {
    setSelectedMemoryIds((prev) =>
      prev.includes(memoryId) ? prev.filter((id) => id !== memoryId) : [...prev, memoryId]
    );
  }, []);

  const brainListSlot = (
    <VaultView
      refreshKey={refreshKey}
      initialSelectedId={pendingFocusMemoryId}
      onConsumeInitialSelection={consumePendingFocus}
      onDeviceAI={onDeviceAI}
      onNavigate={navigate}
      selectedIds={selectedMemoryIds}
      onToggleSelect={toggleSelectedMemoryId}
    />
  );

  const openCaptureFromComposer = (channel: 'text' | 'file' | 'link') => {
    setCaptureChannel(channel);
    setShowCapture(true);
    setPlusMenuOpen(false);
  };

  const fallbackPlusMenuContent = (
    <div className="space-y-1">
      <p className="px-2.5 py-1 text-[11px] font-semibold tracking-wider text-[var(--color-text-muted)] uppercase">
        Add to memory
      </p>
      <button
        type="button"
        role="menuitem"
        onClick={() => openCaptureFromComposer('text')}
        className="focus-ring pressable flex w-full cursor-pointer items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-xs text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface)]"
      >
        <CodeIcon size={16} className="shrink-0 text-[var(--color-primary-strong)]" />
        <div>
          <div className="font-medium">Paste note or code</div>
          <div className="text-[11px] text-[var(--color-text-muted)]">
            Private info is scrubbed on your device
          </div>
        </div>
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={() => openCaptureFromComposer('file')}
        className="focus-ring pressable flex w-full cursor-pointer items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-xs text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface)]"
      >
        <FileTextIcon size={16} className="shrink-0 text-[var(--color-primary-strong)]" />
        <div>
          <div className="font-medium">Upload PDF or text file</div>
          <div className="text-[11px] text-[var(--color-text-muted)]">
            Parsed locally without network requests
          </div>
        </div>
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={() => openCaptureFromComposer('link')}
        className="focus-ring pressable flex w-full cursor-pointer items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-xs text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface)]"
      >
        <LinkIcon size={16} className="shrink-0 text-[var(--color-primary-strong)]" />
        <div>
          <div className="font-medium">Save a link</div>
          <div className="text-[11px] text-[var(--color-text-muted)]">
            Stored with title and note, never fetched
          </div>
        </div>
      </button>
    </div>
  );

  return (
    <ServicesContext.Provider value={services}>
      <AppShell
        route={route}
        onNavigate={handleNavigate}
        inboxStatus={inboxStatus}
        pendingDecisionsCount={pendingDecisionsCount}
        showInbox={canShowInbox}
        onDeviceAI={onDeviceAI}
        isOffline={isOffline}
        onOpenSettings={() => setSettingsOpen(true)}
        sidebarChatsSlot={ask.chatHistorySlot}
      >
        <div
          className={route === 'home' ? 'h-full animate-crossfade-enter' : 'hidden'}
          aria-hidden={route !== 'home'}
        >
          <HomeContainer
            onNavigate={handleNavigate}
            onDeviceAI={onDeviceAI}
            isOffline={isOffline}
            onOpenMemoryInBrain={openMemoryInBrain}
            onLastAskCitationsChange={setHighlightedMemoryIds}
            initialAskQuery={initialAskQuery}
            onConsumeAskFragment={clearAskFragment}
            captureStreamSlot={homeCaptureSlot}
            streamSlot={ask.streamSlot}
            composerProps={{
              ...ask.composerProps,
              plusMenuOpen,
              onPlusMenuOpenChange: setPlusMenuOpen,
              plusMenuContent: fallbackPlusMenuContent,
            }}
          />
        </div>

        {route === 'brain' && (
          <div className="h-full min-h-0 animate-crossfade-enter">
            <BrainContainer
              onNavigate={navigate}
              viewMode={brainView}
              onViewModeChange={setBrainView}
              focusedMemoryId={brainView === 'constellation' ? focusedMemoryId : null}
              onFocusMemory={setFocusedMemoryId}
              selectedMemoryIds={selectedMemoryIds}
              onSelectedMemoryIdsChange={setSelectedMemoryIds}
              pendingFocusMemoryId={pendingFocusMemoryId}
              onFocusConsumed={consumePendingFocus}
              highlightedMemoryIds={highlightedMemoryIds}
              isOffline={isOffline}
              onDeviceAI={onDeviceAI}
              constellationSlot={brain.constellationSlot}
              listSlot={brainListSlot}
              toolbarSlot={
                brainView === 'list' && selectedMemoryIds.length > 0 ? (
                  <Button variant="secondary" size="sm" onClick={brain.openSynthesize}>
                    Synthesize or Safe Copy ({selectedMemoryIds.length})
                  </Button>
                ) : undefined
              }
              detailPanelSlot={
                brainView === 'constellation' && focusedMemoryId !== null ? (
                  <VaultDetailPanel
                    memoryId={focusedMemoryId}
                    refreshKey={refreshKey}
                    onDeleted={(deletedId) => {
                      if (focusedMemoryId === deletedId) {
                        setFocusedMemoryId(null);
                      }
                    }}
                  />
                ) : undefined
              }
              synthesizeBarSlot={brain.synthesizeBarSlot}
            />
          </div>
        )}

        {route === 'inbox' && canShowInbox && (
          <div className="h-full min-h-0 animate-crossfade-enter">
            <InboxView
              refreshKey={refreshKey}
              inboxStatus={inboxStatus}
              onStatusUpdated={setInboxStatus}
              onInspectMemory={openMemoryInBrain}
              onNavigate={handleNavigate}
            />
          </div>
        )}
      </AppShell>

      {import.meta.env.DEV && isMockMode && (
        <MockScenarioControls onChange={handleScenarioChange} />
      )}

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onDeviceAI={onDeviceAI}
        isOffline={isOffline}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onOpenEvalSlide={handleOpenEvalSlide}
      />

      {evalPresence.mounted && (
        <div
          data-eval-slide-shell={evalPresence.state}
          style={
            {
              transformOrigin: evalTriggerOrigin.px,
              '--mn-origin': evalTriggerOrigin.pct,
            } as CSSProperties
          }
          className={[
            'fixed inset-0 z-50',
            evalPresence.state === 'exiting' ? 'animate-popover-exit pointer-events-none' : '',
          ].join(' ')}
        >
          <EvalSlideModal onClose={() => setShowEvalSlide(false)} />
        </div>
      )}
    </ServicesContext.Provider>
  );
}
