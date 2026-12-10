import { useI18n, t } from '../../i18n/index.ts';
import { MarkdownText } from '../../parts/MarkdownText.tsx';
import type { PluginApi } from '@opencharacter/core/studio';
import { useEffect, useMemo, useState } from 'react';
import { useStudio, usePluginApi } from '../../studio-context.ts';
import { pluginsRoute } from '../../studio-store.ts';
import { COST_LABELS, errorText, permissionText, PLUGIN_KIND_LABELS, pluginPriceText, TRUST_LABELS } from '../../labels.ts';
import { Button } from '../../parts/Button.tsx';
import { WorkReview } from '../../parts/WorkReview.tsx';
import { Chip } from '../../parts/Chip.tsx';
import { useProductSlots } from '../../product-slots.tsx';
import { ConsentSheet } from './ConsentSheet.tsx';
import { useStudioNavigate } from './studio/section/studio-route.ts';

export interface PluginDetailProps {
  pluginId: string;
}

export function PluginDetail({ pluginId }: PluginDetailProps) {
  const go = useStudioNavigate();
  const api = usePluginApi();
  const { locale } = useI18n();
  const source = useMemo(() => ({ market: pluginId }), [pluginId]);
  const { store } = useStudio();
  const [detail, setDetail] = useState<Awaited<ReturnType<PluginApi['detail']>> | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  // 유료 플러그인 구매는 본 앱 몫이다. 결제 조각이 없으면 고르기 단추를 두지 않는다(무료 플러그인만 설치).
  const Checkout = useProductSlots().billing?.Checkout;
  const [attempt, setAttempt] = useState(0);
  const [writing, setWriting] = useState(false);
  const [rating, setRating] = useState(5);
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    setDetail(null);
    setNotice(null);
    void api.detail(pluginId).then((next) => {
      if (live) setDetail(next);
    }).catch((error: unknown) => {
      if (live) setNotice(errorText(error));
    });
    return () => { live = false; };
  }, [api, pluginId, locale, attempt]);

  if (detail === null) {
    return <div className="px-4 py-6"><p role={notice ? 'alert' : 'status'}>{notice ?? t('plugins-market.loadingPlugins')}</p>
      {notice && <Button onClick={() => setAttempt(n => n + 1)}>{t('plugins-market.retry')}</Button>}</div>;
  }
  const { linkAccount } = detail;

  return (
    <div className="w-full px-4 py-6 md:px-6">
      <Button variant="ghost" onClick={() => go({ name: 'plugins', view: 'market' })}>{t('plugins-market.marketplacePluginDetail')}</Button>
      <div className="mt-4 grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_minmax(260px,35%)]">
        <section className="grid gap-4">
          <header><p className="text-sm text-text-2">{detail.command}</p>
          <h1 className="mt-1 text-2xl font-semibold text-text">{detail.title}</h1>
          <p className="mt-1 text-sm text-text-2">{t('plugins-market.byV', { name: detail.author.name, version: detail.version, value: TRUST_LABELS[detail.trust] })}</p></header>
          <div className="flex flex-wrap gap-2"><Chip>{PLUGIN_KIND_LABELS[detail.kind]}</Chip>
            {detail.command && <Chip>{t('plugins-market.studioCommand', { command: detail.command })}</Chip>}</div>
          {detail.description && <MarkdownText className="text-sm" text={detail.description}/>}
          {detail.tags?.length ? <p className="text-xs text-text-2">{detail.tags.join(' · ')}</p> : null}
          {(detail.listing?.cover || detail.listing?.previews?.length) ? <div className="flex flex-wrap gap-2">
            {detail.listing.cover && <img src={detail.listing.cover} alt={t('plugins-market.workCover')} className="max-h-40 rounded-md object-contain" />}
            {detail.listing.previews?.map((src, i) => <img key={i} src={src} alt={t('plugins-market.workPreview') + (i + 1)} className="max-h-40 rounded-md object-contain" />)}
          </div> : null}
          <section className="grid gap-2">
            <h2 className="font-semibold">{t('plugins-market.beforeAndAfter')}</h2>
            {detail.demo ? <dl className="grid gap-2 text-sm sm:grid-cols-2">
              {([[t('plugins-market.before'), detail.demo.before], [t('plugins-market.after'), detail.demo.after]] as const).map(([label, value]) =>
                <div key={label} className="rounded-md border border-line bg-surface p-3"><dt className="mb-1 font-semibold">{label}</dt><dd>{value}</dd></div>)}
            </dl> : <p className="text-sm text-text-2">{t('plugins-market.noDemoAvailable')}</p>}
          </section>
          <section><h2 className="font-semibold">{t('plugins-market.changelog')}</h2>
            <ul className="mt-2 grid gap-1 text-sm text-text-2">{(detail.history ?? [{ version: detail.version }]).map(v =>
              <li key={v.version}>v{v.version}{v.note && ' · ' + v.note}</li>)}</ul>
          </section>
          <section className="grid gap-2 border-t border-line pt-3">
            {linkAccount && api.linkInstall && <div className="grid gap-2">
              <p className="text-sm text-text-2">{t('plugins-market.linkThisInstallationToAccountMarketplace', { id: linkAccount.id, value: linkAccount.key.slice(-8) })}</p>
              <Button disabled={saving} onClick={async () => {
                setSaving(true);
                try { await api.linkInstall!(pluginId, linkAccount.key); setAttempt(n => n + 1); }
                catch (error) { setNotice(errorText(error)); } finally { setSaving(false); }
              }}>{t('plugins-market.linkExistingInstallationToCurrentMarketplaceAccount')}</Button>
            </div>}
            <div className="flex items-center gap-2"><h2 className="mr-auto font-semibold">{t('plugins-market.reviews')}</h2>
              {api.review && <Button variant="ghost" onClick={() => setWriting(v => !v)}>{t('plugins-market.writeAReview')}</Button>}</div>
            {detail.reviews?.length ? detail.reviews.map(r => <blockquote key={r.author} className="text-sm">
              ★ {r.rating} · {r.body} <cite className="text-text-2">{r.author}</cite></blockquote>) :
              <p className="text-sm text-text-2">{t('plugins-market.noReviewsYet')}</p>}
            {writing && <form className="grid gap-2" onSubmit={async event => {
              event.preventDefault(); if (!api.review || saving || !body.trim()) return;
              setSaving(true);
              try { await api.review(pluginId, rating, body.trim()); setAttempt(n => n + 1); setWriting(false); setBody(''); }
              catch (error) { setNotice(errorText(error)); } finally { setSaving(false); }
            }}>
              <label>{t('plugins-market.stars')}<select value={rating} onChange={e => setRating(Number(e.target.value))}>{[5,4,3,2,1].map(n => <option key={n}>{n}</option>)}</select></label>
              <textarea aria-label={t('plugins-market.reviewText')} value={body} maxLength={500} onChange={e => setBody(e.target.value)} className="rounded-md border border-line bg-bg p-2"/>
              <Button type="submit" disabled={saving || !body.trim()}>{t('plugins-market.saveReview')}</Button>
            </form>}
          </section>
          <dl className="grid gap-2 border-t border-line pt-4 text-sm">
            <div><dt className="font-semibold">{t('plugins-market.license')}</dt><dd>{detail.license}</dd></div>
            {detail.runsOn && <div><dt className="font-semibold">{t('plugins-market.runLocation')}</dt><dd>{detail.runsOn.map(device =>
              ({ desktop: t('plugins-market.desktop'), web: t('plugins-market.web'), mobile: t('plugins-market.mobileManage') })[device]).join(' · ')}</dd></div>}
          </dl>
          {api.reviewWork && detail.trust === 'verified' && <WorkReview productId={detail.pluginId} save={api.reviewWork} />}
        </section>
        <section className="grid gap-5 rounded-lg border border-line bg-surface p-4">
        <div>
          <h2 className="text-sm font-semibold text-text">{t('plugins-market.price')}</h2>
          <p className="mt-1 text-lg font-semibold text-text">{pluginPriceText(detail.price, detail.currency)}</p>
          <p className="mt-1 text-sm text-text-2">{t('plugins-market.runCost', { value: COST_LABELS[detail.permissions.cost] })}</p>
        </div>
        {detail.price.mode === 'once' && Checkout && <Button variant="primary" onClick={() => setCheckoutOpen(true)}>{t('plugins-market.chooseAccessOption')}</Button>}
        <Button className={detail.price.mode === 'once' ? '' : 'font-bold'} variant={detail.price.mode === 'once' ? 'secondary' : 'accent'} onClick={() => setConsentOpen(true)}>{t('plugins-market.install')}</Button>
        <div>
          <h2 className="text-sm font-semibold text-text">{t('plugins-market.requestedPermissions')}</h2>
          <ul className="mt-2 grid gap-1 text-sm text-text-2">
            {permissionText(detail.permissions).map((permission) => <li key={permission}>{permission}</li>)}
          </ul>
        </div>
        </section>
      </div>
      {checkoutOpen && Checkout && <Checkout listing={detail} onClose={() => setCheckoutOpen(false)} refresh={async () => setDetail(await api.detail(pluginId))}/>}
      {notice !== null ? <p role="alert" className="mt-3 text-sm text-text-2">{notice}</p> : null}
      {consentOpen && <ConsentSheet
        source={source}
        onClose={() => setConsentOpen(false)}
        onInstalled={() => {
          setConsentOpen(false);
          // Studio 만들기 전 확인에서 왔으면 설치 뒤 그 화면으로 돌아가 쓰던 문장을 이어 쓴다.
          const returnTo = pluginsRoute(store.getState().route)?.returnTo;
          go(returnTo ?? { name: 'plugins', view: 'manage' });
        }}
      />}
    </div>
  );
}
