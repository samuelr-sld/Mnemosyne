import { useCallback, useEffect, useRef, useState } from 'react';
import type { AskService, LocalStatus } from '@hybrid/contracts';

export interface OnDeviceAIState {
  status: LocalStatus | null;
  downloadFraction: number | null;
  isEnabling: boolean;
  error: string | null;
  enableLocal: () => Promise<void>;
  refreshStatus: () => Promise<void>;
}

export interface OnDeviceAIStatusCopy {
  chipLabel: string;
  progressLabel: string | null;
  showEnableButton: boolean;
  showAskWithCloudAction: boolean;
}

export function clampFraction(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

export function formatDownloadPercent(fraction: number): number {
  return Math.round(clampFraction(fraction) * 100);
}

/**
 * Single wording mapping for on-device Nano availability across the header chip,
 * Capture banner, and Ask On-Device AI panel.
 */
export function getOnDeviceAIStatusCopy(
  status: LocalStatus | null,
  downloadFraction: number | null
): OnDeviceAIStatusCopy {
  if (status === null) {
    return {
      chipLabel: 'Checking on-device AI...',
      progressLabel: null,
      showEnableButton: false,
      showAskWithCloudAction: false,
    };
  }
  if (status === 'ready') {
    return {
      chipLabel: 'Full protection (Nano ready)',
      progressLabel: null,
      showEnableButton: false,
      showAskWithCloudAction: false,
    };
  }
  if (status === 'needs_download') {
    return {
      chipLabel: 'Rules only',
      progressLabel: null,
      showEnableButton: true,
      showAskWithCloudAction: false,
    };
  }
  if (status === 'downloading') {
    return {
      chipLabel: 'Rules only',
      progressLabel:
        downloadFraction !== null
          ? 'Downloading Nano: ' + formatDownloadPercent(downloadFraction) + '%'
          : 'Downloading Nano...',
      showEnableButton: false,
      showAskWithCloudAction: false,
    };
  }
  return {
    chipLabel: 'Rules only (Nano not supported on this device)',
    progressLabel: null,
    showEnableButton: false,
    showAskWithCloudAction: true,
  };
}

export function useOnDeviceAI(ask: AskService, refreshKey: number): OnDeviceAIState {
  const [status, setStatus] = useState<LocalStatus | null>(null);
  const [downloadFraction, setDownloadFraction] = useState<number | null>(null);
  const [isEnabling, setIsEnabling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const enablingRef = useRef(false);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshStatus = useCallback(async () => {
    if (enablingRef.current) {
      return;
    }
    const seq = ++requestSeqRef.current;
    try {
      const next = await ask.localStatus();
      if (!mountedRef.current || enablingRef.current || seq !== requestSeqRef.current) {
        return;
      }
      setStatus(next);
      setError(null);
      setDownloadFraction(null);
    } catch (err) {
      if (!mountedRef.current || enablingRef.current || seq !== requestSeqRef.current) {
        return;
      }
      setStatus('unavailable');
      setDownloadFraction(null);
      setError(err instanceof Error ? err.message : 'Failed to check on-device AI status.');
    }
  }, [ask]);

  useEffect(() => {
    if (!enablingRef.current) {
      void refreshStatus();
    }
  }, [refreshStatus, refreshKey]);

  useEffect(() => {
    const onFocus = () => {
      if (!enablingRef.current) {
        void refreshStatus();
      }
    };
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
    };
  }, [refreshStatus]);

  useEffect(() => {
    if (status !== 'downloading' || isEnabling) {
      return undefined;
    }
    const timerId = window.setInterval(() => {
      if (!enablingRef.current) {
        void refreshStatus();
      }
    }, 3000);
    return () => {
      window.clearInterval(timerId);
    };
  }, [isEnabling, refreshStatus, status]);

  const enableLocal = useCallback(async () => {
    if (enablingRef.current) {
      return;
    }
    enablingRef.current = true;
    setIsEnabling(true);
    setError(null);
    setDownloadFraction(0);
    setStatus('downloading');

    try {
      const nextStatus = await ask.enableLocal((fraction) => {
        if (mountedRef.current) {
          setDownloadFraction(clampFraction(fraction));
        }
      });
      if (!mountedRef.current) {
        return;
      }
      setStatus(nextStatus);
      setDownloadFraction(null);
    } catch (err) {
      if (!mountedRef.current) {
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to enable on-device AI.');
      setDownloadFraction(null);
      try {
        const fallbackStatus = await ask.localStatus();
        if (mountedRef.current) {
          setStatus(fallbackStatus);
        }
      } catch {
        if (mountedRef.current) {
          setStatus('unavailable');
        }
      }
    } finally {
      enablingRef.current = false;
      if (mountedRef.current) {
        setIsEnabling(false);
      }
    }
  }, [ask]);

  return {
    status,
    downloadFraction,
    isEnabling,
    error,
    enableLocal,
    refreshStatus,
  };
}
