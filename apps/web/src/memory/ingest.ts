import type { CaptureProgress, Finding, MemoryType, Provenance } from '@hybrid/contracts';
import { findPrivate, findRules, labelFor, mergeFindings, mintSanitized, redact } from '@hybrid/shield';
import type { HybridDb, StoredMemory, StoredSuggestion } from './db';
import type { Embed } from './embedClient';
import { collapse, nanoPass, type NanoPassResult, type NanoRun, type NanoStats } from './nanoPass';
import { embedChunks } from './retrieval';
import { hideValues } from './summary';

// Shield ingestion (spec 7.1, roadmap R10, G3, G4). Order matters:
// rules pass, Nano pass, verification and embedding all finish BEFORE the Dexie transaction opens (G3); the transaction then
// resolves placeholders against the global registry and inserts the memory and its chunks, awaiting only Dexie calls.

export interface IngestInput {
  id?: string; // set by the inbox (the outbox item id), so a redelivered item cannot be stored twice
  type: MemoryType;
  title?: string;
  text: string;
  provenance: Provenance;
}

export interface IngestDeps {
  db: HybridDb;
  nano: NanoRun; // inject runLocalOnly(...).text; a throw means the model is unavailable
  embed?: Embed; // the embedWorker client; without it a memory is stored with no chunks (not searchable)
}

export interface IngestResult {
  memory: StoredMemory;
  nano: { available: boolean; stats: NanoStats };
}

export const firstLine = (s: string) => collapse(s.split('\n').find((l) => l.trim()) ?? '').slice(0, 60) || 'Untitled';
export const isConstraint = (e: unknown) => (e as { name?: string } | null)?.name === 'ConstraintError';

// Looks up or registers the placeholder of every finding in the global registry. Call it inside a rw transaction that
// includes db.entities, and retry the transaction on a ConstraintError (G3).
export async function resolvePlaceholders(db: HybridDb, findings: Finding[], valueOf: (f: Finding) => string): Promise<Map<number, string>> {
  const next = new Map<string, number>(); // label -> highest N in use, read once per label
  const placeholders = new Map<number, string>(); // finding.start -> placeholder (spans never overlap after the merge)
  for (const f of findings) {
    const value = valueOf(f);
    // Identities (soft tier: names, addresses, codenames; and emails) match ignoring case, so "Juan Dela Cruz" and
    // "juan dela cruz" share one placeholder; the first-seen casing is stored and used on re-hydration. Secrets
    // (hard tier) stay exact, because a key that differs only in case is a different key.
    // Limits: "Maria Santos from Accenture" and "Maria Santos" stay separate entities (the contract stores one
    // value string), and two tabs racing on case variants can both insert, as the unique index is case-sensitive.
    const where = db.entities.where('value');
    let entity = await (f.tier === 'soft' || f.category === 'email' ? where.equalsIgnoreCase(value) : where.equals(value)).first();
    if (!entity) {
      const label = labelFor(f.category);
      if (!next.has(label)) {
        const used = await db.entities.where('placeholder').startsWith(`[${label}_`).primaryKeys();
        next.set(label, Math.max(0, ...used.map((p) => Number(/_(\d+)\]$/.exec(p)?.[1] ?? 0))));
      }
      const n = next.get(label)! + 1;
      next.set(label, n);
      entity = { placeholder: `[${label}_${n}]`, value, category: f.category };
      await db.entities.add(entity);
    }
    placeholders.set(f.start, entity.placeholder);
  }
  return placeholders;
}

// What will be hidden at once, and what stays a suggestion. Shared with the inbox, which scans a capture before saving it.
// Add-only: the rules result is redacted whatever Nano says. Nano findings are soft tier (contract change 002): stored as
// suggestions the user reviews. A Nano span that touches a rules span is dropped (hard beats soft, G4).
export function analyze(text: string, rules: ReturnType<typeof findRules>, pass: NanoPassResult) {
  const ruled = mergeFindings(rules.findings);
  const extra = mergeFindings(pass.findings).filter((n) => !ruled.some((r) => n.start < r.end && r.start < n.end));
  const nanoValue = (n: Finding) => pass.canonical.get(`${n.start}:${n.end}`) ?? collapse(text.slice(n.start, n.end));
  // An account id is an ID, so it is hidden here like the rules ids and never asked about (contract change 010).
  const findings: Finding[] = mergeFindings([...ruled, ...extra.filter((n) => n.category === 'account_id')]);
  const valueOf = (f: Finding) => (f.source === 'nano' ? nanoValue(f) : collapse(text.slice(f.start, f.end)));
  const suggestions: StoredSuggestion[] = extra
    .filter((n) => n.category !== 'account_id')
    .map((n) => ({ ...n, status: 'pending' as const, value: nanoValue(n) }));
  return { findings, valueOf, suggestions };
}

export async function ingest(
  { db, nano, embed }: IngestDeps,
  input: IngestInput,
  onProgress?: (p: CaptureProgress) => void,
  scanned?: NanoPassResult, // a pass already run on this text (an inbox decision), so the choices match what was found
): Promise<IngestResult> {
  const { text } = input;
  onProgress?.({ stage: 'rules' });
  const rules = findPrivate(text);
  const pass = scanned ?? (await nanoPass(text, nano, (done, total) => onProgress?.({ stage: 'nano', done, total })));
  const { findings, valueOf, suggestions } = analyze(text, rules, pass);

  const chunks = embed ? await embedChunks(embed, text, (done, total) => onProgress?.({ stage: 'embed', done, total })) : [];

  onProgress?.({ stage: 'store' });
  // A ConstraintError means another tab registered the same value first: re-run so the lookup sees it.
  for (let attempt = 0; ; attempt++) {
    try {
      const memory = await db.transaction('rw', db.memories, db.entities, db.chunks, async () => {
        const placeholders = await resolvePlaceholders(db, findings, valueOf);
        const red = redact(text, findings, (f) => placeholders.get(f.start)!, true);
        const minted = mintSanitized(red.text);
        if (!minted.ok) throw new Error('shield: hard-tier match left after redaction: ' + minted.findings.map((f) => f.category).join(', '));
        const given = input.title?.trim();
        // The stand-in title never quotes raw text. Hidden before the 60 char cut, so a cut name cannot slip through.
        const title = given || firstLine(hideValues(minted.text, [...suggestions, ...(await db.entities.toArray())]));
        const row: StoredMemory = {
          id: input.id ?? crypto.randomUUID(),
          type: input.type,
          title,
          titleFromFirstLine: !given,
          rawText: text,
          sanitizedText: minted.text,
          protection: pass.complete ? 'full' : 'rules_only',
          nano: pass.report,
          injectionFlag: rules.injection !== null,
          provenance: input.provenance,
          summary: '',
          tags: [],
          createdAt: Date.now(),
          detections: red.detections,
          suggestions,
        };
        await db.memories.add(row);
        await db.chunks.bulkAdd(chunks.map((c) => ({ ...c, memoryId: row.id })));
        return row;
      });
      return { memory, nano: { available: pass.available, stats: pass.stats } };
    } catch (e) {
      if (!isConstraint(e) || attempt >= 4) throw e;
    }
  }
}
