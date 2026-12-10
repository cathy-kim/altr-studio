import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { LOCALES } from './i18n/index.ts';
import { loadMessages } from './i18n/load.ts';

// 앱은 현재 언어 문구만 불러오지만(i18n/load.ts), 테스트는 언어를 자유롭게 바꾸므로 다섯 언어를 먼저 모두 읽는다.
await Promise.all(LOCALES.map(loadMessages));

// Node 25 는 전역 localStorage 를 기본으로 켜는데, 저장 파일 경로 없이 뜨면 clear 같은 메서드가 없는 빈 객체다.
// vitest 는 이미 있는 전역을 덮지 않아 jsdom 의 저장소가 가려지므로, 쓸 수 없는 전역이면 jsdom 것으로 바꾼다.
const dom = (globalThis as { jsdom?: { window: Window } }).jsdom;
if (dom) {
  for (const key of ['localStorage', 'sessionStorage'] as const) {
    const current = (globalThis as { [k: string]: unknown })[key] as Storage | undefined;
    if (typeof current?.clear !== 'function') {
      Object.defineProperty(globalThis, key, { value: dom.window[key], configurable: true, writable: true });
    }
  }
}

afterEach(() => {
  cleanup();
});
