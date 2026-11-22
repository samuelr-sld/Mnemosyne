import type { SanitizedText } from '@hybrid/contracts';

// For mocks and tests only. It performs no scanning, so it must never reach production code:
// ESLint (no-restricted-imports) rejects this import outside mocks and test files.
// The production path is mintSanitized(), which lands with the rest of P0-BE-05.
export const mockSanitized = (text: string): SanitizedText => text as SanitizedText;
