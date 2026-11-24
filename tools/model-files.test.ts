import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROUTES } from '../apps/web/src/app/router';
import { checkModelFiles, expectedFiles, sha256 } from './model-files.mjs';

describe('model files (R-A)', () => {
  it('reports every file as missing in an empty folder', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pub-'));
    expect(checkModelFiles(dir)).toHaveLength(expectedFiles().length);
  });

  it('flags a file whose bytes do not match, such as an index.html saved as config.json', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pub-'));
    for (const [rel] of expectedFiles()) {
      mkdirSync(join(dir, rel, '..'), { recursive: true });
      writeFileSync(join(dir, rel), '<!doctype html><html></html>');
    }
    const problems = checkModelFiles(dir);
    expect(problems).toHaveLength(expectedFiles().length);
    expect(problems.every((p) => p.startsWith('hash mismatch'))).toBe(true);
    expect(sha256(Buffer.from('x'))).toHaveLength(64);
  });
});

describe('firebase.json rewrites', () => {
  const cfg = JSON.parse(readFileSync(join(__dirname, '..', 'firebase.json'), 'utf8')) as {
    hosting: { rewrites: { source: string; destination: string }[] };
  };
  const sources = cfg.hosting.rewrites.map((r) => r.source);

  it('rewrites every app route to the shell', () => {
    for (const r of ROUTES) expect(sources).toContain(r.path);
  });

  it('has no catch-all, so a missing /models/** or /ort/** file is a 404 and never index.html', () => {
    expect(sources.some((s) => s === '**' || s === '/**' || s.startsWith('/models') || s.startsWith('/ort'))).toBe(false);
  });
});
