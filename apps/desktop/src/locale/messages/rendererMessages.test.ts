// 렌더러 문구 묶음(rendererMessages)의 언어별 키·파라미터 짝과, 한국어가 아닌 언어에 한글이 남지 않음을 본다(desktopMessages.test.ts 와 같은 검사).
import { assertMessageKeys } from '@opencharacter/core/locale';
import { assertNoHangul } from '@opencharacter/core/locale/testing';
import { expect, test } from 'vitest';
import { rendererMessages } from './rendererMessages.ts';
import ko from './rendererMessages.ko.ts';
import en from './rendererMessages.en.ts';
import ja from './rendererMessages.ja.ts';
import zhCN from './rendererMessages.zh-CN.ts';
import zhTW from './rendererMessages.zh-TW.ts';

const parameters = (message: string) => [...message.matchAll(/\{\s*([\w.-]+)\s*(?:,|})/g)].map(match => match[1]!).sort();
const byLocale = { en, ja, 'zh-CN': zhCN, 'zh-TW': zhTW } as const;

test('렌더러 문구는 다섯 언어 모두 같은 키를 가진다', () => {
  expect(() => assertMessageKeys('rendererMessages', { ko, en, ja, 'zh-CN': zhCN, 'zh-TW': zhTW })).not.toThrow();
});

test.each(Object.keys(byLocale) as (keyof typeof byLocale)[])('렌더러 문구는 %s 에서 파라미터 짝이 맞고 한글 없이 그려진다', locale => {
  const messages = byLocale[locale];
  for (const key of Object.keys(ko) as (keyof typeof ko)[]) {
    expect(parameters(messages[key]), key).toEqual(parameters(ko[key]));
    const params = Object.fromEntries(parameters(ko[key]).map(name => [name, 'x']));
    assertNoHangul(rendererMessages(key, params, locale), locale);
  }
  expect(rendererMessages('invalidEngineResponse', { method: 'listPacks' }, locale)).toContain('listPacks');
});

test('키가 빠진 언어는 assertMessageKeys 가 잡는다', () => {
  const { invalidEngineResponse: _dropped, ...partial } = en;
  expect(() => assertMessageKeys('rendererMessages', { ko, en: partial as typeof en, ja, 'zh-CN': zhCN, 'zh-TW': zhTW })).toThrow();
});
