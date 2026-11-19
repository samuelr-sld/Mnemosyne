import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint();
const lint = async (filePath: string, code: string) => (await eslint.lintText(code, { filePath }))[0].messages;
const header = "import type { SanitizedText } from '@hybrid/contracts';\n";

describe('no cast to SanitizedText', () => {
  it.each([
    ['as', 'export const a = "x" as SanitizedText;'],
    ['as unknown as', 'export const a = "x" as unknown as SanitizedText;'],
    ['angle bracket', 'export const a = <SanitizedText>"x";'],
  ])('rejects %s outside packages/shield', async (_name, body) => {
    const messages = await lint('apps/web/src/ai/x.ts', header + body);
    expect(messages.map((m) => m.ruleId)).toContain('no-restricted-syntax');
  });

  it('rejects the cast in a test file too', async () => {
    const messages = await lint('apps/web/src/ai/x.test.ts', header + 'export const a = "x" as SanitizedText;');
    expect(messages.map((m) => m.ruleId)).toContain('no-restricted-syntax');
  });

  it('allows the cast inside packages/shield', async () => {
    const messages = await lint('packages/shield/src/mint.ts', header + 'export const a = "x" as SanitizedText;');
    expect(messages).toEqual([]);
  });

  it('allows other casts and plain use of the type', async () => {
    const messages = await lint('apps/web/src/ai/x.ts', header + 'export const f = (t: SanitizedText) => t as string;');
    expect(messages).toEqual([]);
  });
});
