// Loads run.ts through Vite's SSR loader so no extra TypeScript runner is needed.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createServer } from 'vite';

const argv = process.argv.slice(2);
const arg = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);

const server = await createServer({ configFile: false, appType: 'custom', logLevel: 'error', server: { middlewareMode: true } });
try {
  const datasetPath = arg('--dataset');
  if (!datasetPath) throw new Error('usage: pnpm eval:shield --dataset <path> [--hash <file>] [--out <file>] [--mode rules_only] [--secret-categories a,b]');
  const mode = arg('--mode', 'rules_only');
  if (mode !== 'rules_only') throw new Error(`mode ${mode} is not implemented: full and offline runs are P1-BE-07 (Sam, in Chrome)`);
  const { evaluate, DEFAULT_SECRETS } = await server.ssrLoadModule('/eval/runner/run.ts');
  const secrets = arg('--secret-categories') ? arg('--secret-categories').split(',') : DEFAULT_SECRETS;
  const result = await evaluate(readFileSync(datasetPath), readFileSync(arg('--hash', 'eval/dataset.sha256'), 'utf8'), secrets);
  const out = arg('--out', 'eval/results/first-contact-rules.json');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await server.close();
}
