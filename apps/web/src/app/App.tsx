import { useCallback, useEffect, useState } from 'react';
import type { InboxStatus } from '@hybrid/contracts';
import { EvalSlideModal } from '../components/EvalSlideModal';
import {
  SAFE_ABSENT_STATUS,
  safeReadInboxStatus,
  shouldShowInbox,
} from '../features/inbox/inboxHelpers';
import { InboxView } from '../features/inbox/InboxView';
import { MockScenarioControls } from '../mocks';
import { AppShell } from './AppShell';
import { BrainContainer } from './BrainContainer';
import { HomeContainer } from './HomeContainer';
import { SettingsModal } from './SettingsModal';
import { useOnDeviceAI } from './onDeviceAI';
import { useAppRouter } from './router';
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
    brainIntent,
    clearBrainIntent,
  } = useAppRouter();
  const { theme, toggleTheme } = useTheme();

  const [inboxStatus, setInboxStatus] = useState<InboxStatus>(SAFE_ABSENT_STATUS);
  const [inboxChecked, setInboxChecked] = useState(false);
  const [focusedMemoryId, setFocusedMemoryId] = useState<string | null>(null);
  const [pendingFocusMemoryId, setPendingFocusMemoryId] = useState<string | null>(null);
  const [selectedMemoryIds, setSelectedMemoryIds] = useState<string[]>([]);
  const [highlightedMemoryIds] = useState<string[]>([]);
  const [isOffline, setIsOffline] = useState<boolean>(() => !navigator.onLine);
  const [refreshKey, setRefreshKey] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showEvalSlide, setShowEvalSlide] = useState(false);

  const onDeviceAI = useOnDeviceAI(services.ask, refreshKey);
  const refreshOnDeviceAI = onDeviceAI.refreshStatus;

  const handleScenarioChange = useCallback(() => {
    setFocusedMemoryId(null);
    setPendingFocusMemoryId(null);
    setSelectedMemoryIds([]);
    setRefreshKey((prev) => prev + 1);
  }, []);

  const openMemoryInBrain = useCallback(
    (memoryId: string) => {
      setFocusedMemoryId(memoryId);
      setPendingFocusMemoryId(memoryId);
      setBrainView('constellation');
      navigate('brain', '#memory=' + encodeURIComponent(memoryId));
    },
    [navigate, setBrainView]
  );

  useEffect(() => {
    if (initialMemoryId) {
      setFocusedMemoryId(initialMemoryId);
      setPendingFocusMemoryId(initialMemoryId);
      clearMemoryFragment();
    }
  }, [clearMemoryFragment, initialMemoryId]);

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
      replaceRoute('home');
    }
  }, [inboxChecked, inboxStatus, replaceRoute, route]);

  return (
    <ServicesContext.Provider value={services}>
      <AppShell
        route={route}
        onNavigate={navigate}
        inboxStatus={inboxStatus}
        onDeviceAI={onDeviceAI}
        isOffline={isOffline}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenSettings={() => setSettingsOpen(true)}
      >
        <div className={route === 'home' ? 'h-full' : 'hidden'} aria-hidden={route !== 'home'}>
          <HomeContainer
            onNavigate={navigate}
            onDeviceAI={onDeviceAI}
            isOffline={isOffline}
            onOpenMemoryInBrain={openMemoryInBrain}
            initialAskQuery={initialAskQuery}
            onConsumeAskFragment={clearAskFragment}
            initialIntent={homeIntent}
            onConsumeIntent={clearHomeIntent}
          />
        </div>

        {route === 'brain' && (
          <BrainContainer
            onNavigate={navigate}
            viewMode={brainView}
            onViewModeChange={setBrainView}
            focusedMemoryId={focusedMemoryId}
            onFocusMemory={setFocusedMemoryId}
            selectedMemoryIds={selectedMemoryIds}
            onSelectedMemoryIdsChange={setSelectedMemoryIds}
            pendingFocusMemoryId={pendingFocusMemoryId}
            onFocusConsumed={() => setPendingFocusMemoryId(null)}
            highlightedMemoryIds={highlightedMemoryIds}
            initialIntent={brainIntent}
            onConsumeIntent={clearBrainIntent}
            isOffline={isOffline}
            onDeviceAI={onDeviceAI}
          />
        )}

        {route === 'inbox' && shouldShowInbox(inboxStatus) && (
          <InboxView
            refreshKey={refreshKey}
            inboxStatus={inboxStatus}
            onStatusUpdated={setInboxStatus}
            onInspectMemory={openMemoryInBrain}
            onNavigate={navigate}
          />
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
        onOpenEvalSlide={() => setShowEvalSlide(true)}
      />

      {showEvalSlide && <EvalSlideModal onClose={() => setShowEvalSlide(false)} />}
    </ServicesContext.Provider>
  );
}
