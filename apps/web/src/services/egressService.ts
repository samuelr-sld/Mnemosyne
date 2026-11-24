import type {
  EgressLog,
  EgressPrepared,
  EgressPreview,
  EgressRequest,
  EgressResult,
  EgressService,
  EgressSuggestion,
  Finding,
  InferenceResult,
  RehydratedText,
  SanitizedText,
} from '@hybrid/contracts';
import { findRules, mergeFindings, mintSanitized, redact } from '@hybrid/shield';
import type { HybridDb } from '../memory/db';
import { isConstraint, resolvePlaceholders } from '../memory/ingest';
import { collapse, findOccurrences, nanoPass, type NanoRun } from '../memory/nanoPass';

// The Egress gate (invariant 5, G6; spec 4.3). Nothing reaches the cloud except through approve(), which sends the last
// clean mint and writes the EgressLog row first.

export interface EgressDeps {
  db: HybridDb;
  nano: NanoRun; // a throw means Nano is unavailable: the question is then sanitized by the rules alone and still gated
  runCloud: (payload: SanitizedText) => Promise<InferenceResult>; // wire runCloudCapable(p, 'ONLY_IN_CLOUD')
  rehydrate: (text: string) => Promise<RehydratedText>; // P2-BE-02
  warm?: () => void; // warms the App Check token when the gate opens (G2)
  isOnline?: () => boolean;
}

// A soft-tier Nano value (contract change 002). Sam's rule: account_id is pre-redacted in the gate (the user may dismiss
// it); person_name, address and project_codename stay in the payload until the user accepts. `placeholder` is set once a
// def was pre-redacted, so the preview can tell "still redacted" from "dismissed".
interface Def {
  value: string;
  category: string;
  placeholder?: string;
}
const PRE_REDACT = new Set(['account_id']);

interface Draft {
  req: EgressRequest;
  payload: SanitizedText; // the last clean mint
  rulesOnlyMemoryIds: string[];
  unresolved: Finding[];
  defs: Def[];
}

const PLACEHOLDER = /\[[A-Z][A-Z_]*_\d+\]/g;
const valueIn = (text: string) => (f: Finding) => collapse(text.slice(f.start, f.end));

