import { useI18n, formatMoney, MARKET_CURRENCY, priceFor, t, type Currency } from '../../i18n/index.ts';
import { validationMessage } from '@opencharacter/core/studio';
import type { hasDeclaredFsAccess, scanDanger, packCommand, packMarketLicense, License, Pack, PluginManifest, PluginPrice, WorkExcerpt, Listing, Rating } from '@opencharacter/core/studio';
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { StudioFrame } from './studio/section/studio-route.ts';

import { useStudio, usePluginApi } from '../../studio-context.ts';
import { COST_LABELS, errorText, RATING_LABELS } from '../../labels.ts';
import { Button } from '../../parts/Button.tsx';
import { ManifestEditor, defaultManifest } from './ManifestEditor.tsx';
import { useManifestCheck, type ParseManifest } from './manifest-check.ts';
import { ListingFields, type ListingInfo } from './ListingFields.tsx';
import { useProductSlots } from '../../product-slots.tsx';
import { publishWarnings } from './publish-checks.ts';
import { StudioFold } from './StudioFold.tsx';
import { StudioSelect } from './StudioSelect.tsx';
import { StudioToggle } from './StudioToggle.tsx';
import './author-layout.css';
import './studio-shared.css';
import { useStudioNavigate } from './studio/section/studio-route.ts';

const field = 'h-9 rounded-md border border-line bg-bg px-2 text-text';

/** 올리기 화면이 받는 도구. 유료 판매 계산·정산 부품은 여기 없고 본 앱이 ProductSlots.sale 로 끼운다(공개 Studio 는 무료 올리기만). */
export interface AuthorTools {
  packCommand: typeof packCommand;
  packMarketLicense: typeof packMarketLicense;
  /** 매니페스트 검사. 데스크톱은 메인 프로세스가 검사해 Promise 로 돌려준다(렌더러에 zod 를 묶지 않는다). */
  parseManifest: ParseManifest;
  hasDeclaredFsAccess: typeof hasDeclaredFsAccess;
  scanDanger: typeof scanDanger;
}

function validFee(input: string, scale: number) {
  const n = Number(input);
  return Number.isInteger(n) && n > 0 && Number.isSafeInteger(n * scale);
}

/** 편집 중인 원문을 검사할 값으로. JSON 이 아니면 undefined(검사하지 않는다). */
function draftInput(source:string): unknown {
  try { return {...JSON.parse(source),originConfirmed:true}; }
  catch { return undefined; }
}

/** 원문 글 그대로의 판매 조건. 검사 결과 대신 글끼리 견주므로, 비동기 검사가 입력 중의 중간 답을 버려도 기준이 뒤처지지 않는다. */
function sourceSale(text:string) {
  try {
    const m = JSON.parse(text) as Partial<PluginManifest>;
    return JSON.stringify([m.id,m.price,m.license,m.author?.id,m.listing,m.releaseNote,m.permissions?.adult,!!m.files?.['pack.ocpack']]);
  } catch { return undefined; }
}

