// pnpm eval:summary --full <results.json> [--rules <results.json>] [--baseline <file>] [--out <file>]
// Loads summary.ts through Vite's SSR loader, like cli.mjs. Reads aggregate result files only, never the dataset.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, relative } from 'node:path';
import { createServer } from 'vite';

const argv = process.argv.slice(2);
const arg = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);

const server = await createServer({ configFile: false, appType: 'custom', logLevel: 'error', server: { middlewareMode: true } });
try {
  const fullPath = arg('--full');
  if (!fullPath) throw new Error('usage: pnpm eval:summary --full <results.json> [--rules <results.json>] [--baseline <file>] [--out <file>]');
  // Without --rules, the newest committed in-sample rules_only run (the names carry the date).
  const newest = readdirSync('eval/results').filter((n) => /^rules-in-sample-.*\.json$/.test(n)).sort().at(-1);
  const rulesPath = arg('--rules', newest && `eval/results/${newest}`);
  if (!rulesPath) throw new Error('no eval/results/rules-in-sample-*.json found: pass --rules <results.json>');
  const out = arg('--out', 'eval/results/summary.md');
  if (!out.endsWith('.md') || basename(out).startsWith('first-contact-')) throw new Error(`--out must be a .md file other than the baseline, got ${out}`);

  const load = (p) => ({ file: relative(process.cwd(), p).replaceAll('\\', '/'), result: JSON.parse(readFileSync(p, 'utf8')) });
  const { summarize } = await server.ssrLoadModule('/eval/runner/summary.ts');
  writeFileSync(out, summarize({ baseline: load(arg('--baseline', 'eval/results/first-contact-rules.json')), rules: load(rulesPath), full: load(fullPath) }));
  console.log(`wrote ${out}`);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await server.close();
}
