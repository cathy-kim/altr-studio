import type { Item } from '@opencharacter/core/studio';
import { useState } from 'react';
import { t, useI18n } from '../../../../i18n/index.ts';
import { autosaveLabel, useAutosave } from '../../notion/useAutosave.ts';

interface ItemsEditorProps {
  readonly items: readonly Item[];
  /** Saves the whole list (story.items). Throws on failure; the status then shows the error. */
  readonly onSave: (items: Item[]) => Promise<void>;
  /** Wait after the last keystroke before saving (ms). */
  readonly delay?: number;
  readonly readOnly?: boolean;
}

/** A new item's id: story.items ids are lowercase letters, digits and hyphens, and stay put when the name changes. */
function newItemId(taken: ReadonlySet<string>): string {
  for (;;) {
    const id = 'item-' + globalThis.crypto.randomUUID().slice(0, 8);
    if (!taken.has(id)) return id;
  }
}

/** Trims the name (the pack schema trims it, so the saved story must match the disk) and drops emptied optional fields. */
function tidy(item: Item): Item {
  const { name, description, effect, ...rest } = item;
  return { ...rest, name: name.trim(), ...(description?.trim() ? { description } : {}), ...(effect?.trim() ? { effect } : {}) };
}

/** The items of a story (story.items), edited in place in the docs tab: add, rename, describe and delete, saved automatically. */
export function ItemsEditor({ items, onSave, delay, readOnly = false }: ItemsEditorProps) {
  useI18n();
  const [list, setList] = useState<readonly Item[]>(items);
  const [saved, setSaved] = useState<readonly Item[]>(items);
  const [revision, setRevision] = useState(0);
  const [source, setSource] = useState(items);
  const dirty = list !== saved;
  // The story was reloaded, restored or saved elsewhere: show the new items unless the writer has unsaved edits.
  if (items !== source) {
    setSource(items);
    // Our own save comes back trimmed: keep what the writer typed when it is the same list.
    if (!dirty && JSON.stringify(items) !== JSON.stringify(list.map(tidy))) { setList(items); setSaved(items); }
  }
  const autosave = useAutosave({
    dirty,
    revision,
    delay,
    disabled: readOnly,
    invalid: list.some(item => !item.name.trim()) ? t('plugins-studio.v5ItemNameRequired') : undefined,
    save: async () => {
      const sent = list;
      await onSave(sent.map(tidy));
      setSaved(sent);
    },
  });
  const change = (next: readonly Item[]) => { setList(next); setRevision(r => r + 1); };
  const update = (id: string, patch: Partial<Item>) => change(list.map(item => item.id === id ? { ...item, ...patch } : item));
  const add = () => change([...list, { id: newItemId(new Set(list.map(item => item.id))), name: t('plugins-studio.v5ItemNew') }]);
  const remove = (id: string) => change(list.filter(item => item.id !== id));
  const flush = () => { void autosave.flush(); };
  const showMessage = (autosave.status === 'invalid' || autosave.status === 'error') && autosave.message;

  return <section className="oc-sv5-docs__section oc-sv5-items" data-studio="items" aria-labelledby="oc-sv5-items-title">
    <div className="oc-sv5-items__head">
      <h4 id="oc-sv5-items-title">{t('plugins-studio.v5Items')}</h4>
      <span className="oc-sv5-docs__status" data-studio="items-status" data-status={autosave.status} role="status">
        {showMessage ? autosave.message : autosaveLabel(autosave.status)}
      </span>
    </div>
    {list.length ? <ul className="oc-sv5-items__list" aria-labelledby="oc-sv5-items-title">
      {list.map(item => <li key={item.id} className="oc-sv5-items__row" data-studio="item" data-item={item.id}>
        <input className="oc-sv5-items__name" aria-label={t('plugins-studio.v5ItemName')} value={item.name} maxLength={40} readOnly={readOnly}
          onChange={e => update(item.id, { name: e.target.value })} onBlur={flush} />
        <input className="oc-sv5-items__field" aria-label={t('plugins-studio.v5ItemEffect')} placeholder={t('plugins-studio.v5ItemEffect')} value={item.effect ?? ''}
          maxLength={200} readOnly={readOnly} onChange={e => update(item.id, { effect: e.target.value })} onBlur={flush} />
        <textarea className="oc-sv5-docs__text" aria-label={t('plugins-studio.v5ItemDescription')} placeholder={t('plugins-studio.v5ItemDescription')}
          value={item.description ?? ''} maxLength={500} rows={2} readOnly={readOnly} onChange={e => update(item.id, { description: e.target.value })} onBlur={flush} />
        {readOnly ? null : <button type="button" className="oc-sv5-items__remove" aria-label={t('plugins-studio.v5ItemRemove', { name: item.name })}
          onClick={() => remove(item.id)}>×</button>}
      </li>)}
    </ul> : <p className="oc-sv5-items__empty">{t('plugins-studio.v5ItemsEmpty')}</p>}
    {readOnly || list.length >= 100 ? null : <button type="button" className="oc-sv5-items__add" data-studio="item-add" onClick={add}>+ {t('plugins-studio.v5ItemAdd')}</button>}
  </section>;
}
