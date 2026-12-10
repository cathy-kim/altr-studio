import { addLocaleMessages, getLocale, setLocale, type Locale } from '@opencharacter/core/locale';
import type { LocaleCatalog } from './catalog.ts';

export type CatalogLoaders = Readonly<Record<Locale, () => Promise<{ default: LocaleCatalog }>>>;

/** 언어마다 따로 나뉘는 문구 묶음. 번들러가 언어마다 청크 하나로 나눈다. */
const LOADERS: CatalogLoaders = {
  ko: () => import('./locales/ko.ts'),
  en: () => import('./locales/en.ts'),
  ja: () => import('./locales/ja.ts'),
  'zh-CN': () => import('./locales/zh-CN.ts'),
  'zh-TW': () => import('./locales/zh-TW.ts'),
};

/**
 * 화면 문구 불러오기. 처음에는 현재 언어 묶음만 읽고, 언어를 바꿀 때 그 언어 묶음을 읽은 뒤 바꾼다.
 * 테스트는 loaders 를 바꿔 끼워 불러오는 시점을 정한다.
 */
export function createMessageLoader(loaders: CatalogLoaders) {
  const pending = new Map<Locale, Promise<void>>();
  const loaded = new Set<Locale>();
  let latest = 0;

  /** 그 언어 문구를 한 번만 읽어 등록한다. 실패하면 다음 호출이 다시 읽는다. */
  function loadMessages(locale: Locale): Promise<void> {
    let load = pending.get(locale);
    if (!load) {
      load = loaders[locale]().then(module => {
        addLocaleMessages(locale, module.default);
        loaded.add(locale);
      });
      load.catch(() => { pending.delete(locale); });
      pending.set(locale, load);
    }
    return load;
  }

  /**
   * 문구를 다 읽은 뒤에 언어를 바꾼다. 읽는 동안에는 이전 언어 그대로라 키가 보이지 않는다.
   * 더 늦게 부른 전환이 있으면 이 전환은 버린다. 바꾼 언어(버리면 undefined)를 돌려준다.
   * 못 읽으면 거부한다. 지금 언어 문구가 있으면 그 언어 그대로 둔다(설정·메뉴·화면 언어가 어긋나지 않게).
   * 그릴 문구가 하나도 없을 때만(처음 띄울 때) 기본 언어(ko)를 읽어 실패 안내라도 그 언어로 보이게 한다.
   */
  async function changeLocale(locale: Locale): Promise<Locale | undefined> {
    const request = ++latest;
    try { await loadMessages(locale); }
    catch (error) {
      if (locale !== 'ko' && !loaded.has(getLocale())) {
        await loadMessages('ko').then(() => { if (request === latest) setLocale('ko'); }, () => undefined);
      }
      throw error;
    }
    if (request !== latest) return undefined;
    setLocale(locale);
    return locale;
  }

  return { loadMessages, changeLocale, messagesLoaded: (locale: Locale) => loaded.has(locale), loadedLocales: (): Locale[] => [...loaded] };
}

export const { loadMessages, changeLocale, messagesLoaded, loadedLocales } = createMessageLoader(LOADERS);
