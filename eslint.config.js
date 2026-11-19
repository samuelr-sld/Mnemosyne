import js from '@eslint/js';
import tseslint from 'typescript-eslint';

// Invariant 2: only mintSanitized() in packages/shield may produce SanitizedText. Casts are banned everywhere else.
// shortcut: a cast through a type alias of SanitizedText is not caught, upgrade if aliases appear.
export const noSanitizedCast = [
  'error',
  {
    selector: ":matches(TSAsExpression, TSTypeAssertion) > TSTypeReference[typeName.name='SanitizedText']",
    message: 'Never cast to SanitizedText. Use mintSanitized() from packages/shield (invariant 2).',
  },
];

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', 'eval/**', 'pii/**', 'spikes/**'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  { rules: { 'no-restricted-syntax': noSanitizedCast, '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }] } },
  { files: ['packages/shield/**'], rules: { 'no-restricted-syntax': 'off' } },
  { files: ['**/*.mjs', 'tools/**', 'eslint.config.js', 'vitest.config.ts'], rules: { 'no-undef': 'off' } }, // Node scripts, no browser or node globals declared
);
