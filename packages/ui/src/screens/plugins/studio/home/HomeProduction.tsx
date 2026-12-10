import {
  changeFormat, changeGenre, countLabel, formatLabel, genreLabel, genreReason, imageSourceLabel, IMAGE_SOURCES, openingLabel, PRODUCTION_FIELDS,
  PRODUCTION_FORMATS, PRODUCTION_GENRES, relationsLabel, setCount, speechLabel, addressLabel, tropeLabel,
  type ProductionField, type ProductionGenre, type ProductionSpec,
} from '@opencharacter/core/studio';
import { useState } from 'react';
import { getLocale, t } from '../../../../i18n/index.ts';
import '../chat/chat.css';

interface HomeProductionProps {
  /** The sentence the writer sent; the card stands as the next turn under it. */
  readonly text: string;
  readonly spec: ProductionSpec;
  readonly onChange: (spec: ProductionSpec) => void;
  readonly onConfirm: () => void;
  /** Closes the card (the home); the work screen's create card has no cancel. */
  readonly onCancel?: () => void;
  readonly busy?: boolean;
  /** Repeat the sent sentence above the card (the home). The work screen's create card already shows it as the request bubble. */
  readonly said?: boolean;
}

/**
 * The production settings card: right after the writer sends what to make, it shows the format's defaults and the
 * genre's suggestions. The writer edits them and confirms; the confirmed settings go with the create request.
 * The root carries oc-sv5c so the card takes the chat panel's question card look (chat.css scopes it there).
 */
export function HomeProduction({ text, spec, onChange, onConfirm, onCancel, busy = false, said = true }: HomeProductionProps) {
  const locale = getLocale();
  const fields = PRODUCTION_FIELDS[spec.format];
  return <section className="oc-sv5h-ask oc-sv5c oc-sv5h-prod" data-studio="home-production" data-format={spec.format} aria-label={t('plugins-studio.v5ProdTitle')}>
    {said ? <p className="oc-sv5h-prod__said" data-studio="home-production-said">{text}</p> : null}
    <div className="oc-sv5c-qcard">
      <div className="oc-sv5c-qcard__head"><b>{t('plugins-studio.v5ProdTitle')}</b><span>{t('plugins-studio.v5ProdHint')}</span></div>

      <div className="oc-sv5h-prod__row" role="group" aria-label={t('plugins-studio.v5ProdFormat')}>
        <span className="oc-sv5h-prod__label">{t('plugins-studio.v5ProdFormat')}</span>
        {PRODUCTION_FORMATS.map(format => <button key={format} type="button" className="oc-sv5h-prod__seg" data-studio="home-production-format" data-value={format}
          aria-pressed={spec.format === format} onClick={() => onChange(changeFormat(spec, format))}>{formatLabel(format, locale)}</button>)}
      </div>

      <label className="oc-sv5h-prod__row">
        <span className="oc-sv5h-prod__label">{t('plugins-studio.v5ProdGenre')}</span>
        <select className="oc-sv5h-prod__input" data-studio="home-production-genre" value={spec.genre}
          onChange={e => onChange(changeGenre(spec, e.target.value as ProductionGenre))}>
          {PRODUCTION_GENRES.map(genre => <option key={genre} value={genre}>{genreLabel(genre, locale)}</option>)}
        </select>
      </label>

      <div className="oc-sv5h-prod__grid" role="group" aria-label={t('plugins-studio.v5ProdAmount')}>
        {fields.map(field => <label key={field.key} className="oc-sv5h-prod__num">
          <span>{countLabel(field.key, spec.format, locale)}</span>
          <CountInput field={field} value={spec.counts[field.key]} onCommit={value => onChange(setCount(spec, field.key, value))} />
        </label>)}
      </div>
      {spec.greetingLength ? <p className="oc-sv5h-prod__meta">{t('plugins-studio.v5ProdGreeting', { min: spec.greetingLength.min, max: spec.greetingLength.max })}</p> : null}

      <div className="oc-sv5h-prod__row" role="group" aria-label={t('plugins-studio.v5ProdImageSource')}>
        <span className="oc-sv5h-prod__label">{t('plugins-studio.v5ProdImageSource')}</span>
        {IMAGE_SOURCES.map(source => <button key={source} type="button" className="oc-sv5h-prod__seg" data-studio="home-production-source" data-value={source}
          aria-pressed={spec.imageSource === source} onClick={() => onChange({ ...spec, imageSource: source })}>{imageSourceLabel(source, locale)}</button>)}
      </div>

      <label className="oc-sv5h-prod__row">
        <span className="oc-sv5h-prod__label">{t('plugins-studio.v5ProdVoice')}</span>
        <input type="checkbox" data-studio="home-production-voice" checked={spec.voice} onChange={e => onChange({ ...spec, voice: e.target.checked })} />
      </label>
      <p className="oc-sv5h-prod__meta"><span className="oc-sv5h-prod__label">{t('plugins-studio.v5ProdRelations')}</span>{relationsLabel(spec.relations, locale)}</p>

      <div className="oc-sv5h-prod__suggest" data-studio="home-production-suggest">
        <span className="oc-sv5h-prod__label">{t('plugins-studio.v5ProdSuggest')}<em>{t('plugins-studio.v5ProdSuggested')}</em></span>
        <div className="oc-sv5h-prod__chips">
          {spec.tropes.map(slug => <span key={slug} className="oc-sv5h-prod__chip">{tropeLabel(slug, locale)}</span>)}
          <span className="oc-sv5h-prod__chip">{speechLabel(spec.speech, locale)}</span>
          <span className="oc-sv5h-prod__chip">{addressLabel(spec.address, locale)}</span>
          <span className="oc-sv5h-prod__chip">{openingLabel(spec.opening, locale)}</span>
        </div>
        <small data-studio="home-production-reason">{genreReason(spec.genre, locale)}</small>
      </div>

      <div className="oc-sv5c-qcard__foot">
        {onCancel ? <button type="button" data-studio="home-production-cancel" onClick={onCancel}>{t('plugins-studio.v5Cancel')}</button> : null}
        <button type="button" className="oc-sv5h-prod__confirm" data-studio="home-production-confirm" disabled={busy} onClick={onConfirm}>{t('plugins-studio.v5ProdConfirm')}</button>
      </div>
    </div>
  </section>;
}

/** A count box: the typed text stays as typed, a whole number inside the range is applied, and leaving the box shows the applied value. */
function CountInput({ field, value, onCommit }: { readonly field: ProductionField; readonly value: number; readonly onCommit: (value: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  return <input type="number" inputMode="numeric" className="oc-sv5h-prod__input" data-studio="home-production-count" data-key={field.key}
    min={field.min} max={field.max} step={1} value={typed ?? String(value)}
    onChange={e => {
      const text = e.target.value;
      setTyped(text);
      const next = Number(text);
      if (text.trim() && Number.isInteger(next) && next >= field.min && next <= field.max) onCommit(next);
    }}
    onBlur={() => setTyped(null)} />;
}
