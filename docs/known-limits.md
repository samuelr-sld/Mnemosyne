# Known limits

## Title, tags and summary can still show a name (CP3 B5, narrowed 2026-11-27)

Nano writes them from `sanitizedText` with every suggested or accepted soft value, and every registry value, replaced by a
plain word ("someone", "a place"). A person is also hidden by each part of the name. The output is filtered the same way.
A rules-only memory, or a failed Nano call, gets a fallback built from the type, word count and placeholder labels only.

What can still get through:

- A name that neither the rules nor Nano detected. A name part shorter than 3 characters standing alone, a nickname or a
  misspelling is not matched either.
- A suggestion you dismissed (you marked it as not private).
- The title when Nano does not write it: the first-line title comes from the raw text, and a title from the extension or
  typed by you is kept as is.
- Memories saved before this change keep their old tags and summary until `regenerateSummaries()` is run (there is no
  button yet). It does not change titles.

Hiding name parts also hides the same ordinary word elsewhere (a person called "Grace" or "Will"), which only affects the
generated fields.

Scope: these fields are shown and searched in this app, on this device. The Ask, Egress and Synthesize services do not read
them, and Constellation labels are redacted again with the entity registry.
