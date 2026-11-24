# Contract change 002: soft-tier suggestions (APPROVED by Sam, 2026-11-24)

Status: APPROVED, implemented in branch `soft-tier-impl`. Sam approved the policy on 2026-11-24 ("soft-tier review APPROVED": Nano findings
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

## Decisions (Sam, 2026-11-24: "names or anything soft, suggest; very sensitive like API keys or critical data, pre-redact")

- Rules hard tier (keys, tokens, passwords, cards, IDs, emails, phones, IPs): always redacted automatically, everywhere.
- Nano `person_name`, `address`, `project_codename`: suggestions in the Vault and in the gate; not redacted until the user accepts.
- Nano `account_id`: a suggestion in the Vault, pre-redacted in the gate (the user may dismiss).
- The gate suggestion type, as built: `EgressSuggestion extends Finding { redacted: boolean; original: string }`, offsets into
  `payload`. `EgressPreview.suggestions` is optional so existing mocks keep compiling; the real service always sets it. Accept
  (for `redacted: false`) is the FE replacing the span through `edit()`; dismiss of a pre-redacted one is `edit()` putting
  `original` back, after which it is no longer listed. Dismissing an unredacted one is FE-local: it reappears after the next
  `edit()` unless the FE keeps its own dismissed set.
- Existing memories stay as stored (no suggestions). Only new captures use the flow.
- Rules-source soft findings (`name_with_affiliation`) keep redacting automatically; only `source: 'nano'` findings are suggestions.

## Reporting

The evaluation runner will report two numbers, both in-sample: blocking FPR (clean prompts with at least one rules hit, now 2.5%)
and suggestion FPR (clean prompts with at least one Nano suggestion; needs the Chrome harness). Held-out baseline is untouched.

## Impact

BE: `ingest.ts`, `db.ts` (suggestions stored with the memory; Dexie version bump), `memoryService.ts`, `egressService.ts`.
FE: Vault review UI and Egress gate suggestion list. Contract diff is additive: one type, two methods, one `EgressPreview` field.
