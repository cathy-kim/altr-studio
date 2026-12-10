import { useI18n, t } from '../../i18n/index.ts';
import '../../i18n/messages/everyLocale.ts';
import type { Listing, ServiceConnectorStatus } from '@opencharacter/core/studio';
import { useCallback, useContext, useEffect, useState } from 'react';
import { StudioFrame } from './studio/section/studio-route.ts';

import { useStudio, usePluginApi } from '../../studio-context.ts';
import { COST_LABELS, errorText, PLUGIN_KIND_LABELS, pluginPriceText, TRUST_LABELS } from '../../labels.ts';
import { Button } from '../../parts/Button.tsx';
import { Chip } from '../../parts/Chip.tsx';
import { ConnectorSection } from './Connectors.tsx';
import { useStudioNavigate } from './studio/section/studio-route.ts';

const categories = [
  ['plugins-market.all'], ['plugins-market.builtInPlugins'], ['everyLocale.pluginCategory.writingAndEditing', 'humanize', 'first-scene', 'character-sheet'], ['everyLocale.pluginCategory.worldbuilding', 'worldbuilder'],
  ['everyLocale.pluginCategory.imagesAndCovers', 'scene-image', 'cover'], ['everyLocale.pluginCategory.musicAndVoice', 'bgm', 'voice'], ['everyLocale.pluginCategory.translation', 'translate'], ['everyLocale.pluginCategory.review', 'review'], ['plugins-market.creatorWorks'],
] as const;

