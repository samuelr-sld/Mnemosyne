import type {
  AskExchange,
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
  history?: () => AskExchange[]; // ask.history(): raw earlier turns, added to cloud_ask drafts only after sanitizing here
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

// The turns before `prompt`. "Improve with cloud" asks an earlier question again, so it and anything after it are left out.
// shortcut: matched by question text; improving a turn no longer in history also sends the later turns (still gated). Pass
// a turn id in EgressRequest if that matters.
function turnsBefore(turns: AskExchange[], prompt: string): AskExchange[] {
  const at = turns.map((t) => t.question).lastIndexOf(prompt);
  return at < 0 ? turns : turns.slice(0, at);
}

interface Draft {
  req: EgressRequest;
  payload: SanitizedText; // the last clean mint
  rulesOnlyMemoryIds: string[];
  unresolved: Finding[];
  defs: Def[];
  offered: Def[]; // soft values that were in the payload unredacted when it was prepared
}

const PLACEHOLDER = /\[[A-Z][A-Z_]*_\d+\]/g;
const valueIn = (text: string) => (f: Finding) => collapse(text.slice(f.start, f.end));

export function createEgressService({ db, nano, runCloud, rehydrate, history = () => [], warm, isOnline = () => navigator.onLine }: EgressDeps): EgressService {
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

  const redactRules = (text: string) => scrub(text, mergeFindings(findRules(text).findings), valueIn(text));

  // Nano findings on raw text come back as defs, not redactions. Spans the rules already cover are dropped.
  async function softDefs(text: string): Promise<Def[]> {
    const findings = mergeFindings(findRules(text).findings);
    const pass = await nanoPass(text, nano); // never throws; available is false when the model could not be called
    return pass.findings
      .filter((n) => !findings.some((r) => n.start < r.end && r.start < n.end))
      .map((n) => ({ value: pass.canonical.get(`${n.start}:${n.end}`) ?? valueIn(text)(n), category: n.category }));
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

      // The question and every earlier turn are treated alike: rules redact (hard tier), Nano findings go to the drawer.
      // Each field is redacted on its own so a "Q:" prefix cannot hide a line-anchored rule match; Nano gets one pass over
      // the whole history to keep the gate quick.
      const turns = req.purpose === 'cloud_ask' ? turnsBefore(history(), req.prompt) : [];
      const questionDefs = await softDefs(req.prompt);
      let question = await redactRules(req.prompt);
      if (turns.length) {
        questionDefs.push(...(await softDefs(turns.map((t) => `${t.question}\n\n${t.answer}`).join('\n\n'))));
        const lines: string[] = [];
        for (const t of turns) lines.push(`Q: ${await redactRules(t.question)}\nA: ${await redactRules(t.answer)}`);
        question = `Earlier in this chat:\n${lines.join('\n\n')}\n\nCurrent question:\n${question}`;
      }
      const assembled = [question, ...memories.map((m, i) => `Note ${i + 1}:\n${m.sanitizedText}`)].join('\n\n');
      // Soft-tier values to review: Nano findings on the question plus each memory's pending suggestions (deduplicated).
      const defs: Def[] = [];
      for (const d of [...questionDefs, ...memories.flatMap((m) => (m.suggestions ?? []).filter((s) => s.status === 'pending').map((s) => ({ value: s.value, category: s.category })))]) {
        if (!defs.some((x) => x.category === d.category && x.value.toLowerCase() === d.value.toLowerCase())) defs.push(d);
      }
      // With history in the payload, every value already in the registry (accepted in the Vault, or removed in an earlier
      // gate) is pre-redacted under its registry alias, whether or not Nano saw it this time. The drawer can undo it.
      const known = new Set<Def>();
      if (turns.length) {
        for (const row of await db.entities.toArray()) {
          if (!findOccurrences(assembled, row.value).length) continue;
          let def = defs.find((x) => x.value.toLowerCase() === row.value.toLowerCase());
          if (!def) defs.push((def = { value: row.value, category: row.category }));
          known.add(def);
        }
      }
      const isPre = (d: Def) => PRE_REDACT.has(d.category) || known.has(d);
      // Final rules pass over the assembled payload (G6): stored text may predate a rule, so anything left is replaced too.
      // Pre-redacted soft values (account ids) are replaced in the same pass.
      const preSpans: Finding[] = defs
        .filter(isPre)
        .flatMap((d) => findOccurrences(assembled, d.value).map((h) => ({ ...h, category: d.category, tier: 'soft' as const, source: 'nano' as const })));
      const left = mergeFindings([...findRules(assembled).findings, ...preSpans]);
      const final = left.length ? await scrub(assembled, left, valueIn(assembled)) : assembled;
      for (const d of defs.filter(isPre)) {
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
        defs: defs.filter((d) => !isPre(d) || d.placeholder),
        offered: defs.filter((d) => !isPre(d) && findOccurrences(minted.text, d.value).length > 0),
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
      // A soft value the user took out of a cloud ask goes into the registry, so a later turn that repeats it is pre-redacted.
      const removed = d.req.purpose === 'cloud_ask' ? d.offered.filter((x) => !findOccurrences(d.payload, x.value).length) : [];
      if (removed.length) {
        const spans: Finding[] = removed.map((x, i) => ({ start: i, end: i + 1, category: x.category, tier: 'soft', source: 'nano' }));
        await db.transaction('rw', db.entities, () => resolvePlaceholders(db, spans, (f) => removed[f.start].value));
      }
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
