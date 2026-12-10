import { useEffect, useMemo, useRef, useState } from 'react';
import type { Bond, Character, LoreEntry, Pack } from '@opencharacter/core/studio';
import { t, useI18n } from '../../../../i18n/index.ts';
import { WorkIcon } from '../work/WorkIcons.tsx';
import { RelationGraph } from './RelationGraph.tsx';
import { WorldLists, type WorldList, type WorldListsEdit } from './WorldLists.tsx';
import { freshId, visiblePeople, withBonds, withStoryList, worldGroups, worldTags } from './world-model.ts';
import './world.css';

/** Whether a pack carries world data (ties, factions, places or a timeline), so the tab opens with the work. */
export function hasWorld(pack: Pack): boolean {
  const s = pack.story;
  return Boolean(s?.bonds?.length || s?.factions?.length || s?.places?.length || s?.timeline?.length);
}

interface WorldPanelProps {
  readonly pack: Pack;
  readonly assetUrl: (path: string) => string | undefined;
  /** Saves the whole next pack (the work screen saves the sections that changed). Absent means view only. */
  readonly onSave?: ((next: Pack) => Promise<boolean>) | undefined;
  /** Shows the view-only note above the tab (a work opened from a share link). */
  readonly viewOnlyNote?: boolean;
  /** Autosave wait for lore (ms). */
  readonly delay?: number;
}

/** Below this width the tab shows one pane at a time (relationships or a list) and the person card becomes a bottom sheet. */
// 오른쪽 목록 칸(440px)을 빼고 인물 쪽에 검색·시리즈·개수·추가 버튼이 한 줄로 들어갈 너비(약 520px)가 안 되면 좁은 배치로 바꾼다.
const COMPACT_BELOW = 960;
type Pane = 'people' | WorldList;

/** The 세계관 tab: the relationship graph on the left and the world lists on the right, every edit saved through the work. */
export function WorldPanel({ pack, assetUrl, onSave, viewOnlyNote = false, delay }: WorldPanelProps) {
  useI18n();
  const root = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const el = root.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => { const w = entry?.contentRect.width; if (w) setCompact(w < COMPACT_BELOW); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Saves build on the latest pack, so two quick edits never undo each other.
  const latest = useRef(pack);
  latest.current = pack;
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const [list, setList] = useState<WorldList>('lore');
  const [pane, setPane] = useState<Pane>('people');
  const otherLabel = t('plugins-world.worldOther');
  const groups = useMemo(() => worldGroups(pack, otherLabel), [pack, otherLabel]);
  const tags = useMemo(() => worldTags(pack.characters), [pack.characters]);
  const visible = useMemo(() => visiblePeople(pack.characters, tag, query), [pack.characters, tag, query]);
  const bonds = pack.story?.bonds ?? [];
  const editable = Boolean(onSave);
  const save = (build: (current: Pack) => Pack) => onSave?.(build(latest.current)) ?? Promise.resolve(false);
  const onBonds = onSave && pack.story ? (next: Bond[]) => { void save(p => withBonds(p, next)); } : undefined;
  const edit: WorldListsEdit | undefined = onSave ? {
    lore: async (entry: LoreEntry) => {
      const ok = await save(p => ({ ...p, lore: p.lore.some(l => l.id === entry.id) ? p.lore.map(l => l.id === entry.id ? entry : l) : [...p.lore, entry] }));
      if (!ok) throw new Error(t('plugins-world.worldNoStory'));
    },
    timeline: items => { void save(p => withStoryList(p, 'timeline', items)); },
    factions: items => { void save(p => withStoryList(p, 'factions', items)); },
    places: items => { void save(p => withStoryList(p, 'places', items)); },
  } : undefined;
  const addPerson = () => {
    const id = freshId('person', latest.current.characters.map(c => c.id));
    const person: Character = { id, name: t('plugins-world.worldNewPersonName'), persona: t('plugins-world.worldNewPersona'),
      speech: t('plugins-world.worldNewSpeech'), greeting: t('plugins-world.worldNewGreeting'), examples: [] };
    void save(p => ({ ...p, characters: [...p.characters, person] })).then(ok => { if (ok) setSelected(id); });
  };
  const showPeople = !compact || pane === 'people';
  const showLists = !compact || pane !== 'people';
  return <div className="oc-wv" ref={root} data-studio="world" data-compact={compact || undefined} data-view-only={!editable || undefined}>
    {viewOnlyNote ? <p className="oc-wv__note" role="note" data-studio="world-view-only">{t('plugins-world.worldViewOnly')}</p> : null}
    {compact ? <div className="oc-wv__panes" role="tablist">
      {(['people', 'lore', 'timeline', 'factions', 'places'] as const).map(id => <button key={id} type="button" role="tab" aria-selected={pane === id} data-on={pane === id || undefined}
        data-studio="world-pane" data-pane={id} onClick={() => { setPane(id); if (id !== 'people') setList(id); }}>{t(PANE_LABEL[id])}</button>)}
    </div> : null}
    <div className="oc-wv__split">
      {showPeople ? <div className="oc-wv__people">
        {pack.characters.length ? <>
          <div className="oc-wv__bar">
            <label className="oc-wv__search"><WorkIcon name="search" size={14} />
              <input type="search" value={query} placeholder={t('plugins-world.worldSearchPeople')} aria-label={t('plugins-world.worldSearchPeople')} onChange={e => setQuery(e.target.value)} />
            </label>
            {tags.length ? <div className="oc-wv__tags" role="group">
              {[null, ...tags].map(value => <button key={value ?? '*'} type="button" aria-pressed={tag === value} data-on={tag === value || undefined} data-studio="world-tag"
                onClick={() => setTag(value)}>{value ?? t('plugins-world.worldAll')}</button>)}
            </div> : null}
            <span className="oc-wv__bar-end">
              <span className="oc-wv__count">{t('plugins-world.worldCounts', { people: pack.characters.length, bonds: bonds.length })}</span>
              {editable ? <button type="button" className="oc-wv-btn" data-studio="world-add-person" onClick={addPerson}><WorkIcon name="plus" size={14} />{t('plugins-world.worldAddPerson')}</button> : null}
            </span>
          </div>
          <RelationGraph characters={pack.characters} groups={groups} bonds={bonds} visible={visible} selected={selected} onSelect={setSelected} assetUrl={assetUrl} onBonds={onBonds} />
        </> : <div className="oc-wv__empty" data-studio="world-empty">
          <WorkIcon name="users" size={20} />
          <b>{t('plugins-world.worldEmptyPeopleTitle')}</b>
          <span>{t('plugins-world.worldEmptyPeopleBody')}</span>
          {editable ? <button type="button" className="oc-wv-btn" onClick={addPerson}><WorkIcon name="plus" size={14} />{t('plugins-world.worldAddPersonFull')}</button> : null}
        </div>}
      </div> : null}
      {showLists ? <WorldLists lore={pack.lore} story={pack.story} list={list} onList={next => { setList(next); setPane(next); }} edit={edit} {...(delay !== undefined ? { delay } : {})} /> : null}
    </div>
  </div>;
}

const PANE_LABEL: Record<Pane, string> = {
  people: 'plugins-world.worldPeopleView', lore: 'plugins-world.worldTabLore', timeline: 'plugins-world.worldTabTimeline',
  factions: 'plugins-world.worldTabFactions', places: 'plugins-world.worldTabPlaces',
};
