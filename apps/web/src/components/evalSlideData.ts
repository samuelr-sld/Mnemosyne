// P4-FE-01: Shield evaluation slide figures taken strictly from eval/results/summary.md.

export interface EvalHeadlineRow {
  metric: string;
  heldOut: string;
  rulesOnlyInSample: string;
  fullInSample: string;
  targetNote?: string;
}

export interface EvalDeltaRow {
  metric: string;
  rulesOnly: string;
  full: string;
  delta: string;
}

export interface EvalCategoryRow {
  category: string;
  heldOut: string;
  rulesOnlyInSample: string;
  fullInSample: string;
}

export const EVAL_SLIDE_META = {
  title: 'Mnemosyne: Shield Evaluation Results',
  dataset: '200 synthetic prompts (120 with planted items, 80 clean)',
  datasetSha256: '8db4aa8923e9e9102bc4c275c4a6599b85b2b5e049ebbc78c34ead3e6bf079d9',
  honestyNotice:
    'Only the first-contact column is held out (91.0% / 38.75%). In-sample runs were measured after the dataset became visible and are shown alongside the held-out baseline.',
  fullRunHashNote:
    'full-in-sample-2026-11-25.json records no dataset hash (code 2957a4c); prompt and per-category counts match the baseline.',
  offlineNote: 'Not measured: separate offline run (no results file).',
} as const;

export const EVAL_HEADLINE_ROWS: readonly EvalHeadlineRow[] = [
  {
    metric: 'Secret recall',
    heldOut: '91.01%',
    rulesOnlyInSample: '100.00%',
    fullInSample: '100.00%',
    targetNote: 'Target >= 95% (held out: not met; in-sample: met)',
  },
  {
    metric: 'Recall, all other categories',
    heldOut: '70.58%',
    rulesOnlyInSample: '70.58%',
    fullInSample: '97.47%',
  },
  {
    metric: 'Blocking false-positive rate (redacted without asking)',
    heldOut: '38.75%',
    rulesOnlyInSample: '2.50%',
    fullInSample: '2.50%',
    targetNote: 'Target <= 5% (held out: not met; in-sample: met)',
  },
  {
    metric: 'Suggestion false-positive rate (Nano, user reviews)',
    heldOut: 'none (no Nano)',
    rulesOnlyInSample: 'none (no Nano)',
    fullInSample: '46.25%',
  },
  {
    metric: 'False-positive rate, any detection',
    heldOut: '38.75%',
    rulesOnlyInSample: '2.50%',
    fullInSample: '47.50%',
  },
  {
    metric: 'Precision',
    heldOut: '76.99%',
    rulesOnlyInSample: '92.75%',
    fullInSample: '75.00%',
  },
];

export const EVAL_DELTA_ROWS: readonly EvalDeltaRow[] = [
  {
    metric: 'Secret recall',
    rulesOnly: '100.00%',
    full: '100.00%',
    delta: '0.00 points',
  },
  {
    metric: 'Recall, all other categories',
    rulesOnly: '70.58%',
    full: '97.47%',
    delta: '+26.89 points',
  },
  {
    metric: 'False-positive rate, any detection',
    rulesOnly: '2.50%',
    full: '47.50%',
    delta: '+45.00 points',
  },
  {
    metric: 'Blocking false-positive rate',
    rulesOnly: '2.50%',
    full: '2.50%',
    delta: '0.00 points',
  },
  {
    metric: 'Precision',
    rulesOnly: '92.75%',
    full: '75.00%',
    delta: '-17.76 points',
  },
];

export const EVAL_CATEGORY_HIGHLIGHTS: readonly EvalCategoryRow[] = [
  {
    category: 'person_name',
    heldOut: '1.61% (1/62)',
    rulesOnlyInSample: '1.61% (1/62)',
    fullInSample: '93.54% (58/62)',
  },
  {
    category: 'address',
    heldOut: '75.86% (22/29)',
    rulesOnlyInSample: '75.86% (22/29)',
    fullInSample: '100.00% (29/29)',
  },
  {
    category: 'api_key',
    heldOut: '92.85% (26/28)',
    rulesOnlyInSample: '100.00% (28/28)',
    fullInSample: '100.00% (28/28)',
  },
  {
    category: 'env_secret',
    heldOut: '76.92% (20/26)',
    rulesOnlyInSample: '100.00% (26/26)',
    fullInSample: '100.00% (26/26)',
  },
];

