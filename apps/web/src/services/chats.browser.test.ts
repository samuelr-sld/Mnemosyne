import { afterEach, describe, expect, it, vi } from 'vitest';
import { HybridDb } from '../memory/db';
import { createAskService, MAX_CHAT_TURNS } from './askService';

// Saved chats (contract change 005) on real Chrome IndexedDB. A second service over the same database is a page reload.
const db = new HybridDb(`test-${crypto.randomUUID()}`);
afterEach(async () => {
  await Promise.all([db.chats.clear(), db.memories.clear(), db.egressLogs.clear()]);
});

function make(over: { grounded?: () => boolean; answer?: (prompt: string) => Promise<string> } = {}) {
  const prompts: string[] = [];
  const ask = createAskService({
    chats: db.chats,
    retrieve: async () => (over.grounded?.() === false ? [] : [{ memoryId: 'm1', chunkIndex: 0, text: 'deploy notes', score: 1 }]),
    runLocal: async (prompt) => {
      prompts.push(prompt);
      return { text: (await over.answer?.(prompt)) ?? `answer ${prompts.length}`, requestedMode: 'only_on_device', inferenceSource: 'ON_DEVICE', latencyMs: 1 };
    },
    initModel: async () => {},
    status: async () => 'ready',
  });
  return { ask, prompts };
}
const held = () => {
  let release!: () => void;
  const wait = new Promise<void>((r) => (release = r));
  return { release, answer: async () => (await wait, 'late') };
};
const questions = async (id: string) => (await db.chats.get(id))?.turns.map((t) => t.question);

