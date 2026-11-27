# Contract change 008: regenerateSummaries() rebuilds first-line titles

Status: PROPOSED 2026-11-27. Sam approves it by merging.

## Why

A title cut from the first line of the raw text could show a name or the start of a key in Vault. New captures now build
that title from the sanitized text. Memories stored earlier need a way to be fixed.

## Change

No signature or type change. The behaviour of `MemoryService.regenerateSummaries?()` (contract change 006) widens:

- A first-line title is rebuilt from the sanitized text with soft values hidden. On a `full` memory, Nano's title replaces
  it when Nano returns one, as at capture. That memory's title is then kept on later runs.
- Every other title is kept: typed, page title, file name, or one Nano already wrote.

How first-line titles are told apart: an internal Dexie field (`titleFromFirstLine`, not in `MemoryItem`, no database
version change). Rows without it count as first-line when the title equals the first line of the raw text (see
`docs/known-limits.md`).

## FE

The Vault confirm text "titles are kept" is no longer exact (`features/vault/vaultDiff.ts` and its test). Suggested:
"Rewrites tags and summaries of all N memories. Titles taken from the first line are rebuilt; other titles are kept."
