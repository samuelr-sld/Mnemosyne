import { ensureInitialized, fetchAndActivate, getRemoteConfig, getValue, isSupported, type RemoteConfig } from 'firebase/remote-config';
import type { ChatLimits } from '@hybrid/contracts';
import { DEFAULT_LIMITS } from '../services/askService';
import { getDefaultApp } from './firebase';

// Firebase Remote Config: three settings Sam can change without a deploy (docs/remote-config.md). Nothing the user typed or
// stored is sent. It runs on the default app, so it never starts App Check (G2).

export const DEFAULT_CLOUD_MODEL = 'gemini-3.5-flash-lite';

let config: RemoteConfig | undefined;

// Call once at startup and do not await it: until it settles, and whenever it fails, the defaults apply.
export async function loadRemoteConfig(): Promise<void> {
  if (!(await isSupported())) return;
  const rc = getRemoteConfig(getDefaultApp());
  await ensureInitialized(rc); // values activated in an earlier session, read from IndexedDB: no request
  config = rc;
  // The SDK's 12 hour minimum fetch interval applies.
  // shortcut: started offline, nothing is fetched until the next start. Add an 'online' listener if that matters.
  if (navigator.onLine) await fetchAndActivate(rc);
}

// '' when not loaded or not set in the console; every caller then falls back.
const read = (key: string) => (config ? getValue(config, key).asString().trim() : '');

const wholeNumber = (key: string, max: number, fallback: number) => {
  const n = Number(read(key));
  return Number.isInteger(n) && n >= 1 && n <= max ? n : fallback;
};

// The shape is all that can be checked here: a well-formed name of a model that does not exist fails at the cloud call.
export function cloudModel(): string {
  const name = read('cloud_model');
  return /^gemini-[a-z0-9.-]{1,60}$/.test(name) ? name : DEFAULT_CLOUD_MODEL;
}

export const chatLimits = (): ChatLimits => ({
  maxChatTurns: wholeNumber('max_chat_turns', 50, DEFAULT_LIMITS.maxChatTurns),
  // Each carried turn also goes into the cloud payload uncapped, hence the low ceiling.
  historyTurns: wholeNumber('history_turns', 6, DEFAULT_LIMITS.historyTurns),
});
