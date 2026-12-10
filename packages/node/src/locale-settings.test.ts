import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { InvalidSettingsFileError, localeSettings, readPromptPreferences, readSavedLocale, updateSettingsFile } from './locale-settings.ts';

const setup = () => mkdtemp(join(tmpdir(), 'oc-locale-'));
test.each(['zh-CN', 'zh-TW'] as const)('%s persists and defaults to US while preserving unrelated settings', async locale => {
  const home = await setup();
  const path = join(home, 'settings.json');
  await writeFile(path, JSON.stringify({ locale, developerMode: true }));
  expect(await localeSettings(home).read()).toEqual({ locale, market: 'US', gender: 'unspecified', needsOnboarding: false });
  expect(await readSavedLocale(home)).toBe(locale);
  await localeSettings(home).save('en');
  expect((await localeSettings(home).save(locale, 'female')).market).toBe('US');
  expect(await localeSettings(home).read()).toEqual({ locale, market: 'US', gender: 'female', needsOnboarding: false });
  expect(await readPromptPreferences(path)).toEqual({ locale, gender: 'female' });
  expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ locale, market: 'US', gender: 'female', developerMode: true });
  await updateSettingsFile(path, { market: 'JP' });
  expect((await localeSettings(home).save(locale, 'male')).market).toBe('JP');
});
test.each([['ko', 'KR'], ['en', 'US'], ['ja', 'JP']] as const)('legacy %s settings keep their language and default market', async (locale, market) => {
  const home = await setup();
  await writeFile(join(home, 'settings.json'), JSON.stringify({ locale }));
  expect(await localeSettings(home).read()).toEqual({ locale, market, gender: 'unspecified', needsOnboarding: false });
});
test('a new install stays pending across restarts until an explicit choice', async () => {
  const home = await setup();
  expect(await localeSettings(home).read()).toEqual({ locale: 'ko', market: 'KR', gender: 'unspecified', needsOnboarding: true });
  await writeFile(join(home, 'db.sqlite'), '');
  expect((await localeSettings(home).read()).needsOnboarding).toBe(true);
  await localeSettings(home).save('ja');
  expect(await localeSettings(home).read()).toEqual({ locale: 'ja', market: 'JP', gender: 'unspecified', needsOnboarding: false });
});
test.each(['db.sqlite', 'auth.json', 'settings.json'])('legacy %s opens directly in Korean', async name => {
  const home = await setup();
  await writeFile(join(home, name), name === 'settings.json' ? '{"market":"US"}' : '{}');
  expect(await localeSettings(home).read()).toEqual({ locale: 'ko', market: 'KR', gender: 'unspecified', needsOnboarding: false });
});
test.each(['zh-CN', 'zh-TW'] as const)('switching to %s keeps the market already in use, so the server does not lock the old shelf', async locale => {
  const home = await setup();
  for (const [from, market] of [['ko', 'KR'], ['ja', 'JP'], ['en', 'US']] as const) {
    await localeSettings(home).save(from);
    expect((await localeSettings(home).save(locale)).market).toBe(market);
    expect((await localeSettings(home).save(from)).market).toBe(market);
  }
});
test.each(['zh-CN', 'zh-TW'] as const)('a first choice of %s still starts in the US market', async locale => {
  const fresh = await setup();
  expect((await localeSettings(fresh).save(locale)).market).toBe('US');
  const onboarding = await setup();
  expect((await localeSettings(onboarding).read()).needsOnboarding).toBe(true);
  expect((await localeSettings(onboarding).save(locale)).market).toBe('US');
});
test('updates merge with concurrent settings and preserve an independent market on gender changes', async () => {
  const home = await setup();
  const path = join(home, 'settings.json');
  await writeFile(path, JSON.stringify({ locale: 'en', market: 'JP', developerMode: true }));
  await Promise.all([localeSettings(home).save('en', 'female'), updateSettingsFile(path, { geminiCli: { enabled: true } })]);
  expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ locale: 'en', gender: 'female', market: 'JP', developerMode: true, geminiCli: { enabled: true } });
  await localeSettings(home).save('ko');
  expect((await localeSettings(home).read()).market).toBe('KR');
  await localeSettings(home).save('en');
  expect((await localeSettings(home).read()).market).toBe('US');
});
test.each(['{', '[]', 'null'])('reports the path and preserves invalid settings (%s)', async contents => {
  const home = await setup();
  const path = join(home, 'settings.json');
  await writeFile(path, contents);
  const preferences = localeSettings(home);
  await expect(preferences.read()).rejects.toBeInstanceOf(InvalidSettingsFileError);
  await expect(preferences.save('en')).rejects.toMatchObject({ path });
  expect(await readFile(path, 'utf8')).toBe(contents);
});
