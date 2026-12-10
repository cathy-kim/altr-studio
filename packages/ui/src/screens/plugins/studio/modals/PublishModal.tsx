import { MAX_PACK_GENRES, PACK_GENRES, packGenreLabel, type Currency, type PackGenre } from '@opencharacter/core/studio';
import { useContext, useState, type FormEvent, type ReactNode } from 'react';
import { StudioContext } from '../../../../studio-context.ts';
import { getLocale, t, useI18n } from '../../../../i18n/index.ts';
import { errorText } from '../../../../labels.ts';
import { useProductSlots } from '../../../../product-slots.tsx';
import { validatePublish, type PublishError, type PublishField, type PublishInput, type PublishValue, type Rating, type Visibility } from '../state/publish-input.ts';
import { TopIcon } from '../top/TopIcons.tsx';
import { StudioModal } from './StudioModal.tsx';
import { AssetImg } from '../../../../parts/AssetImg.tsx';

export interface PublishCheck {
  readonly id: string;
  readonly label: string;
  readonly ok: boolean;
  /** The preview check offers a jump to the preview tab while it is not done. */
  readonly preview?: boolean;
}

export interface PublishOutcome {
  /** The work's public or unlisted link, when the listing has one. */
  readonly link?: string;
}

type Stage = 'form' | 'seller' | 'payout' | 'done';

const SCOPES: readonly { value: Visibility; label: string; long: string }[] = [
  { value: 'private', label: 'plugins-studio.v5ScopePrivate', long: 'plugins-studio.v5ScopePrivate' },
  { value: 'unlisted', label: 'plugins-studio.v5ScopeLinkShort', long: 'plugins-studio.v5ScopeLinkOnly' },
  { value: 'public', label: 'plugins-studio.v5ScopeMarketShort', long: 'plugins-studio.v5ScopeMarket' },
];
const SALES: readonly { value: PublishInput['priceMode']; label: string }[] = [
  { value: 'free', label: 'plugins-studio.v5Free' },
  { value: 'once', label: 'plugins-studio.v5Paid' },
];
const AGES: readonly { value: Rating; label: string }[] = [
  { value: 'all', label: 'plugins-studio.v5AgeAll' },
  { value: '15', label: 'plugins-studio.v5Age15' },
  { value: '19', label: 'plugins-studio.v5Age19' },
];
interface PublishModalProps {
  readonly initial: PublishInput;
  readonly cover?: string;
  /** The work is already published, so this publishes an update. */
  readonly live: boolean;
  readonly checks: readonly PublishCheck[];
  /** Web and native clients: publishing is desktop only, so the modal only explains that. Defaults to the App's remote host. */
  readonly remote?: boolean;
  /**
   * Publishes through the existing path (bundleLocalPack, listing, price, rating). Rejects with
   * step_up_required when the first paid publish needs seller verification.
   */
  readonly onPublish: (value: PublishValue) => Promise<PublishOutcome>;
  readonly onCopyLink: (link: string) => void | Promise<void>;
  readonly onOpenPreview: () => void;
  readonly onInvite: () => void;
  readonly onClose: () => void;
}

function priceSuffix(currency: Currency): string {
  if (currency === 'KRW') return t('plugins-studio.v5PriceKrw', { price: '' }).trim();
  return currency;
}

function priceText(value: PublishValue): string {
  if (value.price.mode !== 'once') return t('plugins-studio.v5Free');
  const [currency, amount] = Object.entries(value.price.prices ?? {})[0] ?? ['KRW', 0];
  if (currency === 'KRW') return t('plugins-studio.v5PriceKrw', { price: Number(amount).toLocaleString() });
  return String(amount) + ' ' + currency;
}

/**
 * Publish and sell: title, tagline, genres (1 to 2 from the fixed list, required), visibility, free or paid with a price, age rating, checks and the source and
 * license consent. Nothing is pre-approved: the price starts empty and every consent starts unchecked. A first
 * paid publish goes through seller verification and the payout account step before the done screen.
 * Paid sale is the full app's part (ProductSlots.sale). Without it the modal publishes free only: no sale
 * choice and no adults-only rating, since adult works are sold as one-time purchases.
 */
