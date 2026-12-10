import { app, dialog } from 'electron';
import { InvalidSettingsFileError } from '@opencharacter/node/studio';
import { localeFromLanguageTag, registerMessages, setLocale, t, type LocaleSettingsApi, type LocaleState } from '@opencharacter/core/locale';
import ko from './messages/startup.ko.ts';
import en from './messages/startup.en.ts';
import ja from './messages/startup.ja.ts';
import zhCN from './messages/startup.zh-CN.ts';
import zhTW from './messages/startup.zh-TW.ts';

registerMessages('desktopStartup', { ko, en, ja, 'zh-CN': zhCN, 'zh-TW': zhTW });

export async function initializeLocale(preferences: LocaleSettingsApi): Promise<LocaleState | false> {
  for (;;) {
    try {
      const state = await preferences.read();
      setLocale(state.locale);
      return state;
    } catch (error) {
      const locale = localeFromLanguageTag(app.getLocale()) ?? 'en';
      const result = await dialog.showMessageBox({
        type: 'error', title: 'ALTR Studio',
        message: t('desktopStartup.loadError', {}, locale),
        detail: error instanceof InvalidSettingsFileError
          ? t('desktopStartup.recovery', { path: error.path }, locale)
          : undefined,
        buttons: [t('desktopStartup.retry', {}, locale), t('desktopStartup.quit', {}, locale)],
        defaultId: 0, cancelId: 1,
      });
      if (result.response !== 0) return false;
    }
  }
}