export function createEgressService({ db, nano, runCloud, rehydrate, warm, isOnline = () => navigator.onLine }: EgressDeps): EgressService {
  const drafts = new Map<string, Draft>();

  // Replaces findings with registry placeholders. The registry transaction holds only Dexie calls (G3).
  async function scrub(text: string, findings: Finding[], valueOf: (f: Finding) => string): Promise<string> {
    for (let attempt = 0; ; attempt++) {
      try {
        const map = await db.transaction('rw', db.entities, () => resolvePlaceholders(db, findings, valueOf));
        return redact(text, findings, (f) => map.get(f.start)!, true).text;
      } catch (e) {
        if (!isConstraint(e) || attempt >= 4) throw e;
      }
    }
  }

  // The question: rules redact it (hard tier); Nano findings come back as defs, not redactions.
  async function sanitize(text: string): Promise<{ text: string; defs: Def[] }> {
    const findings = mergeFindings(findRules(text).findings);
    const pass = await nanoPass(text, nano); // never throws; available is false when the model could not be called
    const defs = pass.findings
      .filter((n) => !findings.some((r) => n.start < r.end && r.start < n.end))
      .map((n) => ({ value: pass.canonical.get(`${n.start}:${n.end}`) ?? valueIn(text)(n), category: n.category }));
    return { text: await scrub(text, findings, valueIn(text)), defs };
  }

  // Offsets of the defs in the current payload, recomputed after every edit.
  async function suggestionsOf(d: Draft): Promise<EgressSuggestion[]> {
    const out: EgressSuggestion[] = [];
    const base = { tier: 'soft', source: 'nano' } as const;
    for (const def of d.defs) {
      if (def.placeholder) {
        // Pre-redacted: listed while the placeholder is still there; once the user put the text back it counts as dismissed.
        for (let at = d.payload.indexOf(def.placeholder); at >= 0; at = d.payload.indexOf(def.placeholder, at + def.placeholder.length)) {
          out.push({ ...base, start: at, end: at + def.placeholder.length, category: def.category, redacted: true, original: def.value });
        }
      } else {
        for (const h of findOccurrences(d.payload, def.value)) {
          out.push({ ...base, start: h.start, end: h.end, category: def.category, redacted: false, original: d.payload.slice(h.start, h.end) });
        }
      }
    }
    return out.sort((x, y) => x.start - y.start);
  }

  async function preview(draftId: string, d: Draft): Promise<EgressPreview> {
    const found = d.payload.match(PLACEHOLDER) ?? [];
    const rows = await db.entities.bulkGet([...new Set(found)]);
    const category = new Map(rows.filter((r) => r).map((r) => [r!.placeholder, r!.category]));
    const categoryCounts: Record<string, number> = {};
    for (const p of found) {
      const c = category.get(p) ?? 'unknown';
      categoryCounts[c] = (categoryCounts[c] ?? 0) + 1;
    }
    return {
      draftId,
      payload: d.payload,
      redactedCount: found.length,
      categoryCounts,
      rulesOnlyMemoryIds: d.rulesOnlyMemoryIds,
      unresolved: d.unresolved,
      suggestions: await suggestionsOf(d),
    };
  }

  const draftOf = (id: string) => {
    const d = drafts.get(id);
    if (!d) throw new Error('Unknown egress draft: ' + id);
    return d;
  };

  return {
    async prepare(req: EgressRequest): Promise<EgressPrepared> {
      warm?.();
      const rows = await db.memories.bulkGet(req.memoryIds);
      const missing = req.memoryIds.filter((_, i) => !rows[i]);
      if (missing.length) throw new Error('Unknown memories: ' + missing.join(', '));
      const memories = rows.map((m) => m!);
      const acknowledged = new Set(req.acknowledgedFlagged);
      const flaggedMemoryIds = memories.filter((m) => m.injectionFlag && !acknowledged.has(m.id)).map((m) => m.id);
      if (flaggedMemoryIds.length) return { status: 'blocked', flaggedMemoryIds };

      const question = await sanitize(req.prompt);
      const assembled = [question.text, ...memories.map((m, i) => `Note ${i + 1}:\n${m.sanitizedText}`)].join('\n\n');
      // Soft-tier values to review: Nano findings on the question plus each memory's pending suggestions (deduplicated).
      const defs: Def[] = [];
      for (const d of [...question.defs, ...memories.flatMap((m) => (m.suggestions ?? []).filter((s) => s.status === 'pending').map((s) => ({ value: s.value, category: s.category })))]) {
        if (!defs.some((x) => x.category === d.category && x.value.toLowerCase() === d.value.toLowerCase())) defs.push(d);
      }
      // Final rules pass over the assembled payload (G6): stored text may predate a rule, so anything left is replaced too.
      // Pre-redacted soft values (account ids) are replaced in the same pass.
      const preSpans: Finding[] = defs
        .filter((d) => PRE_REDACT.has(d.category))
        .flatMap((d) => findOccurrences(assembled, d.value).map((h) => ({ ...h, category: d.category, tier: 'soft' as const, source: 'nano' as const })));
      const left = mergeFindings([...findRules(assembled).findings, ...preSpans]);
      const final = left.length ? await scrub(assembled, left, valueIn(assembled)) : assembled;
      for (const d of defs.filter((x) => PRE_REDACT.has(x.category))) {
        d.placeholder = (await db.entities.where('value').equalsIgnoreCase(d.value).first())?.placeholder;
      }
      const minted = mintSanitized(final);
      if (!minted.ok) throw new Error('egress: hard-tier match left after redaction: ' + minted.findings.map((f) => f.category).join(', '));

      const draftId = crypto.randomUUID();
      const draft: Draft = {
        req,
        payload: minted.text,
        rulesOnlyMemoryIds: memories.filter((m) => m.protection === 'rules_only').map((m) => m.id),
        unresolved: [],
        defs: defs.filter((d) => !PRE_REDACT.has(d.category) || d.placeholder),
      };
      drafts.set(draftId, draft);
      return { status: 'ready', preview: await preview(draftId, draft) };
    },

    async edit(draftId: string, text: string): Promise<EgressPreview> {
      const d = draftOf(draftId);
      const minted = mintSanitized(text);
      if (minted.ok) {
        d.payload = minted.text;
        d.unresolved = [];
      } else {
        d.unresolved = minted.findings; // payload stays at the last clean mint
      }
      return preview(draftId, d);
    },

    async approve(draftId: string): Promise<EgressResult> {
      const d = draftOf(draftId);
      if (d.unresolved.length) throw new Error('Cannot approve while unresolved findings remain.');
      if (!isOnline()) throw new Error('Offline: cloud calls are unavailable.');
      const p = await preview(draftId, d);
      const log: EgressLog = {
        id: crypto.randomUUID(),
        timestamp: Date.now(),
        purpose: d.req.purpose,
        memoryIds: d.req.memoryIds,
        payload: d.payload,
        redactedCount: p.redactedCount,
        categories: Object.keys(p.categoryCounts),
        requestedMode: 'ONLY_IN_CLOUD',
        inferenceSource: null,
      };
      await db.egressLogs.add(log); // before the send: the row exists even if the call fails or the tab dies
      const result = await runCloud(d.payload);
      log.inferenceSource = result.inferenceSource;
      await db.egressLogs.update(log.id, { inferenceSource: result.inferenceSource });
      drafts.delete(draftId);
      return { log, result, answer: await rehydrate(result.text) };
    },

    cancel(draftId: string): void {
      drafts.delete(draftId);
    },
  };
}