export function PublishModal({ initial, cover, live, checks, remote: remoteProp, onPublish, onCopyLink, onOpenPreview, onInvite, onClose }: PublishModalProps) {
  useI18n();
  // A remote client (web, phone) runs the App with a RemoteHost; there the modal explains instead of publishing.
  const app = useContext(StudioContext);
  const remote = remoteProp ?? app?.remote !== undefined;
  const sale = useProductSlots().sale;
  const [input, setInput] = useState<PublishInput>(sale ? initial : { ...initial, priceMode: 'free', rating: initial.rating === '19' ? 'all' : initial.rating });
  const [adultOk, setAdultOk] = useState(false);
  const [stage, setStage] = useState<Stage>('form');
  const [errors, setErrors] = useState<Partial<Record<PublishField, PublishError>>>({});
  const [adultError, setAdultError] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [published, setPublished] = useState<{ value: PublishValue; link?: string }>();
  const [note, setNote] = useState<string>();
  const set = <K extends keyof PublishInput>(key: K, value: PublishInput[K]) => setInput(prev => ({ ...prev, [key]: value }));
  const setGenres = (genres: readonly PackGenre[]) => {
    set('genres', genres);
    if (genres.length > 0) setErrors(({ genres: _done, ...rest }) => rest);
  };

  const heading = () => {
    if (stage === 'done') return t('plugins-studio.v5PublishedDone');
    if (live) return t('plugins-studio.v5UpdatePublished');
    return t('plugins-studio.v5PublishAndSell');
  };
  const submitLabel = () => {
    if (busy) return t('plugins-publish.listing');
    if (live) return t('plugins-studio.v5PublishUpdate');
    if (input.priceMode === 'once') return t('plugins-studio.v5PublishStartSale');
    return t('plugins-studio.v5PublishNow');
  };

  const submit = async () => {
    if (remote || busy) return;
    const result = validatePublish(input);
    const adultMissing = input.rating === '19' && !adultOk;
    setAdultError(adultMissing);
    if (!result.ok) { setErrors(result.errors); return; }
    setErrors({});
    if (adultMissing) return;
    setFailure(undefined);
    setBusy(true);
    try {
      const outcome = await onPublish(result.value);
      setPublished(outcome.link ? { value: result.value, link: outcome.link } : { value: result.value });
      setStage(result.value.sellerSteps && sale ? 'payout' : 'done');
    } catch (error) {
      const text = errorText(error);
      if (text === 'step_up_required' && sale) setStage('seller');
      else setFailure(text);
    } finally {
      setBusy(false);
    }
  };
  const onSubmit = (e: FormEvent) => { e.preventDefault(); void submit(); };
  const copy = async (link: string) => {
    try {
      await onCopyLink(link);
      setNote(t('plugins-studio.v5WorkLinkCopied'));
    } catch (error) {
      setNote(errorText(error));
    }
  };

  if (remote) return <StudioModal title={heading()} name="publish-modal" wide onClose={onClose}>
    <div className="oc-sv5m__denied" data-studio="remote-denied" role="alert">
      <b>{t('plugins-studio.v5RemoteDeniedTitle')}</b>
      <p>{t('plugins-studio.v5RemoteDeniedBody')}</p>
    </div>
    <div className="oc-sv5m__foot"><button type="button" className="oc-sv5m__go" onClick={onClose}>{t('plugins-studio.v5Done')}</button></div>
  </StudioModal>;

  if (stage === 'seller' && sale) return <StudioModal title={heading()} name="publish-modal" wide onClose={onClose}>
    <div data-studio="publish-step" data-step="seller">
      <sale.SellerStepUp onCancel={() => setStage('form')} onDone={() => { setStage('form'); void submit(); }} />
    </div>
  </StudioModal>;

  if (stage === 'payout' && sale) return <StudioModal title={heading()} name="publish-modal" wide onClose={onClose}>
    <div data-studio="publish-step" data-step="payout"><sale.PayoutConnect /></div>
    <div className="oc-sv5m__foot"><button type="button" className="oc-sv5m__go" data-studio="publish-next" onClick={() => setStage('done')}>{t('plugins-studio.v5Next')}</button></div>
  </StudioModal>;

  if (stage === 'done' && published) {
    const scope = SCOPES.find(s => s.value === published.value.listing.visibility) ?? SCOPES[0]!;
    const link = published.link;
    return <StudioModal title={heading()} name="publish-modal" wide onClose={onClose}>
      <div className="oc-sv5m__pubdone" data-studio="publish-done">
        {cover ? <AssetImg src={cover} alt="" /> : <i aria-hidden="true" />}
        <span><b>{published.value.title}</b><small>{t('plugins-studio.v5PublishSummary', { scope: t(scope.long), price: priceText(published.value) })}</small></span>
      </div>
      {link ? <div className="oc-sv5m__conn">
        <TopIcon name="link" /><span>{link}</span>
        <button type="button" className="oc-sv5m__act" data-studio="publish-copy-link" onClick={() => { void copy(link); }}>{t('plugins-studio.v5CopyLink')}</button>
      </div> : null}
      {note ? <p className="oc-sv5m__note" role="status">{note}</p> : null}
      <div className="oc-sv5m__foot">
        <button type="button" className="oc-sv5m__skip" onClick={onInvite}>{t('plugins-studio.v5InvitePeople')}</button>
        <button type="button" className="oc-sv5m__go" onClick={onClose}>{t('plugins-studio.v5Done')}</button>
      </div>
    </StudioModal>;
  }

  const paid = input.priceMode === 'once';
  return <StudioModal title={heading()} name="publish-modal" wide onClose={onClose}>
    <form className="oc-sv5m__form" data-studio="publish-step" data-step="form" onSubmit={onSubmit} noValidate>
      <div className="oc-sv5m__pub">
        {cover ? <AssetImg src={cover} alt="" /> : <i aria-hidden="true" />}
        <div className="oc-sv5m__pubf">
          <label>
            <small>{t('plugins-studio.v5FieldTitle')}</small>
            <input className="oc-sv5m__field" data-studio="publish-title" value={input.title} aria-invalid={Boolean(errors.title) || undefined} onChange={e => set('title', e.target.value)} />
          </label>
          <label>
            <small>{t('plugins-studio.v5Tagline')}</small>
            <input className="oc-sv5m__field" data-studio="publish-tagline" value={input.tagline} aria-invalid={Boolean(errors.tagline) || undefined} onChange={e => set('tagline', e.target.value)} />
          </label>
        </div>
      </div>
      <GenrePicker value={input.genres} invalid={Boolean(errors.genres)} onChange={setGenres} />
      <Segments name="publish-scope" label={t('plugins-studio.v5Visibility')} options={SCOPES} value={input.visibility} onChange={v => set('visibility', v)} invalid={Boolean(errors.visibility)} />
      {sale ? <Segments name="publish-sale" label={t('plugins-studio.v5Sale')} options={SALES} value={input.priceMode} onChange={v => set('priceMode', v)}>
        {paid ? <label className="oc-sv5m__price">
          <input data-studio="publish-price" inputMode="numeric" value={input.price} aria-label={t('plugins-studio.v5Paid')} aria-invalid={Boolean(errors.price) || undefined} onChange={e => set('price', e.target.value)} />
          {priceSuffix(input.currency)}
        </label> : null}
      </Segments> : null}
      <Segments name="publish-age" label={t('plugins-studio.v5Age')} options={sale ? AGES : AGES.filter(age => age.value !== '19')} value={input.rating} onChange={v => set('rating', v)} />
      {input.rating === '19' ? <p className="oc-sv5m__hint">{t('plugins-publish.adultWorksAreAvailableAsOneTimePurchases')}</p> : null}
      <ul className="oc-sv5m__checks" data-studio="publish-checks">
        {checks.map(check => <li key={check.id} data-ok={check.ok || undefined}>
          <TopIcon name="check" size={13} strokeWidth={2.4} />{check.label}
          {!check.ok && check.preview ? <button type="button" className="oc-sv5m__act" onClick={() => { onClose(); onOpenPreview(); }}>{t('plugins-studio.v5OpenPreview')}</button> : null}
        </li>)}
      </ul>
      <label className="oc-sv5m__consent">
        <input type="checkbox" data-studio="publish-consent" checked={input.consent} onChange={e => set('consent', e.target.checked)} aria-invalid={Boolean(errors.consent) || undefined} />
        <span>{t('plugins-publish.iConfirmTheSourceAndMyRightTo')}</span>
      </label>
      {input.rating === '19' ? <label className="oc-sv5m__consent">
        <input type="checkbox" data-studio="publish-adult-consent" checked={adultOk} onChange={e => setAdultOk(e.target.checked)} aria-invalid={adultError || undefined} />
        <span>{t('plugins-publish.iAgreeToTheAdultContentPublicationTerms')}</span>
      </label> : null}
      {failure ? <p className="oc-sv5m__err" role="alert">{failure}</p> : null}
      <div className="oc-sv5m__foot">
        <button type="button" className="oc-sv5m__skip" onClick={onClose}>{t('plugins-studio.v5Cancel')}</button>
        <button type="submit" className="oc-sv5m__go" data-studio="publish-submit" disabled={busy}>{submitLabel()}</button>
      </div>
    </form>
  </StudioModal>;
}

