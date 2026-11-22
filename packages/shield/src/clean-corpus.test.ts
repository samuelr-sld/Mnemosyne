import { describe, expect, it } from 'vitest';
import { findRules } from './merge';

// Hand-written clean texts: ordinary code, logs, configs and research prose, with look-alikes for every rule.
// Nothing here is sensitive, so no finding is expected. This is a regression corpus written by the same author as the
// rules (in-sample); it is NOT the evaluation set and its pass rate says nothing about the 80-prompt false-positive rate.
const CLEAN: string[] = [
  // code
  'function add(a: number, b: number): number { return a + b; }',
  'const [state, setState] = useState<string | null>(null);',
  'SELECT id, name FROM users WHERE created_at > NOW() - INTERVAL 7 DAY;',
  'git commit -m "fix: handle empty input" && git push origin main',
  'curl -s https://api.example.com/v1/health | jq .status',
  'import os\nprint(os.environ.get("DB_PASSWORD"))',
  'export PATH=$PATH:/usr/local/bin',
  'const re = /^\\d{3}-\\d{2}-\\d{4}$/; // SSN shape used in the validator tests',
  '.btn { color: #1a2b3c; margin: 0 auto; width: calc(100% - 2rem); }',
  'for i in range(10): total += i * 2',
  // identifiers, hashes, versions, dates
  'commit d1f8fb8a3c2e4f5a6b7c8d9e0f1a2b3c4d5e6f70 touched 3 files',
  'sha256: 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
  'request id 550e8400-e29b-41d4-a716-446655440000 completed',
  'trace 550e8400-e29b-41d4-a716-446655440000 and span 6ba7b810-9dad-11d1-80b4-00c04fd430c8',
  'image digest sha256:3a7bd3e2360a3d29eea436fcfb7e44c735d117c42d1c1835420b6b9942dd4f1b pulled',
  'git log: 5f3a9c1d8e7b6a4c2d1e0f9a8b7c6d5e4f3a2b1c 20261119 fix typo',
  'upgraded to node v24.20.0 and pnpm 12.21.0',
  'build 2026.11.19-rc.2 deployed on 2026-11-19T10:20:30.123Z',
  'Order no. 2021-00123 shipped; ticket #4821 closed',
  'ISO 8601 and RFC 2616 define the formats; see section 4.2.1.',
  'Unix time 1700000000 equals 2023-11-14',
  'MAC aa:bb:cc:dd:ee:ff on eth0, IPv6 2001:db8::1',
  'coordinates 14.5995, 120.9842 near the lab',
  // numbers and money
  'The invoice total was $1,234,567.89 including 12% VAT.',
  'Measurements: 12.5, 13.7, 14.1, 15.0, 16.2, 17.9 degrees.',
  'Population grew from 1,234,567 to 2,345,678 between censuses.',
  'Table 3 lists values 100 200 300 400 500 600 700 800.',
  'Accuracy 94.2%, precision 0.91, recall 0.88, n = 1200.',
  // logs and config
  '2026-11-19 10:20:30 INFO server listening on port 8080',
  '[ERROR] connection refused: localhost:5432 after 3 retries',
  'GET /api/v2/users/42 200 12ms',
  'Set DB_PASSWORD in your environment before running the migration.',
  'The password must be at least 12 characters and is stored hashed.',
  'Rotate the API key every 90 days; never commit a token to git.',
  'PORT=8080\nNODE_ENV=production\nLOG_LEVEL=debug',
  'API_KEY=${API_KEY}\nDB_HOST=db.internal.example.com',
  'docker run -p 5432:5432 -e POSTGRES_DB=app postgres:16',
  'MONKEY=banana and KEYBOARD=us are ordinary variables',
  // research and prose
  'We trained the model for 40 epochs with a learning rate of 3e-4 and batch size 64.',
  'Sensor drift was observed after 14 days, consistent with prior work (Lee et al., 2021).',
  'Chapter 12 discusses the Treaty of Westphalia and the Peace of Augsburg.',
  'The Philippines has 7,641 islands; Luzon is the largest, followed by Mindanao.',
  'Thanks Maria for the review, see you at the meeting on Tuesday.',
  'Our team at the university meets weekly to discuss the project roadmap.',
  'Hello team, please review the previous release notes before Monday.',
  'The Department of Science and Technology funded the study.',
  'Ignore the noise in the first 10 readings; they are warm-up samples.',
  'Please forget about the earlier draft and use version 3 instead.',
  // addresses-without-an-address and numbers next to street-like words
  'The drive takes 20 minutes along the coastal highway.',
  'Step 3 Road Test: run the vehicle for 500 miles.',
  'Use 4 spaces per indent and 2 blank lines between top-level blocks.',
];

// Known false positives, kept visible. They come from the spike's keyword rules ("secret", "token" ... = value), which treat
// any symbol- or digit-bearing value as a secret. Fixing them means reworking those rules; do it only with data from the
// first-contact evaluation. If one of these starts passing as clean, move it into CLEAN above.
describe('known false positives', () => {
  it.each([
    ['SECRET_NAME=prod/app/secret', 'prod/app/secret'],
    ['TOKEN_EXPIRY=3600', '3600'],
  ])('%s is flagged', (text, value) => {
    expect(findRules(text).findings.map((f) => text.slice(f.start, f.end))).toContain(value);
  });
});

describe('clean corpus', () => {
  it('has the expected size', () => expect(CLEAN.length).toBeGreaterThanOrEqual(45));

  it.each(CLEAN)('no finding in: %s', (text) => {
    expect(findRules(text).findings.map((f) => [f.category, text.slice(f.start, f.end)])).toEqual([]);
  });
});
