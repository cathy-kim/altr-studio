import nodeMessagesKO from './nodeMessages.ko.ts';
import nodeMessagesEN from './nodeMessages.en.ts';
import nodeMessagesJA from './nodeMessages.ja.ts';
import nodeMessagesZhCN from './nodeMessages.zh-CN.ts';
import nodeMessagesZhTW from './nodeMessages.zh-TW.ts';
import validationKO from './validation.ko.ts';
import validationEN from './validation.en.ts';
import validationJA from './validation.ja.ts';
import validationZhCN from './validation.zh-CN.ts';
import validationZhTW from './validation.zh-TW.ts';
import { afterEach, expect, test } from 'vitest';
import { errorFromStatus } from '../../connectors/types.ts';
import { setLocale, assertMessageKeys } from '../runtime.ts';
import { assertNoHangul } from '../testing.ts';
import { EngineMessageError } from './engineMessages.ts';
import ko from './engineMessages.ko.ts';
import en from './engineMessages.en.ts';
import ja from './engineMessages.ja.ts';
import zhCN from './engineMessages.zh-CN.ts';
import zhTW from './engineMessages.zh-TW.ts';

afterEach(() => setLocale('ko'));

test('all engine messages are present in each language', () => {
  assertMessageKeys('engineMessages', { ko, en, ja, 'zh-CN': zhCN, 'zh-TW': zhTW });
  assertNoHangul(en, 'en');
  assertNoHangul(ja, 'ja');
  assertNoHangul(zhCN, 'zh-CN');
  assertNoHangul(zhTW, 'zh-TW');
});

test('an engine error can be displayed after changing language', () => {
  const error = new EngineMessageError('sharedAssetMustBeFile', { path: 'missing' });
  for (const locale of ['en', 'ja', 'zh-CN', 'zh-TW'] as const) {
    setLocale(locale);
    expect(error.message).toContain('missing');
    assertNoHangul([error.message, errorFromStatus(429).message], locale);
    expect(errorFromStatus(429)).toMatchObject({ kind: 'rate_limit', status: 429 });
  }
});

test('nodeMessages has complete catalogs in all five languages', () => {
  assertMessageKeys('nodeMessages', { ko: nodeMessagesKO, en: nodeMessagesEN, ja: nodeMessagesJA, 'zh-CN': nodeMessagesZhCN, 'zh-TW': nodeMessagesZhTW });
  assertNoHangul(nodeMessagesEN, 'en');
  assertNoHangul(nodeMessagesJA, 'ja');
});

test('validation has complete catalogs in all five languages', () => {
  assertMessageKeys('validation', { ko: validationKO, en: validationEN, ja: validationJA, 'zh-CN': validationZhCN, 'zh-TW': validationZhTW });
  assertNoHangul(validationEN, 'en');
  assertNoHangul(validationJA, 'ja');
});
