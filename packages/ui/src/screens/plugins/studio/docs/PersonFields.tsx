import type { Character } from '@opencharacter/core/studio';
import { useState, type ReactNode } from 'react';
import { t, useI18n } from '../../../../i18n/index.ts';
import { autosaveLabel, useAutosave } from '../../notion/useAutosave.ts';
import {
  applyForm, clearField, INTIMACY_LISTS, isEmptyField, LEAVE_LISTS, LEAVE_TEXTS, LINE_KEYS, PACES, PERSON_KEYS, personIssue, personLabelKey, REACTS, TEMPERS, TEXT_KEYS, toForm,
  type IntimacyForm, type KeyedRow, type LeaveForm, type PersonForm, type PersonKey, type TraitRow,
} from '../state/person-fields.ts';

interface PersonFieldsProps {
  readonly character: Character;
  /** Everyone in the work, to name the other side of a relationship or greeting. */
  readonly characters: readonly Character[];
  /** Saves the person: the function rewrites the changed fields onto the latest saved character. Throws on failure. */
  readonly onSave: (apply: (character: Character) => Character) => Promise<void>;
  readonly delay?: number;
  readonly readOnly?: boolean;
}

const cap = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const isLine = (key: PersonKey): key is typeof LINE_KEYS[number] => (LINE_KEYS as readonly string[]).includes(key);
const isText = (key: PersonKey): key is typeof TEXT_KEYS[number] => (TEXT_KEYS as readonly string[]).includes(key);
/** Rows enough to show the whole text without an inner scroll: a long line wraps at about 70 characters. */
const rowsOf = (text: string) => Math.min(24, Math.max(2, text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 70)), 0)));

/**
 * A person's ALTR fields in the docs tab, under the persona: each field with a value is its own section,
 * the empty ones wait in one folded "add field" row, so a person without them looks as before. Saved automatically.
 */
