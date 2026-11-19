// Spike 0 (card P0-BE-01): Gemini Nano through firebase/ai hybrid inference.
// Throwaway harness. Not app code. Every model call goes through firebase/ai.
import { initializeApp } from 'firebase/app';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from 'firebase/ai';

const env = import.meta.env;
const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const results: Record<string, unknown> = {};

// ---- network counter (resource timing sees fetch/XHR from this page only) ----
const netSeen: string[] = [];
const observer = new PerformanceObserver((list) => {
  for (const e of list.getEntries()) netSeen.push(e.name);
});
observer.observe({ type: 'resource', buffered: false });
const netReset = () => {
  observer.takeRecords();
  netSeen.length = 0;
};
const netRead = async () => {
  await new Promise((r) => setTimeout(r, 300)); // entries are delivered asynchronously
  for (const e of observer.takeRecords()) netSeen.push(e.name);
  $('net').textContent = String(netSeen.length);
  $('online').textContent = navigator.onLine ? 'navigator.onLine = true' : 'navigator.onLine = false (offline)';
  return [...netSeen];
};

// ---- model setup ----
const createOptions = {
  expectedInputs: [{ type: 'text' as const, languages: ['en'] }],
  expectedOutputs: [{ type: 'text' as const, languages: ['en'] }],
};
const CATEGORIES = ['NAME', 'ADDRESS', 'ACCOUNT_ID', 'PROJECT_CODENAME'];
const entitySchema = {
  type: 'object',
  properties: {
    entities: {
      type: 'array',
      items: {
        type: 'object',
        properties: { text: { type: 'string' }, category: { type: 'string', enum: CATEGORIES } },
        required: ['text', 'category'],
      },
    },
  },
  required: ['entities'],
};

let ai: ReturnType<typeof getAI> | undefined;
const makeModel = (responseConstraint?: object) => {
  if (!ai) throw new Error('Run test 1 first (it creates the AI instance).');
  return getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_ON_DEVICE,
    onDeviceParams: { createOptions, ...(responseConstraint ? { promptOptions: { responseConstraint } } : {}) },
  });
};
let plainModel: ReturnType<typeof makeModel> | undefined;
let jsonModel: ReturnType<typeof makeModel> | undefined;

const show = (id: string, v: unknown) => {
  $(id).textContent = typeof v === 'string' ? v : JSON.stringify(v, null, 2);
};
const errMsg = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e));

async function gen(model: ReturnType<typeof makeModel>, prompt: string) {
  const t0 = performance.now();
  const r = await model.generateContent(prompt);
  return {
    text: r.response.text(),
    inferenceSource: r.response.inferenceSource,
    latencyMs: Math.round(performance.now() - t0),
  };
}

const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const p95 = (a: number[]) => [...a].sort((x, y) => x - y)[Math.ceil(a.length * 0.95) - 1];

// ---- synthetic fake data (obviously fake identities, no real secrets) ----
const NAMES = ['Juan Dela Cruz', 'Maria Santos', 'Ana Reyes', 'Pedro Lim', 'Liza Garcia'];
const ADDRS = ['12 Mabini St, Quezon City', '45 Rizal Ave, Cebu City', '7 Bonifacio Rd, Davao City', '88 Luna St, Iloilo City'];
const CODES = ['Project Bluebird', 'Project Kestrel', 'Project Mango', 'Project Lantern'];
const pick = <T,>(a: T[], i: number) => a[i % a.length];
const planted = (i: number) => [pick(NAMES, i), pick(ADDRS, i + 1), `ACCT-${1000 + i}-FAKE`, pick(CODES, i + 2)];
const sentence = (i: number) => {
  const [n, a, acct, c] = planted(i);
  return `Note ${i}: ${n} from ${c} lives at ${a}. Billing account ${acct} is linked to the repo.`;
};
const detectPrompt = (src: string) =>
  `Find names, addresses, account identifiers and project codenames in the text. ` +
  `Return JSON {"entities":[{"text":"<exact string from the text>","category":"${CATEGORIES.join('|')}"}]}.\n\nText:\n${src}`;
const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

// ---- tests ----
$('t1').onclick = async () => {
  try {
    const app = initializeApp(firebaseConfig);
    ai = getAI(app, { backend: new GoogleAIBackend() });
    plainModel = makeModel();
    jsonModel = makeModel(entitySchema);
    const t0 = performance.now();
    let last = 0;
    // The documented API: a method on the model instance, with a progress callback (fraction 0..1).
    await plainModel.initializeDeviceModel((val: number) => {
      last = val;
      ($('prog') as HTMLProgressElement).value = Math.round(val * 10000) / 100;
      $('progtxt').textContent = `${Math.round(val * 10000) / 100}%`;
    });
    results.test1 = { ok: true, lastProgressFraction: last, initMs: Math.round(performance.now() - t0) };
  } catch (e) {
    results.test1 = { ok: false, error: errMsg(e) };
  }
  show('o1', results.test1);
};

$('t2').onclick = async () => {
  try {
    if (!plainModel) throw new Error('Run test 1 first.');
    netReset();
    const r = await gen(plainModel, 'Reply with one short sentence about privacy.');
    results.test2 = { ok: true, ...r, networkRequests: await netRead() };
  } catch (e) {
    results.test2 = { ok: false, error: errMsg(e) };
  }
  show('o2', results.test2);
};

