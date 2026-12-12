// 언어·시장 목록의 정본은 팩 포맷(@brnd-corp/altr-pack)이다: 앱 언어와 팩이 받는 언어가 같다.
import { LOCALES, MARKETS, type Locale, type Market } from '@brnd-corp/altr-pack/languages';
export { LOCALES, MARKETS, type Locale, type Market };
export const SELECTABLE_LOCALES = LOCALES;
export const GENDERS = ['male', 'female', 'unspecified'] as const;
export type Gender = typeof GENDERS[number];
export const DEFAULT_MARKET = { ko: 'KR', en: 'US', ja: 'JP', 'zh-CN': 'US', 'zh-TW': 'US' } as const;
export function isMarket(value: unknown): value is Market {
  return MARKETS.some(market => market === value);
}
export const MARKET_LANGUAGE = { KR: 'ko', US: 'en', JP: 'ja' } as const satisfies Record<Market, Locale>;
/** 자기 시장이 없는 언어. 앱 언어를 이 언어로 바꿔도 가격 기준 지역(시장)은 그대로다. */
export const MARKETLESS_LOCALES = ['zh-TW', 'zh-CN'] as const satisfies readonly Locale[];
export function isMarketlessLocale(value: unknown): boolean {
  return MARKETLESS_LOCALES.some(locale => locale === value);
}
/**
 * 서재·상점에 보일 팩 언어. 팩은 앱 언어와 같이 움직인다:
 * 한국어·영어·일본어 앱은 그 시장 언어 팩만, 중국어 앱은 그 중국어 팩만 본다(시장과 상관없이).
 * locale 을 모르면(서버) 시장 언어와 중국어 팩을 모두 내주고, 화면 쪽이 앱 언어로 거른다.
 */
export function shelfLanguages(market: Market, locale?: Locale): readonly Locale[] {
  if (locale === undefined) return [MARKET_LANGUAGE[market], ...MARKETLESS_LOCALES];
  return isMarketlessLocale(locale) ? [locale] : [MARKET_LANGUAGE[market]];
}

export function isLocale(value: unknown): value is Locale {
  return LOCALES.some(locale => locale === value);
}

export function localeFromLanguageTag(tag: string | undefined | null): Locale | undefined {
  if (!tag) return undefined;
  let parsed: Intl.Locale;
  try { parsed = new Intl.Locale(tag.replaceAll('_', '-')); }
  catch { return undefined; }
  const language = parsed.language;
  if (language !== 'zh') return isLocale(language) ? language : undefined;
  if (parsed.script === 'Hant') return 'zh-TW';
  if (parsed.script === 'Hans') return 'zh-CN';
  if (parsed.script) return undefined;
  if (parsed.baseName === 'zh') return 'zh-CN';
  if (parsed.region === 'TW' || parsed.region === 'HK' || parsed.region === 'MO') return 'zh-TW';
  if (parsed.region === 'CN' || parsed.region === 'SG') return 'zh-CN';
  return undefined;
}

export function isGender(value: unknown): value is Gender {
  return GENDERS.some(gender => gender === value);
}

export interface LocaleSettings {
  locale: Locale;
  gender: Gender;
  market: Market;
}

export type PromptPreferences = Partial<Pick<LocaleSettings, 'locale' | 'gender'>>;

export interface LocaleState extends LocaleSettings {
  needsOnboarding: boolean;
}

export interface LocaleSettingsApi {
  read(): Promise<LocaleState>;
  save(locale: Locale, gender?: Gender): Promise<LocaleState>;
}
