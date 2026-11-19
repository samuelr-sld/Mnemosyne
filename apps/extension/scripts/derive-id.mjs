// Prints the extension ID derived from manifest.json "key" (no key.pem needed).
// Chrome's rule: SHA-256 of the DER public key, first 16 bytes, hex digits 0-f mapped to a-p.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const manifestPath = new URL('../manifest.json', import.meta.url);
const { key } = JSON.parse(readFileSync(manifestPath, 'utf8'));
if (!key) {
  console.error('manifest.json has no "key" field');
  process.exit(1);
}
const id = createHash('sha256')
  .update(Buffer.from(key, 'base64'))
  .digest('hex')
  .slice(0, 32)
  .replace(/./g, (c) => String.fromCharCode('a'.charCodeAt(0) + parseInt(c, 16)));
console.log(id);
