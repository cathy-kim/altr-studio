import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { storyPackToWorld, type ConvertReport, type StoryPackInput } from '@brnd-corp/altr-world-format';
import type { Bond, Character, LoreEntry, Pack } from '@opencharacter/core/studio';
import { t, useI18n } from '../../../../i18n/index.ts';
import type { WorldPublishApi } from '../../../../studio-context.ts';
import { errorCode, errorText } from '../../../../labels.ts';
import { createWorldGame, type WorldGameState, type WorldSection } from './game/game-model.ts';
import { WorldGameEditor } from './game/WorldGameEditor.tsx';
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

/**
 * 처음 여는 World 게임 문서: 팩을 segye.world/1 로 옮긴 것. 변환기가 팩 등급으로 채운 tier 는 지워
 * 작가가 등급을 직접 고르게 한다(고르기 전에는 내보내기가 막힌다).
 */
export function worldGameSeed(pack: Pack): WorldGameState {
  return worldGameFromPack(pack).state;
}

/** 팩을 변환한 시작 문서와 변환 보고(잘린 칸·옮기지 못한 칸·채운 칸). prev 가 있으면 엔진 키를 그 문서에서 잇는다. */
export function worldGameFromPack(pack: Pack, prev?: unknown): { readonly state: WorldGameState; readonly report: ConvertReport } {
  const { world, report } = storyPackToWorld(pack as unknown as StoryPackInput);
  const { tier: _filled, ...doc } = world;
  return { state: createWorldGame(doc, prev === undefined ? {} : { prev }), report };
}

/** 작품에 저장하는 World 게임 초안의 상태. 저장은 검사를 통과한 문서만 한다. */
export type WorldDraftStatus =
  | { readonly kind: 'saving' | 'saved' | 'unsaved' }
  | { readonly kind: 'rejected' | 'failed'; readonly detail: string };

/** 세계관 탭 안의 World 게임 보기. 상태는 작품 화면이 쥐어 탭을 옮겨도 고친 내용이 남는다. */
export interface WorldGameLink {
  readonly open: boolean;
  /** section 을 주면 편집기를 그 구역으로 새로 연다. */
  readonly onOpen: (open: boolean, section?: WorldSection) => void;
  /** 마지막으로 고친 상태. 없으면 팩을 변환해(worldGameSeed) 시작한다. */
  readonly state?: WorldGameState | undefined;
  readonly onState: (state: WorldGameState) => void;
  /** world.json 을 내려받게 하고 파일 이름을 돌려준다. undefined 면(내보내지 않았으면) 아무것도 알리지 않는다. 거절되면 던진다. */
  readonly onExport: (state: WorldGameState) => Promise<string | undefined>;
  /** ALTR World 올리기 연결과 작품 id. 없으면 편집기 검사 칸에 올리기 줄을 그리지 않는다(웹·원격·연결 없는 빌드). */
  readonly publish?: { readonly api: WorldPublishApi; readonly workId: string } | undefined;
  /** 작품에 저장된 초안을 읽는 중이면 true(편집기를 아직 그리지 않는다). */
  readonly loading?: boolean | undefined;
  /** 시작 문서의 출처: 작품에 저장된 초안(draft) 또는 팩 변환(pack). 읽기에 실패했으면 loadError 가 붙는다. */
  readonly source?: 'draft' | 'pack' | undefined;
  readonly loadError?: string | undefined;
  /** 팩 변환으로 시작했을 때의 변환 보고. */
  readonly report?: ConvertReport | undefined;
  /** 초안 저장 상태. 없으면(저장 기능이 없는 연결) 알리지 않는다. */
  readonly saved?: WorldDraftStatus | undefined;
  /** 편집기를 새 문서로 다시 시작할 때 바뀌는 값(팩에서 다시 가져오기). */
  readonly generation?: number | undefined;
  /** 지금 문서를 팩 변환본으로 바꾼다(등급·엔진 키는 둔다). 없으면 버튼을 그리지 않는다. */
  readonly onReimport?: (() => void) | undefined;
  /** 편집기에 보여 달라는 구역(내보내기 메뉴로 열면 check). 편집기가 보이면 onSectionShown 으로 지운다. */
  readonly sectionAsk?: { readonly section: WorldSection; readonly at: number } | undefined;
  readonly onSectionShown?: (() => void) | undefined;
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
  /** World 게임 보기. 없으면(고칠 수 없는 작품) 보기 바꾸기를 그리지 않는다. */
  readonly game?: WorldGameLink;
}

