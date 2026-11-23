import { initializeApp } from 'firebase/app';
import { getAI, GoogleAIBackend, type AI } from 'firebase/ai';

const env = import.meta.env;

let ai: AI | undefined;
export function getAi(): AI {
  ai ??= getAI(
    initializeApp({
      apiKey: env.VITE_FIREBASE_API_KEY,
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
      appId: env.VITE_FIREBASE_APP_ID,
    }),
    { backend: new GoogleAIBackend() },
  );
  return ai;
}

// G2: lazy singleton, called only from runCloudCapable so offline Ask never needs a token.
// shortcut: stub, no token is requested yet. Wire reCAPTCHA Enterprise / the debug token here (P3 deploy)
// and verify ordering against the first getAI() call.
let appCheck: Promise<void> | undefined;
export function ensureAppCheck(): Promise<void> {
  return (appCheck ??= Promise.resolve());
}
