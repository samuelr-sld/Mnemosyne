# Contract change 002: soft-tier suggestions (PROPOSED, awaiting Sam)

Status: PROPOSED. No code is written. Sam approved the policy on 2026-11-24 ("soft-tier review APPROVED": Nano findings
are suggestions the user reviews, not automatic redactions; rules hard tier still redacts automatically). G8 requires this
note before any change to `packages/contracts` (frozen at `contracts-v1`).

Sources: spec 7.1 (soft tier: ask, never block), G4, invariant 5, roadmap R-B.

## Why

Measured in-sample (dataset visible, held-out baseline 91.0% / 38.75% unchanged): rules alone give 2.5% false positives on the
80 clean prompts, the full tier gives 38.75%. Every extra hit comes from a Nano proposal. Auto-redacting those makes clean notes
unreadable; the evaluation target (5%) applies to what is redacted without asking, so the Nano proposals must become reviewable.

## What changes

1. Ingestion (BE, no contract change): `sanitizedText` redacts the hard tier and the soft tier from rules only. Nano findings
   (`source: 'nano'`) are stored as suggestions and are NOT in `sanitizedText` until accepted. `protection` keeps its meaning
   (`full` = every Nano chunk returned valid JSON).
2. New types and two `MemoryService` methods (additive, `contracts-v1` consumers keep compiling):

```ts
export type SuggestionStatus = 'pending' | 'accepted' | 'dismissed';
// A Nano proposal about rawText. Offsets index into rawText like Detection; the text is rawText.slice(start, end).
export interface Suggestion extends Finding {
  status: SuggestionStatus;
}
// MemoryService additions
suggestions(id: string): Promise<Suggestion[]>; // offsets into rawText, sorted like detections
reviewSuggestion(id: string, start: number, action: 'accept' | 'dismiss'): Promise<void>;
// accept: registers the value in the registry, re-redacts, re-mints sanitizedText (G3 transaction); dismiss: never asked again
```

3. Egress gate (additive field on `EgressPreview`):

```ts
suggestions: Finding[]; // soft-tier Nano findings still unredacted in `payload`; offsets index into `payload`
```

   The gate maps each memory's pending suggestions, and Nano findings on the question, to offsets in the assembled payload
   (string match, R10 rules). The FE shows Accept / Dismiss. Accept redacts that span through the existing `edit()` re-scan path,
   so no new gate method. Approve is NOT blocked by pending suggestions ("ask, never block"), the preview just lists the count.

## Decisions for Sam

1. Gate default for pending suggestions. A: left in the payload until the user accepts (matches "never auto-redact", but a
   user who just clicks Approve sends names to the cloud, visible in the preview). B: pre-accepted in the gate, user can Dismiss
   (safer for the privacy claim, the gate is the last control). Recommendation: B for the gate only, A in the Vault.
2. Safe Copy and Synthesize use the same `prepare` path, so they inherit the choice in 1.
3. Existing memories stay as stored (Nano spans already redacted, no suggestions). Only new captures use the new flow.

## Reporting

The evaluation runner will report two numbers, both in-sample: blocking FPR (clean prompts with at least one rules hit, now 2.5%)
and suggestion FPR (clean prompts with at least one Nano suggestion; needs the Chrome harness). Held-out baseline is untouched.

## Impact

BE: `ingest.ts`, `db.ts` (suggestions stored with the memory; Dexie version bump), `memoryService.ts`, `egressService.ts`.
FE: Vault review UI and Egress gate suggestion list. Contract diff is additive: one type, two methods, one `EgressPreview` field.