/** Below this width the tab shows one pane at a time (relationships or a list) and the person card becomes a bottom sheet. */
// 오른쪽 목록 칸(440px)을 빼고 인물 쪽에 검색·시리즈·개수·추가 버튼이 한 줄로 들어갈 너비(약 520px)가 안 되면 좁은 배치로 바꾼다.
const COMPACT_BELOW = 960;
type Pane = 'people' | WorldList;

/** The 세계관 tab: the relationship graph on the left and the world lists on the right, every edit saved through the work. */
export function WorldPanel({ pack, assetUrl, onSave, viewOnlyNote = false, delay, game }: WorldPanelProps) {
  useI18n();
  const [note, setNote] = useState<string>();
  const seeded = useMemo(() => game?.open && !game.state ? worldGameSeed(pack) : null, [game?.open, game?.state, pack]);
  const root = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const el = root.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => { const w = entry?.contentRect.width; if (w) setCompact(w < COMPACT_BELOW); });
    ro.observe(el);
    return () => ro.disconnect();
    // 두 보기는 바깥 상자가 달라 보기를 바꿀 때마다 새 상자를 잰다.
  }, [game?.open]);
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
  const exportWorld = async (state: WorldGameState) => {
    setNote(undefined);
    try {
      const file = await game?.onExport(state);
      if (file) setNote(t('plugins-studio.v5ExportedAs', { file }));
    } catch (error) {
      // main 이 붙인 꼬리(' [world_tier_required]' 등)로 이 화면 언어의 문구를 고른다. 모르는 오류는 받은 문구 그대로.
      // 검사 거절이면 main 이 본 칸(path: code)을 함께 보여 준다: 편집기 검사와 판정이 갈려도 고칠 칸을 알 수 있다.
      const code = errorCode(error);
      setNote(code === 'world_tier_required' ? t('studio-world.exportBlockedTier')
        : code === 'world_invalid' ? t('studio-world.exportRejected', { detail: worldErrorDetail(error) }) : errorText(error));
    }
  };
  // 문서가 바뀌면 지난 내보내기 안내는 더 이상 맞지 않으므로 지운다.
  const onGameState = (state: WorldGameState) => { setNote(undefined); game?.onState(state); };
  const [askReimport, setAskReimport] = useState(false);
  const modes = game ? <div className="oc-wv__panes" role="tablist" aria-label={t('plugins-world.worldTab')} data-studio="world-mode">
    {([false, true] as const).map(open => <button key={String(open)} type="button" role="tab" aria-selected={game.open === open}
      data-on={game.open === open || undefined} onClick={() => game.onOpen(open)}>{open ? t('studio-world.title') : t('plugins-world.worldTab')}</button>)}
  </div> : null;
  if (game?.open) return <div className="oc-wv" ref={root} data-studio="world" data-mode="game">
    {modes}
    <div className="oc-wv__game" data-studio="world-game">
      <WorldGameStatus game={game} pack={pack} reimport={game.onReimport && !game.loading
        ? <button type="button" className="studio-mini" data-studio="world-reimport" aria-expanded={askReimport} onClick={() => setAskReimport(true)}>{t('studio-world.reimport')}</button>
        : null} />
      {game.onReimport && askReimport ? <p className="oc-wv__confirm" role="alertdialog" aria-label={t('studio-world.reimport')} data-studio="world-reimport-confirm">
        <span>{t('studio-world.reimportConfirm')}</span>
        <button type="button" className="studio-mini" onClick={() => { setAskReimport(false); setNote(undefined); game.onReimport?.(); }}>{t('studio-world.reimportYes')}</button>
        <button type="button" className="studio-mini" onClick={() => setAskReimport(false)}>{t('studio-world.reimportNo')}</button>
      </p> : null}
      {game.loading ? null
        : <WorldGameEditor key={game.generation ?? 0} initial={game.state ?? seeded!} onState={onGameState} onExport={exportWorld} publish={game.publish} sectionAsk={game.sectionAsk} onSectionShown={game.onSectionShown} />}
    </div>
    {note ? <p className="oc-wv__note" role="status" data-studio="world-export-note">{note}</p> : null}
  </div>;
  return <div className="oc-wv" ref={root} data-studio="world" data-compact={compact || undefined} data-view-only={!editable || undefined}>
    {modes}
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