function Terms({ work, tools, pack, publishing, embedded = false, frame = false, version, sourceValid = true, sourceChecking = false, syncSale, legacyDraftConfirmed, updatedRating }: {
  work: PluginManifest; tools: AuthorTools; pack?: Pack; publishing: boolean; embedded?: boolean; /** Studio 작업 틀 안에서 열린 올리기: 왼쪽 3:4 표지, 오른쪽 내용. */ frame?: boolean; version?: ReactNode; legacyDraftConfirmed?: boolean;
  sourceValid?:boolean; /** 고친 원문을 아직 검사하는 중이다(비동기 검사). 판매 칸은 그대로 두고 올리기만 막는다. */ sourceChecking?:boolean;
  syncSale?(price:PluginPrice, license:License, derivativePercent:number):void;
  updatedRating?(rating:Rating):void;
}) {
  // 유료 판매(한 번 구매·크레딧·할인·수익 표·정산·판매자 인증)는 본 앱 몫이다. 없으면 무료로만 올린다.
  const { sale, PackPreview } = useProductSlots();
  const {packAsset, market = 'KR'}=useStudio();
  const { locale } = useI18n();
  const preferred = MARKET_CURRENCY[market];
  const currencies: Currency[] = ['KRW','USD','JPY'];
  const primaryCurrency = work.price.mode === 'once' && priceFor(work.price, preferred) === undefined
    ? currencies.find(c => priceFor(work.price, c) !== undefined) ?? preferred : preferred;
  const [editCurrency, setEditCurrency] = useState(primaryCurrency);
  const { author, editor, detail } = usePluginApi();
  const [target,setTarget] = useState<WorkExcerpt|'pack'>('pack'), [characterId,setCharacterId] = useState(pack?.characters[0]?.id ?? '');
  const canOfferBoth = target === 'pack' && !work.permissions.adult && Boolean(pack || work.files?.['pack.ocpack']);
  const [coupon,setCoupon] = useState(work.price.coupon?.code ?? ''), [couponPercent,setCouponPercent] = useState(work.price.coupon?.percent ?? 10);
  const [companion,setCompanion] = useState(work.price.bundle?.pluginId ?? ''), [bundlePercent,setBundlePercent] = useState(work.price.bundle?.percent ?? 25);
  const [info,setInfo] = useState<ListingInfo>(work.listing ?? (pack ? {description:pack.manifest.tagline ?? '',tags:pack.manifest.tags} : {}));
  const [imageBusy,setImageBusy] = useState(false);
  const [note,setNote] = useState(work.releaseNote ?? '');
  const [launch,setLaunch] = useState(Boolean(work.price.launch));
  const [start,setStart] = useState(work.price.launch?.start ?? ''), [end,setEnd] = useState(work.price.launch?.end ?? '');
  const [launchPercent,setLaunchPercent] = useState(work.price.launch?.percent ?? 30);
  const [trial,setTrial] = useState(Boolean(work.price.trial)), [trialTurns,setTrialTurns] = useState(work.price.trial?.turns ?? 3);
  const [royalty,setRoyalty] = useState(Boolean(info.derivativeRoyaltyPercent)), [royaltyPercent,setRoyaltyPercent] = useState(info.derivativeRoyaltyPercent ?? 10);
  const sourceId = info.sourcePluginId;
  const [source,setSource] = useState<{id:string;percent:number;authorId:string}>();
  const [sourceError,setSourceError] = useState<{ missing: boolean; detail: string }>();
  const [sourceAttempt,setSourceAttempt] = useState(0);
  useEffect(() => {
    setSourceError(undefined);
    if (!sourceId) return;
    let live = true;
    const timer = setTimeout(() => {
      detail(sourceId).then(found => {
        if (live) setSource({ id:sourceId, percent:found.listing?.derivativeRoyaltyPercent ?? 0, authorId:found.author.id });
      }).catch(e => {
        if (live) setSourceError({ missing: /HTTP 404\b/.test(errorText(e)), detail: errorText(e) });
      });
    }, 300);
    return () => { live = false; clearTimeout(timer); };
  }, [sourceId, detail, sourceAttempt]);
  const sourceTerms = sourceId && source?.id === sourceId && source.authorId !== work.author.id ? source : undefined;
  const sourceReady = !sourceId || (source?.id === sourceId && !sourceError);
  const originalAuthorId = sourceTerms?.authorId ?? work.originalAuthorId;
  const inheritedRoyalty = Math.max(work.price.royaltyPercent ?? 0, sourceTerms?.percent ?? 0);
  const selection = JSON.stringify([work.id,target,target === 'character' ? characterId : null]);
  const [result,setResult] = useState<{selection:string; entries:NonNullable<Listing['priceHistory']>}>(), [checked,setChecked] = useState<number>();
  // 바뀐 입력이 <form>·<fieldset> 의 change 로 올라오지 않는 고르기·스위치도 같은 되돌림(검사 결과·확인 해제)을 한다.
  const touch = () => { setChecked(undefined); setConfirmed(false); setLicenseConfirmed(false); setAdultConfirmed(false); };
  const history = result?.selection === selection ? result.entries : undefined;
  const [license, setLicense] = useState<License>(work.license);
  const [once, setOnce] = useState(!!sale && work.price.mode === 'once');
  const [credit, setCredit] = useState(!!sale && (work.price.mode === 'credit' || (canOfferBoth && work.price.perTurnCredits !== undefined)));
  const [inputs, setInputs] = useState({
    KRW: String(priceFor(work.price, 'KRW') ?? ''),
    USD: String(priceFor(work.price, 'USD') ?? (work.price.mode === 'once' ? '' : 399)),
    JPY: String(priceFor(work.price, 'JPY') ?? (work.price.mode === 'once' ? '' : 600)),
  });
  const currency = inputs[editCurrency] !== '' ? editCurrency : primaryCurrency;
  const display = (value: number) => formatMoney(value, currency);
  const [rate, setRate] = useState(String(work.price.perTurnCredits ?? ''));
  const [previewPassed, setPreviewPassed] = useState(false);
  const [authorId, setAuthorId] = useState(work.author.id);
  const [confirmed, setConfirmed] = useState(false);
  const [licenseConfirmed, setLicenseConfirmed] = useState(false);
  const [adultConfirmed, setAdultConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [registered, setRegistered] = useState(false);
  const [pendingReview, setPendingReview] = useState(false);
  const [error, setError] = useState('');
  const [stepUp, setStepUp] = useState(false);
  const [writing, setWriting] = useState<string | null>();
  const [checkError, setCheckError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [bundle,setBundle] = useState<Uint8Array>();
  const [bundleError,setBundleError] = useState('');
  const [coverStatus,setCoverStatus]=useState(t('plugins-publish.unregistered')), [publishedKey,setPublishedKey]=useState('');
  useEffect(()=>{
    let live = true;
    setBundle(undefined); setBundleError('');
    if (publishing && pack && editor) {
      void Promise.resolve(editor.bundle(pack.manifest.id)).then(bytes=>{if(live)setBundle(bytes);}).catch(cause=>{if(live)setBundleError(errorText(cause));});
    }
    return ()=>{live=false;};
  },[editor,pack,publishing,attempt]);
  useEffect(()=>{
    let live=true;
    const path=pack?.manifest.cover;
    if(publishing && pack && path && packAsset) {
      setCoverStatus(t('plugins-publish.checking'));
      const image=new Image();
      image.src=packAsset(pack.manifest.id,path);
      void image.decode().then(()=>{if(live)setCoverStatus(t('plugins-publish.verified')+image.naturalWidth+' × '+image.naturalHeight);})
        .catch(()=>{if(live)setCoverStatus(t('plugins-publish.cannotReadImage'));});
    } else setCoverStatus(path?t('plugins-publish.cannotReadImage'):t('plugins-publish.unregistered'));
    return ()=>{live=false;};
  },[pack,publishing,packAsset]);
  async function changeRating(value:Rating) {
    if (!pack || !editor || saving || value===pack.manifest.rating) return;
    setSaving(true); setError('');
    try {
      await editor.save(pack.manifest.id,{section:'rating',previous:pack.manifest.rating,value});
      setPreviewPassed(false); setConfirmed(false); setLicenseConfirmed(false); setAdultConfirmed(false); setChecked(undefined);
      if (value==='19' && sale) { setOnce(true); setCredit(false); }
      updatedRating?.(value);
    } catch(cause) { setError(errorText(cause)); }
    finally { setSaving(false); }
  }
  const checkWriting = author.checkWriting;
  useEffect(() => {
    setConfirmed(false); setLicenseConfirmed(false); setAdultConfirmed(false);
    setChecked(undefined); setRegistered(false);
  }, [work,sourceValid]);
  useEffect(() => {
    let live = true;
    setWriting(undefined); setCheckError('');
    void Promise.resolve().then(async () => {
      if (!live) return;
      const text = [work.name, info.description, work.demo?.before, work.demo?.after, note].filter(Boolean).join('\n');
      const result = await checkWriting?.({ id: work.id, text });
      if (live) setWriting(result ?? null);
    }).catch(e => { if (live) setCheckError(errorText(e)); });
    return () => { live = false; };
  }, [checkWriting, work, info.description, note, attempt]);
  const validOnce = !once || (inputs[primaryCurrency] !== '' && Object.values(inputs).every(value =>
    value === '' || (validFee(value, 1) && Number(value) <= 99_999_999)));
  const validCredit = !credit || (!!sale && validFee(rate, sale.MILLIWON_PER_KRW));
  const validAmount = validOnce && validCredit;
  const price: PluginPrice = { mode: once ? 'once' : 'free' };
  if (once) {
    if (inputs.KRW !== '') price.krw = Number(inputs.KRW);
    price.prices = Object.fromEntries(Object.entries(inputs).filter(([, value]) => value !== '').map(([code, value]) => [code, Number(value)]));
  }
  if (once && coupon) price.coupon = {code:coupon,percent:couponPercent};
  if (once && companion) price.bundle = {pluginId:companion,percent:bundlePercent};
  if (once && launch) price.launch = { start,end,percent:launchPercent };
  if (credit) {
    if (!once) price.mode = 'credit';
    price.perTurnCredits = Number(rate);
  }
  if ((once || credit) && trial) price.trial = { turns:trialTurns };
  if ((once || credit) && inheritedRoyalty) price.royaltyPercent = inheritedRoyalty;
  const validRoyalty = sourceReady && (!price.royaltyPercent || Boolean(originalAuthorId?.trim()));
  const validOffers = !once || ((!coupon || /^[A-Z0-9_-]{1,32}$/.test(coupon)) && (!companion || /^[a-z0-9][a-z0-9-]{0,62}$/.test(companion)) &&
    [couponPercent,bundlePercent].every(n => Number.isInteger(n) && n > 0 && n < 100) &&
    (!launch || (start.length === 10 && end.length === 10 && start <= end && Number.isInteger(launchPercent) && launchPercent > 0 && launchPercent < 100)));
  const derivativePercent = royalty ? royaltyPercent : 0;
  const validExtras = (!trial || (Number.isSafeInteger(trialTurns) && trialTurns > 0)) && (!royalty || (Number.isInteger(royaltyPercent) && royaltyPercent > 0 && royaltyPercent <= 30));
  // 출판 창에서는 실제 묶음·서명 검사가 끝나야 올릴 수 있다(대기 중이면 막는다).
  const bundleChecked = !publishing || !pack || !editor || bundle !== undefined;
  // 대화 점검(PackPreview)이 없는 빌드는 점검 단계가 없다. 성인 작품은 한 번 구매로만 팔 수 있어 무료 올리기에서는 올리지 않는다.
  const ready = sourceValid && !sourceChecking && !bundleError && bundleChecked && writing !== undefined && confirmed && licenseConfirmed && (!work.permissions.adult || (adultConfirmed && !!sale)) && validAmount && validOffers && validExtras && validRoyalty && !imageBusy && !saving && !registered && (!pack || ((previewPassed || !PackPreview) && !!authorId.trim()));
  useLayoutEffect(() => {
    if (syncSale && sourceValid && validAmount && validOffers && validExtras && validRoyalty) syncSale(price,license,derivativePercent);
  });
  const quote = sale && validOnce && validRoyalty && once
    ? sale.quoteOnce(price, { currency, ...(originalAuthorId && { royaltyAuthorId: originalAuthorId }) }) : null;
  const turn = sale && validCredit && credit
    ? sale.creditTurnEstimate(Number(rate), currency) : null;
  const invalidAmount = (!validOnce && inputs[editCurrency] !== '') || (!validCredit && rate !== '');

  async function resolveListingId() {
    if (target === 'pack') return work.id;
    if (!author.excerptId) throw new Error(t('plugins-publish.couldnTVerifyTheExcerpt'));
    return author.excerptId(work.id,target,target === 'character' ? characterId : undefined);
  }
  const submit = async (inspectOnly = false) => {
    if (!ready) return;
    setSaving(true);
    setError('');
    try {
      const listingId = await resolveListingId();
      const { signature: _oldSignature, listing: _oldListing, releaseNote: _oldNote, ...content } = work;
      const { derivativeRoyaltyPercent: _oldRoyalty, ...metadata } = info;
      const listing = {...metadata,...(derivativePercent > 0 && {derivativeRoyaltyPercent:derivativePercent})};
      const result = await author.register({ manifest: { ...content, license, price, originConfirmed: true, author: { ...work.author, id: authorId.trim() },
          ...(originalAuthorId && { originalAuthorId }),
          ...(Object.keys(listing).length > 0 && {listing}), ...(note.trim() && {releaseNote:note.trim()}),
          ...(target !== 'pack' && { id:listingId, command:await tools.packCommand(listingId), contains:{skills:['skills/excerpt/SKILL.md'],mcp:[]} }) },
        ...(pack && { localPackId: pack.manifest.id }),
        ...(target !== 'pack' && { excerpt:target,characterId }), ...(inspectOnly && {inspectOnly}),
        ...(legacyDraftConfirmed && { legacyDraftConfirmed }),
        originConfirmed: confirmed, licenseConfirmed, ...(work.permissions.adult && { adultConfirmed }) });
      if (inspectOnly) setChecked(result.similarity); else {setRegistered(true); setPendingReview(result.status === 'pending_review'); setPublishedKey(result.keyId ?? '');}
    } catch (e) {
      // 첫 유료 게시의 판매 인증 요구: 인증 단계를 열고, 끝나면 같은 내용으로 다시 올린다.
      if (errorText(e) === 'step_up_required' && sale) setStepUp(true); else setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const revenue = sale && validAmount && validRoyalty && <table aria-label={t('plugins-publish.estimatedEarnings')} className="mt-4 w-full border-y border-line text-left text-sm">
      <caption className="pb-1 text-left font-semibold">{t('plugins-publish.estimatedEarnings')}{price.mode === 'credit' ? t('plugins-publish.perTurnPackFee') : ''}</caption>
      <tbody>
        <tr><th scope="row">{price.mode === 'credit' ? t('plugins-publish.creatorShareBeforeRoyalties') : t('plugins-publish.creatorEarnings')}</th><td>{display(quote?.creator ?? turn?.creator ?? 0)}</td></tr>
        {quote && <tr><th scope="row">{t('plugins-publish.estimatedProcessingFee')}</th><td>{display(quote.pg ?? 0)}</td></tr>}
        <tr><th scope="row">{t('plugins-publish.platformFee')}</th><td>{display(quote?.platform ?? turn?.platform ?? 0)}</td></tr>
        {once && credit && <tr><th scope="row">{t('plugins-publish.creatorSharePerTurnBeforeRoyalties')}</th><td>{display(turn?.creator ?? 0)}</td></tr>}
        {Boolean(price.royaltyPercent) && <tr><th scope="row">{t('plugins-publish.originalCreatorRoyalties')}</th><td>{quote ? display(quote.royalty) : price.royaltyPercent + '%'}</td></tr>}
      </tbody>
      {turn?.creator === 0 && <tfoot><tr><td colSpan={2} className="text-xs text-text-2">{t(turn.creatorMilli === 0 ? 'plugins-publish.noCreatorShareAtThisTurnPrice' : 'plugins-publish.creatorShareAccruesUntilSettlement')}</td></tr></tfoot>}
    </table>;
  const targetFields = pack && <><StudioSelect label={t('plugins-publish.whatToList')} value={target} onChange={next => {touch();setTarget(next as typeof target);setResult(undefined);if(once)setCredit(false);}}
        options={[{value:'pack',label:t('plugins-publish.fullWorkPack')},{value:'world',label:t('plugins-publish.worldExcerpt')},{value:'character',label:t('plugins-publish.characterExcerpt')},{value:'prose',label:t('plugins-publish.writingStyleExcerpt')},{value:'style',label:t('plugins-publish.artStyleSet')}]}/>
        {target === 'character' && <StudioSelect label={t('plugins-publish.characterToShare')} value={characterId} onChange={next => {touch();setCharacterId(next);setResult(undefined);}} options={pack.characters.map(c => ({value:c.id,label:c.name}))}/>}</>;
  const historyControl = <><Button onClick={async () => { try { setError('');setResult({selection,entries:(await detail(await resolveListingId())).priceHistory ?? []}); } catch(e) {setError(errorText(e));} }}>{t('plugins-publish.viewPriceHistory')}</Button>
    {history && <ul>{history.length ? history.map(h => <li key={h.version}>{t('plugins-publish.vPerTurn', { value: new Date(h.at).toLocaleDateString(locale), version: h.version, value3: h.price.mode === 'once' ? currencies.flatMap(c => {
      const amount = priceFor(h.price, c);
      return amount === undefined ? [] : [formatMoney(amount, c)];
    }).join(' · ') : '—', value4: h.price.perTurnCredits ?? 0 })}</li>) : <li>{t('plugins-publish.noPriceHistoryYet')}</li>}</ul>}</>;
  const coverPath = pack?.manifest.cover;
  const cover = frame && pack && <div className="studio-pub-cover">
    {coverPath && packAsset ? <img src={packAsset(pack.manifest.id, coverPath)} alt={work.name + t('plugins-publish.cover')} /> : <span aria-hidden="true">{work.name.slice(0, 1)}</span>}
    <small>{t('plugins-publish.cover34')}</small></div>;
  return <form aria-label={publishing ? t('plugins-publish.publishPack') : undefined} onChange={() => setChecked(undefined)} onSubmit={(e: FormEvent) => { e.preventDefault(); void submit(); }} className={frame ? 'studio-pub' : publishing ? 'w-full rounded-lg bg-surface p-4 md:p-7' : embedded ? 'author-sale' : 'author-work mt-3'}>
    {!publishing && !embedded && <><h2 className="text-lg font-semibold">{work.name}</h2>
    <p className="text-sm text-text-2">{work.author.name} · v{work.version} · {work.command}</p></>}
    {cover}
    <div className={frame ? 'studio-pub-body' : publishing ? 'grid items-stretch gap-7 md:grid-cols-[minmax(0,1fr)_minmax(16rem,340px)]' : embedded ? 'grid gap-2' : 'mt-3 grid items-start gap-3 lg:grid-cols-3'}>
    {!publishing && !embedded && <section aria-label={t('plugins-publish.workContents')} className="grid gap-3 rounded-lg border border-line bg-surface p-3 text-sm">
      <section><h3 className="font-semibold">{t('plugins-publish.pluginContent')}</h3>
        <p>{t('plugins-publish.skillsMcpServersTools', { length: work.contains.skills.length, length2: work.contains.mcp.length, length3: work.tools.length })}</p>
        {pack && <p>{t('plugins-publish.charactersPlacesEpisodes', { length: pack.characters.length, value: pack.story?.places?.length ?? 0, value3: pack.story?.episodes?.length ?? 0 })}</p>}
        {pack && <fieldset className="mt-2 grid gap-2" disabled={saving || registered} onChange={() => {setConfirmed(false);setLicenseConfirmed(false);setAdultConfirmed(false);}}>{targetFields}</fieldset>}</section>
      <section><h3 className="font-semibold">{t('plugins-publish.howOtherCreatorsCanUseIt')}</h3>
        <p><code className="text-accent-text">{work.command}</code> · {work.chat ? t('plugins-publish.chatStudio') : 'Studio'} · {COST_LABELS[work.permissions.cost]}</p>
        {pack && <p className="text-xs text-text-2">{target === 'character' ? '@' + (pack.characters.find(c=>c.id === characterId)?.name ?? '') + t('plugins-publish.characterVoiceAndProfile') : t('plugins-publish.originalWork') + pack.manifest.name + ' · ' + pack.manifest.creator} · {license === 'personal' ? t('plugins-publish.personalUse') : t('plugins-publish.attribution')}</p>}</section>
      <fieldset disabled={saving || registered} onChange={() => {setConfirmed(false);setLicenseConfirmed(false);setAdultConfirmed(false);}}>
        <ListingFields info={info} change={next => { touch(); setInfo(next); }} busy={setImageBusy} work={work} note={note} changeNote={setNote} {...(pack && {pack})}/>
      </fieldset>
    </section>}
    <section data-sale-terms aria-label={t('plugins-publish.saleTerms')} className={publishing ? 'min-w-0' : 'rounded-lg border border-line bg-surface p-4'}>
    {publishing && pack ? <><h1 className="mb-3 text-[22px] font-bold">{t('plugins-publish.publish', { name: work.name })}</h1>
      <fieldset disabled={saving || registered || !editor} className="flex items-center gap-1 text-sm"><legend>{t('plugins-publish.rating')}</legend>
        {(sale || pack.manifest.rating === '19' ? ['all','15','19'] as const : ['all','15'] as const).map(r=><label key={r} className={'cursor-pointer rounded-md px-3 py-1 '+(r===pack.manifest.rating?'bg-primary text-on-primary':'bg-surface-2')}>
          <input className="sr-only" type="radio" name="publication-rating" value={r} checked={r===pack.manifest.rating} onChange={()=>void changeRating(r)}/>{RATING_LABELS[r]}{r==='19' && t('plugins-publish.paidOnly')}</label>)}</fieldset></> : <h3 className="font-semibold">{t('plugins-publish.licenseAndPrice')}</h3>}
    <fieldset disabled={!sourceValid || saving || registered} onChange={() => { setConfirmed(false); setLicenseConfirmed(false); setAdultConfirmed(false); }} className={publishing ? 'mt-3 grid gap-2 text-sm' : 'mt-4 grid gap-3 text-sm'}>
      <div className={publishing ? 'order-2 grid gap-2 sm:grid-cols-2' : 'contents'}>
      <StudioSelect label={t('plugins-publish.license')} value={license} disabled={!!pack && !!tools.packMarketLicense(pack.manifest.license)} onChange={next => { touch(); setLicense(next as License); }}
        options={[{value:'personal',label:t('plugins-publish.personalUseOnly')},{value:'derivative-attribution',label:t('plugins-publish.allowDerivativeWorksWithAttribution')},{value:'commercial',label:t('plugins-publish.allowCommercialSales')}]}/>
      {pack && <p className="order-last text-xs text-text-2">{t('plugins-publish.originalLicense', { license: pack.manifest.license })}</p>}
      {pack && <label className="grid gap-1">{t('plugins-publish.sellerAccountId')}<input required className={field} value={authorId} onChange={e => setAuthorId(e.target.value)} /></label>}
      {publishing && targetFields}
      </div>
      <fieldset className="grid gap-2"><legend className="mb-2 font-medium">{t('plugins-publish.pricingModel')}</legend>
        <div className="rounded-md border border-line bg-surface-2 p-3"><StudioToggle label={t('plugins-publish.free')} checked={!once && !credit} disabled={work.permissions.adult} onChange={() => { touch(); setOnce(false); setCredit(false); }} /></div>
        {sale && <><div className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-surface-2 p-3">
          <StudioToggle className="studio-toggle-inline mr-auto" label={t('plugins-publish.oneTimePurchaseUnlimitedAccess')} checked={once} disabled={work.permissions.adult} onChange={next => {
            touch(); setOnce(next);
            if (next && !canOfferBoth) setCredit(false);
          }} />
          {once && <div className="flex min-w-0 items-center gap-1">
            <StudioSelect label={t('money.priceCurrency')} value={editCurrency}
              options={currencies.map(value => ({value, label:value === 'USD' ? 'USD (¢)' : value}))}
              onChange={value => { if (currencies.includes(value as Currency)) setEditCurrency(value as Currency); }} />
            <input aria-label={t('money.amount' + editCurrency)} className={field + ' w-20'} type="number" required={editCurrency === primaryCurrency}
              min="1" step="1" value={inputs[editCurrency]} aria-invalid={!validOnce} aria-describedby={invalidAmount ? 'price-error' : undefined}
              onChange={e => setInputs({...inputs,[editCurrency]:e.target.value})} />
          </div>}
        </div>
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-surface-2 p-3">
          <StudioToggle className="studio-toggle-inline mr-auto" label={t('plugins-publish.useWithCredits')} checked={credit} disabled={work.permissions.adult} onChange={next => {
            touch(); setCredit(next);
            if (next && !canOfferBoth) setOnce(false);
          }} />
          {credit && <>{t('plugins-publish.perTurn')}<input aria-label={t('plugins-publish.packFeePerTurnCredits')} className={field + ' w-16'} type="number" required min="1" step="1" value={rate} aria-invalid={!validCredit}
            aria-describedby={invalidAmount ? 'price-error' : undefined} onChange={e => setRate(e.target.value)} /></>}
        </div>
        {canOfferBoth && <p className="text-text-2">{t('plugins-publish.bothOptionsCanBeEnabled')}</p>}</>}
        {once && (offerBody => publishing || embedded ? <StudioFold summary={t('plugins-publish.setUpDiscounts')}>{offerBody}</StudioFold> : offerBody)(<><div className="grid grid-cols-2 gap-2 [&_input]:min-w-0"><label className="grid">{t('plugins-publish.couponCode')}<input className={field} value={coupon} onChange={e=>setCoupon(e.target.value.toUpperCase())}/></label>
          <label className="grid">{t('plugins-publish.couponDiscount')}<input className={field} type="number" min="1" max="99" value={couponPercent} onChange={e=>setCouponPercent(Number(e.target.value))}/></label>
          <label className="grid">{t('plugins-publish.ownedWorkIdForBundle')}<input className={field} value={companion} onChange={e=>setCompanion(e.target.value)}/></label>
          <label className="grid">{t('plugins-publish.bundleDiscount')}<input className={field} type="number" min="1" max="99" value={bundlePercent} onChange={e=>setBundlePercent(Number(e.target.value))}/></label></div>
          <StudioToggle label={t('plugins-publish.launchSale')} checked={launch} onChange={next=>{touch();setLaunch(next);}}/>
          {launch && <div className="grid grid-cols-2 gap-1 [&_input]:w-full"><label>{t('plugins-publish.startDate')}<input required type="date" className={field} value={start} onChange={e=>setStart(e.target.value)}/></label>
            <label>{t('plugins-publish.endDate')}<input required type="date" min={start} className={field} value={end} onChange={e=>setEnd(e.target.value)}/></label>
            <label>{t('plugins-publish.launchDiscount')}<input required type="number" min="1" max="99" className={field} value={launchPercent} onChange={e=>setLaunchPercent(Number(e.target.value))}/></label></div>}</>)}
        {(once || credit) && <div className="grid grid-cols-2 gap-2">
          <StudioToggle label={t('plugins-publish.freeTrial')} checked={trial} onChange={next=>{touch();setTrial(next);}}/>
          {trial && <label>{t('plugins-publish.trialTurns')}<input aria-label={t('plugins-publish.trialTurns')} type="number" min="1" className={field + ' ml-1 w-16'} value={trialTurns} onChange={e=>setTrialTurns(Number(e.target.value))}/></label>}
          <StudioToggle label={t('plugins-publish.royaltiesOnDerivativeWorks')} checked={royalty} onChange={next=>{touch();setRoyalty(next);}}/>
          {royalty && <label>{t('plugins-publish.royaltyRate')}<input type="number" min="1" max="30" className={field + ' ml-1 w-16'} value={royaltyPercent} onChange={e=>setRoyaltyPercent(Number(e.target.value))}/></label>}
        </div>}
        {work.permissions.adult && <p className="text-text-2">{t('plugins-publish.adultWorksAreAvailableAsOneTimePurchases')}</p>}
      </fieldset>
      {invalidAmount && <p id="price-error" className="text-sm text-danger">{t('plugins-publish.enterAWholeNumberOfAtLeast1')}</p>}
    {publishing && sale && <div className="order-3">{historyControl}</div>}
    </fieldset>
    {price.trial && <p className="mb-2 text-sm text-text-2">{t('plugins-publish.freeTrialOther', { turns: price.trial.turns })}</p>}
    {publishing && revenue}
    {sourceId && !sourceReady && !sourceError && <p role="status" className="text-sm text-text-2">{t('plugins-publish.checkingTermsForYouCanListYourWork', { sourceId })}</p>}
    {sourceTerms && <p className="text-sm text-text-2">{t('plugins-publish.originalRoyaltiesCreator', { id: sourceTerms.id, percent: sourceTerms.percent, authorId: sourceTerms.authorId })}</p>}
    {sourceId && sourceReady && !sourceTerms && source?.authorId === work.author.id && <p className="text-sm text-text-2">{t('plugins-publish.noRoyaltiesApplyBecauseYouOwnTheOriginal')}</p>}
    {sourceError && (sourceError.missing ? <p role="alert">{t('plugins-publish.originalListingWasNotFound', { sourceId: sourceId ?? '' })}</p>
      : <p role="alert">{t('plugins-publish.couldnTLoadTheOriginalTerms', { detail: sourceError.detail })}<Button type="button" onClick={() => setSourceAttempt(n => n + 1)}>{t('plugins-publish.checkOriginalAgain')}</Button></p>)}
    {!validRoyalty && !sourceError && sourceReady && <p role="alert">{t('plugins-publish.enterTheOriginalCreatorSIdInThe')}</p>}
    </section>
    <aside data-earnings-checks={publishing ? undefined : true} aria-label={publishing ? t('plugins-publish.prepublicationChecks') : t('plugins-publish.earningsAndChecks')} className={publishing ? 'flex min-w-0 flex-col gap-2.5 text-sm' : 'grid gap-2 rounded-lg border border-line bg-surface p-4'}>
    {!publishing && (embedded ? revenue : sale && validAmount && validOffers && validExtras && validRoyalty && <sale.WorkRevenue price={price} currency={currency}
      {...(originalAuthorId && {originalAuthorId})} derivativePercent={derivativePercent}/>)}
    {!publishing && !embedded && sale && <section className="grid gap-1 border-y border-line py-2 text-xs"><h3 className="font-semibold">{t('plugins-publish.payoutsAndPriceHistory')}</h3>
      <p>{t('plugins-publish.cashPayoutNotStarted')}</p><sale.PayoutConnect/>{historyControl}</section>}
    {pack && <><h3 className="font-semibold">{t('plugins-publish.prepublicationChecks')}</h3>
      {editor && <Button className="order-2 mt-auto" onClick={async () => {
        try {
          const bytes = bundle ?? await editor.bundle(pack.manifest.id);
          const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
          const link = document.createElement('a'); link.href = url; link.download = pack.manifest.id + '.ocpack'; link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (cause) { setError(errorText(cause)); }
      }}>{t('plugins-publish.saveToFile')}</Button>}
      <p>{t('plugins-publish.requiredCharactersOpeningScenes', { length: pack.characters.length })}{pack.characters.filter(c => c.greeting.trim()).length}{t('plugins-publish.items')}</p>
      {publishing && <p>{t('plugins-publish.coverAuthorRegister', { coverStatus })}</p>}
      {pack.characters[0] && PackPreview && <PackPreview pack={pack} characterId={pack.characters[0].id} turns={12} onChecked={setPreviewPassed} />}</>}
    {publishing && pack && <><p>{t('plugins-publish.imageAndMusicRights')}{confirmed?t('plugins-publish.creatorConfirmed'):t('plugins-publish.awaitingCreatorConfirmation')}</p>
      {publishWarnings(pack).map(w=><p key={w.id}>{t('plugins-publish.warning', { text: w.text })}</p>)}
      <p>{t('plugins-publish.signature')}{publishedKey ? t('plugins-publish.marketplaceSignatureVerified')+publishedKey : bundleError ? t('plugins-publish.bundleCheckFailed') : !bundle ? t('plugins-publish.bundlePending') : pack.manifest.signature ? t('plugins-publish.originalSignatureVerified') : t('plugins-publish.unsignedLocalFileSignedWhenPublished')}</p>
      {bundle && <p>{t('plugins-publish.savedFileB', { value: bundle.byteLength.toLocaleString(locale) })}</p>}
      {bundleError && <p role="alert">{bundleError} <Button onClick={()=>setAttempt(n=>n+1)}>{t('plugins-publish.checkBundleAgain')}</Button></p>}</>}
    <h3 className="mb-2 font-semibold">{t('plugins-publish.copyrightChecks')}</h3>
    {writing && <p className="mb-2 text-sm">{t('plugins-publish.humanizePrepublicationCheck', { writing })}</p>}
    {checkError && <div role="alert">{checkError} <Button onClick={() => setAttempt(i => i + 1)}>{t('plugins-publish.retryCheck')}</Button></div>}
    <StudioToggle label={t('plugins-publish.iConfirmTheSourceAndMyRightTo')} checked={confirmed} disabled={saving || registered} onChange={next => { setChecked(undefined); setConfirmed(next); }} />
    <StudioToggle label={t('plugins-publish.iAgreeToTheSelectedLicenseTerms')} checked={licenseConfirmed} disabled={saving || registered} onChange={next => { setChecked(undefined); setLicenseConfirmed(next); }} />
    {work.permissions.adult && <StudioToggle label={t('plugins-publish.iAgreeToTheAdultContentPublicationTerms')} checked={adultConfirmed} disabled={saving || registered} onChange={next => { setChecked(undefined); setAdultConfirmed(next); }} />}
    <Button disabled={!ready} onClick={() => void submit(true)}>{t('plugins-publish.ipSimilarityCheck')}</Button>
    {checked !== undefined && <p role="status">{t('plugins-publish.protectedFileHashesVerifiedHighestTitleSimilarity', { checked })}</p>}
    {registered && <p role="status" className="mt-2 text-sm">{t(pendingReview ? 'plugins-publish.workPendingReview' : 'plugins-publish.workListed')}</p>}
    {stepUp && sale && <sale.SellerStepUp onCancel={() => setStepUp(false)} onDone={() => { setStepUp(false); void submit(); }} />}
    {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
    {version}
    <Button className={publishing ? 'order-3' : ''} type="submit" variant="accent" disabled={!ready}>{saving ? t('plugins-publish.listing') : (publishing || embedded ? t('plugins-publish.publishToMarketplace') : t('plugins-publish.register'))}</Button>
    </aside></div>
  </form>;
}

export function AuthorRegister({ tools, packId, registerWork, frame = false }: { tools: AuthorTools; packId?: string | undefined; registerWork?:boolean;
  /** Studio 작업 틀 안에 놓는 올리기(왼쪽 3:4 표지·오른쪽 내용). 위 줄·← Studio 는 틀의 워크바가 맡는다. */ frame?: boolean }) {
  const go = useStudioNavigate();
  const inStudio = useContext(StudioFrame);
  useI18n();
  const { store, engine } = useStudio();
  const publishing = !!packId && !registerWork;
  const [projects,setProjects] = useState<{id:string;name:string}[]>();
  const [pack, setPack] = useState<Pack>();
  const [legacyDraftConfirmed, setLegacyDraftConfirmed] = useState(false);
  const [work, setWork] = useState<PluginManifest | null>(null);
  const [source, setSource] = useState('');
  const [previous,setPrevious] = useState('');
  const [editing, setEditing] = useState(false);
  const lastValid = useRef(defaultManifest);
  const [saleRevision,setSaleRevision] = useState(0);
  const draft = useMemo(() => editing ? draftInput(source) : undefined, [editing,source]);
  const edited = useManifestCheck(tools.parseManifest, draft);
  // 비동기 검사 중(undefined)에는 판매 칸을 직전 답으로 둔다: 칸이 잠겼다 풀리며 입력 중인 칸의 초점을 잃지 않게. 올리기는 지금 원문의 답을 기다린다.
  const [shown, setShown] = useState(edited);
  if (edited !== undefined && edited !== shown) setShown(edited);
  // 코드 편집기에서 고친 원문. 판매 조건이 바뀌었으면 판매 칸을 새로 그린다(판매 칸이 고친 syncSale 은 빼고).
  const editorText = useRef<string | null>(null);
  // 판매 칸이 지금 보이는 판매 조건의 원문(마지막으로 통과한 원문, 또는 판매 칸이 직접 고친 원문).
  const saleSource = useRef('');
  // 판매 칸이 마지막으로 쓴 원문. 그 원문의 검사 답이 오기 전에 앞 원문의 답이 와도 기준을 앞 원문으로 되돌리지 않는다.
  const termsText = useRef<string | null>(null);
  useEffect(() => {
    if (!edited?.ok) return;
    if (editorText.current === source && sourceSale(source) !== sourceSale(saleSource.current)) setSaleRevision(i=>i+1);
    if (termsText.current === null || termsText.current === source) saleSource.current = source;
    lastValid.current = edited.manifest;
  // source 는 검사 결과가 바뀔 때만 본다.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edited]);
  function editSource(text:string) {
    editorText.current = text;
    termsText.current = null;
    setSource(text);
  }
  function syncSale(price:PluginPrice,license:License,derivativePercent:number) {
    // 판매 칸이 쓴 원문을 검사하는 중이면 이어 쓴다(입력 중에 원문이 판매 칸보다 뒤처지지 않게). 편집기가 고친 원문은 검사 답을 기다린다.
    const typing = edited === undefined && termsText.current === source;
    if (!edited?.ok && !typing) return;
    const raw = JSON.parse(source) as PluginManifest;
    const {derivativeRoyaltyPercent: _previous, ...metadata} = raw.listing ?? {};
    const listing = {...metadata,...(derivativePercent > 0 && {derivativeRoyaltyPercent:derivativePercent})};
    const next = {...raw,price,license};
    if (Object.keys(listing).length) next.listing = listing;
    else delete next.listing;
    if (JSON.stringify(next) === JSON.stringify(raw)) return;
    const text = JSON.stringify(next,null,2);
    saleSource.current = text;
    termsText.current = text;
    setSource(text);
  }
  const [error, setError] = useState('');
  const reader = useRef<FileReader | null>(null);
  const { packCommand, packMarketLicense } = tools;
  useEffect(() => {
    if (!packId) return;
    let live = true;
    void engine.getPack(packId).then(async value => {
      if (!live) return;
      if (!value) { setError(t('plugins-publish.packNotFound')); return; }
      const m = value.manifest;
      const license = packMarketLicense(m.license);
      if (!license && m.license !== 'unknown' && !(m.license === 'private' && value.privateDraft)) {
        setError(t('plugins-publish.originalLicenseAuthorRegister') + m.license + t('plugins-publish.doesnTAllowListingUnderTheMarketplaceTerms'));
        return;
      }
      const command = await packCommand(m.id);
      if (!live) return;
      setPack(value);
      setWork({ manifestVersion: 1, id: m.id, version: m.version, name: m.name, command,
        contains: { skills: [], mcp: [] }, chat: true, runs_on: ['desktop'], tools: [],
        author: { id: m.creator, name: m.creator }, license: license ?? 'personal',
        price: m.price || m.rating === '19' ? { mode: 'once', prices: { [m.currency ?? 'KRW']: m.price } } : { mode: 'free' },
        permissions: { fs: { read: [], write: [] }, net: [], accounts: [], cost: 'subscription', adult: m.rating === '19' } });
    }).catch(e => { if (live) setError(errorText(e)); });
    return () => { live = false; };
  }, [engine, packId, packCommand, packMarketLicense]);
  useEffect(() => () => reader.current?.abort(), []);
  const reviewing = useRef(0);
  const review = (json: string) => {
    setError('');
    const turn = ++reviewing.current;
    const formatError = () => { if (turn === reviewing.current) setError(t('plugins-publish.checkThePluginJsonFormatAndRequiredFields')); };
    let raw: unknown;
    try { raw = { ...JSON.parse(json), originConfirmed: true }; }
    catch { formatError(); return; }
    // 검사기가 비동기(데스크톱)일 수 있다. 그사이 다른 파일을 열었으면 늦은 답은 버린다.
    void (async () => {
      const parsed = await tools.parseManifest(raw, { origin: 'market' });
      if (turn !== reviewing.current) return;
      if (parsed.ok) { setWork(parsed.manifest); setEditing(false); }
      else setError(t('plugins-publish.checkTheWorkFile') + parsed.issues.map(issue => issue.path.join('.') + ' ' + validationMessage(issue)).join(', '));
    })().catch(formatError);
  };
  const open = (file?: File) => {
    reader.current?.abort();
    reviewing.current++;
    setWork(null);
    setError('');
    if (!file) return;
    setSource('');
    const next = new FileReader();
    reader.current = next;
    next.onerror = () => setError(t('plugins-publish.couldnTReadTheWorkFile'));
    next.onload = () => {
      const json = String(next.result);
      setSource(json);
      review(json);
    };
    next.readAsText(file);
  };
  return <section className={frame ? 'studio-pub-host' : publishing ? 'mx-auto flex min-h-full w-full max-w-[1012px] flex-col justify-center px-4 py-5' : 'mx-auto w-full px-4 py-4'}>
    <header className={frame ? 'studio-pub-links' : 'mb-4 flex flex-wrap items-center gap-3'}>
      {publishing && !frame && <Button onClick={() => go({name:'plugins',view:'studio'})}>← Studio</Button>}
      {packId && <Button onClick={() => go({name:'plugins',view:'author',packId,registerWork:publishing})}>{publishing ? t('plugins-publish.listAsAPlugin') : t('plugins-publish.publishPack')}</Button>}
      {!publishing && <h1 className="mr-auto text-2xl font-semibold">{editing ? t('plugins-publish.createPlugin') : t('plugins-publish.listACreatorWork')}</h1>}
    {!packId && <><label className="grid cursor-pointer gap-1 rounded-md text-xs text-text-2 focus-within:outline">
      {t('plugins-publish.workFilePluginJson')}<span className="rounded-md border border-line px-3 py-1 text-center text-text">{t('plugins-publish.chooseWorkFile')}</span>
      <input className="sr-only" aria-label={t('plugins-publish.workFilePluginJson')} type="file" accept=".json,application/json" onChange={(e) => {
        const file = e.currentTarget.files?.[0];
        e.currentTarget.value = '';
        open(file);
      }} />
    </label>
    {!editing && <Button onClick={() => { reader.current?.abort(); reviewing.current++; const initial = source || JSON.stringify(defaultManifest,null,2); setPrevious(initial); setSource(initial); setWork(null); setError(''); setEditing(true); }}>{t('plugins-publish.editManifest')}</Button>}
    </>}
      {/* Studio › 판매·정산 안에서는 지금 화면 자신이라 두지 않는다(자기 링크). */}
      {inStudio ? null : <Button onClick={() => go({ name: 'plugins', view: 'sales' })}>{t('plugins-publish.salesAndPayouts')}</Button>}
    </header>
    {editing && <section className="mt-3 grid gap-3">
      <ManifestEditor tools={tools} source={source} previous={previous} change={editSource} sale={version=>
        <Terms key={saleRevision} publishing={false} embedded version={version} work={edited?.ok ? edited.manifest : lastValid.current} tools={tools}
          sourceValid={!!shown?.ok} sourceChecking={edited === undefined} syncSale={syncSale}/>} workLink={<div className="text-sm">
        {projects ? <StudioSelect label={t('plugins-publish.yourWorkToList')} value="" onChange={next => { if(next) go({name:'plugins',view:'author',packId:next,registerWork:true}); }}
          options={[{value:'',label:projects.length ? t('plugins-publish.chooseWork') : t('plugins-publish.noWorksOnThisDevice')},...projects.map(p=>({value:p.id,label:p.name}))]}/> : <Button onClick={async()=>{try {setProjects(await engine.listPacks());}catch(e){setError(errorText(e));}}}>{t('plugins-publish.listYourWorkAsAPaidPlugin')}</Button>}
      </div>}>
      <label className="grid gap-2 text-sm">manifest · plugin.json
        <textarea rows={20} spellCheck={false} value={source} className="w-full rounded-md border border-line bg-bg p-3 font-mono text-xs"
          onChange={e => { editSource(e.target.value); setError(''); }} />
      </label>
      {/* 비동기 검사의 첫 답 전(undefined)에는 경고를 띄우지 않는다. */}
      {edited !== undefined && !edited?.ok && <p role="alert">{t('plugins-publish.checkTheWorkFileFormatAndDeclaredPermissions')}</p>}
      </ManifestEditor>
    </section>}
    {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
    {pack?.privateDraft === 'unverified' && <StudioToggle checked={legacyDraftConfirmed} onChange={setLegacyDraftConfirmed}
      label={t('plugins-publish.thisOlderWorkHasNoCreationHistoryI')} />}
    {work && (pack?.privateDraft !== 'unverified' || legacyDraftConfirmed) &&
      <Terms publishing={publishing} frame={frame} work={work} tools={tools} legacyDraftConfirmed={legacyDraftConfirmed} {...(pack && { pack })}
        updatedRating={rating=>{
          // 등급을 저장하면 파일의 서명이 지워지므로 화면의 서명도 함께 지운다.
          setPack(current=>{
            if (!current) return current;
            const {signature:_removed,...manifest}=current.manifest;
            return {...current,manifest:{...manifest,rating,...(rating==='19' && {recommendedProviders:['grok' as const]})}};
          });
          setWork(current=>current && {...current,permissions:{...current.permissions,adult:rating==='19'}});
        }} />}
  </section>;
}
