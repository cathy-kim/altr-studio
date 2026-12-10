import type { StudioSnapshotInfo } from '@opencharacter/core/studio';
import { useEffect, useRef, useState } from 'react';
import { getLocale, t, useI18n } from '../../../../i18n/index.ts';
import { errorText } from '../../../../labels.ts';
import { useDismiss } from '../chat/useDismiss.ts';
import { WorkIcon } from './WorkIcons.tsx';
import './work-extras.css';

const SECTION_KEY: Record<StudioSnapshotInfo['section'], string> = {
  characters: 'plugins-studio.v5SectionCharacters', story: 'plugins-studio.v5SectionStory', lore: 'plugins-studio.v5SectionLore',
  cover: 'plugins-studio.v5SectionCover', rating: 'plugins-studio.v5SectionRating', genres: 'plugins-studio.v5SectionGenres', about: 'plugins-studio.v5DocAbout',
  detailHtml: 'plugins-studio.v5TabPage',
};

export interface VersionHistoryProps {
  /** Saved records of the work, newest first (the value just before each save from another device). */
  readonly list: () => Promise<readonly StudioSnapshotInfo[]>;
  /** Puts that record's value back. The owner reloads the work after. */
  readonly onRestore: (id: string) => Promise<void>;
}

const when = (at: string) => {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? at : date.toLocaleString(getLocale(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};

/** "Version history" on the work card: the saved records of this work and a way back to any of them. */
export function VersionHistory({ list, onRestore }: VersionHistoryProps) {
  useI18n();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<readonly StudioSnapshotInfo[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const root = useRef<HTMLDivElement>(null);
  useDismiss(root, open, () => setOpen(false));
  useEffect(() => {
    if (!open) return;
    let live = true;
    setItems(null);
    setNote('');
    list().then(found => { if (live) setItems(found); }, cause => { if (live) { setItems([]); setNote(errorText(cause)); } });
    return () => { live = false; };
  }, [open, list]);
  const restore = async (item: StudioSnapshotInfo) => {
    setBusy(item.id);
    try {
      await onRestore(item.id);
      setNote(t('plugins-studio.v5VersionRestored', { when: when(item.at) }));
      setItems(await list());
    } catch (cause) {
      setNote(errorText(cause));
    } finally {
      setBusy(null);
    }
  };
  return <div className="oc-sv5-versions" ref={root}>
    <button type="button" className="oc-sv5-iconbtn" data-studio="versions" aria-haspopup="menu" aria-expanded={open}
      aria-label={t('plugins-studio.v5Versions')} title={t('plugins-studio.v5Versions')} onClick={() => setOpen(o => !o)}><WorkIcon name="history" size={15} /></button>
    {open ? <div className="oc-sv5-pop oc-sv5-versions__pop" role="menu" aria-label={t('plugins-studio.v5Versions')} data-studio="versions-pop">
      {items === null ? <p className="oc-sv5-pop__hint">{t('plugins-studio.v5Loading')}</p> : null}
      {items?.length === 0 ? <p className="oc-sv5-pop__hint" data-studio="versions-empty">{t('plugins-studio.v5VersionsEmpty')}</p> : null}
      {items?.map(item => <div key={item.id} className="oc-sv5-versions__row" data-studio="version-row" data-section={item.section}>
        <span><b>{t(SECTION_KEY[item.section])}</b><small>{when(item.at)}</small></span>
        <button type="button" role="menuitem" data-studio="version-restore" disabled={busy !== null} onClick={() => { void restore(item); }}>{t('plugins-studio.v5Undo')}</button>
      </div>)}
      {note ? <p className="oc-sv5-pop__hint" role="status" data-studio="versions-note">{note}</p> : null}
    </div> : null}
  </div>;
}