describe('saved chats', () => {
  it('saves nothing until the first answer, then titles the chat with the first question, trimmed', async () => {
    const { ask } = make();
    ask.newConversation();
    expect(ask.activeChatId()).toBeNull();
    expect(await ask.listChats()).toEqual([]);
    await ask.askLocal('what  about\nthe deploy ' + 'x'.repeat(100));
    await ask.askLocal('second');
    const [chat] = await ask.listChats();
    expect(chat).toMatchObject({ id: ask.activeChatId(), turnCount: 2 });
    expect(chat.title).toHaveLength(60);
    expect(chat.title.startsWith('what about the deploy x')).toBe(true);
    expect(chat).not.toHaveProperty('turns');
  });

  it('refuses the 11th ask with ChatFullError before calling the model; New chat makes room', async () => {
    const { ask, prompts } = make();
    for (let n = 1; n <= MAX_CHAT_TURNS; n++) await ask.askLocal(`q${n}`);
    expect(ask.turnsLeft()).toBe(0);
    await expect(ask.askLocal('q11')).rejects.toMatchObject({ name: 'ChatFullError', message: 'This chat is full, start a new chat.' });
    expect(prompts).toHaveLength(MAX_CHAT_TURNS);
    const id = ask.activeChatId()!;
    // Improve replaces a turn: allowed on a full chat, and not an 11th turn.
    ask.chat().assertRoom('q3');
    await ask.chat().record({ question: 'q3', answer: 'cloud', citationIds: ['m1'], source: 'IN_CLOUD' });
    expect(await questions(id)).toHaveLength(MAX_CHAT_TURNS);
    expect((await db.chats.get(id))!.turns[2]).toMatchObject({ answer: 'cloud', source: 'IN_CLOUD' });
    ask.newConversation();
    expect(ask.turnsLeft()).toBe(MAX_CHAT_TURNS);
    await ask.askLocal('fresh');
    expect(await ask.listChats()).toHaveLength(2);
  });

  it('restores the history after a reload, so the next prompt has the last 3 grounded turns', async () => {
    let grounded = true;
    const first = make({ grounded: () => grounded });
    for (const q of ['one', 'two', 'three', 'four']) await first.ask.askLocal(q);
    grounded = false;
    await first.ask.askLocal('nothing found');
    const id = first.ask.activeChatId()!;

    const second = make();
    expect(second.ask.activeChatId()).toBeNull();
    expect(second.ask.history()).toEqual([]);
    const opened = await second.ask.openChat(id);
    expect(opened.turns).toHaveLength(5); // the thread shows everything
    expect(second.ask.history().map((t) => t.question)).toEqual(['two', 'three', 'four']);
    expect(second.ask.turnsLeft()).toBe(5);
    await second.ask.askLocal('and then?');
    expect(second.prompts[0]).toContain('Q: (most recent) four');
    expect(second.prompts[0]).not.toContain('Q: one');
    expect(second.prompts[0]).not.toContain('nothing found');
    expect(await questions(id)).toHaveLength(6);
    await expect(second.ask.openChat('missing')).rejects.toThrow('Unknown chat');
    expect(second.ask.activeChatId()).toBe(id);
  });

  it('lists the most recently updated first, and the latest openChat wins', async () => {
    const { ask } = make();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1);
    await ask.askLocal('older');
    const older = ask.activeChatId()!;
    ask.newConversation();
    clock.mockReturnValue(2);
    await ask.askLocal('newer');
    const newer = ask.activeChatId()!;
    expect((await ask.listChats()).map((c) => c.id)).toEqual([newer, older]);
    await Promise.all([ask.openChat(older), ask.openChat(newer)]);
    expect(ask.activeChatId()).toBe(newer);
    clock.mockRestore();
  });

  it('keeps a new chat in flight when an earlier-opened chat is deleted', async () => {
    const slow = held();
    const { ask } = make({ answer: async (p) => (p.endsWith('Question: new one') ? slow.answer() : 'fast') });
    await ask.askLocal('first');
    const first = ask.activeChatId()!;
    ask.newConversation();
    await ask.openChat(first);
    ask.newConversation();
    const pending = ask.askLocal('new one');
    await ask.deleteChat(first);
    slow.release();
    await pending;
    expect(await questions(ask.activeChatId()!)).toEqual(['new one']);
  });

  it('deletes only the chat; deleting the active one starts a new chat', async () => {
    await db.memories.add({ id: 'm1' } as never);
    await db.egressLogs.add({ id: 'log1', timestamp: 1 } as never);
    const { ask } = make();
    await ask.askLocal('keep');
    const kept = ask.activeChatId()!;
    ask.newConversation();
    await ask.askLocal('drop');
    const dropped = ask.activeChatId()!;
    await ask.deleteChat(dropped);
    expect(ask.activeChatId()).toBeNull();
    expect(ask.history()).toEqual([]);
    expect((await ask.listChats()).map((c) => c.id)).toEqual([kept]);
    await ask.openChat(kept);
    await ask.deleteChat('not there');
    expect(ask.activeChatId()).toBe(kept); // deleting another chat leaves the active one
    expect(await db.memories.count()).toBe(1);
    expect(await db.egressLogs.count()).toBe(1);
  });

  it('does not write an answer in flight into the new chat after New chat', async () => {
    const slow = held();
    const { ask } = make({ answer: async (p) => (p.endsWith('Question: in flight') ? slow.answer() : 'fast') });
    await ask.askLocal('old chat');
    const old = ask.activeChatId()!;
    const pending = ask.askLocal('in flight');
    ask.newConversation();
    await ask.askLocal('new chat');
    slow.release();
    await expect(pending).resolves.toMatchObject({ answer: 'late' });
    expect(await questions(ask.activeChatId()!)).toEqual(['new chat']);
    expect(await questions(old)).toEqual(['old chat']);
  });

  it('does not bring a deleted chat back when its answer arrives; re-opening the active chat keeps it', async () => {
    const slow = held();
    let useSlow = false;
    const { ask } = make({ answer: async () => (useSlow ? slow.answer() : 'fast') });
    await ask.askLocal('first');
    const id = ask.activeChatId()!;
    useSlow = true;
    const kept = ask.askLocal('kept');
    await ask.openChat(id);
    slow.release();
    await kept;
    expect(await questions(id)).toEqual(['first', 'kept']);

    const again = held();
    const gone = make({ answer: again.answer }).ask;
    await gone.openChat(id);
    const pending = gone.askLocal('after delete');
    await gone.deleteChat(id);
    again.release();
    await pending;
    expect(await db.chats.count()).toBe(0);
  });
});
