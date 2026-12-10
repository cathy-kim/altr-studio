import { useState } from 'react';
import type { LoreEntry, Story } from '@opencharacter/core/studio';
import { t } from '../../../../i18n/index.ts';
import { autosaveLabel, useAutosave } from '../../notion/useAutosave.ts';
import { WorkIcon } from '../work/WorkIcons.tsx';
import { freshId, loreCategories } from './world-model.ts';
import './lists.css';

export type WorldList = 'lore' | 'timeline' | 'factions' | 'places';
export const WORLD_LISTS: readonly WorldList[] = ['lore', 'timeline', 'factions', 'places'];
const LIST_LABEL: Record<WorldList, string> = {
  lore: 'plugins-world.worldTabLore', timeline: 'plugins-world.worldTabTimeline', factions: 'plugins-world.worldTabFactions', places: 'plugins-world.worldTabPlaces',
};

type Timeline = NonNullable<Story['timeline']>;
type Factions = NonNullable<Story['factions']>;
type Places = NonNullable<Story['places']>;

export interface WorldListsEdit {
  /** Saves one lore entry (or adds it when its id is new). Rejects when the save fails. */
  readonly lore: (entry: LoreEntry) => Promise<void>;
  readonly timeline: (items: Timeline) => void;
  readonly factions: (items: Factions) => void;
  readonly places: (items: Places) => void;
}

interface WorldListsProps {
  readonly lore: readonly LoreEntry[];
  readonly story: Story | undefined;
  readonly list: WorldList;
  readonly onList: (list: WorldList) => void;
  /** Absent in view-only mode: lists are read, never edited. */
  readonly edit?: WorldListsEdit | undefined;
  /** Autosave wait for lore (ms). */
  readonly delay?: number;
}

/** The right side of the world tab: lore by category, timeline, factions and places, each edited in place. */
export function WorldLists({ lore, story, list, onList, edit, delay }: WorldListsProps) {
  const counts: Record<WorldList, number> = { lore: lore.length, timeline: story?.timeline?.length ?? 0, factions: story?.factions?.length ?? 0, places: story?.places?.length ?? 0 };
  return <div className="oc-wl" data-studio="world-lists">
    <div className="oc-wl__tabs" role="tablist">
      {WORLD_LISTS.map(id => <button key={id} type="button" role="tab" aria-selected={id === list} data-on={id === list || undefined} data-studio="world-list-tab" data-list={id}
        onClick={() => onList(id)}>{t(LIST_LABEL[id])}<span className="oc-wl__n">{counts[id]}</span></button>)}
    </div>
    <div className="oc-wl__body" role="tabpanel">
      {list === 'lore' ? <LoreList lore={lore} edit={edit} delay={delay} /> : null}
      {list === 'timeline' ? <Rows items={story?.timeline ?? []} fields={['date', 'title']} prefix="event" fresh={{ date: '?', title: t('plugins-world.worldNewEvent') }}
        labels={{ date: t('plugins-world.worldEventDate'), title: t('plugins-world.worldEventTitle') }} onItems={edit?.timeline} /> : null}
      {list === 'factions' ? <Rows items={story?.factions ?? []} fields={['name']} prefix="faction" fresh={{ name: t('plugins-world.worldNewFaction') }}
        labels={{ name: t('plugins-world.worldName') }} onItems={edit?.factions} /> : null}
      {list === 'places' ? <Rows items={story?.places ?? []} fields={['name']} prefix="place" fresh={{ name: t('plugins-world.worldNewPlace'), x: 47, y: 47 }}
        labels={{ name: t('plugins-world.worldName') }} onItems={edit?.places} /> : null}
    </div>
  </div>;
}

function Empty({ title, body, onAdd }: { title: string; body?: string; onAdd?: (() => void) | undefined }) {
  return <div className="oc-wl__empty" data-studio="world-list-empty">
    <b>{title}</b>{body ? <span>{body}</span> : null}
    {onAdd ? <button type="button" className="oc-wv-btn" onClick={onAdd}><WorkIcon name="plus" size={14} />{t('plugins-world.worldAddEntry')}</button> : null}
  </div>;
}

