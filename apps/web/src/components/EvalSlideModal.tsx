import { useEffect } from 'react';
import {
  buildEvalSlideSvg,
  EVAL_CATEGORY_HIGHLIGHTS,
  EVAL_DELTA_ROWS,
  EVAL_HEADLINE_ROWS,
  EVAL_LATENCY,
  EVAL_SLIDE_META,
} from './evalSlideData';

interface EvalSlideModalProps {
  onClose: () => void;
}

export function EvalSlideModal({ onClose }: EvalSlideModalProps) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  function handleDownloadSvg() {
    const svg = buildEvalSlideSvg();
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'mnemosyne-shield-eval-slide.svg';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="eval-slide-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm"
    >
      <div className="max-h-[92vh] w-full max-w-6xl overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <h2 id="eval-slide-title" className="text-lg font-bold text-slate-100">
              {EVAL_SLIDE_META.title}
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              {EVAL_SLIDE_META.dataset} | SHA-256{' '}
              <span className="font-mono text-slate-300">
                {EVAL_SLIDE_META.datasetSha256.slice(0, 16)}...
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadSvg}
              className="rounded-md bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
            >
              Download SVG slide
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              Close
            </button>
          </div>
        </div>

        <div className="mt-4 rounded-lg border border-amber-500/40 bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-200">
          {EVAL_SLIDE_META.honestyNotice}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-slate-800 bg-slate-950 p-3.5">
            <div className="text-[11px] font-medium text-slate-400">
              Secret recall (target &gt;= 95%)
            </div>
            <div className="mt-1 text-xl font-bold text-emerald-300">100.00% (in-sample)</div>
            <div className="mt-1 text-xs text-slate-300">Held out baseline: 91.01% (91.0%)</div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950 p-3.5">
            <div className="text-[11px] font-medium text-slate-400">
              Blocking FPR (target &lt;= 5%)
            </div>
            <div className="mt-1 text-xl font-bold text-emerald-300">2.50% (in-sample)</div>
            <div className="mt-1 text-xs text-slate-300">Held out baseline: 38.75%</div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950 p-3.5">
            <div className="text-[11px] font-medium text-slate-400">
              Suggestion FPR (Nano review-only)
            </div>
            <div className="mt-1 text-xl font-bold text-amber-300">46.25% (in-sample)</div>
            <div className="mt-1 text-xs text-slate-300">Rules only / held out: none (no Nano)</div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950 p-3.5">
            <div className="text-[11px] font-medium text-slate-400">
              On-device latency (per prompt)
            </div>
            <div className="mt-1 text-xl font-bold text-sky-300">{EVAL_LATENCY.median} median</div>
            <div className="mt-1 text-xs text-slate-300">
              p95: {EVAL_LATENCY.p95} | Incomplete: {EVAL_LATENCY.incomplete}
            </div>
          </div>
        </div>

        <div className="mt-5 grid gap-4 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-4 lg:col-span-7">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
              Headline metrics (held out vs in-sample)
            </h3>
            <table className="mt-3 w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="pb-2 pr-3 font-medium">Metric</th>
                  <th className="pb-2 px-2 text-right font-medium text-amber-300">
                    first-contact (held out)
                  </th>
                  <th className="pb-2 px-2 text-right font-medium">rules_only (in-sample)</th>
                  <th className="pb-2 pl-2 text-right font-medium text-emerald-300">
                    full (in-sample)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900">
                {EVAL_HEADLINE_ROWS.map((row) => (
                  <tr key={row.metric}>
                    <td className="py-2 pr-3 text-slate-200">{row.metric}</td>
                    <td className="py-2 px-2 text-right font-mono text-amber-200">{row.heldOut}</td>
                    <td className="py-2 px-2 text-right font-mono text-slate-300">
                      {row.rulesOnlyInSample}
                    </td>
                    <td className="py-2 pl-2 text-right font-mono font-semibold text-emerald-300">
                      {row.fullInSample}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-4 lg:col-span-5">
            <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                full vs rules_only (both in-sample, code 2957a4c)
              </h3>
              <table className="mt-3 w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="pb-2 pr-2 font-medium">Metric</th>
                    <th className="pb-2 px-1 text-right font-medium">rules_only</th>
                    <th className="pb-2 px-1 text-right font-medium">full</th>
                    <th className="pb-2 pl-1 text-right font-medium text-sky-300">Delta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-900">
                  {EVAL_DELTA_ROWS.map((row) => (
                    <tr key={row.metric}>
                      <td className="py-1.5 pr-2 text-slate-200">{row.metric}</td>
                      <td className="py-1.5 px-1 text-right font-mono text-slate-400">
                        {row.rulesOnly}
                      </td>
                      <td className="py-1.5 px-1 text-right font-mono text-slate-200">{row.full}</td>
                      <td className="py-1.5 pl-1 text-right font-mono font-semibold text-sky-300">
                        {row.delta}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                Key category recall (held out -&gt; full in-sample)
              </h3>
              <ul className="mt-2.5 space-y-1.5 text-xs">
                {EVAL_CATEGORY_HIGHLIGHTS.map((item) => (
                  <li key={item.category} className="flex flex-wrap justify-between gap-2">
                    <span className="font-mono text-sky-300">{item.category}</span>
                    <span className="font-mono text-slate-300">
                      {item.heldOut} -&gt; <strong className="text-emerald-300">{item.fullInSample}</strong>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        <div className="mt-4 space-y-1 text-[11px] text-slate-400">
          <p>
            <strong>{EVAL_LATENCY.scope}:</strong> median {EVAL_LATENCY.median}, p95{' '}
            {EVAL_LATENCY.p95}. {EVAL_LATENCY.caveat}
          </p>
          <p className="text-slate-500">
            {EVAL_SLIDE_META.fullRunHashNote} {EVAL_SLIDE_META.offlineNote} Source:{' '}
            <span className="font-mono">eval/results/summary.md</span>.
          </p>
        </div>
      </div>
    </div>
  );
}
