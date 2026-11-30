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
import { choiceKey, findPrivate, keptIn, mergeFindings, mintSanitized, redact } from '@hybrid/shield';
import type { HybridDb } from '../memory/db';
import { CLOUD_VAULT_NOTES, clockLine, coverageNote, latestMark, NOTES_EXIST, type ChatSnapshot } from './askService';
import { isConstraint, resolvePlaceholders } from '../memory/ingest';
import { collapse, findOccurrences, nanoPass, type NanoRun } from '../memory/nanoPass';
import { asksAboutNotes, isWholeVaultQuestion } from '../memory/retrieval';

// The Egress gate (invariant 5, G6; spec 4.3). Nothing reaches the cloud except through approve(), which sends the last
// clean mint and writes the EgressLog row first.

export interface EgressDeps {
  db: HybridDb;
  nano: NanoRun; // a throw means Nano is unavailable: the question is then sanitized by the rules alone and still gated
  runCloud: (payload: SanitizedText) => Promise<InferenceResult>; // wire runCloudCapable(p, 'ONLY_IN_CLOUD')
  // P2-BE-02. gateAliases: the drawer's [GATE_*_N] tokens, which are not in the registry.
  rehydrate: (text: string, gateAliases?: ReadonlyMap<string, string>) => Promise<RehydratedText>;
  // ask.chat(): the earlier turns (real values), added to cloud_ask drafts only after sanitizing here, and where the
  // restored cloud answer is recorded.
  chat?: () => ChatSnapshot;
  warm?: () => void; // warms the App Check token when the gate opens (G2)
  isOnline?: () => boolean;
  now?: () => Date; // the device clock; injected in tests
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
  offered: Def[]; // soft values that were in the payload unredacted when it was prepared
  gate: Map<string, string>; // [GATE_*_N] -> the value the user accepted, read off each edit
  chat?: ChatSnapshot; // cloud_ask only
  flagged: boolean; // an acknowledged flagged memory is attached
  kept: string[]; // contract change 010: values the user chose to keep in the attached memories
  coverage?: string; // a whole-vault ask that does not attach every note says so under the answer
}

// Added to a cloud_ask with no notes, when there are earlier turns or saved notes. It goes last: the drawer expects the
// history block first.
const noNotes = (withChat: boolean, vaultHasNotes: boolean) =>
  'No notes are attached, so just have a normal conversation. ' +
  (withChat ? 'Use the earlier chat above as context. ' : '') +
  'Answer general questions from what you know, and speak to the person asking as "you". Do not say or imply that anything ' +
  'in your reply comes from notes, and never make up facts about the person asking.' +
  (vaultHasNotes ? NOTES_EXIST : '');

const PLACEHOLDER = /\[[A-Z][A-Z_]*_\d+\]/g;
const GATE_TOKEN = /^\[GATE_[A-Z0-9_]+_\d+\]$/;
const valueIn = (text: string) => (f: Finding) => collapse(text.slice(f.start, f.end));

