import { useEffect, useState } from 'react';
import type { LocalStatus } from '@hybrid/contracts';
import {
  getMockScenarios,
  resetMockScenarios,
  subscribeMockScenarios,
  updateMockScenarios,
  type MockScenarioState,
} from './scenarios';

const LOCAL_STATUS_OPTIONS: LocalStatus[] = [
  'ready',
  'needs_download',
  'downloading',
  'unavailable',
];

export function MockScenarioControls({ onChange }: { onChange?: () => void }) {
  const [scenarios, setScenarios] = useState<MockScenarioState>(() => getMockScenarios());
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    return subscribeMockScenarios(() => {
      setScenarios(getMockScenarios());
      onChange?.();
    });
  }, [onChange]);

  return (
    <section
      aria-label="Mock scenario controls"
      className="border-t border-slate-800 bg-slate-900/90 px-4 py-2 text-xs text-slate-300"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded bg-amber-500/20 px-2 py-0.5 font-medium text-amber-300">
            Mock Mode
          </span>
          <span className="text-slate-400">
            Nano: <strong className="text-slate-200">{scenarios.localStatus}</strong> | Offline:{' '}
            <strong className="text-slate-200">{String(scenarios.simulateOffline)}</strong> |
            Extension:{' '}
            <strong className="text-slate-200">
              {scenarios.extensionInstalled ? 'installed' : 'absent'}
            </strong>
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => resetMockScenarios()}
            className="rounded border border-slate-700 px-2 py-1 text-slate-300 hover:bg-slate-800"
          >
            Reset scenarios
          </button>
          <button
            type="button"
            onClick={() => setIsOpen((v) => !v)}
            className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-slate-200 hover:bg-slate-700"
          >
            {isOpen ? 'Hide mock controls' : 'Configure scenarios'}
          </button>
        </div>
      </div>

      {isOpen && (
        <div className="mx-auto mt-3 grid max-w-6xl gap-3 border-t border-slate-800 pt-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1">
            <span className="text-slate-400">LocalStatus</span>
            <select
              value={scenarios.localStatus}
              onChange={(e) =>
                updateMockScenarios({ localStatus: e.target.value as LocalStatus })
              }
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
            >
              {LOCAL_STATUS_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={scenarios.slowCaptureProgress}
              onChange={(e) => updateMockScenarios({ slowCaptureProgress: e.target.checked })}
            />
            <span>Slow per-chunk capture progress</span>
          </label>

          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={scenarios.simulateNanoFailure}
              onChange={(e) => updateMockScenarios({ simulateNanoFailure: e.target.checked })}
            />
            <span>Simulate Nano failure (rules_only)</span>
          </label>

          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={scenarios.forceUnresolvedFindings}
              onChange={(e) => updateMockScenarios({ forceUnresolvedFindings: e.target.checked })}
            />
            <span>Force unresolved egress findings</span>
          </label>

          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={scenarios.simulateOffline}
              onChange={(e) => updateMockScenarios({ simulateOffline: e.target.checked })}
            />
            <span>Simulate offline (reject cloud)</span>
          </label>

          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={scenarios.simulateCloudError}
              onChange={(e) => updateMockScenarios({ simulateCloudError: e.target.checked })}
            />
            <span>Simulate cloud error</span>
          </label>

          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={scenarios.includeUnknownPlaceholders}
              onChange={(e) =>
                updateMockScenarios({ includeUnknownPlaceholders: e.target.checked })
              }
            />
            <span>Include unknown placeholder</span>
          </label>

          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={scenarios.extensionInstalled}
              onChange={(e) => updateMockScenarios({ extensionInstalled: e.target.checked })}
            />
            <span>Extension installed (Inbox visible)</span>
          </label>

          <label className="flex items-center gap-2">
            <span className="text-slate-400">Inbox pending</span>
            <input
              type="number"
              min={0}
              max={9}
              value={scenarios.inboxPendingCount}
              onChange={(e) =>
                updateMockScenarios({ inboxPendingCount: Number(e.target.value) || 0 })
              }
              className="w-16 rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-slate-100"
            />
          </label>
        </div>
      )}
    </section>
  );
}
