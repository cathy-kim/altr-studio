import { expect, test } from 'vitest';
import { isLocale, localeFromLanguageTag, MARKET_LANGUAGE, MARKETS } from './settings.ts';

test.each([
  ['zh', 'zh-CN'], ['zh-CN', 'zh-CN'], ['zh-Hans', 'zh-CN'], ['zh-SG', 'zh-CN'],
  ['zh-Hans-SG', 'zh-CN'], ['zh-Hans-HK', 'zh-CN'], ['ZH_cn', 'zh-CN'],
  ['zh-TW', 'zh-TW'], ['zh-Hant', 'zh-TW'], ['zh-HK', 'zh-TW'], ['zh-MO', 'zh-TW'],
  ['zh-Hant-CN', 'zh-TW'], ['zh_Hant_TW', 'zh-TW'], ['en-US', 'en'], ['ja-JP', 'ja'], ['ko-KR', 'ko'],
  ['zh-CN-u-nu-hanidec', 'zh-CN'], ['zh-TW-u-ca-chinese', 'zh-TW'], ['zh-u-nu-hanidec', 'zh-CN'],
  ['zh-Hans-HK-u-ca-chinese', 'zh-CN'], ['zh-Hant-CN-u-nu-hanidec', 'zh-TW'], ['ZH_hant_tw_u_ca_chinese', 'zh-TW'],
  ['zh-SG-u-nu-latn', 'zh-CN'], ['zh-HK-x-private', 'zh-TW'], ['ko-KR-u-ca-gregory', 'ko'],
  ['en-US-u-nu-latn', 'en'], ['ja-JP-u-ca-japanese', 'ja'],
] as const)('maps language tag %s to %s', (tag, expected) => {
  expect(localeFromLanguageTag(tag)).toBe(expected);
  expect(isLocale(expected)).toBe(true);
});

test('strict locale codes and unsupported language tags stay separate', () => {
  for (const value of ['zh', 'zh-Hant', 'en-US', 'de', undefined, null, 1]) expect(isLocale(value)).toBe(false);
  for (const value of ['de-DE', 'zh-Latn', 'zh-Latn-CN', 'zh-foobar', 'zh-DE', '', 'zh;q=1', 'zh--TW',
    'zh-CN-u', 'zh-TW-u-ca-', 'zh-TW-u-u-ca-chinese', 'zh-Hans-u-nu-@', undefined, null]) expect(localeFromLanguageTag(value)).toBeUndefined();
  expect(MARKETS).toEqual(['KR', 'US', 'JP']);
  expect(MARKET_LANGUAGE).toEqual({ KR: 'ko', US: 'en', JP: 'ja' });
});
