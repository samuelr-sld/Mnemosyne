import { useEffect } from 'react';
import {
  buildEvalSlideSvg,
  EVAL_CATEGORY_HIGHLIGHTS,
  EVAL_DELTA_ROWS,
  EVAL_HEADLINE_ROWS,
  EVAL_LATENCY,
  EVAL_SLIDE_META,
} from './evalSlideData';
import { Button } from './ui';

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-scrim)] p-4 backdrop-blur-sm"
    >
      <div className="max-h-[92vh] w-full max-w-6xl overflow-y-auto rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-6 shadow-2xl">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--color-border)] pb-4">
          <div>
            <h2 id="eval-slide-title" className="text-lg font-bold text-[var(--color-text)]">
              {EVAL_SLIDE_META.title}
            </h2>
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              {EVAL_SLIDE_META.dataset} | SHA-256{' '}
              <span className="font-mono text-[var(--color-text-muted)]">
                {EVAL_SLIDE_META.datasetSha256.slice(0, 16)}...
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" size="sm"
              onClick={handleDownloadSvg}
            >
              Download SVG slide
            </Button>
            <Button variant="secondary" size="sm"
              onClick={onClose}
            >
              Close
            </Button>
          </div>
        </div>

        <div className="mt-4 rounded-[var(--radius-lg)] border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] px-3.5 py-2.5 text-xs text-[var(--color-warning)]">
          {EVAL_SLIDE_META.honestyNotice}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-bg)] p-3.5">
            <div className="text-xs font-medium text-[var(--color-text-muted)]">
              Secret recall (target &gt;= 95%)
            </div>
            <div className="mt-1 text-xl font-bold text-[var(--color-success)]">100.00% (in-sample)</div>
            <div className="mt-1 text-xs text-[var(--color-text-muted)]">Held out baseline: 91.01% (91.0%)</div>
          </div>

          <div className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-bg)] p-3.5">
            <div className="text-xs font-medium text-[var(--color-text-muted)]">
              Blocking FPR (target &lt;= 5%)
            </div>
            <div className="mt-1 text-xl font-bold text-[var(--color-success)]">2.50% (in-sample)</div>
            <div className="mt-1 text-xs text-[var(--color-text-muted)]">Held out baseline: 38.75%</div>
          </div>

          <div className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-bg)] p-3.5">
            <div className="text-xs font-medium text-[var(--color-text-muted)]">
              Suggestion FPR (Nano review-only)
            </div>
            <div className="mt-1 text-xl font-bold text-[var(--color-warning)]">46.25% (in-sample)</div>
            <div className="mt-1 text-xs text-[var(--color-text-muted)]">Rules only / held out: none (no Nano)</div>
          </div>

          <div className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-bg)] p-3.5">
            <div className="text-xs font-medium text-[var(--color-text-muted)]">
              On-device latency (per prompt)
            </div>
            <div className="mt-1 text-xl font-bold text-[var(--color-primary-strong)]">{EVAL_LATENCY.median} median</div>
            <div className="mt-1 text-xs text-[var(--color-text-muted)]">
              p95: {EVAL_LATENCY.p95} | Incomplete: {EVAL_LATENCY.incomplete}
            </div>
          </div>
        </div>

        <div className="mt-5 grid gap-4 lg:grid-cols-12">
          <div className="overflow-x-auto rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-bg)] p-4 lg:col-span-7">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
              Headline metrics (held out vs in-sample)
            </h3>
            <table className="mt-3 w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--color-border)] text-[var(--color-text-muted)]">
                  <th className="pb-2 pr-3 font-medium">Metric</th>
                  <th className="pb-2 px-2 text-right font-medium text-[var(--color-warning)]">
                    first-contact (held out)
                  </th>
                  <th className="pb-2 px-2 text-right font-medium">rules_only (in-sample)</th>
                  <th className="pb-2 pl-2 text-right font-medium text-[var(--color-success)]">
                    full (in-sample)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {EVAL_HEADLINE_ROWS.map((row) => (
                  <tr key={row.metric}>
                    <td className="py-2 pr-3 text-[var(--color-text)]">{row.metric}</td>
                    <td className="py-2 px-2 text-right font-mono text-[var(--color-warning)]">{row.heldOut}</td>
                    <td className="py-2 px-2 text-right font-mono text-[var(--color-text-muted)]">
                      {row.rulesOnlyInSample}
                    </td>
                    <td className="py-2 pl-2 text-right font-mono font-semibold text-[var(--color-success)]">
                      {row.fullInSample}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-4 lg:col-span-5">
            <div className="overflow-x-auto rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-bg)] p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                full vs rules_only (both in-sample, code 2957a4c)
              </h3>
              <table className="mt-3 w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--color-border)] text-[var(--color-text-muted)]">
                    <th className="pb-2 pr-2 font-medium">Metric</th>
                    <th className="pb-2 px-1 text-right font-medium">rules_only</th>
                    <th className="pb-2 px-1 text-right font-medium">full</th>
                    <th className="pb-2 pl-1 text-right font-medium text-[var(--color-primary-strong)]">Delta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {EVAL_DELTA_ROWS.map((row) => (
                    <tr key={row.metric}>
                      <td className="py-1.5 pr-2 text-[var(--color-text)]">{row.metric}</td>
                      <td className="py-1.5 px-1 text-right font-mono text-[var(--color-text-muted)]">
                        {row.rulesOnly}
                      </td>
                      <td className="py-1.5 px-1 text-right font-mono text-[var(--color-text)]">{row.full}</td>
                      <td className="py-1.5 pl-1 text-right font-mono font-semibold text-[var(--color-primary-strong)]">
                        {row.delta}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-bg)] p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                Key category recall (held out -&gt; full in-sample)
              </h3>
              <ul className="mt-2.5 space-y-1.5 text-xs">
                {EVAL_CATEGORY_HIGHLIGHTS.map((item) => (
                  <li key={item.category} className="flex flex-wrap justify-between gap-2">
                    <span className="font-mono text-[var(--color-primary-strong)]">{item.category}</span>
                    <span className="font-mono text-[var(--color-text-muted)]">
                      {item.heldOut} -&gt; <strong className="text-[var(--color-success)]">{item.fullInSample}</strong>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        <div className="mt-4 space-y-1 text-xs text-[var(--color-text-muted)]">
          <p>
            <strong>{EVAL_LATENCY.scope}:</strong> median {EVAL_LATENCY.median}, p95{' '}
            {EVAL_LATENCY.p95}. {EVAL_LATENCY.caveat}
          </p>
          <p className="text-[var(--color-text-muted)]">
            {EVAL_SLIDE_META.fullRunHashNote} {EVAL_SLIDE_META.offlineNote} Source:{' '}
            <a
              className="focus-ring underline"
              href="https://github.com/samuelr-sld/HybridAI-Hackathon/blob/main/eval/results/summary.md"
              target="_blank"
              rel="noreferrer"
            >
              the results in the repository
            </a>
            .
          </p>
        </div>
      </div>
    </div>
  );
}
