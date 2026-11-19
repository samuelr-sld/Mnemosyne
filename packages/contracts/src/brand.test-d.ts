import { expectTypeOf, test } from 'vitest';
import type { SanitizedText } from './index';

declare function cloudOnly(t: SanitizedText): void;

test('a raw string is not a SanitizedText', () => {
  // @ts-expect-error raw string must not reach a SanitizedText parameter (invariant 1)
  cloudOnly('raw');
  expectTypeOf<string>().not.toEqualTypeOf<SanitizedText>();
  expectTypeOf<SanitizedText>().toExtend<string>();
});
