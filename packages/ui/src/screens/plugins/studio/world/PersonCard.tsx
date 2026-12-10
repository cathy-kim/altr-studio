import { useState } from 'react';
import type { Bond, Character } from '@opencharacter/core/studio';
import { t } from '../../../../i18n/index.ts';
import { WorkIcon } from '../work/WorkIcons.tsx';
import { tiesOf } from './world-model.ts';

interface PersonCardProps {
  readonly person: Character;
  readonly characters: readonly Character[];
  readonly bonds: readonly Bond[];
  readonly assetUrl: (path: string) => string | undefined;
  readonly onClose: () => void;
  /** Saves the whole bond list. Absent in view-only mode: the card only lists the ties. */
  readonly onBonds?: ((bonds: Bond[]) => void) | undefined;
}

/** How many ties the card lists before "show more". */
const SHOWN = 6;
const LABEL_MAX = 80;

/** The chosen person's card: their ties, each label editable and removable, and a row to add a tie. */
export function PersonCard({ person, characters, bonds, assetUrl, onClose, onBonds }: PersonCardProps) {
  const [all, setAll] = useState(false);
  const [other, setOther] = useState('');
  const ties = tiesOf(bonds, person.id);
  const byId = new Map(characters.map(c => [c.id, c]));
  const shown = all ? ties : ties.slice(0, SHOWN);
  const face = (c: Character | undefined) => c?.portrait ? assetUrl(c.portrait) : undefined;
  const setLabel = (index: number, label: string) => onBonds?.(bonds.map((b, i) => i === index ? { ...b, label } : b));
  const remove = (index: number) => onBonds?.(bonds.filter((_, i) => i !== index));
  const tied = new Set(ties.map(tie => tie.other));
  const choices = characters.filter(c => c.id !== person.id && !tied.has(c.id));
  const add = () => {
    if (!other) return;
    onBonds?.([...bonds, { a: person.id, b: other, label: t('plugins-world.worldNewRelationLabel') }]);
    setOther('');
  };
  const own = face(person);
  return <aside className="oc-wv-card" data-studio="world-person-card" aria-label={person.name}>
    <div className="oc-wv-card__head">
      <span className="oc-wv-card__face" style={own ? { backgroundImage: `url("${own}")` } : undefined}>{own ? null : person.name.slice(0, 1)}</span>
      <span className="oc-wv-card__who"><b>{person.name}</b><span>{t('plugins-world.worldRelations', { n: ties.length })}</span></span>
      <button type="button" className="oc-sv5-iconbtn" data-studio="world-card-close" aria-label={t('plugins-world.worldClose')} title={t('plugins-world.worldClose')} onClick={onClose}>
        <WorkIcon name="x" size={14} />
      </button>
    </div>
    <ul className="oc-wv-ties">
      {shown.map(tie => {
        const them = byId.get(tie.other);
        const name = them?.name ?? tie.other;
        const src = face(them);
        return <li key={tie.index} className="oc-wv-tie" data-studio="world-tie">
          <span className="oc-wv-tie__face" style={src ? { backgroundImage: `url("${src}")` } : undefined}>{src ? null : name.slice(0, 1)}</span>
          <span className="oc-wv-tie__name">{name}</span>
          {onBonds ? <>
            <LabelInput key={tie.label} label={tie.label} name={name} onCommit={label => setLabel(tie.index, label)} />
            <button type="button" className="oc-sv5-iconbtn oc-wv-tie__x" aria-label={t('plugins-world.worldDeleteRelation', { name })} title={t('plugins-world.worldDeleteRelation', { name })}
              onClick={() => remove(tie.index)}><WorkIcon name="x" size={12} /></button>
          </> : <span className="oc-wv-tie__text">{tie.label}</span>}
        </li>;
      })}
    </ul>
    {ties.length > SHOWN ? <button type="button" className="oc-wv-card__more" data-studio="world-ties-more" onClick={() => setAll(a => !a)}>
      {all ? t('plugins-world.worldFewerRelations') : t('plugins-world.worldMoreRelations', { n: ties.length - SHOWN })}
    </button> : null}
    {onBonds && choices.length ? <div className="oc-wv-card__add">
      <select value={other} aria-label={t('plugins-world.worldPickPerson')} data-studio="world-tie-pick" onChange={e => setOther(e.target.value)}>
        <option value="">{t('plugins-world.worldPickPerson')}</option>
        {choices.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      <button type="button" className="oc-wv-btn" data-studio="world-tie-add" disabled={!other} onClick={add}>
        <WorkIcon name="plus" size={14} />{t('plugins-world.worldAddRelation')}
      </button>
    </div> : null}
  </aside>;
}

/** A tie label edited in place, saved when the field is left or Enter is pressed (not on every key). */
function LabelInput({ label, name, onCommit }: { label: string; name: string; onCommit: (label: string) => void }) {
  const [draft, setDraft] = useState(label);
  const commit = () => { const next = draft.trim(); if (next && next !== label) onCommit(next); else setDraft(label); };
  return <input className="oc-wv-tie__label" value={draft} maxLength={LABEL_MAX} aria-label={t('plugins-world.worldRelationLabelOf', { name })}
    onChange={e => setDraft(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}