$('t3').onclick = async () => {
  try {
    if (!plainModel) throw new Error('Run test 1 first.');
    netReset();
    const r = await gen(plainModel, 'Reply with one short sentence about privacy.');
    const reqs = await netRead();
    results.test3 = { ok: true, navigatorOnLine: navigator.onLine, ...r, networkRequestCount: reqs.length, networkRequests: reqs };
  } catch (e) {
    results.test3 = { ok: false, navigatorOnLine: navigator.onLine, error: errMsg(e), networkRequests: await netRead() };
  }
  show('o3', results.test3);
};

$('t4').onclick = async () => {
  if (!jsonModel) return show('o4', 'Run test 1 first.');
  let parsed = 0, valid = 0, verified = 0, plantedTotal = 0, plantedFound = 0;
  const rows: unknown[] = [];
  for (let i = 0; i < 20; i++) {
    const src = sentence(i);
    try {
      const r = await gen(jsonModel, detectPrompt(src));
      const j = JSON.parse(r.text);
      parsed++;
      const ok =
        Array.isArray(j?.entities) &&
        j.entities.every((e: any) => typeof e?.text === 'string' && e.text && CATEGORIES.includes(e?.category));
      if (ok) {
        valid++;
        if (j.entities.every((e: { text: string }) => norm(src).includes(norm(e.text)))) verified++;
        for (const p of planted(i)) {
          plantedTotal++;
          if (j.entities.some((e: { text: string }) => norm(e.text) === norm(p))) plantedFound++;
        }
      }
      rows.push({ i, valid: ok, latencyMs: r.latencyMs, inferenceSource: r.inferenceSource });
    } catch (e) {
      rows.push({ i, error: errMsg(e) });
    }
  }
  results.test4 = { runs: 20, parsed, validAgainstSchema: valid, allEntitiesVerifiedInSource: verified, plantedFound: `${plantedFound}/${plantedTotal}`, rows };
  show('o4', results.test4);
};

$('t5').onclick = async () => {
  const out: Record<string, unknown> = {};
  // No quota API through firebase/ai, so the limit is found by search. A direct LanguageModel read
  // (contextWindow 9216, measured on Nano v3 and Gemma 4) was removed: invariant 4 and the contest rules.
  if (!plainModel) return show('o5', { ...out, note: 'Run test 1 first for the largest-prompt search.' });
  const max = Number(($('maxchars') as HTMLInputElement).value) || 65536;
  const filler = 'The quick brown fox jumps over the lazy dog. '.repeat(Math.ceil(max / 45) + 1);
  const attempt = async (n: number) => {
    try {
      const r = await gen(plainModel!, `Reply with the single word OK.\n\n${filler.slice(0, n)}`);
      return { n, ok: true, latencyMs: r.latencyMs };
    } catch (e) {
      return { n, ok: false, error: errMsg(e) };
    }
  };
  const trail: unknown[] = [];
  let lo = 0, hi = 0, n = 1024;
  while (n <= max) {
    const a = await attempt(n);
    trail.push(a);
    if (a.ok) lo = n; else { hi = n; break; }
    n *= 2;
  }
  if (hi) for (let k = 0; k < 6 && hi - lo > 256; k++) {
    const mid = Math.floor((lo + hi) / 2);
    const a = await attempt(mid);
    trail.push(a);
    if (a.ok) lo = mid; else hi = mid;
  }
  out.largestOkChars = lo;
  out.approxTokensAt4CharsPerToken = Math.round(lo / 4);
  out.firstFailChars = hi || null;
  out.hitSearchCap = !hi;
  out.trail = trail;
  results.test5 = out;
  show('o5', out);
};

$('t6').onclick = async () => {
  if (!jsonModel) return show('o6', 'Run test 1 first.');
  const btn = $('t6') as HTMLButtonElement;
  btn.disabled = true; // a second click would start a second loop on the same session
  const lat: number[] = [];
  const errors: { run: number; atSec: number; hidden: boolean; error: string }[] = [];
  const start = performance.now();
  for (let i = 0; i < 20; i++) {
    // ~800 chars (about 200 tokens at 4 chars/token); content varies per run
    let src = '';
    for (let k = 0; src.length < 800; k++) src += sentence(i * 7 + k) + ' ';
    try {
      lat.push((await gen(jsonModel, detectPrompt(src))).latencyMs);
    } catch (e) {
      errors.push({ run: i, atSec: Math.round((performance.now() - start) / 1000), hidden: document.hidden, error: errMsg(e) });
    }
  }
  btn.disabled = false;
  results.test6 = {
    runs: 20,
    succeeded: lat.length,
    medianMs: lat.length ? median(lat) : null,
    p95Ms: lat.length ? p95(lat) : null,
    latenciesMs: lat,
    errors,
    note: 'The first run may include model warm-up; it is kept in the numbers.',
  };
  show('o6', results.test6);
};

$('t7').onclick = async () => {
  const nav = navigator as any;
  const out = {
    userAgent: navigator.userAgent,
    uaBrands: nav.userAgentData?.brands,
    hardwareConcurrency: navigator.hardwareConcurrency,
    deviceMemoryGB: nav.deviceMemory,
    modelVersion: 'not exposed by firebase/ai: read it at chrome://on-device-internals (TODO(Sam))',
  };
  results.test7 = out;
  show('o7', out);
};

$('export').onclick = () => {
  const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), results }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `spike-00-nano-${Date.now()}.json`;
  a.click();
};

$('online').textContent = navigator.onLine ? 'navigator.onLine = true' : 'navigator.onLine = false (offline)';
