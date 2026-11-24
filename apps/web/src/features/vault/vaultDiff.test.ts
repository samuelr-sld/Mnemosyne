import { describe, expect, it } from 'vitest';
import type { Detection } from '@hybrid/contracts';
import { sanitizeRules } from '@hybrid/shield';
import { createInitialSeedRecords } from '../../mocks/seedData';
import { buildVaultDiff, countVaultCategories, filterMemories } from './vaultDiff';

describe('buildVaultDiff on seeded Vault fixtures', () => {
  it('aligns raw and sanitized highlights exactly across all seeded memories including G4 overlap', () => {
    const records = createInitialSeedRecords();

    for (const record of records) {
      const diff = buildVaultDiff(record.rawText, record.sanitizedText, record.detections);

      expect(diff.exactAlignment).toBe(true);
      expect(diff.rawSegments.map((s) => s.text).join('')).toBe(record.rawText);
      expect(diff.sanitizedSegments.map((s) => s.text).join('')).toBe(record.sanitizedText);

      const rawHits = diff.rawSegments.filter((s) => s.detection !== null);
      const sanHits = diff.sanitizedSegments.filter((s) => s.detection !== null);
      expect(rawHits).toHaveLength(record.detections.length);
      expect(sanHits).toHaveLength(record.detections.length);

      for (let i = 0; i < rawHits.length; i++) {
        const rawSeg = rawHits[i];
        const sanSeg = sanHits[i];
        const det = diff.detections[i];
        expect(rawSeg.detectionIndex).toBe(i);
        expect(sanSeg.detectionIndex).toBe(i);
        expect(rawSeg.text).toBe(record.rawText.slice(det.start, det.end));
        expect(sanSeg.text).toBe(det.placeholder);
        expect(record.sanitizedText.slice(sanSeg.start, sanSeg.end)).toBe(det.placeholder);
      }
    }

    const overlapRecord = records.find((r) => r.id === 'mem-4');
    expect(overlapRecord).toBeDefined();
    const overlapDiff = buildVaultDiff(
      overlapRecord!.rawText,
      overlapRecord!.sanitizedText,
      overlapRecord!.detections
    );
    const overlapRawHit = overlapDiff.rawSegments.find((s) => s.detection !== null);
    const overlapSanHit = overlapDiff.sanitizedSegments.find((s) => s.detection !== null);
    expect(overlapRawHit?.text).toBe('Juan Dela Cruz (juan.delacruz@acme.example)');
    expect(overlapSanHit?.text).toBe('[EMAIL_3]');

    const cleanRecord = records.find((r) => r.id === 'mem-5');
    expect(cleanRecord).toBeDefined();
    const cleanDiff = buildVaultDiff(
      cleanRecord!.rawText,
      cleanRecord!.sanitizedText,
      cleanRecord!.detections
    );
    expect(cleanDiff.rawSegments).toHaveLength(1);
    expect(cleanDiff.sanitizedSegments).toHaveLength(1);
    expect(cleanDiff.rawSegments[0].detection).toBeNull();
  });
});