export function createEgressService({ db, nano, runCloud, rehydrate, chat, warm, isOnline = () => navigator.onLine, now = () => new Date() }: EgressDeps): EgressService {
  const drafts = new Map<string, Draft>();

  // Replaces findings with registry placeholders. The registry transaction holds only Dexie calls (G3). Pass escape=false for
  // text that already holds our placeholders, or they would be escaped as literal source text (G5) and never restored.
  async function scrub(text: string, findings: Finding[], valueOf: (f: Finding) => string, escape = true): Promise<string> {
    for (let attempt = 0; ; attempt++) {
      try {
        const map = await db.transaction('rw', db.entities, () => resolvePlaceholders(db, findings, valueOf));
        return redact(text, findings, (f) => map.get(f.start)!, escape).text;
      } catch (e) {
        if (!isConstraint(e) || attempt >= 4) throw e;
      }
    }
  }

  const redactRules = (text: string) => scrub(text, mergeFindings(findPrivate(text).findings), valueIn(text));

  // Nano findings on raw text come back as defs, not redactions. Spans the rules already cover are dropped.
  async function softDefs(text: string): Promise<Def[]> {
    const findings = mergeFindings(findPrivate(text).findings);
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
      // The chat is fixed here, before any await: a "New chat" pressed while the gate opens must not adopt this question.
      const conversation = req.purpose === 'cloud_ask' ? chat?.() : undefined;
      conversation?.assertRoom(req.prompt);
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
      const turns = conversation?.before(req.prompt, !req.memoryIds.length) ?? [];
      const questionDefs = await softDefs(req.prompt);
      let question = await redactRules(req.prompt);
      if (turns.length) {
        questionDefs.push(...(await softDefs(turns.map((t) => `${t.question}\n\n${t.answer}`).join('\n\n'))));
        const lines: string[] = [];
        for (const [i, t] of turns.entries()) lines.push(`Q: ${latestMark(i, turns.length)}${await redactRules(t.question)}\nA: ${await redactRules(t.answer)}`);
        question = `Earlier in this chat:\n${lines.join('\n\n')}\n\nCurrent question:\n${question}`;
      }
      const notes = memories.map((m, i) => `Note ${i + 1}:\n${m.sanitizedText}`);
      const unflagged = () => db.memories.filter((m) => !m.injectionFlag).count();
      const vaultHasNotes = req.purpose === 'cloud_ask' && !notes.length && (await unflagged()) > 0;
      const instruction = !notes.length && (turns.length || vaultHasNotes) ? [noNotes(turns.length > 0, vaultHasNotes)] : [];
      const assembled = [question, ...notes, ...instruction].join('\n\n');
      // Soft-tier values to review: Nano findings on the question plus each memory's pending suggestions (deduplicated).
      const defs: Def[] = [];
      for (const d of [...questionDefs, ...memories.flatMap((m) => (m.suggestions ?? []).filter((s) => s.status === 'pending').map((s) => ({ value: s.value, category: s.category })))]) {
        if (!defs.some((x) => x.category === d.category && x.value.toLowerCase() === d.value.toLowerCase())) defs.push(d);
      }
      // In a cloud ask, or with history in the payload, every value already in the registry (hidden at save, accepted in the
      // Vault, or removed in an earlier gate) is pre-redacted under its registry alias, whether or not Nano saw it this time.
      // Contract change 010: what the user chose to keep in an attached memory was answered at save time, so it is not
      // redacted, suggested or pre-redacted again here.
      const kept = memories.flatMap((m) => m.kept ?? []);
      const keptKeys = new Set(kept.map(choiceKey));
      const known = new Set<Def>();
      // A cloud ask is sent with no approval step (contract change 011), so whatever the user was never asked about is
      // hidden by default: every Nano finding on the question and history, and every unanswered one in the notes.
      const hideByDefault = req.purpose === 'cloud_ask';
      if (turns.length || hideByDefault) {
        for (const row of await db.entities.toArray()) {
          if (!findOccurrences(assembled, row.value).length) continue;
          let def = defs.find((x) => x.value.toLowerCase() === row.value.toLowerCase());
          if (!def) defs.push((def = { value: row.value, category: row.category }));
          known.add(def);
        }
      }
      for (let i = defs.length - 1; i >= 0; i--) if (keptKeys.has(choiceKey(defs[i].value))) defs.splice(i, 1);
      const isPre = (d: Def) => hideByDefault || PRE_REDACT.has(d.category) || known.has(d);
      // Final rules pass over the assembled payload (G6): stored text may predate a rule, so anything left is replaced too.
      // Pre-redacted soft values (account ids) are replaced in the same pass.
      const isKept = keptIn(assembled, kept);
      const ruled = findPrivate(assembled).findings;
      // Left alone: placeholders (a value such as "API" inside [API_KEY_1]) and values the user chose to keep.
      const placed = [
        ...[...assembled.matchAll(PLACEHOLDER)].map((m) => ({ start: m.index, end: m.index + m[0].length })),
        ...ruled.filter(isKept),
      ];
      const preSpans: Finding[] = defs
        .filter(isPre)
        .flatMap((d) => findOccurrences(assembled, d.value).map((h) => ({ ...h, category: d.category, tier: 'soft' as const, source: 'nano' as const })))
        .filter((s) => !placed.some((p) => s.start < p.end && p.start < s.end));
      const left = mergeFindings([...ruled.filter((f) => !isKept(f)), ...preSpans]);
      const final = left.length ? await scrub(assembled, left, valueIn(assembled), false) : assembled; // the parts are already escaped
      for (const d of defs.filter(isPre)) {
        d.placeholder = (await db.entities.where('value').equalsIgnoreCase(d.value).first())?.placeholder;
      }
      // The clock goes on after the redaction passes, so no registry value can blank part of it. mint still scans it.
      const minted = mintSanitized(req.purpose === 'cloud_ask' ? `${clockLine(now())}\n\n${final}` : final, kept);
      if (!minted.ok) throw new Error('egress: hard-tier match left after redaction: ' + minted.findings.map((f) => f.category).join(', '));

      const attached = memories.filter((m) => !m.injectionFlag).length;
      // A whole-vault ask attaches the newest notes. A wider one does so only at the cap: a similarity match is at most 4.
      const byRecency = isWholeVaultQuestion(req.prompt) || (attached >= CLOUD_VAULT_NOTES && asksAboutNotes(req.prompt));
      const partial = req.purpose === 'cloud_ask' && attached > 0 && byRecency && attached < (await unflagged());

      const draftId = crypto.randomUUID();
      const draft: Draft = {
        kept,
        ...(partial && { coverage: coverageNote(attached) }),
        req,
        payload: minted.text,
        rulesOnlyMemoryIds: memories.filter((m) => m.protection === 'rules_only').map((m) => m.id),
        unresolved: [],
        defs: defs.filter((d) => !isPre(d) || d.placeholder),
        offered: defs.filter((d) => !isPre(d) && findOccurrences(minted.text, d.value).length > 0),
        gate: new Map(),
        chat: conversation,
        flagged: memories.some((m) => m.injectionFlag),
      };
      drafts.set(draftId, draft);
      return { status: 'ready', preview: await preview(draftId, draft) };
    },

    async edit(draftId: string, text: string): Promise<EgressPreview> {
      const d = draftOf(draftId);
      // The drawer's Accept sends the payload with exactly one suggested span swapped for a [GATE_*_N] token.
      for (const s of await suggestionsOf(d)) {
        const after = d.payload.slice(s.end);
        const token = text.slice(s.start, text.length - after.length);
        if (!s.redacted && GATE_TOKEN.test(token) && text === d.payload.slice(0, s.start) + token + after) d.gate.set(token, s.original);
      }
      const minted = mintSanitized(text, d.kept);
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
      d.chat?.assertRoom(d.req.prompt); // the chat may have filled while the drawer was open: refuse before anything is sent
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
      // A soft value the user accepted or took out of a cloud ask goes into the registry, so a later turn that repeats it is
      // pre-redacted.
      const accepted = new Set([...d.gate.values()].map((v) => v.toLowerCase()));
      const removed =
        d.req.purpose === 'cloud_ask'
          ? d.offered.filter((x) => accepted.has(x.value.toLowerCase()) || !findOccurrences(d.payload, x.value).length)
          : [];
      if (removed.length) {
        const spans: Finding[] = removed.map((x, i) => ({ start: i, end: i + 1, category: x.category, tier: 'soft', source: 'nano' }));
        await db.transaction('rw', db.entities, () => resolvePlaceholders(db, spans, (f) => removed[f.start].value));
      }
      await db.egressLogs.add(log); // before the send: the row exists even if the call fails or the tab dies
      const result = await runCloud(d.payload);
      log.inferenceSource = result.inferenceSource;
      await db.egressLogs.update(log.id, { inferenceSource: result.inferenceSource });
      drafts.delete(draftId);
      const answer = await rehydrate(result.text, d.gate);
      if (d.coverage) answer.text += `\n\n${d.coverage}`; // appended, so offsets into the text stay valid
      // Saved restored. An answer built on a flagged memory is marked, so its content never reaches the local prompt or a
      // later send without a new acknowledgement (D12).
      await d.chat?.record({
        question: d.req.prompt,
        answer: answer.text,
        citationIds: [...new Set(d.req.memoryIds)],
        source: 'IN_CLOUD',
        ...(d.flagged && { flagged: true }),
      });
      return { log, result, answer };
    },

    cancel(draftId: string): void {
      drafts.delete(draftId);
    },
  };
}
