# Known limits

## Title, tags and summary can still show a name (CP3 B5, narrowed 2026-11-27)

Nano writes them from `sanitizedText` with every suggested or accepted soft value, and every registry value, replaced by a
plain word ("someone", "a place"). A person is also hidden by each part of the name. The output is filtered the same way.
A rules-only memory, or a failed Nano call, gets a fallback built from the type, word count and placeholder labels only.

What can still get through:

- A name that neither the rules nor Nano detected. A name part shorter than 3 characters standing alone, a nickname or a
  misspelling is not matched either.
- A suggestion you dismissed (you marked it as not private).
- A title you typed, a page title from the extension and a file name are stored as is. Nano replaces a file name when it
  writes a title; otherwise the file name stays.
- A first-line title (used when there is no other title and Nano writes none, including a link saved without a title) is
  cut from `sanitizedText` with the same soft values hidden. For a rules-only memory, names were never detected, so one
  in the first line still shows.
- A first-line title is not rebuilt when you review a suggestion. `regenerateSummaries()` rebuilds it: a value you
  dismissed shows again.
- Memories saved before these changes keep their old tags, summary and first-line title until `regenerateSummaries()` is
  run (Vault, "Regenerate summaries"). It changes a title only when that title is a first-line stand-in. New rows are
  marked as such. An older row counts as one when its title equals the first line of its raw text cut to 60 characters
  (for a link, also the whole first line), so a typed or page title identical to that line is rebuilt too. An older title
  that Nano wrote is kept, even if it shows a name.

Hiding name parts also hides the same ordinary word elsewhere (a person called "Grace" or "Will"), which only affects the
generated fields.

Scope: these fields are shown and searched in this app, on this device. The Ask, Egress and Synthesize services do not read
them, and Constellation labels are redacted again with the entity registry.
