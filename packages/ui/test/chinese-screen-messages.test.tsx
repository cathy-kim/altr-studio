import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertMessageKeys, t, type Messages } from '@opencharacter/core/locale';
import { assertNoHangul } from '@opencharacter/core/locale/testing';
import { expect, test } from 'vitest';

const locales = ['zh-CN', 'zh-TW'] as const;
const areas: { area: string; scope: string; ko: Messages; en: Messages; ja: Messages; chinese: Record<typeof locales[number], Messages> }[] = [];
for (const [scope, directory] of [
  ['ui', pathToFileURL(resolve('packages/ui/src/i18n/messages') + '/')],
  ['core', pathToFileURL(resolve('packages/core/src/locale/messages') + '/')],
] as const) {
  const names = readdirSync(directory).filter(file => file.endsWith('.ja.ts') && !file.startsWith('plugins-') && file !== 'prompt.ja.ts');
  for (const name of names) {
    const area = name.slice(0, -6);
    async function read(locale: string): Promise<Messages> {
      const module: { default: Messages } = await import(new URL(`${area}.${locale}.ts`, directory).href);
      return module.default;
    }
    // ui 화면 문구는 언어별 묶음(i18n/locales)으로 test-setup 이 이미 등록했다. 등록 모듈이 따로 있는 영역(core·everyLocale)만 읽는다.
    if (existsSync(new URL(area + '.ts', directory))) await import(new URL(area + '.ts', directory).href);
    areas.push({ area, scope, ko: await read('ko'), en: await read('en'), ja: await read('ja'),
      chinese: { 'zh-CN': await read('zh-CN'), 'zh-TW': await read('zh-TW') } });
  }
}

function parameters(message: string): string[] {
  return [...new Set([...message.matchAll(/{\s*([\w.-]+)\s*[,}]/g)].map(match => match[1]!))].sort();
}

// 앱 틀·돈 문구는 공개 Studio 몫과 본 앱 몫(screenShellPrivate·moneyPrivate)으로 나뉘어 둘 다 센다.
// World 게임 올리기 줄(studio-world-publish)이 31번째, 대화 사건 기념품·가방(screenEvents, 비공개 screen* 영역)이 32번째, 캐릭터 전화(screenCall)가 33번째,
// 워크스페이스(팀) 화면(studio-team)이 34번째, 개발자 모드 주소 표시줄(devAddress)이 35번째,
// 피드백 캡처 창(feedback)이 36번째 UI 영역이다.
test('covers all 36 consumer UI areas and eight core areas', () => {
  expect(areas.filter(item => item.scope === 'ui')).toHaveLength(36);
  expect(areas.filter(item => item.scope === 'core')).toHaveLength(8);
});

for (const { area, ko, en, ja, chinese } of areas) {
  test.each(locales)(`${area} has complete %s messages without fallback or Hangul`, locale => {
    const messages = chinese[locale];
    assertMessageKeys(area, { ko, en, ja, ...chinese });
    assertNoHangul(messages, locale);
    for (const [key, message] of Object.entries(messages)) {
      // 한국어만 조사를 붙인 값({object})을 따로 받는 문장이 있어, 한국어 또는 영어와 같은 변수를 쓰면 된다.
      expect([parameters(ko[key]!), parameters(en[key]!)], `${area}.${key}`).toContainEqual(parameters(message));
      for (const count of [0, 1, 2, 1200]) {
        const params = Object.fromEntries(parameters(message).map(name => [name, count]));
        const rendered = t(area + '.' + key, params, locale);
        expect(rendered, `${area}.${key}`).not.toMatch(/{[\w.-]+(?:,|})/);
        assertNoHangul(rendered, locale);
      }
    }
  });
}
