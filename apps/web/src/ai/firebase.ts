import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getToken, initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAI, GoogleAIBackend, type AI } from 'firebase/ai';

// Read each variable as import.meta.env.NAME. Using import.meta.env as a whole object makes Vite copy EVERY VITE_ variable,
// the App Check debug token included, into the public bundle.
const firebaseConfig = () => ({
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
});

// On-device path: the default app, no App Check, so offline Ask makes no request (G2, invariant 7).
let defaultApp: FirebaseApp | undefined;
export const getDefaultApp = (): FirebaseApp => (defaultApp ??= initializeApp(firebaseConfig())); // also used by Remote Config

let ai: AI | undefined;
export function getAi(): AI {
  ai ??= getAI(getDefaultApp(), { backend: new GoogleAIBackend() });
  return ai;
}

// G2: the cloud path runs on a SECOND FirebaseApp so App Check exists only once a cloud call is really needed.
// Why a second app: initializeAppCheck loads reCAPTCHA from google.com, and getAI() captures the App Check provider when
// the AI instance is first created, so an instance made before App Check (the on-device one) would send no token.
// Here the order is fixed by construction: app, then App Check, then getAI. Called only from runCloudCapable and, to warm
// the token, when the Egress gate opens while online. A failure is not cached, so the next call retries.
let cloud: Promise<AI> | undefined;
export function ensureAppCheck(): Promise<AI> {
  cloud ??= setupCloud().catch((e) => {
    cloud = undefined;
    throw e;
  });
  return cloud;
}

async function setupCloud(): Promise<AI> {
  const siteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY;
  if (!siteKey) throw new Error('App Check is not configured (VITE_RECAPTCHA_SITE_KEY is empty), so cloud calls are disabled.');
  // Local development: the SDK prints a debug token once; register it in the console. A fixed one can come from .env.local,
  // in the dev server only: a build must never contain it, because it passes App Check from anywhere.
  if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN = (import.meta.env.DEV && import.meta.env.VITE_APPCHECK_DEBUG_TOKEN) || true;
  }
  const app: FirebaseApp = initializeApp(firebaseConfig(), 'cloud');
  const appCheck = initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(siteKey), isTokenAutoRefreshEnabled: true });
  await getToken(appCheck); // warms the token and fails here, not mid-request, when the console setup is wrong
  return getAI(app, { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens: true });
}
