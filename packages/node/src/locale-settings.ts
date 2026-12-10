import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { DEFAULT_MARKET, isGender, isLocale, isMarketlessLocale, type LocaleSettingsApi, type LocaleState } from '@opencharacter/core/studio';
import { createRefreshLock } from './file-lock.ts';

type Settings = Record<string, unknown>;

export class InvalidSettingsFileError extends Error {
  readonly path: string;

  constructor(path: string) {
    super(nodeMessages('invalidSettingsJson'));
    this.path = resolve(path);
  }
}

async function readFileSettings(path: string): Promise<Settings | undefined> {
  try {
    const value: unknown = JSON.parse(await readFile(path, 'utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new InvalidSettingsFileError(path);
    return Object.fromEntries(Object.entries(value));
  } catch (error) {
    if (error instanceof SyntaxError) throw new InvalidSettingsFileError(path);
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

async function changeSettings(path: string, change: (previous?: Settings) => Promise<Settings>): Promise<Settings> {
  return createRefreshLock(dirname(path)).withLock('settings', async () => {
    const previous = await readFileSettings(path);
    const next = await change(previous);
    if (previous === next) return next;
    const temp = path + '.' + randomUUID();
    try {
      await writeFile(temp, JSON.stringify(next, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
      await rename(temp, path);
    } finally {
      await rm(temp, { force: true });
    }
    return next;
  });
}

export function updateSettingsFile(path: string, fields: Settings): Promise<Settings> {
  return changeSettings(path, async previous => ({ ...previous, ...fields }));
}

function state(settings: Settings): LocaleState {
  const locale = isLocale(settings.locale) ? settings.locale : 'ko';
  const market = isLocale(settings.locale) ? settings.market : undefined;
  return {
    locale, market: market === 'US' || market === 'JP' || market === 'KR' ? market : DEFAULT_MARKET[locale],
    gender: isGender(settings.gender) ? settings.gender : 'unspecified',
    needsOnboarding: settings.localeOnboardingPending === true,
  };
}

export async function readSavedLocale(home: string) {
  return state(await readFileSettings(join(home, 'settings.json')) ?? {}).locale;
}

/** Read a single turn's preferences without initializing an isolated preview's settings file. */
export async function readPromptPreferences(settingsPath: string) {
  const { locale, gender } = state(await readFileSettings(settingsPath) ?? {});
  return { locale, gender };
}

/** Read before creating the desktop engine, which creates db.sqlite even on a new installation. */
export function localeSettings(home: string): LocaleSettingsApi {
  const path = join(home, 'settings.json');
  return {
    async read() {
      const saved = await readFileSettings(path);
      if (saved) return state(saved);
      const settings = await changeSettings(path, async previous => {
        if (previous) return previous;
        const legacy = await Promise.all(['db.sqlite', 'auth.json', 'auth.enc'].map(async name => {
          try { return (await stat(join(home, name))).isFile(); }
          catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false; throw error; }
        }));
        return { locale: 'ko', market: 'KR', ...(!legacy.includes(true) && { localeOnboardingPending: true }) };
      });
      return state(settings);
    },
    async save(locale, gender = 'unspecified') {
      if (!isLocale(locale) || !isGender(gender)) throw new TypeError(nodeMessages('invalidLocalePreferences'));
      const next = await changeSettings(path, async previous => {
        const current = state(previous ?? {});
        // 중국어처럼 자기 시장이 없는 언어로 바꿀 때는 이미 쓰던 시장을 그대로 둔다(첫 선택만 기본 시장).
        // 바꾸면 서버가 24시간 동안 시장을 다시 못 바꾸게 잠가 원래 서재의 팩이 막힌다.
        const keep = current.locale === locale || (previous !== undefined && previous.localeOnboardingPending !== true && isMarketlessLocale(locale));
        const market = keep ? current.market : DEFAULT_MARKET[locale];
        const updated: Settings = { ...previous, locale, market, gender };
        delete updated.localeOnboardingPending;
        return updated;
      });
      return state(next);
    },
  };
}
