import { useI18n, t } from '../../i18n/index.ts';
import type { FirstUseChoice, FirstUseRequest } from '@opencharacter/core/studio';
import { useEffect, useState } from 'react';
import { useStudio } from '../../studio-context.ts';
import { costText, errorText, permissionText, pluginPriceText, formatMoney } from '../../labels.ts';
import { MARKET_CURRENCY } from '../../i18n/index.ts';
import { Button } from '../../parts/Button.tsx';
import { Sheet } from '../../parts/Sheet.tsx';

/** 플러그인을 처음 쓸 때 묻는 동의 창. 앱이 켜질 때부터 떠 있어 첫 묶음에 두고, 데스크톱 플러그인 화면(DeskPlugins)은 따로 나눈다. */
export function FirstUseConsent() {
  useI18n();
  const { pluginApi, market = 'KR' } = useStudio();
  const management = pluginApi?.management;
  const [request, setRequest] = useState<FirstUseRequest | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!management) return;
    let active = true, generation = 0;
    const load = () => {
      const seq = ++generation;
      void management.pendingConsent().then(value => { if (active && seq === generation) { setRequest(value); setError(''); } })
        .catch((e: unknown) => { if (active) setError(errorText(e)); });
    };
    const off = management.onConsent?.(load);
    load();
    return () => { active = false; off?.(); };
  }, [management]);
  if (!request || !management) return null;
  const { capKrw, capCredits, operation, billing } = request.run;
  const oldCreditCap = capCredits === undefined && (operation || (!billing && request.granted.cost === 'credit'));
  const cap = oldCreditCap ? { krw: 0, credits: capKrw } : { krw: capKrw, credits: capCredits };
  const answer = (choice: FirstUseChoice) => {
    void management.answerConsent(request.id, choice).then(() => setRequest(null)).catch((e: unknown) => setError(errorText(e)));
  };
  return <Sheet open dimBackground placement="center" title={t('plugins-market.firstUseOfThisPlugin')} onClose={() => answer('deny')}>
    <h3 className="mb-3 font-semibold">{request.pluginId} · v{request.version}</h3>
    {request.installation && <p className="mb-4 text-sm">{t('plugins-market.source')}{{ bundled: t('plugins-market.builtIn'), market: t('plugins-market.marketplace'), file: t('plugins-market.importedDirectly') }[request.installation.source]}
      {t('plugins-market.creator')}{request.installation.author}
      {request.installation.paid ? t('plugins-market.purchasePrice') + formatMoney(request.installation.paid.amount, request.installation.paid.currency) + t('plugins-market.oneTimePurchase') : request.installation.paidKrw !== undefined ? t('plugins-market.purchasePrice') + formatMoney(request.installation.paidKrw) + t('plugins-market.oneTimePurchase') :
        (request.installation.price.mode === 'once' ? t('plugins-market.listPrice') : t('plugins-market.purchasePrice')) + pluginPriceText(request.installation.price, MARKET_CURRENCY[market])}</p>}
    <ul className="grid gap-2 text-sm">{permissionText(request.granted).map(text => <li key={text}>{text}</li>)}</ul>
    <section aria-label={t('plugins-market.thisRun')} className="mt-4 rounded-md bg-surface-2 p-3 text-sm">
      <h4 className="font-semibold">{t('plugins-market.thisRun')}</h4><p>{t('plugins-market.model', { model: request.run.model })}</p>
      {request.run.operation && <p>{t('plugins-market.task')}{{music:t('plugins-market.generateMusic'),tts:t('plugins-market.synthesizeSpeech'),sfx:t('plugins-market.generateSoundEffects')}[request.run.operation]}</p>}
      <p>{t('plugins-market.quantity', { quantity: request.run.quantity })}</p><p>{t('plugins-market.opencharacterSpendingLimit', { value: costText(cap) })}</p>
      {request.run.billing === 'personal-api' && <p>{t('plugins-market.yourProviderBillsPersonalApiKeyChargesSeparately')}</p>}
      {request.run.billing === 'subscription' && <p>{t('plugins-market.usesYourSubscription')}</p>}
    </section>
    <p className="my-4 text-sm text-text-2">{t('plugins-market.theHelperOnThisDeviceManagesTokensAnd')}</p>
    {error && <p role="alert">{error}</p>}
    <div className="flex flex-wrap justify-end gap-2"><Button onClick={() => answer('deny')}>{t('plugins-market.deny')}</Button>
      <Button onClick={() => answer('once')}>{t('plugins-market.allowOnce')}</Button><Button variant="primary" onClick={() => answer('always')}>{t('plugins-market.alwaysAllow')}</Button></div>
  </Sheet>;
}
