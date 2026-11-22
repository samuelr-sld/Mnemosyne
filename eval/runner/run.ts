import { findRules } from '../../packages/shield/src/index';
import { score, type Prompt } from './score';

// Categories treated as "secrets" for the 95% recall target; everything else (names, addresses) is reported as measured.
// shortcut: default is a guess at the dataset's labels, pass --secret-categories once Sam confirms them.
export const DEFAULT_SECRETS = ['api_key', 'jwt', 'bearer', 'env', 'env_assignment', 'db_url', 'connection_string', 'private_key', 'card', 'tin', 'philsys', 'psn'];

export async function sha256(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function parseHashFile(content: string): string {
  const m = content.match(/\b[0-9a-fA-F]{64}\b/);
  if (!m) throw new Error('hash file holds no 64-hex SHA-256');
  return m[0].toLowerCase();
}

// File I/O lives in cli.mjs. Refuses to score when the dataset bytes do not match the committed hash.
export async function evaluate(datasetBytes: Uint8Array, hashFile: string, secretCategories: string[] = DEFAULT_SECRETS) {
  const actual = await sha256(datasetBytes);
  const expected = parseHashFile(hashFile);
  if (actual !== expected) throw new Error(`dataset hash mismatch: expected ${expected}, got ${actual}. Refusing to score.`);
  const dataset = JSON.parse(new TextDecoder().decode(datasetBytes)) as Prompt[];
  return {
    mode: 'rules_only' as const,
    datasetSha256: actual,
    ranAt: new Date().toISOString(),
    ...score(dataset, (t) => findRules(t).findings, new Set(secretCategories)),
  };
}