describe('buildVaultDiff on @hybrid/shield sanitizeRules fixtures', () => {
  it('aligns multi-secret .env lines produced by sanitizeRules', () => {
    const fakeKey = 'sk-' + 'test' + 'FAKE'.repeat(10);
    const fakePgUri = 'postgres' + '://app_user:' + 'fakePass123' + '@10.0.0.5:5432/appdb';
    const raw = [
      'OPENAI_API_KEY=' + fakeKey,
      'DATABASE_URL=' + fakePgUri,
      'OWNER_EMAIL=juan.delacruz@acmecorp.io',
      'OWNER_PHONE=09170000000',
      'OWNER_TIN=123-456-789',
    ].join('\n');

    const shield = sanitizeRules(raw);
    const diff = buildVaultDiff(raw, shield.sanitizedText, shield.detections);

    expect(diff.exactAlignment).toBe(true);
    expect(diff.detections.length).toBeGreaterThanOrEqual(5);
    expect(diff.rawSegments.map((s) => s.text).join('')).toBe(raw);
    expect(diff.sanitizedSegments.map((s) => s.text).join('')).toBe(shield.sanitizedText);

    const rawHits = diff.rawSegments.filter((s) => s.detection !== null);
    const sanHits = diff.sanitizedSegments.filter((s) => s.detection !== null);
    expect(rawHits).toHaveLength(diff.detections.length);
    expect(sanHits).toHaveLength(diff.detections.length);

    for (let i = 0; i < diff.detections.length; i++) {
      expect(rawHits[i].text).toBe(raw.slice(diff.detections[i].start, diff.detections[i].end));
      expect(sanHits[i].text).toBe(diff.detections[i].placeholder);
    }
  });

  it('aligns UTF-16 offsets accurately around surrogate-pair emoji', () => {
    const fakeKey = 'sk-' + 'test' + 'FAKE'.repeat(10);
    const raw = '🔑 Key ' + fakeKey + ' 📱 Contact juan.delacruz@acmecorp.io or 09170000000';
    const shield = sanitizeRules(raw);
    const diff = buildVaultDiff(raw, shield.sanitizedText, shield.detections);

    expect(diff.exactAlignment).toBe(true);
    expect(diff.detections).toHaveLength(3);

    const rawHits = diff.rawSegments.filter((s) => s.detection !== null);
    const sanHits = diff.sanitizedSegments.filter((s) => s.detection !== null);
    expect(rawHits.map((s) => s.text)).toEqual([
      fakeKey,
      'juan.delacruz@acmecorp.io',
      '09170000000',
    ]);
    expect(sanHits.map((s) => s.text)).toEqual(diff.detections.map((d) => d.placeholder));
  });

  it('handles touching spans (d1.end === d2.start) and repeated identical entities', () => {
    const repeatedRaw = 'Primary juan.delacruz@acmecorp.io, backup juan.delacruz@acmecorp.io.';
    const shield = sanitizeRules(repeatedRaw);
    const repeatedDiff = buildVaultDiff(repeatedRaw, shield.sanitizedText, shield.detections);

    expect(repeatedDiff.exactAlignment).toBe(true);
    const repeatedHits = repeatedDiff.sanitizedSegments.filter((s) => s.detection !== null);
    expect(repeatedHits).toHaveLength(2);
    expect(repeatedHits[0].detectionIndex).toBe(0);
    expect(repeatedHits[1].detectionIndex).toBe(1);
    expect(repeatedHits[0].text).toBe(repeatedHits[1].text);

    const touchingRaw = 'juan.delacruz@acmecorp.io09170000000';
    const touchingDetections: Detection[] = [
      {
        start: 0,
        end: 'juan.delacruz@acmecorp.io'.length,
        category: 'email',
        tier: 'hard',
        source: 'rules',
        placeholder: '[EMAIL_1]',
      },
      {
        start: 'juan.delacruz@acmecorp.io'.length,
        end: touchingRaw.length,
        category: 'phone',
        tier: 'hard',
        source: 'rules',
        placeholder: '[PHONE_1]',
      },
    ];
    const touchingDiff = buildVaultDiff(touchingRaw, '[EMAIL_1][PHONE_1]', touchingDetections);
    expect(touchingDiff.exactAlignment).toBe(true);
    expect(touchingDiff.rawSegments.map((s) => s.text)).toEqual([
      'juan.delacruz@acmecorp.io',
      '09170000000',
    ]);
    expect(touchingDiff.sanitizedSegments.map((s) => s.text)).toEqual(['[EMAIL_1]', '[PHONE_1]']);
  });

  it('highlights only the real redaction when literal placeholder text precedes it', () => {
    const raw = 'Example [EMAIL_1], real: juan.delacruz@acmecorp.io';
    const shield = sanitizeRules(raw);
    const diff = buildVaultDiff(raw, shield.sanitizedText, shield.detections);

    expect(diff.exactAlignment).toBe(true);
    const sanHits = diff.sanitizedSegments.filter((s) => s.detection !== null);
    expect(sanHits).toHaveLength(1);
    expect(sanHits[0].start).toBe('Example [EMAIL_1], real: '.length);
    expect(diff.sanitizedSegments[0].detection).toBeNull();
    expect(diff.sanitizedSegments[0].text).toBe('Example [EMAIL_1], real: ');
  });

  it('falls back cleanly to unescaped placeholder matching when G5 escaping alters sanitized gaps', () => {
    const raw = 'Literal [EMAIL_1] then juan.delacruz@acmecorp.io';
    const escapedSanitized = 'Literal \\[EMAIL_1] then [EMAIL_1]';
    const emailStart = raw.indexOf('juan.delacruz@acmecorp.io');
    const detections: Detection[] = [
      {
        start: emailStart,
        end: emailStart + 'juan.delacruz@acmecorp.io'.length,
        category: 'email',
        tier: 'hard',
        source: 'rules',
        placeholder: '[EMAIL_1]',
      },
    ];

    const diff = buildVaultDiff(raw, escapedSanitized, detections);
    expect(diff.exactAlignment).toBe(false);
    expect(diff.rawSegments.map((s) => s.text).join('')).toBe(raw);
    expect(diff.sanitizedSegments.map((s) => s.text).join('')).toBe(escapedSanitized);

    const sanHits = diff.sanitizedSegments.filter((s) => s.detection !== null);
    expect(sanHits).toHaveLength(1);
    expect(sanHits[0].start).toBe(escapedSanitized.lastIndexOf('[EMAIL_1]'));
    expect(sanHits[0].text).toBe('[EMAIL_1]');
  });

  it('handles unsorted or out-of-bounds detections without dropping raw text', () => {
    const raw = 'Alpha beta gamma';
    const detections: Detection[] = [
      {
        start: 11,
        end: 99,
        category: 'note',
        tier: 'soft',
        source: 'nano',
        placeholder: '[NOTE_1]',
      },
      {
        start: 0,
        end: 5,
        category: 'person',
        tier: 'soft',
        source: 'nano',
        placeholder: '[PERSON_1]',
      },
    ];

    const diff = buildVaultDiff(raw, '[PERSON_1] beta [NOTE_1]', detections);
    expect(diff.exactAlignment).toBe(false);
    expect(diff.rawSegments.map((s) => s.text).join('')).toBe(raw);
    expect(diff.sanitizedSegments.map((s) => s.text).join('')).toBe('[PERSON_1] beta [NOTE_1]');
    expect(diff.softCount).toBe(2);
    expect(diff.nanoCount).toBe(2);
  });
});

describe('Vault filter and count helpers', () => {
  it('counts and filters seeded memories by status and search query', () => {
    const items = createInitialSeedRecords();
    const counts = countVaultCategories(items);

    expect(counts).toEqual({
      all: 5,
      full: 3,
      rulesOnly: 2,
      flagged: 1,
    });

    expect(filterMemories(items, 'all', '')).toHaveLength(5);
    expect(filterMemories(items, 'full', '').map((i) => i.id)).toEqual(['mem-1', 'mem-4', 'mem-5']);
    expect(filterMemories(items, 'rules_only', '').map((i) => i.id)).toEqual(['mem-2', 'mem-3']);
    expect(filterMemories(items, 'flagged', '').map((i) => i.id)).toEqual(['mem-3']);
    expect(filterMemories(items, 'all', 'MiniLM').map((i) => i.id)).toEqual(['mem-5']);
    expect(filterMemories(items, 'rules_only', 'claude.ai').map((i) => i.id)).toEqual(['mem-3']);
  });
});
