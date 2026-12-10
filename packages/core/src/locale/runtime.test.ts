import { afterEach, expect, test, vi } from 'vitest';
import { compileMessage } from './message.ts';
import { addLocaleMessages, assertMessageKeys, formatDate, formatNumber, formatRelativeTime, getLocale, registerMessages, setLocale, subscribeLocale, t } from './runtime.ts';
import { DEFAULT_MARKET, LOCALES, MARKETS, SELECTABLE_LOCALES } from './settings.ts';

const en = { files: '{name}: {n, plural, =0 {empty} one {# file} other {# files}}' };
const ko = { files: '{name}: 파일 {n}개' };
const ja = { files: '{name}: {n}件のファイル' };
const zhCN = { files: '{name}：{n, plural, other {# 个文件}}' };
const zhTW = { files: '{name}：{n, plural, other {# 個檔案}}' };
const bundle = { en, ko, ja, 'zh-CN': zhCN, 'zh-TW': zhTW };
registerMessages('test', bundle);
afterEach(() => setLocale('ko'));

test('nested plurals scope # to their count, and quoted syntax stays literal', () => {
  const format = compileMessage("{n, plural, offset:1 one {{m, plural, other {# guests}} plus # host} other {'#' ''{name}''}}");
  expect(format({ n: 2, m: 3 }, 'en')).toBe('3 guests plus 1 host');
  expect(format({ n: 4, name: 'Kim' }, 'en')).toBe("# 'Kim'");
  expect(() => compileMessage('{n, plural, one {oops}}')).toThrow(SyntaxError);
  expect(() => format({ n: 'two' }, 'en')).toThrow(TypeError);
});

test('exact plural selectors compare numerical values before category selection', () => {
  const format = compileMessage('{n, plural, =1.0 {exact} =-0.50 {half} one {category} other {other}}');
  expect(format({ n: 1 }, 'en')).toBe('exact');
  expect(format({ n: -0.5 }, 'ja')).toBe('half');
  expect(() => compileMessage('{n, plural, =0.0 {a} =-0 {b} other {c}}')).toThrow(SyntaxError);
});

test('formats ICU plurals and substitutes data without interpreting its contents', () => {
  for (const [n, result] of [[0, 'empty'], [1, '1 file'], [2, '2 files']] as const) {
    expect(t('test.files', { name: '{n}', n }, 'en')).toBe('{n}: ' + result);
  }
  expect(getLocale()).toBe('ko');
  expect(() => t('test.unknown')).toThrow('test.unknown');
});
test('reports missing and extra keys with namespace and language', () => {
  expect(() => assertMessageKeys('test', { ...bundle, ja: {} })).toThrow('ja:test.files');
  expect(() => assertMessageKeys('test', { ...bundle, en: { ...en, typo: '' } })).toThrow('ko:test.typo');
});
test('all five locales are selectable without adding markets', () => {
  expect(LOCALES).toEqual(['ko', 'en', 'ja', 'zh-CN', 'zh-TW']);
  expect(SELECTABLE_LOCALES).toEqual(LOCALES);
  expect(MARKETS).toEqual(['KR', 'US', 'JP']);
  expect(DEFAULT_MARKET['zh-CN']).toBe('US');
  expect(DEFAULT_MARKET['zh-TW']).toBe('US');
});
test.each(LOCALES)('%s bundles reject missing and extra keys at registration', locale => {
  expect(() => registerMessages('missing' + locale, { ...bundle, [locale]: {} })).toThrow(`${locale}:missing${locale}.files`);
  expect(() => registerMessages('extra' + locale, { ...bundle, [locale]: { ...ko, typo: '' } })).toThrow('.typo');
  const incomplete = { ...bundle };
  Reflect.deleteProperty(incomplete, locale);
  expect(() => registerMessages('absent' + locale, incomplete)).toThrow(`${locale}:absent${locale}.files`);
});
test.each(['zh-CN', 'zh-TW'] as const)('%s uses its own messages and plural rules', locale => {
  expect(t('test.files', { name: 'A', n: 1 }, locale)).toBe(locale === 'zh-CN' ? 'A：1 个文件' : 'A：1 個檔案');
  expect(t('test.files', { name: 'A', n: 2 }, locale)).toBe(locale === 'zh-CN' ? 'A：2 个文件' : 'A：2 個檔案');
});
test('locale changes notify subscribers and select Intl formats', () => {
  const listener = vi.fn();
  const off = subscribeLocale(listener);
  setLocale('ja');
  setLocale('ja');
  off();
  expect(t('test.files', { name: 'A', n: 3 })).toBe('A: 3件のファイル');
  expect(formatDate(0, { timeZone: 'UTC' })).toBe('1970/1/1');
  setLocale('en');
  expect(listener).toHaveBeenCalledTimes(1);
  expect(formatRelativeTime(-2, 'day')).toBe('2 days ago');
  expect(formatNumber(1234.5)).toBe('1,234.5');
});
test('언어 하나씩 더한 문구는 그 언어에서만 읽히고, 같은 언어·영역을 다시 더하거나 등록 영역과 겹치면 하나도 더하지 않는다', () => {
  addLocaleMessages('ja', { perLocale: { hello: 'こんにちは' } });
  expect(t('perLocale.hello', {}, 'ja')).toBe('こんにちは');
  expect(() => t('perLocale.hello', {}, 'en')).toThrow('en:perLocale.hello');
  addLocaleMessages('en', { perLocale: { hello: 'Hello' } });
  expect(t('perLocale.hello', {}, 'en')).toBe('Hello');
  expect(() => addLocaleMessages('ko', { perLocaleKo: { hello: '안녕' }, perLocale: { hello: '안녕' }, 'bad.area': {} })).toThrow('ko:bad.area');
  expect(() => t('perLocaleKo.hello', {}, 'ko')).toThrow('ko:perLocaleKo.hello');
  expect(() => addLocaleMessages('ja', { perLocale: { hello: '' } })).toThrow('ja:perLocale');
  expect(() => addLocaleMessages('ko', { test: { files: '' } })).toThrow('ko:test');
  expect(() => registerMessages('perLocale', bundle)).toThrow('perLocale');
});