function LoreList({ lore, edit, delay }: { lore: readonly LoreEntry[]; edit?: WorldListsEdit | undefined; delay?: number | undefined }) {
  const uncategorized = t('plugins-world.worldUncategorized');
  const [query, setQuery] = useState('');
  const [openCats, setOpenCats] = useState<ReadonlySet<string> | null>(null);
  const [openEntry, setOpenEntry] = useState<string | null>(null);
  const q = query.trim().toLowerCase();
  const shown = q ? lore.filter(l => l.keys.some(k => k.toLowerCase().includes(q)) || l.content.toLowerCase().includes(q)) : lore;
  const cats = loreCategories(shown, uncategorized);
  const isOpen = (cat: string) => q !== '' || (openCats ? openCats.has(cat) : cat === cats[0]?.category);
  const toggle = (cat: string) => setOpenCats(prev => {
    const next = new Set(prev ?? (cats[0] ? [cats[0].category] : []));
    if (next.has(cat)) next.delete(cat); else next.add(cat);
    return next;
  });
  const add = (category: string) => {
    if (!edit) return;
    const id = freshId('lore', lore.map(l => l.id));
    const name = t('plugins-world.worldNewLore');
    void edit.lore({ id, keys: [name], content: name, ...(category !== uncategorized ? { extensions: { category } } : {}) }).then(() => setOpenEntry(id), () => undefined);
  };
  if (!lore.length) return <Empty title={t('plugins-world.worldEmptyLoreTitle')} body={t('plugins-world.worldEmptyLoreBody')} onAdd={edit ? () => add(uncategorized) : undefined} />;
  return <>
    <input className="oc-wl__search" type="search" value={query} placeholder={t('plugins-world.worldSearchLore')} aria-label={t('plugins-world.worldSearchLore')} onChange={e => setQuery(e.target.value)} />
    {cats.map(({ category, entries }) => <section key={category} className="oc-wl__cat" data-studio="world-lore-category">
      <div className="oc-wl__cathead">
        <button type="button" aria-expanded={isOpen(category)} onClick={() => toggle(category)}>
          <WorkIcon name={isOpen(category) ? 'chevronDown' : 'chevronRight'} size={14} /><b>{category}</b><span className="oc-wl__n">{entries.length}</span>
        </button>
        {edit ? <button type="button" className="oc-sv5-iconbtn" aria-label={t('plugins-world.worldAddEntryIn', { category })} title={t('plugins-world.worldAddEntryIn', { category })}
          onClick={() => add(category)}><WorkIcon name="plus" size={14} /></button> : null}
      </div>
      {isOpen(category) ? entries.map(entry => entry.id === openEntry && edit
        ? <LoreEditor key={entry.id} entry={entry} category={category} onSave={edit.lore} delay={delay} onClose={() => setOpenEntry(null)} />
        : <button key={entry.id} type="button" className="oc-wl__item" data-studio="world-lore" data-entry={entry.id} disabled={!edit} onClick={() => setOpenEntry(entry.id)}>
          <span className="oc-wl__itemhead"><b>{entry.keys[0] ?? entry.id}</b><span>{category}</span></span>
          <span className="oc-wl__peek">{entry.content}</span>
        </button>) : null}
    </section>)}
  </>;
}

