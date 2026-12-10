import { assertMessageKeys } from '@opencharacter/core/locale';
import { assertNoHangul } from '@opencharacter/core/locale/testing';
import { expect, test } from 'vitest';
import { desktopMessages } from './desktopMessages.ts';
import ko from './desktopMessages.ko.ts';
import en from './desktopMessages.en.ts';
import ja from './desktopMessages.ja.ts';
import zhCN from './desktopMessages.zh-CN.ts';
import zhTW from './desktopMessages.zh-TW.ts';

const parameters = (message: string) => [...message.matchAll(/\{\s*([\w.-]+)\s*(?:,|})/g)].map(match => match[1]!).sort();

test.each(['zh-CN', 'zh-TW'] as const)('desktop messages are complete and render without fallback in %s', locale => {
  assertMessageKeys('desktopMessages', { ko, en, ja, 'zh-CN': zhCN, 'zh-TW': zhTW });
  const messages = locale === 'zh-CN' ? zhCN : zhTW;
  for (const key of Object.keys(ko) as (keyof typeof ko)[]) {
    expect(parameters(messages[key]), key).toEqual(parameters(ko[key]));
    const params = Object.fromEntries(parameters(ko[key]).map(name => [name, 2]));
    assertNoHangul(desktopMessages(key, params, locale), locale);
  }
  expect(desktopMessages('toolLimit', { count: 2 }, locale)).toBe(locale === 'zh-CN' ? '最多调用 2 次工具' : '最多呼叫 2 次工具');
});
