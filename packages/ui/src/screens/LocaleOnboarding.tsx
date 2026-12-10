import { useState } from 'react';
import type { Gender, Locale } from '@opencharacter/core/studio';
import { GENDERS, SELECTABLE_LOCALES, useI18n } from '../i18n/index.ts';
import { changeLocale } from '../i18n/load.ts';
import { Button } from '../parts/Button.tsx';
import { BrandMark } from '../parts/BrandMark.tsx';

interface Props {
  save(locale: Locale, gender: Gender): Promise<void>;
}

export function LocaleOnboarding({ save }: Props) {
  const { t } = useI18n();
  const [language, chooseLanguage] = useState<Locale>();
  const [gender, chooseGender] = useState<Gender>();
  const [step, setStep] = useState<'language' | 'gender'>('language');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const first = step === 'language';

  async function finish(choice: Gender) {
    if (!language || saving) return;
    setSaving(true);
    setError(false);
    try { await save(language, choice); }
    catch { setSaving(false); setError(true); }
  }

  function item(id: Locale | Gender, checked: boolean, choose: () => void) {
    return <label key={id} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-md border px-4 py-3 text-sm font-medium focus-within:outline-2 focus-within:outline-accent ${checked ? 'border-primary bg-surface-2' : 'border-line bg-surface hover:bg-surface-2'}`}>
      <input type="radio" name={step} value={id} checked={checked} onChange={choose} className="size-4 accent-accent" />
      {t('onboarding.' + id)}
    </label>;
  }

  return <main className="flex min-h-full flex-col bg-bg text-text">
    <header className="border-b border-line px-6 py-5"><BrandMark size="md" /></header>
    <div className="mx-auto my-auto w-full max-w-md px-6 py-10">
      <div aria-hidden="true" className="mb-7 flex gap-1.5">
        <span className="h-1 w-9 rounded-sm bg-accent"/><span className={`h-1 w-9 rounded-sm ${first ? 'bg-line' : 'bg-accent'}`}/>
      </div>
      <h1 id="locale-title" className="text-3xl font-bold tracking-tight">{t(first ? 'onboarding.chooseLanguage' : 'onboarding.chooseGender')}</h1>
      <p className="mt-2 text-sm leading-relaxed text-text-2">{t(first ? 'onboarding.languageHint' : 'onboarding.genderHint')}</p>
      <fieldset key={step} aria-labelledby="locale-title" disabled={saving} className="mt-7 grid gap-2">
        {first ? SELECTABLE_LOCALES.map(id => item(id, language === id, () => { chooseLanguage(id); changeLocale(id).catch(() => undefined); }))
          : GENDERS.map(id => item(id, gender === id, () => chooseGender(id)))}
      </fieldset>
      {error && <p role="alert" className="mt-3 text-sm text-danger">{t('onboarding.saveError')}</p>}
      <div className="mt-6">
        {first ? <Button full size="lg" variant="primary" disabled={!language} onClick={() => setStep('gender')}>{t('onboarding.next')}</Button>
          : <>
            <Button full size="lg" variant="primary" disabled={saving} onClick={() => void finish(gender ?? 'unspecified')}>{t('onboarding.start')}</Button>
            <div className="mt-3 flex justify-between">
              <Button variant="ghost" disabled={saving} onClick={() => { setStep('language'); setError(false); }}>{t('onboarding.back')}</Button>
              <Button variant="ghost" disabled={saving} onClick={() => void finish('unspecified')}>{t('onboarding.skip')}</Button>
            </div>
          </>}
      </div>
    </div>
  </main>;
}