/** One lore entry open for editing: its keywords and content, saved a moment after typing stops. */
function LoreEditor({ entry, category, onSave, delay, onClose }: { entry: LoreEntry; category: string; onSave: (entry: LoreEntry) => Promise<void>; delay?: number | undefined; onClose: () => void }) {
  const [keys, setKeys] = useState(entry.keys.join(', '));
  const [content, setContent] = useState(entry.content);
  const [saved, setSaved] = useState({ keys: entry.keys.join(', '), content: entry.content });
  const [revision, setRevision] = useState(0);
  const parsedKeys = keys.split(',').map(k => k.trim()).filter(Boolean);
  const autosave = useAutosave({
    dirty: keys !== saved.keys || content !== saved.content,
    invalid: !parsedKeys.length || !content.trim() ? t('plugins-world.worldEmptyList') : undefined,
    revision, ...(delay !== undefined ? { delay } : {}),
    save: async () => {
      const sent = { keys, content };
      await onSave({ ...entry, keys: parsedKeys, content });
      setSaved(sent);
    },
  });
  const change = (set: (v: string) => void) => (e: { target: { value: string } }) => { set(e.target.value); setRevision(r => r + 1); };
  return <div className="oc-wl__item oc-wl__item--open" data-studio="world-lore-editor" data-entry={entry.id}
    onKeyDown={e => { if (e.key === 'Escape') { void autosave.flush().then(ok => { if (ok) onClose(); }); } }}>
    <span className="oc-wl__itemhead"><b>{parsedKeys[0] ?? entry.id}</b><span>{category}</span></span>
    <input className="oc-wl__keys" value={keys} aria-label={t('plugins-world.worldLoreKeys')} onChange={change(setKeys)} />
    <textarea className="oc-wl__text" value={content} rows={5} aria-label={t('plugins-world.worldLoreContent')} autoFocus onChange={change(setContent)} onBlur={() => { void autosave.flush(); }} />
    <span className="oc-wl__foot"><span data-studio="world-lore-status" data-status={autosave.status}>{autosave.status === 'saved' && revision === 0 ? t('plugins-world.worldAutosaveHint') : autosaveLabel(autosave.status)}</span>
      <button type="button" onClick={() => { void autosave.flush().then(ok => { if (ok) onClose(); }); }}>{t('plugins-world.worldClose')}</button></span>
  </div>;
}

type Row = { id: string } & Record<string, unknown>;

/** A list whose rows are a few text fields, saved when a field is left. New rows get a fresh id; rows can be removed. */
function Rows<T extends Row>({ items, fields, prefix, fresh, labels, onItems }: {
  items: readonly T[]; fields: readonly (keyof T & string)[]; prefix: string; fresh: Omit<T, 'id'>; labels: Record<string, string>; onItems?: ((items: T[]) => void) | undefined;
}) {
  const add = () => onItems?.([...items, { ...fresh, id: freshId(prefix, items.map(i => i.id)) } as T]);
  if (!items.length) return <Empty title={t('plugins-world.worldEmptyList')} onAdd={onItems ? add : undefined} />;
  return <>
    <ul className="oc-wl__rows">
      {items.map((item, index) => <li key={item.id} className="oc-wl__row" data-studio="world-row" data-row={item.id}>
        {fields.map(field => onItems
          ? <Cell key={field + String(item[field])} value={String(item[field] ?? '')} label={labels[field] ?? field} wide={field !== 'date'}
            onCommit={value => onItems(items.map((it, i) => i === index ? { ...it, [field]: value } : it))} />
          : <span key={field} className={field === 'date' ? 'oc-wl__date' : 'oc-wl__cell'}>{String(item[field] ?? '')}</span>)}
        {onItems ? <button type="button" className="oc-sv5-iconbtn" aria-label={t('plugins-world.worldDeleteItem', { name: String(item[fields[fields.length - 1]!] ?? item.id) })}
          onClick={() => onItems(items.filter((_, i) => i !== index))}><WorkIcon name="x" size={12} /></button> : null}
      </li>)}
    </ul>
    {onItems ? <button type="button" className="oc-wv-btn oc-wl__add" onClick={add}><WorkIcon name="plus" size={14} />{t('plugins-world.worldAddEntry')}</button> : null}
  </>;
}

function Cell({ value, label, wide, onCommit }: { value: string; label: string; wide: boolean; onCommit: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  const commit = () => { const next = draft.trim(); if (next && next !== value) onCommit(next); else setDraft(value); };
  return <input className={wide ? 'oc-wl__cell' : 'oc-wl__date'} value={draft} aria-label={label}
    onChange={e => setDraft(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}
