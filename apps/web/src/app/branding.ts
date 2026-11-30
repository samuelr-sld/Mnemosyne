// Centralized product branding (D16: Mnemosyne) and local-only storage positioning (D15).
// Static files that mirror the product name:
// - apps/web/index.html (<title>, meta description)
// - apps/web/public/manifest.webmanifest (name, short_name, description)
// - apps/extension/manifest.json (name, action.default_title) - BE-owned
// - apps/extension/popup/popup.html (<title>, h1)

export const PRODUCT_NAME = 'Mnemosyne';
export const PRODUCT_MONIKER = 'Mn';
export const PRODUCT_TAGLINE = 'Local privacy firewall & memory';

// Approved privacy wording (GEMINI.md / spec Section 1). Never claim zero PII leaves the device.
export const PRIVACY_CLAIM = "Nothing leaves the device without local scrubbing. You choose what's kept when you save.";

// D15 local-only storage positioning (spec Section 9, Table 10).
export const STORAGE_POSITIONING_SHORT =
  'Local browser storage only (IndexedDB): no account, no cloud sync, no encryption at rest.';

export const STORAGE_POSITIONING_DETAIL =
  'Memories are readable only on this device, in this browser profile, through this web app. ' +
  'Firebase hosts the app and proxies approved cloud calls, but does not store or protect your ' +
  'local IndexedDB data. Anyone with access to this browser profile (DevTools, extensions, or a ' +
  'shared laptop) can read it; encryption at rest is on the post-hackathon roadmap.';

// Spec Section 5.1 write-only outbox claim.
export const EXTENSION_WRITE_ONLY_CLAIM =
  'The extension can write to your second brain but can never read it.';
