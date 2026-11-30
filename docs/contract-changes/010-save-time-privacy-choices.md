# Contract change 010: privacy choices when saving

Status: APPROVED by Sam 2026-11-30 (Architect's board entry). Proposed the same day. Requested in the Architect's NEXT STEPS marked "approved by Sam". Sam approves this note by
merging.

## Why

Sam wants one easy question at save time instead of silent hiding of personal details: secrets are always hidden, personal
details are the user's choice, and the answer is remembered so it is not asked again at cloud send time.

This changes the 002 decision for emails, phone numbers and addresses: they were always redacted, now the user may keep them.

## Change (additive)

- `PrivacyChoiceKind = 'name' | 'email' | 'phone' | 'address' | 'project'`
- `PrivacyChoice { text: string; kind: PrivacyChoiceKind; suggestion: 'hide' | 'keep' }`
- `PrivacyReview { hiddenAutomatically: number; findings: PrivacyChoice[] }`
- `MemoryService.privacyReview?(id): Promise<PrivacyReview>` and
  `MemoryService.answerPrivacy?(id, answers: { text: string; hide: boolean }[]): Promise<void>`.
  Optional only until the mock has them.
- Not in the contract: `StoredMemory` keeps `kept` and `answeredHide`.
- `packages/shield`: `mintSanitized(text, kept = [])`, plus `choiceKey`, `choosableIn`, `keptIn`.

## Behaviour

- Always hidden, never asked: API keys, tokens, passwords, private keys, connection strings, `.env` secrets, cards, ID
  numbers (including a Nano `account_id`, which was a suggestion before) and private IPs.
- Asked: emails, phone numbers, addresses, names, project codenames. All suggest `hide`.
- Until answered, `sanitizedText` is what it was before this change: rules matches are hidden, Nano names are not yet. A
  capture that is never asked about (the extension inbox) therefore exposes nothing new.
- "Keep" applies to that value in that memory only. It passes the mint gate only when it equals a listed value and no
  secret match overlaps it. The Egress gate and Safe Copy still re-scan, and pass the kept values of the attached memories.
  Text typed as the question, and earlier chat turns, are still redacted.
- Existing memories are not re-scanned.
