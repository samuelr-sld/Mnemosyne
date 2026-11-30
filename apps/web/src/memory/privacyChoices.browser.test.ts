import { describe, expect, it } from 'vitest';
import type { InferenceResult } from '@hybrid/contracts';
import { FAKE } from '../../../../packages/shield/src/fixtures';
import { createEgressService } from '../services/egressService';
import { createSynthesizeService } from '../services/synthesizeService';
import { HybridDb } from './db';
import { createMemoryService } from './memoryService';

// Contract change 010: secrets hidden silently, personal details asked once at save, the answer honoured at send time.
const NAME = 'Juan Dela Cruz';
const noModel = async (): Promise<string> => {
  throw new Error('no model');
};
const nanoWith = (...e: [string, string][]) => async () => JSON.stringify({ entities: e.map(([text, category]) => ({ text, category })) });
const reply: InferenceResult = { text: 'ok', requestedMode: 'only_in_cloud', inferenceSource: 'IN_CLOUD', latencyMs: 1 };

async function saved(text: string, nano: (p: string) => Promise<string> = noModel) {
  const db = new HybridDb(`test-${crypto.randomUUID()}`);
  const memory = createMemoryService({ db, nano });
  const { id } = await memory.add({ type: 'note', text });
  const sent: string[] = [];
  const egress = createEgressService({
    db,
    nano: noModel,
    runCloud: async (p) => (sent.push(p), reply),
    rehydrate: async (t) => ({ text: t, unknownPlaceholders: [] }),
  });
  const gate = async () => {
    const p = await egress.prepare({ purpose: 'cloud_ask', prompt: 'q', memoryIds: [id] });
    if (p.status !== 'ready') throw new Error('expected ready');
    return p.preview;
  };
  return { db, memory, egress, gate, sent, id, text: async () => (await memory.get(id))!.sanitizedText };
}

const mixed = `Mail ${FAKE.email} or call ${FAKE.mobile}. Again: ${FAKE.email}. OPENAI_API_KEY=${FAKE.openaiKey}`;

describe('privacy choices when saving', () => {
  it('lists each personal detail once, counts secrets, and keeps everything hidden until answered', async () => {
    const m = await saved(mixed);
    expect(await m.memory.privacyReview(m.id)).toEqual({
      hiddenAutomatically: 1,
      findings: [
        { text: FAKE.email, kind: 'email', suggestion: 'hide' },
        { text: FAKE.mobile, kind: 'phone', suggestion: 'hide' },
      ],
    });
    for (const value of [FAKE.email, FAKE.mobile, FAKE.openaiKey]) expect(await m.text()).not.toContain(value);
  });

  it('keeps what the user keeps, hides what they hide, and does not ask again', async () => {
    const m = await saved(mixed);
    await m.memory.answerPrivacy(m.id, [{ text: FAKE.email, hide: false }, { text: FAKE.mobile, hide: true }]);
    const text = await m.text();
    expect(text.split(FAKE.email)).toHaveLength(3); // both occurrences
    expect(text).not.toContain(FAKE.mobile);
    expect(text).not.toContain(FAKE.openaiKey);
    expect((await m.memory.privacyReview(m.id)).findings).toEqual([]);
    expect(await m.memory.get(m.id)).not.toHaveProperty('kept');
  });

  it('sends a kept value through the gate and Safe Copy, still hiding the rest', async () => {
    const m = await saved(mixed);
    await m.memory.answerPrivacy(m.id, [{ text: FAKE.email, hide: false }, { text: FAKE.mobile, hide: true }]);
    const p = await m.gate();
    expect(p.payload).toContain(FAKE.email);
    expect(p.payload).not.toContain(FAKE.mobile);
    // The re-scan still refuses a secret or a hidden value typed back in, and accepts the kept one.
    for (const typed of [FAKE.openaiKey, FAKE.mobile]) expect((await m.egress.edit(p.draftId, `${p.payload} ${typed}`)).unresolved).not.toEqual([]);
    expect((await m.egress.edit(p.draftId, `${p.payload} ${FAKE.email}`)).unresolved).toEqual([]);
    await m.egress.approve(p.draftId);
    expect(m.sent[0]).toContain(FAKE.email);
    const copy = await createSynthesizeService({ db: m.db, egress: m.egress }).safeCopy([m.id]);
    expect(copy.status === 'ready' && copy.text.includes(FAKE.email)).toBe(true);
  });

  it('still hides a kept value typed as the question', async () => {
    const m = await saved(mixed);
    await m.memory.answerPrivacy(m.id, [{ text: FAKE.email, hide: false }]);
    const p = await m.egress.prepare({ purpose: 'cloud_ask', prompt: `reply to ${FAKE.email}`, memoryIds: [] });
    expect(p.status === 'ready' && p.preview.payload.includes(FAKE.email)).toBe(false);
  });

  it('asks about a name found by Nano: hide redacts it, keep is not suggested again at send time', async () => {
    const text = `${NAME} owns the deploy`;
    const hidden = await saved(text, nanoWith([NAME, 'person_name']));
    expect((await hidden.memory.privacyReview(hidden.id)).findings).toEqual([{ text: NAME, kind: 'name', suggestion: 'hide' }]);
    await hidden.memory.answerPrivacy(hidden.id, [{ text: NAME, hide: true }]);
    expect(await hidden.text()).toBe('[PERSON_1] owns the deploy');

    const kept = await saved(text, nanoWith([NAME, 'person_name']));
    await kept.memory.answerPrivacy(kept.id, [{ text: NAME, hide: false }]);
    const p = await kept.gate();
    expect(p.payload).toContain(NAME);
    expect(p.suggestions).toEqual([]);
  });

  it('hides a Nano account id without asking, and refuses an answer about anything that was not offered', async () => {
    const m = await saved('Customer CUST-5521-ZK enrolled', nanoWith(['CUST-5521-ZK', 'account_id']));
    expect(await m.memory.privacyReview(m.id)).toEqual({ hiddenAutomatically: 1, findings: [] });
    expect(await m.text()).not.toContain('CUST-5521-ZK');
    await expect(m.memory.answerPrivacy(m.id, [{ text: 'CUST-5521-ZK', hide: false }])).rejects.toThrow('Not an open privacy choice');
    const s = await saved(`key ${FAKE.openaiKey}`);
    await expect(s.memory.answerPrivacy(s.id, [{ text: FAKE.openaiKey, hide: false }])).rejects.toThrow('Not an open privacy choice');
    expect(await s.text()).not.toContain(FAKE.openaiKey);
  });
});