/** WorldExportError 문구('npcs[0].age: tier_age, name: required [world_invalid]')에서 칸 목록만 뗀다. */
function worldErrorDetail(error: unknown): string {
  return errorText(error).replace(/\s*\[world_[a-z_]+\]\s*$/, '');
}

/** 편집기 위 안내: 초안 출처·저장 상태·팩 등급 경고·변환 보고. */
function WorldGameStatus({ game, pack, reimport }: { readonly game: WorldGameLink; readonly pack: Pack; readonly reimport: ReactNode }) {
  const { locale } = useI18n();
  if (game.loading) return <div className="oc-wv__gamehead"><p className="oc-wv__status" role="status" data-studio="world-draft-status">{t('studio-world.draftLoading')}</p></div>;
  const saved = game.saved;
  const savedText = !saved ? null
    : saved.kind === 'saving' ? t('studio-world.draftSaving')
    : saved.kind === 'saved' ? t('studio-world.draftSaved')
    : saved.kind === 'unsaved' ? t('studio-world.draftUnsaved')
    : t('studio-world.draftRejected', { detail: 'detail' in saved ? saved.detail : '' });
  const sourceText = game.loadError ? t('studio-world.draftLoadFailed', { detail: game.loadError })
    : game.source === 'draft' ? t('studio-world.draftFromFile')
    : game.source === 'pack' ? t('studio-world.draftFromPack') : null;
  const tier = game.state?.doc.tier;
  const adultWarn = pack.manifest.rating === '19' && tier !== undefined && tier !== 'adult';
  const report = game.source === 'pack' ? game.report : undefined;
  const count = report ? report.truncated.length + report.dropped.length + report.filled.length : 0;
  // 변환 보고의 사유 글은 형식 패키지가 한국어로만 쓴다. 다른 언어 화면에서는 칸 경로만 보인다.
  const reason = (text: string) => locale.startsWith('ko') ? <span className="oc-wv__report-why"> · {text}</span> : null;
  return <>
    {sourceText || savedText || reimport ? <div className="oc-wv__gamehead">
      <p className="oc-wv__status" role="status" data-studio="world-draft-status" data-saved={saved?.kind}>
        {sourceText ? <span>{sourceText}</span> : null}
        {savedText ? <span data-studio="world-draft-saved">{savedText}</span> : null}
      </p>
      {reimport}
    </div> : null}
    {adultWarn ? <p className="oc-wv__status" role="note" data-studio="world-rating-warn">{t('studio-world.ratingAdultWarn')}</p> : null}
    {report && count ? <details className="oc-wv__report" data-studio="world-convert-report">
      <summary>{t('studio-world.reportTitle', { count })}</summary>
      {report.filled.length ? <><h4>{t('studio-world.reportFilled')}</h4><ul>{report.filled.map((n, i) => <li key={'f' + i}><code>{n.path || n.source}</code>{reason(n.reason)}</li>)}</ul></> : null}
      {report.truncated.length ? <><h4>{t('studio-world.reportTruncated')}</h4><ul>{report.truncated.map((n, i) => <li key={'t' + i}><code>{n.path}</code> {t('studio-world.reportLength', { from: n.from, to: n.to })}</li>)}</ul></> : null}
      {report.dropped.length ? <><h4>{t('studio-world.reportDropped')}</h4><ul>{report.dropped.map((n, i) => <li key={'d' + i}><code>{n.source || n.path}</code>{reason(n.reason)}</li>)}</ul></> : null}
    </details> : null}
  </>;
}
