import { assertMessageKeys, t } from '@opencharacter/core/locale';
import { assertNoHangul } from '@opencharacter/core/locale/testing';
import { expect, test } from 'vitest';
import { compileMessage } from '../../../../../../../core/src/locale/message.ts';
import en from '../../../../../i18n/messages/studio-world.en.ts';
import ja from '../../../../../i18n/messages/studio-world.ja.ts';
import ko from '../../../../../i18n/messages/studio-world.ko.ts';
import zhCN from '../../../../../i18n/messages/studio-world.zh-CN.ts';
import zhTW from '../../../../../i18n/messages/studio-world.zh-TW.ts';
import { ERROR_CODES, OPTION_KEYS, WORLD_GAME_MESSAGE_KEYS, errorKey } from './game-model.ts';

const catalogs = { ko, en, ja, 'zh-CN': zhCN, 'zh-TW': zhTW } as const;

function placeholders(message: string): string[] {
  return [...new Set([...message.matchAll(/\{\s*([\w.-]+)\s*(,\s*plural\s*,|\})/g)]
    .map(match => match[1] + (match[2]!.startsWith(',') ? ':plural' : ':argument')))].sort();
}

test('studio-world 문구는 다섯 언어 모두 같은 키를 가진다', () => {
  assertMessageKeys('studio-world', catalogs);
});

test('편집기가 쓰는 키와 오류 코드 문구만 있고 빠진 키가 없다', () => {
  const expected = [...WORLD_GAME_MESSAGE_KEYS, ...OPTION_KEYS, ...ERROR_CODES.map(code => errorKey(code).slice('studio-world.'.length))].sort();
  expect(Object.keys(ko).sort()).toEqual(expected);
});

for (const locale of ['en', 'ja', 'zh-CN', 'zh-TW'] as const) {
  test(`studio-world:${locale} 는 ICU 인자를 지키고 한글이 섞이지 않는다`, () => {
    const translated: Record<string, string> = catalogs[locale];
    assertNoHangul(translated, locale);
    for (const [key, source] of Object.entries(ko as Record<string, string>)) {
      const message = translated[key]!;
      const expected = placeholders(source);
      expect(placeholders(message), key).toEqual(expected);
      const format = compileMessage(message);
      for (const count of [0, 1, 2]) {
        const params = Object.fromEntries(expected.map(argument => [argument.split(':')[0]!, count]));
        const rendered = t(`studio-world.${key}`, params, locale);
        expect(rendered, key).toBe(format(params, locale));
      }
    }
  });
}

test('엠 대시·엔 대시 문자를 쓰지 않는다', () => {
  for (const catalog of Object.values(catalogs)) {
    for (const message of Object.values(catalog as Record<string, string>)) expect(message).not.toMatch(/[\u2013\u2014\u2015]/);
  }
});