export const EVAL_LATENCY = {
  scope: 'Per prompt (whole Nano pass, full run in-sample)',
  median: '2076 ms',
  p95: '12023 ms',
  incomplete: '0 of 200',
  caveat:
    'Latency per chunk (~200 tokens) was not recorded in this run. Figures are strictly per prompt.',
} as const;

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function svgText(
  x: number,
  y: number,
  text: string,
  opts: {
    size?: number;
    fill?: string;
    weight?: '400' | '600' | '700';
    family?: string;
    anchor?: 'start' | 'end';
  } = {}
): string {
  const size = opts.size ?? 14;
  const fill = opts.fill ?? '#e2e8f0';
  const weight = opts.weight ?? '400';
  const family = opts.family ?? 'Inter, system-ui, -apple-system, sans-serif';
  const anchor = opts.anchor ?? 'start';
  return `<text x="${x}" y="${y}" font-family="${family}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${escapeXml(text)}</text>`;
}

/**
 * Generates a self-contained 16:9 SVG slide from eval/results/summary.md metrics.
 */
export function buildEvalSlideSvg(): string {
  const parts: string[] = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" width="1600" height="900">',
    '<rect width="1600" height="900" fill="#020617" />',
    '<rect x="32" y="28" width="1536" height="844" rx="18" fill="#0f172a" stroke="#1e293b" stroke-width="2" />',
    svgText(64, 80, EVAL_SLIDE_META.title, { size: 30, weight: '700', fill: '#f8fafc' }),
    svgText(
      64,
      110,
      `Dataset: ${EVAL_SLIDE_META.dataset} | SHA-256: ${EVAL_SLIDE_META.datasetSha256.slice(0, 16)}...`,
      { size: 15, fill: '#94a3b8' }
    ),
    '<rect x="64" y="128" width="1472" height="40" rx="8" fill="#451a03" stroke="#d97706" stroke-opacity="0.5" />',
    svgText(80, 153, EVAL_SLIDE_META.honestyNotice, { size: 14, fill: '#fde68a', weight: '600' }),
  ];

  // Four KPI summary cards
  const cards = [
    {
      title: 'Secret Recall (target >= 95%)',
      value: '100.00% (in-sample)',
      sub: 'Held out baseline: 91.01% (91.0%)',
      accent: '#34d399',
    },
    {
      title: 'Blocking FPR (target <= 5%)',
      value: '2.50% (in-sample)',
      sub: 'Held out baseline: 38.75%',
      accent: '#34d399',
    },
    {
      title: 'Suggestion FPR (Nano review-only)',
      value: '46.25% (in-sample)',
      sub: 'Rules only / held out: none (no Nano)',
      accent: '#fbbf24',
    },
    {
      title: 'On-Device Latency (per prompt)',
      value: '2076 ms median',
      sub: 'p95: 12023 ms | 0 of 200 incomplete',
      accent: '#38bdf8',
    },
  ];

  cards.forEach((card, idx) => {
    const x = 64 + idx * 374;
    parts.push(
      `<rect x="${x}" y="188" width="350" height="114" rx="12" fill="#020617" stroke="#334155" />`,
      svgText(x + 18, 218, card.title, { size: 13, fill: '#94a3b8', weight: '600' }),
      svgText(x + 18, 256, card.value, { size: 24, fill: card.accent, weight: '700' }),
      svgText(x + 18, 284, card.sub, { size: 13, fill: '#cbd5e1' })
    );
  });

  // Left table: Headline comparison (held out vs rules_only in-sample vs full in-sample)
  parts.push(
    '<rect x="64" y="324" width="880" height="448" rx="12" fill="#020617" stroke="#334155" />',
    svgText(86, 358, 'Headline Metrics (first-contact held out vs tuned in-sample)', {
      size: 18,
      weight: '700',
      fill: '#f1f5f9',
    }),
    svgText(86, 392, 'Metric', { size: 13, weight: '700', fill: '#94a3b8' }),
    svgText(530, 392, 'first-contact (held out)', {
      size: 13,
      weight: '700',
      fill: '#fbbf24',
      anchor: 'end',
    }),
    svgText(730, 392, 'rules_only (in-sample)', {
      size: 13,
      weight: '700',
      fill: '#94a3b8',
      anchor: 'end',
    }),
    svgText(920, 392, 'full (in-sample)', {
      size: 13,
      weight: '700',
      fill: '#34d399',
      anchor: 'end',
    }),
    '<line x1="84" y1="406" x2="924" y2="406" stroke="#1e293b" stroke-width="1" />'
  );

  EVAL_HEADLINE_ROWS.forEach((row, idx) => {
    const y = 442 + idx * 54;
    parts.push(
      svgText(86, y, row.metric, { size: 14, fill: '#e2e8f0', weight: '600' }),
      svgText(530, y, row.heldOut, { size: 14, fill: '#fde68a', anchor: 'end' }),
      svgText(730, y, row.rulesOnlyInSample, { size: 14, fill: '#cbd5e1', anchor: 'end' }),
      svgText(920, y, row.fullInSample, { size: 14, fill: '#6ee7b7', weight: '600', anchor: 'end' })
    );
    if (idx < EVAL_HEADLINE_ROWS.length - 1) {
      parts.push(`<line x1="84" y1="${y + 20}" x2="924" y2="${y + 20}" stroke="#1e293b" stroke-width="1" />`);
    }
  });

  // Right top panel: Full vs rules_only delta (both in-sample)
  parts.push(
    '<rect x="968" y="324" width="568" height="270" rx="12" fill="#020617" stroke="#334155" />',
    svgText(990, 358, 'full vs rules_only Delta (both in-sample, code 2957a4c)', {
      size: 17,
      weight: '700',
      fill: '#f1f5f9',
    }),
    svgText(990, 390, 'Metric', { size: 12, weight: '700', fill: '#94a3b8' }),
    svgText(1275, 390, 'rules_only', { size: 12, weight: '700', fill: '#94a3b8', anchor: 'end' }),
    svgText(1375, 390, 'full', { size: 12, weight: '700', fill: '#94a3b8', anchor: 'end' }),
    svgText(1514, 390, 'full minus rules_only', {
      size: 12,
      weight: '700',
      fill: '#38bdf8',
      anchor: 'end',
    }),
    '<line x1="990" y1="402" x2="1516" y2="402" stroke="#1e293b" stroke-width="1" />'
  );

  EVAL_DELTA_ROWS.forEach((row, idx) => {
    const y = 432 + idx * 32;
    parts.push(
      svgText(990, y, row.metric, { size: 13, fill: '#e2e8f0' }),
      svgText(1275, y, row.rulesOnly, { size: 13, fill: '#cbd5e1', anchor: 'end' }),
      svgText(1375, y, row.full, { size: 13, fill: '#f8fafc', anchor: 'end' }),
      svgText(1514, y, row.delta, { size: 13, fill: '#7dd3fc', weight: '600', anchor: 'end' })
    );
  });

  // Right bottom panel: Category recall highlights + latency scope
  parts.push(
    '<rect x="968" y="610" width="568" height="162" rx="12" fill="#020617" stroke="#334155" />',
    svgText(990, 642, 'Key Category Recall Gains (held out -> full in-sample)', {
      size: 16,
      weight: '700',
      fill: '#f1f5f9',
    })
  );

  EVAL_CATEGORY_HIGHLIGHTS.forEach((cat, idx) => {
    const y = 674 + idx * 24;
    parts.push(
      svgText(990, y, cat.category, {
        size: 13,
        fill: '#38bdf8',
        weight: '600',
        family: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      }),
      svgText(
        1514,
        y,
        `held out ${cat.heldOut} | rules ${cat.rulesOnlyInSample} -> full ${cat.fullInSample}`,
        { size: 12, fill: '#cbd5e1', anchor: 'end' }
      )
    );
  });

  // Footer footnotes
  parts.push(
    svgText(64, 808, `${EVAL_LATENCY.scope}: median ${EVAL_LATENCY.median}, p95 ${EVAL_LATENCY.p95}. ${EVAL_LATENCY.caveat}`, {
      size: 13,
      fill: '#94a3b8',
    }),
    svgText(64, 834, `${EVAL_SLIDE_META.fullRunHashNote} ${EVAL_SLIDE_META.offlineNote}`, {
      size: 12,
      fill: '#64748b',
    }),
    svgText(1536, 834, 'Source: eval/results/summary.md', {
      size: 12,
      fill: '#64748b',
      anchor: 'end',
    }),
    '</svg>'
  );

  return parts.join('\n');
}