interface SegmentsProps<T extends string> {
  readonly name: string;
  readonly label: string;
  readonly options: readonly { value: T; label: string }[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly invalid?: boolean;
  readonly children?: ReactNode;
}

function Segments<T extends string>({ name, label, options, value, onChange, invalid = false, children }: SegmentsProps<T>) {
  return <div className="oc-sv5m__opt">
    <small>{label}</small>
    <div className="oc-sv5m__seg" role="radiogroup" aria-label={label} aria-invalid={invalid || undefined} data-studio={name} data-count={options.length}>
      {options.map(option => <button key={option.value} type="button" role="radio" aria-checked={option.value === value} data-value={option.value}
        data-on={option.value === value || undefined} onClick={() => onChange(option.value)}>{t(option.label)}</button>)}
    </div>
    {children}
  </div>;
}

interface GenrePickerProps {
  readonly value: readonly PackGenre[];
  readonly invalid: boolean;
  readonly onChange: (genres: readonly PackGenre[]) => void;
}

/** Genre field of the publish form: the fixed list (same names and order as the Story genre chips), 1 to 2 picked. With 2 picked the rest wait until one is unpicked. */
function GenrePicker({ value, invalid, onChange }: GenrePickerProps) {
  const locale = getLocale();
  const full = value.length >= MAX_PACK_GENRES;
  const label = t('plugins-studio.v5Genre');
  return <div className="oc-sv5m__opt oc-sv5m__opt--genre">
    <small>{label}</small>
    <div>
      <div className="oc-sv5m__genres" role="group" aria-label={label} aria-invalid={invalid || undefined} data-studio="publish-genres">
        {PACK_GENRES.map(genre => {
          const on = value.includes(genre);
          return <button key={genre} type="button" aria-pressed={on} data-value={genre} data-on={on || undefined} disabled={!on && full}
            onClick={() => onChange(on ? value.filter(item => item !== genre) : [...value, genre])}>{packGenreLabel(genre, locale)}</button>;
        })}
      </div>
      <p className={invalid ? 'oc-sv5m__err' : 'oc-sv5m__hint'} data-studio="publish-genre-hint" {...(invalid ? { role: 'alert' } : {})}>
        {t(invalid ? 'plugins-studio.v5GenreRequired' : 'plugins-studio.v5GenreHint')}
      </p>
    </div>
  </div>;
}
