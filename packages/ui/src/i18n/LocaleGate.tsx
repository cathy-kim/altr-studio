import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Gender, Locale, LocaleSettingsApi, LocaleState } from '@opencharacter/core/studio';
import { useI18n } from './index.ts';
import './messages/everyLocale.ts';
import { changeLocale, loadMessages, messagesLoaded } from './load.ts';
import { Button } from '../parts/Button.tsx';
import { LocaleOnboarding } from '../screens/LocaleOnboarding.tsx';

interface Preferences {
  state: LocaleState;
  save(locale: Locale, gender: Gender): Promise<void>;
}

const PreferencesContext = createContext<Preferences | null>(null);
export const useLocalePreferences = () => useContext(PreferencesContext);

export function LocaleGate({ api, children }: { api: LocaleSettingsApi; children: ReactNode }) {
  const { locale, t } = useI18n();
  const [state, setState] = useState<LocaleState>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);

  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  useEffect(() => {
    let live = true;
    setFailed(false);
    void api.read().then(async next => {
      if (!live) return;
      await changeLocale(next.locale);
      if (live) setState(next);
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [api, attempt]);

  // 저장은 하나씩 차례로 한다. 겹쳐 부르면(언어를 연달아 고름) 마지막에 고른 값이 파일과 화면에 함께 남는다.
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  function save(language: Locale, gender: Gender): Promise<void> {
    const run = saving.current.catch(() => undefined).then(async () => {
      // 문구를 먼저 읽는다. 못 읽으면 저장하지 않아 설정과 화면 언어가 어긋나지 않는다.
      await loadMessages(language);
      const next = await api.save(language, gender);
      await changeLocale(next.locale);
      setState(next);
    });
    saving.current = run;
    return run;
  }
  if (failed) return <main className="p-6"><p role="alert">{t('onboarding.loadError')}</p>
    <Button onClick={() => retry(n => n + 1)}>{t('onboarding.retry')}</Button></main>;
  if (!state) return null;
  if (state.needsOnboarding) return <LocaleOnboarding save={save}/>;
  return <PreferencesContext.Provider value={{ state, save }}>{children}</PreferencesContext.Provider>;
}

/**
 * 현재 언어 문구를 다 읽기 전에는 아무것도 그리지 않는다(키가 그대로 보이지 않게). 처음 한 번만 기다린다:
 * 그 뒤의 언어 전환은 changeLocale 이 문구를 먼저 읽고 바꾸므로 화면을 내리지 않는다.
 * 문구를 못 읽으면(손상된 설치, 오프라인 웹) 늘 등록돼 있는 everyLocale 문구로 안내하고 다시 읽게 한다.
 */
export function MessagesReady({ children }: { children: ReactNode }) {
  const { locale, t } = useI18n();
  const [ready, setReady] = useState(() => messagesLoaded(locale));
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  useEffect(() => {
    if (ready) return undefined;
    let live = true;
    setFailed(false);
    if (messagesLoaded(locale)) setReady(true);
    else void changeLocale(locale).then(() => { if (live) setReady(true); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [locale, ready, attempt]);
  if (failed) return <main className="p-6"><p role="alert">{t('everyLocale.messagesLoadFailed')}</p>
    <Button onClick={() => retry(n => n + 1)}>{t('everyLocale.retry')}</Button></main>;
  return ready ? children : null;
}
