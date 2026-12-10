import { expect, test } from 'vitest';
import { outputLanguage } from './draft-model.ts';

test.each([['ko', /한국어/], ['en', /English/], ['ja', /日本語/]] as const)('%s 초안 출력 언어 지시', (locale, re) => {
  expect(outputLanguage(locale)).toMatch(re);
});
test('en·ja 지시에는 한글이 없다', () => {
  expect(outputLanguage('en') + outputLanguage('ja')).not.toMatch(/[가-힣]/);
});
