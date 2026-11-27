# Contract change 006: MemoryService.regenerateSummaries()

Status: PROPOSED 2026-11-27. Sam approves it by merging.

## Why

Tags and summaries could repeat a name the user had not reviewed (CP3 B5). New captures are fixed. Memories stored
before the fix keep their old fields until they are regenerated.

## Change

`MemoryService` gains `regenerateSummaries?(): Promise<number>`.

- Rewrites `tags` and `summary` of every memory, one at a time. Titles are not changed. Subscribers are notified.
- Resolves with the number of memories rewritten.
- A `full` memory is described by Nano from its sanitized text with soft values hidden. A `rules_only` memory, or one for
  which the Nano call fails, gets the non-AI fallback (type, word count, placeholder labels). So calling it while Nano is
  not ready replaces older AI summaries with the fallback: offer it only when Nano is ready.
- Nothing is sent anywhere.
- Optional only until the mock has it.

## FE

No work needed now. Later: a button that calls `services.memory.regenerateSummaries?.()`.