export function PersonFields({ character, characters, onSave, delay, readOnly = false }: PersonFieldsProps) {
  useI18n();
  const [base, setBase] = useState(() => toForm(character));
  const [form, setForm] = useState(base);
  const [opened, setOpened] = useState<ReadonlySet<PersonKey>>(new Set());
  const [revision, setRevision] = useState(0);
  const [source, setSource] = useState(character);
  const dirty = form !== base;
  // The person was saved, reloaded or restored elsewhere: follow it unless the writer has unsaved edits here.
  if (character !== source) {
    setSource(character);
    if (!dirty) { const next = toForm(character); setBase(next); setForm(next); }
  }
  // The renderer does not bundle zod: the same rules as CharacterSchema, checked by hand (person-fields.test.ts compares them).
  const bad = personIssue(applyForm(character, base, form));
  const autosave = useAutosave({
    dirty, revision, delay, disabled: readOnly,
    invalid: bad ? t('plugins-studio.v5PersonInvalid', { field: t(personLabelKey(bad)) }) : undefined,
    save: async () => {
      const sentBase = base, sent = form;
      await onSave(current => applyForm(current, sentBase, sent));
      setBase(sent);
    },
  });
  const change = (patch: Partial<PersonForm>) => { setForm(prev => ({ ...prev, ...patch })); setRevision(r => r + 1); };
  const flush = () => { void autosave.flush(); };
  const shown = PERSON_KEYS.filter(key => opened.has(key) || !isEmptyField(form, key));
  const hidden = PERSON_KEYS.filter(key => !shown.includes(key));
  const open = (key: PersonKey) => setOpened(prev => new Set(prev).add(key));
  const remove = (key: PersonKey) => {
    setOpened(prev => { const next = new Set(prev); next.delete(key); return next; });
    change(clearField(form, key));
  };
  const others = characters.filter(c => c.id !== character.id);
  const listId = 'oc-sv5-person-ids-' + character.id;
  const message = (autosave.status === 'invalid' || autosave.status === 'error') && autosave.message;

  const editor = (key: PersonKey): ReactNode => {
    const label = t(personLabelKey(key));
    if (isLine(key)) return <input className="oc-sv5-items__name oc-sv5-person__line" aria-label={label} value={form[key]} maxLength={80} readOnly={readOnly}
      onChange={e => change({ [key]: e.target.value })} onBlur={flush} />;
    if (isText(key)) return <textarea className="oc-sv5-docs__text" aria-label={label} value={form[key]} rows={rowsOf(form[key])} readOnly={readOnly}
      onChange={e => change({ [key]: e.target.value })} onBlur={flush} />;
    if (key === 'age') return <input className="oc-sv5-items__name oc-sv5-person__num" type="number" inputMode="numeric" min={18} max={120} step={1} aria-label={label}
      value={form.age} readOnly={readOnly} onChange={e => change({ age: e.target.value })} onBlur={flush} />;
    if (key === 'traits') return <Traits rows={form.traits} readOnly={readOnly} onRows={traits => change({ traits })} onBlur={flush} />;
    if (key === 'relations' || key === 'castGreetings') return <Keyed rows={form[key]} keyLabel={t('plugins-studio.v5PersonOtherId')} list={listId} readOnly={readOnly}
      name={id => characters.find(c => c.id === id)?.name} maxLength={key === 'relations' ? 200 : undefined} onRows={rows => change({ [key]: rows })} onBlur={flush} />;
    if (key === 'leave') return <Leave value={form.leave} readOnly={readOnly} onValue={leave => change({ leave })} onBlur={flush} />;
    return <Intimacy value={form.intimacy} readOnly={readOnly} onValue={intimacy => change({ intimacy })} onBlur={flush} />;
  };

  return <div className="oc-sv5-person" data-studio="person-fields" data-person={character.id}>
    {others.length ? <datalist id={listId}>{others.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</datalist> : null}
    {shown.length || dirty || message ? <span className="oc-sv5-docs__status oc-sv5-person__status" data-studio="person-status" data-status={autosave.status} role="status">
      {message || autosaveLabel(autosave.status)}</span> : null}
    {shown.map(key => <section key={key} className="oc-sv5-person__field" data-studio="person-field" data-field={key} data-invalid={bad === key || undefined}>
      <div className="oc-sv5-items__head">
        <h5>{t(personLabelKey(key))}</h5>
        {readOnly ? null : <button type="button" className="oc-sv5-items__add oc-sv5-person__drop" aria-label={t('plugins-studio.v5PersonRemoveField', { field: t(personLabelKey(key)) })}
          onClick={() => remove(key)}>×</button>}
      </div>
      {editor(key)}
    </section>)}
    {readOnly || !hidden.length ? null : <details className="oc-sv5-person__add" data-studio="person-add">
      <summary>+ {t('plugins-studio.v5PersonAdd')}</summary>
      <div className="oc-sv5-person__chips">
        {hidden.map(key => <button key={key} type="button" className="oc-sv5-items__add" data-studio="person-add-field" data-field={key} onClick={() => open(key)}>
          + {t(personLabelKey(key))}</button>)}
      </div>
    </details>}
  </div>;
}

function RemoveRow({ onClick }: { onClick: () => void }) {
  return <button type="button" className="oc-sv5-items__remove" aria-label={t('plugins-studio.v5PersonRemoveRow')} onClick={onClick}>×</button>;
}

function AddRow({ onClick }: { onClick: () => void }) {
  return <button type="button" className="oc-sv5-items__add" data-studio="person-add-row" onClick={onClick}>+ {t('plugins-studio.v5PersonAddRow')}</button>;
}

function Traits({ rows, readOnly, onRows, onBlur }: { rows: TraitRow[]; readOnly: boolean; onRows: (rows: TraitRow[]) => void; onBlur: () => void }) {
  const set = (index: number, patch: Partial<TraitRow>) => onRows(rows.map((row, i) => i === index ? { ...row, ...patch } : row));
  const add = () => {
    const taken = new Set(rows.map(row => row.id));
    let n = rows.length + 1;
    while (taken.has('trait-' + n)) n += 1;
    onRows([...rows, { id: 'trait-' + n, name: '', low: '', high: '', value: '50' }]);
  };
  return <>
    <ul className="oc-sv5-items__list">
      {rows.map((row, index) => <li key={row.id + index} className="oc-sv5-items__row oc-sv5-person__trait" data-studio="person-trait">
        <input className="oc-sv5-items__name" aria-label={t('plugins-studio.v5PersonTraitName')} placeholder={t('plugins-studio.v5PersonTraitName')} value={row.name} readOnly={readOnly}
          onChange={e => set(index, { name: e.target.value })} onBlur={onBlur} />
        <span className="oc-sv5-person__ends">
          <input className="oc-sv5-items__field" aria-label={t('plugins-studio.v5PersonTraitLow')} placeholder={t('plugins-studio.v5PersonTraitLow')} value={row.low} readOnly={readOnly}
            onChange={e => set(index, { low: e.target.value })} onBlur={onBlur} />
          <input className="oc-sv5-items__field oc-sv5-person__num" type="number" min={0} max={100} aria-label={t('plugins-studio.v5PersonTraitValue')} value={row.value} readOnly={readOnly}
            onChange={e => set(index, { value: e.target.value })} onBlur={onBlur} />
          <input className="oc-sv5-items__field" aria-label={t('plugins-studio.v5PersonTraitHigh')} placeholder={t('plugins-studio.v5PersonTraitHigh')} value={row.high} readOnly={readOnly}
            onChange={e => set(index, { high: e.target.value })} onBlur={onBlur} />
        </span>
        {readOnly ? null : <RemoveRow onClick={() => onRows(rows.filter((_, i) => i !== index))} />}
      </li>)}
    </ul>
    {readOnly || rows.length >= 8 ? null : <AddRow onClick={add} />}
  </>;
}

function Keyed({ rows, keyLabel, list, name, maxLength, readOnly, onRows, onBlur }: {
  rows: KeyedRow[]; keyLabel: string; list?: string | undefined; name?: ((key: string) => string | undefined) | undefined; maxLength?: number | undefined;
  readOnly: boolean; onRows: (rows: KeyedRow[]) => void; onBlur: () => void;
}) {
  const set = (index: number, patch: Partial<KeyedRow>) => onRows(rows.map((row, i) => i === index ? { ...row, ...patch } : row));
  return <>
    <ul className="oc-sv5-items__list">
      {rows.map((row, index) => {
        const who = name?.(row.key.trim());
        // A saved row reads by the person's name when the work has them, else by its id in muted text. A row just added picks its id.
        return <li key={index} className="oc-sv5-items__row" data-studio="person-row" data-key={row.key}>
          {row.fresh ? <span className="oc-sv5-person__ends">
            <input className="oc-sv5-items__name" aria-label={keyLabel} placeholder={keyLabel} value={row.key} list={list} readOnly={readOnly}
              onChange={e => set(index, { key: e.target.value })} onBlur={onBlur} />
            {who ? <span className="oc-sv5-items__field">{who}</span> : null}
          </span> : <span className={'oc-sv5-person__who' + (who ? '' : ' oc-sv5-person__who--id')} data-studio="person-row-who" data-known={who ? 'true' : 'false'}
            {...(who ? { title: row.key } : {})}>{who ?? row.key}</span>}
          <textarea className="oc-sv5-docs__text" aria-label={(who ?? row.key) + ' · ' + t('plugins-studio.v5PersonLine')} value={row.text} rows={rowsOf(row.text)} maxLength={maxLength} readOnly={readOnly}
            onChange={e => set(index, { text: e.target.value })} onBlur={onBlur} />
          {readOnly ? null : <RemoveRow onClick={() => onRows(rows.filter((_, i) => i !== index))} />}
        </li>;
      })}
    </ul>
    {readOnly ? null : <AddRow onClick={() => onRows([...rows, { key: '', text: '', fresh: true }])} />}
  </>;
}

function Choice<T extends string>({ label, value, values, prefix, readOnly, onValue }: { label: string; value: '' | T; values: readonly T[]; prefix: string; readOnly: boolean; onValue: (value: '' | T) => void }) {
  return <label className="oc-sv5-person__sub">
    <span>{label}</span>
    <select className="oc-sv5-items__field" value={value} disabled={readOnly} onChange={e => onValue(e.target.value as '' | T)}>
      <option value="">{t('plugins-studio.v5PersonUnset')}</option>
      {values.map(v => <option key={v} value={v}>{t('plugins-studio.' + prefix + cap(v))}</option>)}
    </select>
  </label>;
}

function Lines({ label, value, hint, readOnly, onValue, onBlur }: { label: string; value: string; hint?: boolean; readOnly: boolean; onValue: (value: string) => void; onBlur: () => void }) {
  return <label className="oc-sv5-person__sub">
    <span>{label}</span>
    <textarea className="oc-sv5-docs__text" value={value} rows={rowsOf(value)} placeholder={hint ? t('plugins-studio.v5PersonLinesHint') : undefined} readOnly={readOnly}
      onChange={e => onValue(e.target.value)} onBlur={onBlur} />
  </label>;
}

function Leave({ value, readOnly, onValue, onBlur }: { value: LeaveForm; readOnly: boolean; onValue: (value: LeaveForm) => void; onBlur: () => void }) {
  return <div className="oc-sv5-person__group">
    <Choice label={t('plugins-studio.v5PersonTemper')} value={value.temper} values={TEMPERS} prefix="v5PersonTemper" readOnly={readOnly} onValue={temper => onValue({ ...value, temper })} />
    {LEAVE_LISTS.map(k => <Lines key={k} label={t('plugins-studio.v5Person' + cap(k))} value={value[k]} hint readOnly={readOnly} onValue={v => onValue({ ...value, [k]: v })} onBlur={onBlur} />)}
    {LEAVE_TEXTS.map(k => <Lines key={k} label={t('plugins-studio.v5Person' + cap(k))} value={value[k]} readOnly={readOnly} onValue={v => onValue({ ...value, [k]: v })} onBlur={onBlur} />)}
  </div>;
}

function Intimacy({ value, readOnly, onValue, onBlur }: { value: IntimacyForm; readOnly: boolean; onValue: (value: IntimacyForm) => void; onBlur: () => void }) {
  return <div className="oc-sv5-person__group">
    <Choice label={t('plugins-studio.v5PersonPace')} value={value.pace} values={PACES} prefix="v5PersonPace" readOnly={readOnly} onValue={pace => onValue({ ...value, pace })} />
    <Choice label={t('plugins-studio.v5PersonReact')} value={value.react} values={REACTS} prefix="v5PersonReact" readOnly={readOnly} onValue={react => onValue({ ...value, react })} />
    {INTIMACY_LISTS.map(k => <Lines key={k} label={t('plugins-studio.v5Person' + cap(k))} value={value[k]} hint readOnly={readOnly} onValue={v => onValue({ ...value, [k]: v })} onBlur={onBlur} />)}
    <div className="oc-sv5-person__sub">
      <span>{t('plugins-studio.v5PersonHint')}</span>
      <Keyed rows={value.hint} keyLabel={t('plugins-studio.v5PersonHintLang')} readOnly={readOnly} onRows={hint => onValue({ ...value, hint })} onBlur={onBlur} />
    </div>
  </div>;
}
