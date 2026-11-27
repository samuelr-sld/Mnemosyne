# Contract change 005: saved chats for Ask (PROPOSED; Sam's merge approves it)

Sources: Sam's decision of 2026-11-27 (saved chats), contract change 004, spec 4.4, invariants 5 and 6, D12. The spec
does not describe saved chats.

## Types and methods (additive)

```ts
export interface ChatTurn extends AskExchange {
  at: number; // when first answered; Improve keeps it
  flagged?: boolean; // built on an acknowledged flagged memory
}
export interface Chat { id: string; title: string; createdAt: number; updatedAt: number; turns: ChatTurn[] }
export type ChatSummary = Omit<Chat, 'turns'> & { turnCount: number };

export interface AskService {
  // ...existing methods, shapes unchanged
  history?(): AskExchange[];
  listChats?(): Promise<ChatSummary[]>;
  openChat?(id: string): Promise<Chat>;
  deleteChat?(id: string): Promise<void>;
  activeChatId?(): string | null;
  turnsLeft?(): number;
}
```

The optional ones are optional only because the FE mock lacks them. The real service has all of them.

## Storage

- Dexie version 2 adds the table `chats` (`id, updatedAt`). The four version 1 tables are unchanged.
- Local only: never synced and never sent. Turns hold real values (a cloud answer is stored restored). Text from a chat
  leaves the device only as history in a `cloud_ask`, through the Egress gate, sanitized as in 004. Chats are not
  encrypted at rest, like `rawText`.

## Behaviour

- A chat is created by its first answered ask, so empty chats are never saved. `title` is that question on one line, cut
  to 60 characters.
- Every answered ask is saved and counts, including answers with no notes and flagged ones. Failed and cancelled asks are
  not saved.
- At most 10 turns (`MAX_CHAT_TURNS`). A new ask then rejects with an `Error` whose `name` is `ChatFullError` and whose
  message is "This chat is full, start a new chat.": `askLocal` before calling the model, `egress.prepare` before opening
  the gate, and `egress.approve` before anything is logged or sent (the chat filled while the drawer was open).
- A `cloud_ask` whose `prompt` equals a question in the chat is "Improve with cloud": it replaces that turn (the last
  match), is allowed on a full chat and does not count. A new cloud ask repeating a question verbatim does the same.
- The model's view (`history()`, the local prompt, the gate's history) is the last 3 turns of the active chat that have
  notes and are not `flagged`. For Improve, only turns before the improved one are considered. This replaces the 004
  limit about improving a turn that had left the history.
- Switching chats (`newConversation`, `openChat` of another chat, deleting the active chat) drops answers in flight and
  gates already open: nothing of theirs is written to any chat. `askLocal` and `approve` still return the answer.
- After a reload there is no active chat. `openChat(id)` restores it.
- `deleteChat` removes only the chat row. Memories, the entity registry and egress logs stay. A chat keeps the text of
  answers whose memories were later deleted, until the chat itself is deleted.
- Two tabs on the same chat overwrite each other's turns. If saving a turn fails, the answer is still returned and kept in
  that tab's chat.
