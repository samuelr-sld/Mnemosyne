# Contract change 004: multi-turn Ask history (PROPOSED; Sam's merge approves it)

Sources: spec 4.4 (Ask), routing table 8, invariant 5 (G6). The spec describes a single-turn request with a two-line
summary of the prior exchange. Sam asked for the last 3 exchanges (2026-11-27).

## Change (additive)

```ts
export interface AskExchange {
  question: string;
  answer: string;
  citationIds: string[]; // memory ids, deduplicated, best first
}

export interface AskService {
  // ...existing methods
  history?(): AskExchange[]; // last 3 grounded local exchanges, oldest first
}
```

- `newConversation()` keeps its shape and is "New chat": it clears the history. There is no second `newChat()` method.
- `history` is optional only because the FE mock does not have it yet. The real service always has it.
- `EgressRequest`, `EgressPreview` and `EgressService` are unchanged.

## Behaviour

- Only `askLocal` answers with notes behind them are recorded. Cloud answers are not. The history is in memory only.
- For `purpose: 'cloud_ask'`, `prepare` adds the history itself, before the current question. The caller never passes it.
  If `prompt` equals an earlier question ("Improve with cloud"), that turn and the later ones are left out.
  `synthesis` gets no history.
- Earlier turns are sanitized like the question: hard tier redacted, new soft-tier values listed in `suggestions` and left
  in the payload until the user accepts.
- When history is in the payload, every value already in the entity registry is pre-redacted (`redacted: true`, can be
  dismissed).
- On approve of a `cloud_ask`, a soft value the user removed from the payload is added to the registry. That first send may
  have used `[GATE_PERSON_n]`; later ones use `[PERSON_n]`, which `rehydrate` restores.
