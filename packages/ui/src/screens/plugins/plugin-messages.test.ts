import { assertMessageKeys, t } from '@opencharacter/core/locale';
import { expect, test } from 'vitest';

type Catalog = Record<string, string>;
const LOCALES = ['ko', 'en', 'ja', 'zh-CN', 'zh-TW'] as const;

// 리포에 있는 plugins-* 문구 묶음을 모두 본다. 공개 리포에는 결제 문구(plugins-commerce)가 없으므로 목록을 적어 두지 않고 파일에서 찾는다.
const files = import.meta.glob<Catalog>('../../i18n/messages/plugins-*.ts', { import: 'default', eager: true });
const byArea = new Map<string, Partial<Record<(typeof LOCALES)[number], Catalog>>>();
for (const [path, catalog] of Object.entries(files)) {
  const match = /\/(plugins-[\w-]+)\.(ko|en|ja|zh-CN|zh-TW)\.ts$/.exec(path);
  if (!match) continue;
  const [, area, locale] = match as unknown as [string, string, (typeof LOCALES)[number]];
  byArea.set(area, { ...byArea.get(area), [locale]: catalog });
}

test('Studio 공개 문구 묶음이 모두 있다', () => {
  expect([...byArea.keys()]).toEqual(expect.arrayContaining(['plugins-market', 'plugins-studio', 'plugins-editor', 'plugins-runs', 'plugins-publish']));
});

for (const [area, catalogs] of byArea) {
  test(area + ' has matching, renderable messages in all five languages', () => {
    const { ko, en, ja, 'zh-CN': zhCN, 'zh-TW': zhTW } = catalogs;
    if (!ko || !en || !ja || !zhCN || !zhTW) throw new Error(area + ': 다섯 언어 파일이 다 있어야 한다');
    assertMessageKeys(area, { ko, en, ja, 'zh-CN': zhCN, 'zh-TW': zhTW });
    for (const [key, source] of Object.entries(ko)) {
      const params = Object.fromEntries(Array.from(source.matchAll(/\{(\w+)[},]/g), ([, name]) => [name, 2]));
      for (const locale of LOCALES) {
        const rendered = t(area + '.' + key, params, locale);
        expect(rendered.length, locale + ':' + key).toBeGreaterThan(0);
        if (locale !== 'ko') expect(rendered, locale + ':' + key).not.toMatch(/[가-힣ㄱ-ㅎㅏ-ㅣ]/u);
      }
    }
  });
}
