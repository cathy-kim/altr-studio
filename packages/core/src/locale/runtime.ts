import { compileMessage, type MessageParams } from './message.ts';
import { LOCALES, type Locale } from './settings.ts';

export type Messages = Readonly<Record<string, string>>;
export type MessageBundle = Readonly<Record<Locale, Messages>>;
export type { MessageParams } from './message.ts';

const catalogs = new Map<string, Readonly<Partial<Record<Locale, Messages>>>>();
const formats = new Map<string, ReturnType<typeof compileMessage>>();
const listeners = new Set<() => void>();
let current: Locale = 'ko';

export function assertMessageKeys(area: string, bundle: MessageBundle): void {
  const keys = new Set(LOCALES.flatMap(locale => Object.keys(bundle[locale] ?? {})));
  for (const locale of LOCALES) {
    const messages = bundle[locale];
    for (const key of keys) {
      if (!messages || !Object.hasOwn(messages, key)) throw new Error(`Missing message: ${locale}:${area}.${key}`);
    }
  }
}

export function registerMessages(area: string, bundle: MessageBundle): void {
  if (!area || area.includes('.') || catalogs.has(area)) throw new Error(`Invalid or duplicate message namespace: ${area}`);
  assertMessageKeys(area, bundle);
  catalogs.set(area, bundle);
}

/**
 * 한 언어의 여러 영역 문구를 더한다. 렌더러가 현재 언어 묶음만 동적으로 불러올 때 쓴다(packages/ui/src/i18n/load.ts).
 * 다섯 언어 키 일치는 묶음을 만드는 쪽 테스트가 확인한다. 같은 언어·영역을 두 번 더하거나 registerMessages 영역과 겹치면 하나도 더하지 않고 예외를 낸다.
 */
export function addLocaleMessages(locale: Locale, areas: Readonly<Record<string, Messages>>): void {
  for (const area of Object.keys(areas)) {
    if (!area || area.includes('.') || catalogs.get(area)?.[locale]) throw new Error(`Invalid or duplicate message namespace: ${locale}:${area}`);
  }
  for (const [area, messages] of Object.entries(areas)) catalogs.set(area, { ...catalogs.get(area), [locale]: messages });
}

export const getLocale = (): Locale => current;

export function setLocale(locale: Locale): void {
  if (locale === current) return;
  current = locale;
  for (const notify of listeners) notify();
}

export function subscribeLocale(notify: () => void): () => void {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}

export function t(key: string, params: MessageParams = {}, locale: Locale = current): string {
  const cacheKey = locale + ':' + key;
  let format = formats.get(cacheKey);
  if (!format) {
    const dot = key.indexOf('.');
    if (dot < 1) throw new Error(`Unknown message: ${cacheKey}`);
    const messages = catalogs.get(key.slice(0, dot))?.[locale];
    const id = key.slice(dot + 1);
    if (!messages || !Object.hasOwn(messages, id)) throw new Error(`Unknown message: ${cacheKey}`);
    format = compileMessage(messages[id]!);
    formats.set(cacheKey, format);
  }
  return format(params, locale);
}

export function formatDate(value: Date | number, options?: Intl.DateTimeFormatOptions, locale = current): string {
  return new Intl.DateTimeFormat(locale, options).format(value);
}

export function formatNumber(value: number, options?: Intl.NumberFormatOptions, locale = current): string {
  return new Intl.NumberFormat(locale, options).format(value);
}

export function formatRelativeTime(value: number, unit: Intl.RelativeTimeFormatUnit, options?: Intl.RelativeTimeFormatOptions, locale = current): string {
  return new Intl.RelativeTimeFormat(locale, options).format(value, unit);
}