// Found end to end: an address at a reserved domain was never offered at save, and went to the cloud in clear text.
describe('every email and address is asked about at save and hidden until answered', () => {
  const mail = 'juan.test@example.com';
  const street = '123 Mabini Street';
  const barangay = 'Barangay Maligaya';
  const note = () =>
    `Test vendor call: met ${NAME} from the sensor supplier, call him at ${FAKE.mobile} or ${mail}. ` +
    `Staging token for the demo broker: ${FAKE.openaiKey}. Visit ${street}, ${barangay}.`;

  it('offers them as chips with Hide suggested, and sends none of them in a cloud ask or Safe Copy', async () => {
    const m = await saved(note(), nanoWith([NAME, 'person_name']));
    const { findings } = await m.memory.privacyReview(m.id);
    expect(findings.map((f) => [f.kind, f.text])).toEqual(
      expect.arrayContaining([['email', mail], ['address', street], ['address', barangay], ['phone', FAKE.mobile]]),
    );
    expect(findings.every((f) => f.suggestion === 'hide')).toBe(true);
    const copy = await createSynthesizeService({ db: m.db, egress: m.egress }).safeCopy([m.id]);
    const p = await m.gate();
    for (const value of [mail, street, barangay, FAKE.mobile, FAKE.openaiKey]) {
      expect(await m.text()).not.toContain(value);
      expect(p.payload).not.toContain(value);
      expect(copy.status === 'ready' && copy.text).not.toContain(value);
    }
  });

  it('sends the address the user chose to keep', async () => {
    const m = await saved(note());
    await m.memory.answerPrivacy(m.id, [{ text: mail, hide: false }]);
    expect((await m.gate()).payload).toContain(mail);
  });

  it('hides it in the question, and in a note saved before this fix, which Safe Copy refuses', async () => {
    const m = await saved('plain note');
    await m.db.table('memories').update(m.id, { sanitizedText: `old note, mail ${mail}` }); // untyped: a row as the old code stored it
    const p = await m.egress.prepare({ purpose: 'cloud_ask', prompt: `is ${mail} right?`, memoryIds: [m.id] });
    expect(p.status === 'ready' && p.preview.payload).not.toContain(mail);
    await expect(createSynthesizeService({ db: m.db, egress: m.egress }).safeCopy([m.id])).rejects.toThrow('email address');
  });
});
