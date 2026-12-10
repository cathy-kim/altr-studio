import type { Messages } from '@opencharacter/core/locale';

/** 언어 하나의 화면 문구: 영역 이름 → 문구. */
export type LocaleCatalog = Readonly<Record<string, Messages>>;

/** glob 결과(`../messages/<area>.<locale>.ts` → 문구)를 영역 → 문구로 바꾼다. */
export function areasOf(modules: Readonly<Record<string, Messages>>): LocaleCatalog {
  return Object.fromEntries(Object.entries(modules).map(([path, messages]) => {
    const area = /([^/]+)\.(?:ko|en|ja|zh-CN|zh-TW)\.ts$/.exec(path)?.[1];
    if (!area) throw new Error(`Invalid message file: ${path}`);
    return [area, messages];
  }));
}