export function Market() {
  const inStudio = useContext(StudioFrame);
  const go = useStudioNavigate();
  const { locale } = useI18n();
  const api = usePluginApi();
  const { store } = useStudio();
  const [listings, setListings] = useState<Listing[] | null>(null);
  const [notice, setNotice] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('plugins-market.all');
  const [price, setPrice] = useState('');
  const [deviceOnly, setDeviceOnly] = useState(false);
  const [sort, setSort] = useState('popular');
  const connections = api.connections;
  const [connectors, setConnectors] = useState<ServiceConnectorStatus[]>([]);
  const loadConnectors = useCallback(async () => { setConnectors(connections ? await connections.connectors().catch(() => []) : []); }, [connections]);
  useEffect(() => { void loadConnectors(); }, [loadConnectors]);
  const onlyConnectors = category === 'plugins-market.connectors';

  useEffect(() => {
    let live = true;
    setNotice('');
    setListings(null);
    void api.market().then(next => { if (live) setListings(next); })
      .catch((error: unknown) => {
        if (live) setNotice(errorText(error));
      });
    return () => { live = false; };
  }, [api, attempt]);

  const ids: readonly string[] = categories.find(([label]) => label === category)?.slice(1) ?? [];
  const needle = query.trim().toLocaleLowerCase();
  const shown = listings?.filter(item => {
    if (price && item.price.mode !== price) return false;
    if (deviceOnly && (!item.runsOn?.includes('desktop') || item.badges.includes('placeholder'))) return false;
    if (category === 'plugins-market.builtInPlugins' && item.trust !== 'builtin') return false;
    if (category === 'plugins-market.creatorWorks' && item.trust === 'builtin') return false;
    if (ids.length && !(item.trust === 'builtin' && ids.includes(item.pluginId)) && !item.badges.includes(t(category)) && !item.badges.includes(t(category, {}, 'ko'))) return false;
    return [item.command, item.title, item.description, item.author.name, ...item.badges, ...(item.tags ?? [])].join(' ').toLocaleLowerCase().includes(needle);
  }) ?? [];
  if (onlyConnectors) shown.length = 0;
  if (sort === 'name') shown.sort((a, b) => a.title.localeCompare(b.title, locale));
  if (sort === 'popular') shown.sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
  return <div className="w-full px-4 py-5 md:px-6">
    <header className="flex flex-wrap items-center gap-3">
      <h1 className="mr-auto text-2xl font-semibold">{inStudio ? t('plugins-studio.v5SkillsMarket') : t('plugins-market.pluginMarketplace')}</h1>
      <input aria-label={t('plugins-market.searchPlugins')} type="search" placeholder={t('plugins-market.searchByCommandOrTask')} value={query}
        onChange={e => setQuery(e.target.value)} className="h-9 min-w-0 rounded-md border border-line bg-surface px-3 text-sm"/>
      <select aria-label={t('plugins-market.sort')} title={t('plugins-market.popularityCountsAccountsThatInstalledThePluginOffline')} value={sort} onChange={e => setSort(e.target.value)} className="h-9 rounded-md bg-surface px-2 text-sm">
        <option value="popular">{t('plugins-market.popularByInstalls')}</option><option value="catalog">{t('plugins-market.defaultOrder')}</option><option value="name">{t('plugins-market.name')}</option>
      </select>
    </header>
    <div className="my-4 flex flex-wrap items-center gap-2" aria-label={t('plugins-market.marketplaceFilters')}>
      {categories.map(([label]) => <Chip key={label} selected={category === label} onClick={() => setCategory(label)}>
        {t(label)}{label === 'plugins-market.builtInPlugins' && listings && ' ' + listings.filter(p => p.trust === 'builtin').length}
      </Chip>)}
      {connectors.length > 0 && <Chip selected={onlyConnectors} onClick={() => setCategory('plugins-market.connectors')}>{t('plugins-market.connectors')}</Chip>}
      <select aria-label={t('plugins-market.price')} value={price} onChange={e => setPrice(e.target.value)} className="h-7 rounded-md border border-line px-2 text-xs">
        <option value="">{t('plugins-market.allPrices')}</option><option value="free">{t('plugins-market.free')}</option><option value="once">{t('plugins-market.oneTimePurchaseAuthorSalesSummary')}</option><option value="credit">{t('plugins-market.credits')}</option>
      </select>
      <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={deviceOnly} onChange={e => setDeviceOnly(e.target.checked)}/>{t('plugins-market.worksOnThisDevice')}</label>
    </div>
    {notice ? <div role="alert" className="flex items-center gap-2">{notice}<Button onClick={() => setAttempt(n => n + 1)}>{t('plugins-market.retry')}</Button></div>
      : !listings && !onlyConnectors ? <p role="status">{t('plugins-market.loadingPlugins')}</p> : null}
    {connections && connectors.length > 0 && (onlyConnectors || category === 'plugins-market.all') &&
      <ConnectorSection connections={connections} rows={connectors} onChange={loadConnectors}/>}
    <ul aria-label={t('plugins-market.marketplacePlugins')} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {shown.map(item => <li key={item.pluginId} className="relative flex min-w-0 flex-col gap-1.5 rounded-lg bg-surface p-3 hover:bg-surface-2 focus-within:outline-2 focus-within:outline-accent">
        <div className="flex items-start justify-between gap-1">
          <h2 id={'listing-' + item.pluginId} aria-label={item.title} title={item.title} className="min-w-0 break-words text-sm font-bold">{item.command || item.title}</h2>
          <span className="shrink-0 text-xs font-semibold">{TRUST_LABELS[item.trust]} · {pluginPriceText(item.price, item.currency)}</span>
        </div>
        <p className="line-clamp-2 min-h-9 text-xs leading-[18px] text-text-2">{item.description || item.author.name}</p>
        <div className="flex flex-wrap gap-1 text-[11px]"><span className="rounded-sm bg-surface-2 px-1.5 py-0.5">{PLUGIN_KIND_LABELS[item.kind]}</span>
          {item.badges.map(badge => <span key={badge} className="rounded-sm bg-surface-2 px-1.5 py-0.5">{badge === 'placeholder' ? t('plugins-market.comingSoon') : badge}</span>)}
        </div>
        {item.runsOn && <div className="flex flex-wrap gap-1 text-[11px] text-text-2">{(['desktop', 'web', 'mobile'] as const).map((device, i) => {
          const available = !item.badges.includes('placeholder');
          const direct = available && item.runsOn?.includes(device);
          const helper = available && device !== 'desktop' && item.runsOn?.includes('desktop');
          return <span key={device} className={'rounded-sm border border-line px-1 ' + (direct ? 'text-accent-text' : '')}>
            {[t('plugins-market.desktop'), t('plugins-market.web'), t('plugins-market.mobileManage')][i]} {direct ? '✓' : helper ? t('plugins-market.helper') : '—'}</span>;
        })}</div>}
        <div className="mt-auto flex items-center justify-between gap-1 text-[11px]">
          <span className="text-text-2">{item.cost && t('plugins-market.costMarket') + COST_LABELS[item.cost]}</span>
          <button type="button" aria-describedby={'listing-' + item.pluginId} className="text-accent-text after:absolute after:inset-0 focus:outline-none"
            onClick={() => go({ name: 'plugins', view: 'detail', pluginId: item.pluginId })}>{t('plugins-market.viewDetails')}</button>
        </div>
      </li>)}
    </ul>
    {listings && !shown.length && !onlyConnectors && <p role="status" className="my-6 text-sm text-text-2">{listings.length ? t('plugins-market.noPluginsMatchYourSearch') : t('plugins-market.noPluginsListedYet')}</p>}
    <footer className="mt-5 flex flex-wrap items-center gap-2 text-xs text-text-2">
      <p className="w-full">{t('plugins-market.availabilityRunsDirectlyPcHelperRequiredUnavailable')}</p>
      <Button onClick={() => go({ name: 'plugins', view: 'author' })}>{t('plugins-market.listACreatorWork')}</Button>
      <Button onClick={() => go({ name: 'plugins', view: 'manage' })}>{t('plugins-market.manageInstalledPlugins')}</Button>
      <Button onClick={() => go({ name: 'plugins', view: 'add' })}>{t('plugins-market.addPlugin')}</Button>
    </footer>
  </div>;
}
