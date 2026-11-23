import { findRules } from '../../packages/shield/src/index';
import { details, score, type Prompt } from './score';

// Categories treated as "secrets" for the 95% recall target: the dataset's credential labels (spec Section 7.1 lists
// credentials apart from contact details, IDs, addresses and cards). Every other category is reported as measured.
// Fixed before the first-contact run; do not change it after seeing a score.
export const DEFAULT_SECRETS = ['api_key', 'auth_token', 'env_secret', 'connection_string'];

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
export async function evaluate(datasetBytes: Uint8Array, hashFile: string, secretCategories: string[] = DEFAULT_SECRETS, withDetails = false) {
  const actual = await sha256(datasetBytes);
  const expected = parseHashFile(hashFile);
  if (actual !== expected) throw new Error(`dataset hash mismatch: expected ${expected}, got ${actual}. Refusing to score.`);
  const { items } = JSON.parse(new TextDecoder().decode(datasetBytes)) as { items: Prompt[] };
  return {
    mode: 'rules_only' as const,
    datasetSha256: actual,
    ranAt: new Date().toISOString(),
    ...score(items, (t) => findRules(t).findings, new Set(secretCategories)),
    ...(withDetails ? { details: details(items, (t) => findRules(t).findings) } : {}),
  };
}
