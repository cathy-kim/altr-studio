import type { ChatProviderId, Character, Item, Pack, PackAudioTrack, StudioDrawAspect, StudioEdit, StudioExportFormat, StudioLinkState, StudioShareState, StudioTab, WorkVisibility } from '@opencharacter/core/studio';
import { detailSections, sectionChipLabel } from '@opencharacter/core/studio';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { t, useI18n } from '../../../i18n/index.ts';
import { isVnPack } from '../../../parts/pack-format.ts';
import { useStudio } from '../../../studio-context.ts';
import { useRemoteAssets } from '../../../parts/asset-src.ts';
import { PROVIDER_LABELS, errorText } from '../../../labels.ts';
import { AssetsPanel, type Expression } from './assets/AssetsPanel.tsx';
import { CanvasBoard, type CanvasItem } from './canvas/CanvasBoard.tsx';
import { canvasModel, type CanvasTarget } from './canvas/canvas-items.ts';
import { CanvasPrompt } from './canvas/CanvasPrompt.tsx';
import { CONTEXT_LIMIT, estimateUsage, type ChatCommand, type ChatOutbox, type ChatQuestion, type ChatRunner, type ContextChip, type ContextUsage, type ProviderOption, type SeedTurn } from './chat/chat-model.ts';
import { StudioChat } from './chat/StudioChat.tsx';
import { DocsPanel, type DocEntry } from './docs/DocsPanel.tsx';
import { DetailPagePanel, type DetailVersion } from './page/DetailPagePanel.tsx';
import { ItemsEditor } from './docs/ItemsEditor.tsx';
import { PersonFields } from './docs/PersonFields.tsx';
import { hasPersonFields } from './state/person-fields.ts';
import { CharChatForm } from './flow/charchat/CharChatForm.tsx';
import { appendStage, charchatLook, EXPRESSION_ORDER, expressionSet } from './flow/charchat/charchat.ts';
import { FlowBoard } from './flow/FlowBoard.tsx';
import { FlowTools } from './flow/FlowTools.tsx';
import { NodeForm } from './flow/node-form/NodeForm.tsx';
import { storyLook } from './flow/story-look.ts';
import type { NodeFieldKey } from './flow/node-form/fields.ts';
import { Coach } from './home/Coach.tsx';
import type { Onboarding } from './home/useOnboarding.ts';
import { SharePanel } from './modals/SharePanel.tsx';
import { useTeamWork } from './team/useTeamWork.ts';
import { useCoedit } from './team/useCoedit.tsx';
import { LockNotice, PublishRequestBar, ViewOnlyBar } from './team/CoeditNotices.tsx';
import { WorkspaceActivity } from './team/WorkspaceActivity.tsx';
import { useWorkPublish, WorkPublishModal } from './modals/WorkPublish.tsx';
import { PreviewPanel } from './preview/PreviewPanel.tsx';
import { PreviewTools } from './preview/PreviewTools.tsx';
import { packToPreview } from './preview/preview-model.ts';
import { usePreview, type ChatLine, type PreviewPick, type TalkReply } from './preview/usePreview.ts';
import { appendEpisode, mentionNames } from './studio-model.ts';
import type { ChangeRecord } from './state/chat-turns.ts';
import { compactTurns, creationFallback, creationOf, creationSeed, handFilled, forkTurns, loadThreads, saveThread, threadSummaries, type StoredThread } from './state/chat-threads.ts';
import { nodePlaces, nodeValues, setNodeField } from './state/node-fields.ts';
import { applyRecords, changeRecords, packEdits, recordsUnder } from './state/pack-changes.ts';
import { DETAIL_HTML_PATH, readStudioText, studioTextPaths, writeStudioText } from './state/studio-text.ts';
import { remoteAssetRef } from './state/remote-asset-ref.ts';
import { packToFlow, type FlowNode } from './state/flow-graph.ts';
import { addVersion, chooseVersion, fromSavedLayout, imageKey, toSavedLayout, versionsOf, type DrawableTarget, type FlowView, type ImageTarget, type LayoutState } from './state/layout.ts';
import { StudioTop, type ExportKind } from './top/StudioTop.tsx';
import { SaveAlert, SavedNotice } from './work/SaveAlert.tsx';
import { VersionHistory } from './work/VersionHistory.tsx';
import { WorkShell } from './work/WorkShell.tsx';
import { WorkRail } from './work/WorkRail.tsx';
import { useCreation } from './work/useCreation.tsx';
import { HomeSidebar, type HomeSection } from './home/HomeSidebar.tsx';
import type { HomeWork } from './home/home-model.ts';
import { AppSwitcherSlot, type AppId, type AppSet } from '../../../layout/app-slot.tsx';
import { AccountCell } from '../../../layout/AccountCell.tsx';
import { useMobileViewport } from '../../../layout/mobile-viewport.ts';
import { DEFAULT_TABS as DEFAULT_SHELL_TABS, showPanel, type Panel } from './work/tabs.ts';
import type { WorldSection } from './world/game/game-model.ts';
import { useWorldGame, worldPublishLink } from './world/useWorldGame.ts';
import { WorldPanel, hasWorld, type WorldGameLink } from './world/WorldPanel.tsx';

interface StudioWorkProps {
  readonly packId: string;
  readonly works: readonly HomeWork[];
  readonly onboarding: Onboarding;
  readonly providers: readonly ProviderOption[];
  /** The subscriptions were read (default true): a work being made shows the connect card only after that. */
  readonly providersKnown?: boolean;
  readonly provider: string;
  readonly onProvider: (id: string) => void;
  /** Studio 2단 메뉴(넓은 폭은 홈과 같은 펼친 사이드바, 900 미만은 접힌 레일). 'new' 는 홈(새로 만들기)으로 간다. */
  readonly onNav: (section: HomeSection) => void;
  /** 사이드바 도움말 › 처음 안내 다시 보기. */
  readonly onReplay?: () => void;
  /** 사이드바의 초대 코드 받기(좁은 폭). 작품 공유가 켜졌을 때만 있다. */
  readonly onAcceptInvite?: () => void;
  readonly onOpenWork: (id: string) => void;
  /** 레일 맨 위 전환기의 앱들과 앱 바꾸기. */
  readonly apps?: AppSet;
  readonly onApp?: (app: AppId) => void;
  /** Opened from the home: run the tour if the guide is still pending. */
  readonly tour?: boolean;
  /** The tab the work opens on, such as assets from the home sidebar. */
  readonly panel?: Panel;
  /** A request from the home to build in this existing work: it goes out as the conversation's first turn. */
  readonly firstTurn?: ChatOutbox;
  /** The signed-in account's name for the top bar and the invite window; "me" when no account is signed in. */
  readonly accountName?: string;
}

const FORMATS: Record<ExportKind, StudioExportFormat> = { pack: 'ocpack', docx: 'docx', zip: 'zip' };
const DEFAULT_TABS: readonly StudioTab[] = ['flow', 'canvas', 'preview'];
const ASK_STEP = 2;

/** The tabs a work opens with: the 세계관 tab joins them when the pack carries world data, and a routed panel comes forward. */
function worldTabs(pack: Pack, panel: Panel | undefined) {
  const base = hasWorld(pack) ? { ...DEFAULT_SHELL_TABS, open: [...DEFAULT_SHELL_TABS.open, 'world' as const] } : DEFAULT_SHELL_TABS;
  return panel ? showPanel(base, panel) : base;
}

const STEP_LABEL = { read: 'plugins-studio.v5StepReadDocs', edit: 'plugins-studio.v5StepEditedScript', draw: 'plugins-studio.v5StepDrewScene' } as const;

function chatQuestions(kinds: readonly ('scope' | 'redraw')[], count: number, credits: number): ChatQuestion[] {
  return kinds.map(kind => kind === 'scope'
    ? { title: t('plugins-studio.v5QScope'), options: [
      { label: t('plugins-studio.v5QScopeOnly'), desc: t('plugins-studio.v5QScopeOnlyDesc') },
      { label: t('plugins-studio.v5QScopeAfter'), desc: t('plugins-studio.v5QScopeAfterDesc') }] }
    : { title: t('plugins-studio.v5QRedraw'), options: [
      { label: t('plugins-studio.v5QRedrawYes'), desc: t('plugins-studio.v5QRedrawYesDesc', { count, credits }) },
      { label: t('plugins-studio.v5QRedrawNo'), desc: t('plugins-studio.v5QRedrawNoDesc') }] });
}

const RATIOS: readonly (readonly [number, number, StudioDrawAspect])[] = [[1, 1, '1:1'], [3, 4, '3:4'], [4, 3, '4:3'], [2, 3, '2:3'], [3, 2, '3:2'], [16, 9, '16:9'], [9, 16, '9:16']];
/** The common picture ratio nearest a tile's shape: the prompt form chip, and the aspect the drawing is asked for. */
function ratioOf(item: CanvasItem): StudioDrawAspect {
  const shape = item.w / item.h;
  return RATIOS.reduce((best, r) => Math.abs(r[0] / r[1] - shape) < Math.abs(best[0] / best[1] - shape) ? r : best)[2];
}

/** The docs tab's id for the about document (manifest.about). */
const ABOUT_DOC = 'about';

/** A pack with one saved section in place, so a save that stops halfway leaves the screen matching the disk. */
function withSection(pack: Pack, edit: StudioEdit): Pack {
  switch (edit.section) {
    case 'characters': return { ...pack, characters: edit.value };
    case 'story': return { ...pack, story: edit.value };
    case 'lore': return { ...pack, lore: edit.value };
    case 'cover': return { ...pack, manifest: { ...pack.manifest, cover: edit.value } };
    case 'rating': return { ...pack, manifest: { ...pack.manifest, rating: edit.value } };
    case 'genres': return { ...pack, manifest: { ...pack.manifest, genres: edit.value } };
    case 'about': return { ...pack, aboutText: edit.value };
    case 'detailHtml': return { ...pack, detailHtml: edit.value };
  }
}
/** One section of a pack as text, to tell whether the saved work moved under an edit. */
function sectionOf(pack: Pack, section: StudioEdit['section']): string {
  switch (section) {
    case 'characters': return JSON.stringify(pack.characters);
    case 'story': return JSON.stringify(pack.story ?? null);
    case 'lore': return JSON.stringify(pack.lore);
    case 'cover': return pack.manifest.cover ?? '';
    case 'rating': return pack.manifest.rating;
    case 'genres': return JSON.stringify(pack.manifest.genres ?? []);
    case 'about': return pack.aboutText ?? '';
    case 'detailHtml': return pack.detailHtml ?? '';
  }
}

/** A save that failed, kept with the writer's input so nothing typed is lost. */
interface SaveIssue { readonly message: string; readonly conflict: boolean; readonly base: Pack; readonly next: Pack }

/** The pack places a drawing target shows, oldest picture first. */
function targetPictures(pack: Pack, target: ImageTarget): (string | undefined)[] {
  if (target.kind === 'cover') return [pack.manifest.cover];
  if (target.kind === 'background') return [pack.story?.scenes?.find(s => s.id === target.id)?.background];
  if (target.kind === 'scene') {
    const episode = pack.story?.episodes.find(e => e.id === target.id);
    return [pack.story?.scenes?.find(s => s.id === episode?.sceneId)?.background, episode?.cg?.image];
  }
  const character = pack.characters.find(c => c.id === target.id);
  const expressions: Readonly<Record<string, string | undefined>> = character?.expressions ?? {};
  return [target.expression ? expressions[target.expression] : character?.portrait];
}

/**
 * The pack showing path as the target's picture. A scene's background version clears the event picture so the background shows.
 * A pack keeps a person's expressions as a set of six: one drawn before the set is whole stays in the work state's versions, and
 * the set enters the pack when every expression has a chosen picture.
 */
export function withPicture(pack: Pack, target: ImageTarget, path: string, layout: LayoutState): Pack {
  if (target.kind === 'cover') return { ...pack, manifest: { ...pack.manifest, cover: path } };
  if (target.kind === 'background') {
    const story = pack.story;
    if (!story?.scenes?.some(s => s.id === target.id)) return pack;
    return { ...pack, story: { ...story, scenes: story.scenes.map(s => (s.id === target.id ? { ...s, background: path } : s)) } };
  }
  if (target.kind === 'scene') {
    const story = pack.story;
    if (!story) return pack;
    const episode = story.episodes.find(e => e.id === target.id);
    const sceneId = episode?.sceneId;
    const background = story.scenes?.find(s => s.id === sceneId)?.background;
    // An earlier background of the scene (kept by its background tile) picked here brings that background back, not an event picture.
    const earlier = sceneId && path !== background && (layout.images?.[imageKey({ kind: 'background', id: sceneId })]?.versions ?? []).includes(path);
    const scenes = earlier ? story.scenes?.map(s => (s.id === sceneId ? { ...s, background: path } : s)) : story.scenes;
    return { ...pack, story: { ...story, ...(scenes ? { scenes } : {}), episodes: story.episodes.map(e => {
      if (e.id !== target.id) return e;
      if (path === background || earlier) { const { cg: _cg, ...rest } = e; return rest; }
      return { ...e, cg: { image: path } };
    }) } };
  }
  const expression = EXPRESSION_ORDER.find(e => e === target.expression);
  return { ...pack, characters: pack.characters.map(c => {
    if (c.id !== target.id) return c;
    if (!target.expression) return { ...c, portrait: path };
    if (!expression) return c;
    if (c.expressions) {
      const expressions: NonNullable<typeof c.expressions> = { ...c.expressions };
      expressions[expression] = path;
      return { ...c, expressions };
    }
    const chosen = (e: string) => (e === expression ? path : layout.images?.[imageKey({ kind: 'character', id: c.id, expression: e })]?.chosen);
    const [calm, smile, sad, angry, shy, surprise] = (['calm', 'smile', 'sad', 'angry', 'shy', 'surprise'] as const).map(chosen);
    return calm && smile && sad && angry && shy && surprise ? { ...c, expressions: { calm, smile, sad, angry, shy, surprise } } : c;
  }) };
}

const KIND_KEY = {
  cast: 'plugins-studio.v5NodeCast', ending: 'plugins-studio.v5NodeEnding', variable: 'plugins-studio.v5NodeVariable',
  greeting: 'plugins-studio.v5NodeGreeting', expressions: 'plugins-studio.v5NodeExpressions', lore: 'plugins-studio.v5NodeMemory',
} as const;

/** The kind word a node shows ("2화", "결말", "관계 1"), for the chat line a node request leaves. */
function nodeKind(nodes: readonly FlowNode[], node: FlowNode): string {
  if (node.kind === 'episode' || node.kind === 'stage') {
    const n = nodes.filter(x => x.kind === node.kind).indexOf(node) + 1;
    return t(node.kind === 'episode' ? 'plugins-studio.v5NodeEpisode' : 'plugins-studio.v5NodeStage', { n });
  }
  return t(KIND_KEY[node.kind]);
}

const newThreadId = () => 'thread-' + globalThis.crypto.randomUUID();

/** Pictures the + menu takes; the work keeps them as PNG. */
const ATTACH_IMAGES = ['image/png', 'image/jpeg', 'image/webp'];
const ATTACH_ACCEPT = [...ATTACH_IMAGES, 'text/plain', 'text/markdown', '.txt', '.md'].join(',');
const MAX_ATTACHED_TEXT = 40_000;
const isTextFile = (file: File) => file.type === 'text/plain' || file.type === 'text/markdown' || /\.(txt|md|markdown)$/i.test(file.name);

/** A picked picture as a PNG data URL (the pack keeps PNG): a JPEG or WebP is redrawn once. */
async function pngDataUrl(file: File): Promise<string> {
  if (file.type === 'image/png') return readDataUrl(file);
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas.toDataURL('image/png');
}

/** Reads a picked file as a data URL. */
function readDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error(file.name));
    reader.readAsDataURL(file);
  });
}

/** The node the tour rings and opens for its "ask" step: the first episode, or the first greeting of a chat. */
function tourNode(nodes: readonly FlowNode[]): FlowNode | undefined {
  return nodes.find(n => n.kind === 'episode') ?? nodes.find(n => n.kind === 'greeting') ?? nodes[0];
}

/**
 * 세계관 노드 폼 감싸개: 폼 안의 포커스·입력을 알린다. AI 요청 칸은 포커스만으로는 잡지 않고(입력하면 고친 내용으로 본다),
 * 흐름 탭을 벗어나 폼이 사라지면 blur 가 오지 않으므로 사라질 때 포커스가 빠진 것으로 알린다.
 */
function LoreFormWatch({ onTouch, children }: { readonly onTouch: (next: { focus?: boolean; dirty?: boolean }) => void; readonly children: ReactNode }) {
  const touch = useRef(onTouch);
  touch.current = onTouch;
  // 세계관 노드는 폼이 떠 있는 동안만 잡는다: 사라질 때는 포커스와 고친 내용 표시를 함께 내려놓는다. AI 요청 칸에 쓰다 만 글은 폼과 함께
  // 사라지고, 저장에 실패해 남은 고친 내용은 다시 저장할 때 데스크톱 저장 확인이 바뀌는 lore:<id> 를 잠가 확인한다.
  useEffect(() => () => touch.current({ focus: false, dirty: false }), []);
  const inAsk = (target: EventTarget | null) => target instanceof Element && target.closest('[data-studio="node-ask"]') !== null;
  return <div className="oc-sv5__lore-form" data-studio="lore-form"
    onFocus={event => { if (!inAsk(event.target)) touch.current({ focus: true }); }}
    // 폼 안에서 칸을 옮길 때는 놓지 않는다. 폼 밖이나 AI 요청 칸으로 가면 포커스가 빠진 것으로 본다.
    onBlur={event => { const to = event.relatedTarget; if (!event.currentTarget.contains(to as Node | null) || inAsk(to)) touch.current({ focus: false }); }}
    // AI 요청 칸을 다 지우면 고친 내용이 없는 것으로 본다(빈 칸으로 세계관을 계속 잡지 않게).
    onInput={event => { const el = event.target; touch.current({ dirty: !(inAsk(el) && el instanceof HTMLInputElement && el.value === '') }); }}>{children}</div>;
}

function download(name: string, bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([bytes.slice().buffer]));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** The Studio work screen of one work: top bar, chat, flow, canvas, preview, assets and docs, wired to the desktop editor. */
export function StudioWork(props: StudioWorkProps) {
  useI18n();
  const { engine } = useStudio();
  const [pack, setPack] = useState<Pack | null>(null);
  const [layout, setLayout] = useState<LayoutState | null>(null);
  const [error, setError] = useState('');
  const { packId } = props;
  const { pluginApi } = useStudio();
  const editor = pluginApi?.editor;
  useEffect(() => {
    let live = true;
    void Promise.all([engine.getPack(packId), editor?.layout?.(packId).catch(() => null) ?? null]).then(([value, saved]) => {
      if (!live) return;
      if (!value) return;
      setPack(value);
      setLayout(fromSavedLayout(saved));
    }).catch(cause => { if (live) setError(errorText(cause)); });
    return () => { live = false; };
  }, [engine, editor, packId]);
  if (!pack || !layout) return <div className="oc-sv5" data-studio="studio" data-pack={packId} data-view="work">
    <StudioRail {...props} /><div className="oc-sv5-main">{error ? <p role="alert">{error}</p> : null}</div>
  </div>;
  return <WorkScreen {...props} pack={pack} onPack={setPack} layout={layout} onLayoutState={setLayout} />;
}

interface WorkScreenProps extends StudioWorkProps {
  readonly pack: Pack;
  readonly onPack: (pack: Pack) => void;
  readonly layout: LayoutState;
  readonly onLayoutState: (layout: LayoutState) => void;
}

/** The chip a section picked in the detail page preview puts on the composer (one at a time). */
const SECTION_CHIP = 'detail-section';

/**
 * The detail page's versions, oldest first: every chat turn that wrote it, after the value it started from.
 * Kept conversations of this work are the record; a value repeated back to back is one version.
 */
function detailVersions(threads: readonly StoredThread[]): DetailVersion[] {
  const turns = threads.flatMap(thread => thread.turns).filter(turn => turn.changes?.some(c => c.path === DETAIL_HTML_PATH))
    .sort((a, b) => a.endedAt - b.endedAt);
  const out: DetailVersion[] = [];
  for (const turn of turns) {
    const change = turn.changes!.find(c => c.path === DETAIL_HTML_PATH)!;
    if (!out.length) out.push({ html: change.before, label: change.before.trim() ? t('plugins-studio.v5TabPage') : '' });
    if (out.at(-1)!.html !== change.after) out.push({ html: change.after, label: turn.input.join(' ') });
  }
  return out;
}

/**
 * 작업 화면 왼쪽 Studio 메뉴. 넓은 폭은 홈·하위 화면과 같은 펼친 사이드바를 그대로 둔다: 하위 메뉴를 눌러도 사이드바 모양은
 * 바뀌지 않고, 맨 위 전환기로 앱을 바꿀 때만 바뀐다. 900 미만은 접힌 레일(맨 위 같은 자리 전환기, 메뉴, 최근 작품, 계정 칸).
 */
function StudioRail({ packId, works, onNav, onOpenWork, onReplay, onAcceptInvite, apps = { studio: true, world: false }, onApp }: StudioWorkProps) {
  const narrow = useMobileViewport();
  if (!narrow) return <HomeSidebar current="works" activeWork={packId} works={works} onNav={onNav} onOpenWork={onOpenWork}
    onReplay={() => onReplay?.()} {...(onAcceptInvite ? { onAcceptInvite } : {})} apps={apps} onApp={app => onApp?.(app)}
    account={<AccountCell returnTo={{ name: 'plugins', view: 'studio', packId }} />} />;
  return <WorkRail works={works} activeWork={packId} onNav={onNav} onOpenWork={onOpenWork}
    switcher={<AppSwitcherSlot compact current="studio" apps={apps} onPick={app => onApp?.(app)} />}
    account={<AccountCell compact returnTo={{ name: 'plugins', view: 'studio', packId }} />} />;
}

function WorkScreen(props: WorkScreenProps) {
  const { packId, panel, firstTurn, accountName, tour: tourOn = false, onboarding, providers, providersKnown = true, provider, onProvider, pack, onPack, layout, onLayoutState } = props;
  const { pluginApi, packAsset, engine, store, remote: remoteDevice, worldPublish } = useStudio();
  // 900 미만은 상세 페이지의 독자 화면이 Story 작품 상세로 나간다(예전 그대로). 넓은 폭은 같은 탭 폰 폭 보기.
  const narrow = useMobileViewport();
  const editor = pluginApi?.editor;
  // A remote device has no packAsset: a pack-relative path becomes the relay reference that AssetImg fetches from the PC.
  const remote = useRemoteAssets();
  const url = useCallback((path: string) => {
    if (packAsset) return packAsset(packId, path);
    return remote && !/^[a-z][\w+.-]*:/i.test(path) ? remoteAssetRef(packId, path) : path;
  }, [packAsset, packId, remote]);
  const packRef = useRef(pack);
  packRef.current = pack;
  const docsTurn = useRef<Promise<void>>(Promise.resolve());
  const [selected, setSelected] = useState<string | null>(null);
  const [chips, setChips] = useState<readonly ContextChip[]>([]);
  // The detail page tab: the section picked in its preview (its chip rides the next chat turn) and whether a chat turn is making it.
  const [pickedSection, setPickedSection] = useState<string | null>(null);
  const [chatBusy, setChatBusy] = useState(false);
  const dropChip = (key: string) => { setChips(list => list.filter(c => c.key !== key)); if (key === SECTION_CHIP) setPickedSection(null); };
  const [modal, setModal] = useState<'invite' | 'publish' | null>(null);
  // Work sharing: the share state of this work and, for a work opened with view access, the read-only reason.
  const share = pluginApi?.share;
  const [shareState, setShareState] = useState<StudioShareState>();
  // View-only link (owner only): its state is read when the invite dialog opens.
  const linkApi = pluginApi?.link;
  const [linkState, setLinkState] = useState<StudioLinkState>();
  const [readOnly, setReadOnly] = useState<string>();
  // 워크스페이스(팀): 이 작품이 지금 팀의 작품이면 팀·작품 행. 서버가 워크스페이스를 알리지 않으면 null 이라 화면은 그대로다.
  const workspaceApi = pluginApi?.workspace;
  const teamWork = useTeamWork(workspaceApi, shareState?.workId);
  useEffect(() => {
    let live = true;
    void share?.state(packId).then(next => { if (live) setShareState(next); }).catch(() => undefined);
    void editor?.access?.(packId).then(access => { if (live) setReadOnly(access.editable ? undefined : access.reason); }).catch(() => undefined);
    return () => { live = false; };
  }, [share, editor, packId]);
  const [asking, setAsking] = useState(false);
  const [fresh, setFresh] = useState<{ readonly node: string; readonly records: readonly ChangeRecord[] } | null>(null);
  const [assets, setAssets] = useState<readonly string[]>([]);
  const [tracks, setTracks] = useState<readonly PackAudioTrack[]>([]);
  const [notes, setNotes] = useState<readonly string[]>([]);
  const [outbox, setOutbox] = useState<ChatOutbox | null>(() => {
    if (firstTurn) return firstTurn;
    // Made with "ask before making": the first turn plans and asks instead of reporting the create run.
    const created = loadThreads(packId).length === 0 ? creationOf(packId) : null;
    return created?.askFirst ? { id: 'ask-first:' + packId, text: created.text, plan: true } : null;
  });
  const [focus, setFocus] = useState<{ readonly panel: Panel; readonly at: number } | null>(null);
  // 세계관 탭의 World 게임 보기와 그 편집 상태(탭을 옮겨도 남고, 작품에 저장된 초안으로 시작해 고친 것을 초안으로 저장한다).
  const worldGame = useWorldGame(packId, pack, editor);
  // Pictures being drawn and why the last one failed, by node or canvas tile id.
  const [drawing, setDrawing] = useState<ReadonlySet<string>>(() => new Set());
  const [drawErrors, setDrawErrors] = useState<Readonly<Record<string, string>>>({});
  const [tokens, setTokens] = useState<{ readonly inputTokens: number; readonly outputTokens: number } | null>(null);
  const [saveIssue, setSaveIssue] = useState<SaveIssue | null>(null);
  const [mending, setMending] = useState(false);
  const [threads, setThreads] = useState<readonly StoredThread[]>(() => loadThreads(packId));
  const [threadId, setThreadId] = useState(() => threads[0]?.id ?? newThreadId());
  const turnsRef = useRef<readonly SeedTurn[]>([]);
  // A work made from the home: its questions, production card and plan run in the chat panel before anything else.
  const creation = useCreation({ packId, editor, providers, providersKnown, provider,
    reload: async () => { const disk = await engine.getPack(packId); if (disk) { packRef.current = disk; onPack(disk); } },
    onDone: () => setThreadId(newThreadId()),
    onConnect: () => store.getState().navigate({ name: 'connect', returnTo: { name: 'plugins', view: 'studio', packId } }) });
  // 보기만 하는 작품이거나 아직 만드는 중이면 흐름·세계·캔버스 편집을 잠근다(만드는 중 고친 것은 초안이 채우며 덮인다).
  const frozen = readOnly ?? (creation.making ? t('plugins-studio.v5MakeHold') : undefined);
  const fileRef = useRef<HTMLInputElement>(null);
  const graph = useMemo(() => packToFlow(pack), [pack]);
  const script = useMemo(() => packToPreview(pack), [pack]);
  const tour = tourNode(graph.nodes);
  const publish = useWorkPublish(pack);

  const refreshAssets = useCallback(() => {
    void editor?.assets(packId).then(setAssets).catch(() => undefined);
  }, [editor, packId]);
  useEffect(() => {
    let live = true;
    void editor?.assets(packId).then(list => { if (live) setAssets(list); }).catch(() => undefined);
    void pluginApi?.audio?.list(packId).then(list => { if (live) setTracks(list); }).catch(() => undefined);
    return () => { live = false; };
  }, [editor, pluginApi, packId]);

  const addChip = useCallback((chip: ContextChip) => setChips(list => [...list.filter(c => c.key !== chip.key), chip]), []);
  const onPick = useCallback((pick: PreviewPick) => addChip({ key: pick.target.type + ':' + pick.target.id, label: pick.label }), [addChip]);
  // Stable play handlers: usePreview cancels the running play whenever cancelPlay changes.
  const playing = useMemo(() => ({
    ...(editor?.play ? { play: editor.play.bind(editor) } : {}),
    ...(editor?.cancelPlay ? { cancelPlay: editor.cancelPlay.bind(editor) } : {}),
  }), [editor]);
  // Talking to the character in the preview is one play conversation per open work (it stays out of my conversations).
  const talkRun = useRef('talk-' + globalThis.crypto.randomUUID());
  useEffect(() => () => { void editor?.cancelPlay?.(talkRun.current); }, [editor]);
  const characterId = script?.kind === 'chat' ? script.characterId : undefined;
  const talk = useMemo(() => {
    const play = editor?.play;
    if (!play || !characterId) return undefined;
    return async (text: string, _history: readonly ChatLine[]): Promise<TalkReply> => {
      const turns = await play.call(editor, { runId: talkRun.current, packId, provider: provider as ChatProviderId, characterId, maxTurns: 1, reader: text });
      return { reply: turns.at(-1)?.reply ?? '' };
    };
  }, [editor, packId, provider, characterId]);
  const preview = usePreview({ script, packId, provider: provider as ChatProviderId, onPick, ...playing, ...(talk ? { talk } : {}) });

  /** Saves the given edits one by one. Each saved section shows at once, so a save that stops halfway leaves the screen matching the disk. */
  const saveEdits = useCallback(async (edits: readonly StudioEdit[], next: Pack): Promise<boolean> => {
    if (!editor) return false;
    let saved = packRef.current;
    let at = 0;
    try {
      for (; at < edits.length; at++) {
        const edit = edits[at]!;
        await editor.save(packId, edit);
        saved = withSection(saved, edit);
        packRef.current = saved;
      }
    } catch (cause) {
      packRef.current = saved;
      onPack(saved);
      // Another window or device saved first when the disk no longer holds what the failed edit started from.
      const failed = edits[at];
      const disk = await engine.getPack(packId).catch(() => null);
      const conflict = Boolean(disk && failed && sectionOf(disk, failed.section) !== sectionOf(saved, failed.section));
      setSaveIssue({ message: errorText(cause), conflict, base: saved, next });
      // A shared work may have been saved by someone else first: refresh its state so "get latest" shows.
      void share?.state(packId).then(setShareState).catch(() => undefined);
      return false;
    }
    packRef.current = next;
    onPack(next);
    setSaveIssue(null);
    return true;
  }, [editor, engine, onPack, packId, share]);
  /** Saves every section that changed between the current pack and next, then shows next. A failure is shown, never thrown. */
  const savePack = useCallback((next: Pack) => saveEdits(packEdits(packRef.current, next), next), [saveEdits]);
  /** Writes change records; answers with each record as it stands (stale when the place was edited since, unapplied when the save failed). */
  /** 바뀐 내용을 적용하고 저장한다. saved 는 저장 성공 여부다(전부 낡아 적용할 것이 없어도 저장 실패가 아니다). */
  const applyChanges = async (records: readonly ChangeRecord[]): Promise<{ readonly records: readonly ChangeRecord[]; readonly saved: boolean }> => {
    const result = applyRecords(packRef.current, records);
    if (await savePack(result.pack)) return { records: result.records, saved: true };
    return { records: records.map(r => ({ ...r, applied: !r.applied })), saved: false };
  };
  /** After a failed save: read the saved work again, and put the writer's texts back on top of it when asked. */
  const reload = async (keepMine: boolean) => {
    const issue = saveIssue;
    if (!issue) return;
    setMending(true);
    try {
      const disk = await engine.getPack(packId);
      if (!disk) return;
      packRef.current = disk;
      onPack(disk);
      setSaveIssue(null);
      if (!keepMine) return;
      const mine = studioTextPaths(issue.next).filter(path => readStudioText(issue.next, path) !== readStudioText(issue.base, path));
      const merged = mine.reduce((p, path) => writeStudioText(p, path, readStudioText(issue.next, path) ?? '') ?? p, disk);
      if (merged !== disk) await savePack(merged);
    } catch (cause) {
      setSaveIssue({ ...issue, message: errorText(cause) });
    } finally {
      setMending(false);
    }
  };
  // Shared work: someone saved a newer revision first. Getting it keeps this device's content as a backup file first.
  const [pulling, setPulling] = useState(false);
  const [pulled, setPulled] = useState(false);
  const behind = shareState?.latest !== undefined && shareState.revision !== undefined && shareState.latest > shareState.revision;  const pullLatest = async () => {
    if (!share) return;
    setPulling(true);
    try {
      const result = await share.pull(packId);
      const disk = await engine.getPack(packId);
      if (disk) { packRef.current = disk; onPack(disk); }
      setSaveIssue(null);
      setPulled(Boolean(result.backup));
      setShareState(await share.state(packId));
      const access = await editor?.access?.(packId);
      if (access) setReadOnly(access.editable ? undefined : access.reason);
    } catch (cause) {
      setSaveIssue({ message: errorText(cause), conflict: false, base: packRef.current, next: packRef.current });
    } finally {
      setPulling(false);
    }
  };
  const retry = async () => {
    if (!saveIssue) return;
    setMending(true);
    try { await savePack(saveIssue.next); } finally { setMending(false); }
  };

  const saveLayout = (next: LayoutState) => {
    onLayoutState(next);
    void editor?.saveLayout?.(packId, toSavedLayout(next, DEFAULT_TABS)).catch(() => undefined);
  };
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const fitFlow = useCallback((view: FlowView) => onLayoutState({ ...layoutRef.current, view, fresh: false }), [onLayoutState]);
  // Saved records of the work and the way back to one, when the editor keeps them.
  const snapshots = editor?.snapshots && editor.restoreSnapshot ? editor : null;
  const listSnapshots = useCallback(() => snapshots?.snapshots?.(packId) ?? Promise.resolve([]), [snapshots, packId]);
  const restoreSnapshot = async (id: string) => {
    await snapshots?.restoreSnapshot?.(packId, id);
    const disk = await engine.getPack(packId);
    if (disk) { packRef.current = disk; onPack(disk); setSaveIssue(null); }
  };

  // The tour starts when the work opens and the guide is still pending; its "ask" step opens the node form.
  const started = useRef(false);
  const { dispatch, guide, tour: step } = onboarding;
  useEffect(() => {
    // A work still being made runs the tour after its first result, not over the plan card.
    if (started.current || !guide || !tourOn || creation.making) return;
    started.current = true;
    dispatch({ type: 'tour-start' });
  }, [dispatch, guide, tourOn, creation.making]);
  useEffect(() => { if (step === ASK_STEP && tour) setSelected(tour.id); }, [step, tour]);

  const select = (id: string | null) => {
    setSelected(id);
    setFresh(null);
    const node = graph.nodes.find(n => n.id === id);
    if (node) addChip({ key: 'node', label: node.title });
    else setChips(list => list.filter(c => c.key !== 'node'));
  };

  const append = async (from: FlowNode): Promise<string | undefined> => {
    const current = packRef.current;
    if (from.ref.type === 'episode' && current.story) {
      const { story, id } = appendEpisode(current.story, from.ref.id, t('plugins-studio.v5NewEpisode'), t('plugins-studio.v5NewNodeSummary'));
      return await savePack({ ...current, story }) ? 'ep:' + id : undefined;
    }
    const owner = from.ref.type === 'arc' ? from.ref.characterId : from.ref.type === 'greeting' ? from.ref.id : undefined;
    if (!owner) return undefined;
    const added = appendStage(current, owner, t('plugins-studio.v5NewStage'));
    if (!added.nodeId) return undefined;
    return await savePack(added.pack) ? added.nodeId : undefined;
  };

  const model = PROVIDER_LABELS[provider as ChatProviderId] ?? provider;
  /** Shows path as the target's picture: the pack takes it (a cover through its own save) and the work state remembers the choice. */
  const showPicture = async (target: ImageTarget, path: string, added: boolean): Promise<boolean> => {
    const current = packRef.current;
    const before = targetPictures(current, target);
    const key = imageKey(target);
    // The work state keeps the picture as a version even when the pack save below fails.
    const kept = added ? addVersion(layoutRef.current, key, path, before) : chooseVersion(layoutRef.current, key, path, before);
    saveLayout(kept);
    const next = withPicture(current, target, path, kept);
    if (next === current) return true;
    return target.kind === 'cover'
      ? saveEdits([{ section: 'cover', previous: current.manifest.cover ?? '', value: path }], next)
      : savePack(next);
  };
  /** Every picture version of a target, oldest first, and the index of the one it shows. */
  const versionsFor = (target: ImageTarget) => {
    const own = targetPictures(pack, target);
    const versions = versionsOf(layout, imageKey(target), own);
    const showing = own[own.length - 1] ?? own[0];
    const at = showing ? versions.indexOf(showing) : -1;
    return { versions, at: at >= 0 ? at : versions.length - 1 };
  };
  /**
   * Draws one picture of a target with the connected provider, with the target's style and aspect when known.
   * The new picture becomes the target's chosen version (the earlier ones stay); a failure keeps the provider's reason.
   */
  const drawPicture = async (key: string, prompt: string, target?: DrawableTarget, look: { style?: string; aspect?: StudioDrawAspect } = {}): Promise<string | null> => {
    if (!editor?.draw || drawing.has(key)) return null;
    setDrawing(all => new Set(all).add(key));
    setDrawErrors(({ [key]: _gone, ...rest }) => rest);
    try {
      const path = await editor.draw({ runId: 'draw-' + globalThis.crypto.randomUUID(), packId, provider: provider as ChatProviderId, prompt,
        ...(target ? { target } : {}), ...(look.style ? { style: look.style } : {}), ...(look.aspect ? { aspect: look.aspect } : {}) });
      if (target) await showPicture(target, path, true);
      refreshAssets();
      return path;
    } catch (error) {
      setDrawErrors(all => ({ ...all, [key]: t('plugins-studio.v5DrawFailed', { reason: error instanceof Error ? error.message : String(error) }) }));
      return null;
    } finally {
      setDrawing(all => { const next = new Set(all); next.delete(key); return next; });
    }
  };
  /**
   * Puts the writer's own picture in a tile (the production card's "upload" and "later"): it joins the work's assets
   * and becomes the target's chosen version, like a drawing. A failure shows under the tile.
   */
  const uploadPicture = async (key: string, file: File, target: ImageTarget) => {
    if (!editor?.importImage || drawing.has(key)) return;
    setDrawing(all => new Set(all).add(key));
    setDrawErrors(({ [key]: _gone, ...rest }) => rest);
    try {
      if (!ATTACH_IMAGES.includes(file.type)) throw new Error(t('plugins-studio.v5CanvasUploadKinds'));
      const path = await editor.importImage(packId, await pngDataUrl(file));
      refreshAssets();
      if (!await showPicture(target, path, true)) throw new Error(t('plugins-studio.v5SaveFailed'));
    } catch (error) {
      setDrawErrors(all => ({ ...all, [key]: t('plugins-studio.v5AttachFailed', { name: file.name, reason: errorText(error) }) }));
    } finally {
      setDrawing(all => { const next = new Set(all); next.delete(key); return next; });
    }
  };
  /** An episode's drawing look: its scene's style. */
  const episodeLook = (episodeId: string): { style?: string } => {
    const current = packRef.current;
    const sceneId = current.story?.episodes.find(e => e.id === episodeId)?.sceneId;
    const style = current.story?.scenes?.find(s => s.id === sceneId)?.artStyle;
    return style ? { style } : {};
  };
  /** An episode's picture prompt: its scene header, else its goal, else its title. */
  const episodePrompt = (episodeId: string) => {
    const current = packRef.current;
    const episode = current.story?.episodes.find(e => e.id === episodeId);
    const scene = current.story?.scenes?.find(s => s.id === episode?.sceneId);
    return scene?.header || episode?.goal || episode?.title || current.manifest.name;
  };
  /** One request on one node: the chat model changes that node's places only, the form offers keep and undo, the chat keeps a line. */
  /** 저장까지 됐거나 바꿀 것이 없었으면 true, 바뀐 내용의 저장이 실패했으면 false. */
  const askNode = async (node: FlowNode, text: string): Promise<boolean> => {
    if (!editor?.chat) return true;
    let ok = true;
    setAsking(true);
    try {
      const reply = await editor.chat({ runId: 'node-' + globalThis.crypto.randomUUID(), packId, provider: provider as ChatProviderId,
        input: [text], context: [node.title], plan: false });
      const records = recordsUnder(changeRecords(reply.changes ?? []), nodePlaces(packRef.current, node));
      if (records.length) {
        const result = await applyChanges(records);
        const applied = result.records.filter(r => r.applied);
        if (applied.length) setFresh({ node: node.id, records: applied });
        // 적용된 것이 없어도(전부 낡음) 저장 실패는 아니다: 저장 성공 여부만 본다.
        ok = result.saved;
      }
      setNotes(list => [...list, t('plugins-studio.v5DetailRequest', { kind: nodeKind(graph.nodes, node), text })]);
    } finally {
      setAsking(false);
    }
    return ok;
  };
  const keep = () => setFresh(null);
  const undo = () => { if (fresh) void applyChanges(fresh.records.map(r => ({ ...r, applied: false }))); setFresh(null); };
  /** The writer flips a node's picture version: the pack shows it and the work state remembers it. */
  const pickVersion = (target: ImageTarget, index: number) => {
    const path = versionsFor(target).versions[index];
    if (path) void showPicture(target, path, false);
  };

  const selectedNode = graph.nodes.find(n => n.id === selected) ?? null;
  // 같이 고치기(팀 작품): 접속자·노드 위 표시·남이 잡은 노드. 남이 잡은 노드의 폼은 보기만으로 연다.
  // 세계관 노드는 폼에 포커스가 있거나 고친 내용이 있을 때만 잡는다(고르기만으로 팀 전체의 세계관 저장을 막지 않게).
  const [loreHold, setLoreHold] = useState<{ readonly node: string; readonly focus: boolean; readonly dirty: boolean }>();
  useEffect(() => { setLoreHold(undefined); }, [selected]);
  const loreEditing = Boolean(selected && loreHold?.node === selected && (loreHold.focus || loreHold.dirty));
  const coedit = useCoedit({ api: workspaceApi, team: teamWork.team, packId, nodes: graph.nodes, selected: selectedNode ?? undefined, editable: !frozen, loreEditing });
  // 저장 알림은 이 기기가 아직 갖지 않은 리비전일 때만 보인다. 내 계정 id 를 모를 때(노드를 잡지 않은 편집자) 내 저장도
  // 남의 저장으로 오므로, 이 기기가 마지막으로 받거나 올린 리비전(share.state)과 비교해 이미 가진 것이면 알리지 않는다.
  const savedNotice = coedit.saved;
  const dismissSaved = coedit.dismissSaved;
  const [savedChecked, setSavedChecked] = useState<number>();
  useEffect(() => {
    if (!savedNotice) return undefined;
    const target = savedNotice.revision;
    if (target === undefined || !share) { setSavedChecked(savedNotice.at); return undefined; }
    let live = true;
    void share.state(packId).then(next => {
      if (!live) return;
      setShareState(next);
      if (next.revision !== undefined && next.revision >= target) dismissSaved();
      else setSavedChecked(savedNotice.at);
    }, () => { if (live) setSavedChecked(savedNotice.at); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedNotice, share, packId]);
  const nodeOwnForm = selectedNode ? nodeForm(selectedNode) : null;
  const loreId = selectedNode?.kind === 'lore' ? selectedNode.id : undefined;
  // 고친 내용의 세대: 새로 쓸 때마다 올린다. 앞서 보낸 저장·요청이 늦게 끝나도 그 뒤에 새로 쓴 고친 내용을 지우지 않게 한다.
  const loreGen = useRef(0);
  const touchLore = (next: { focus?: boolean; dirty?: boolean }) => {
    if (!loreId) return;
    if (next.dirty) loreGen.current += 1;
    setLoreHold(prev => {
      const base = prev?.node === loreId ? prev : { node: loreId, focus: false, dirty: false };
      return { ...base, ...next };
    });
  };
  // 세계관 노드는 저장에 성공하면 고친 내용 표시를 지운다. 실패하면 폼이 떠 있는 동안 잡아 둔다(폼이 사라지면 LoreFormWatch 가 내려놓는다).
  // gen 은 그 저장·요청을 시작할 때의 세대다. 그 뒤에 새로 고쳤으면 지우지 않는다.
  const releaseLoreDirty = (id: string, gen: number) => {
    if (loreGen.current !== gen) return;
    setLoreHold(prev => prev && prev.node === id ? { ...prev, dirty: false } : prev);
  };
  /** 세계관 노드의 저장·요청을 마친 뒤 결과가 성공(ok)일 때만 고친 내용을 지운다. 다른 노드는 그냥 둔다. */
  const afterLore = (node: FlowNode, done: Promise<boolean | undefined>) => {
    if (node.kind !== 'lore') { void done.catch(() => undefined); return; }
    const gen = loreGen.current;
    // 요청이 던지면(모델 오류) 바뀐 것이 없으므로 내려놓는다. 저장이 실패(false)하면 잡아 둔다.
    void done.then(ok => { if (ok !== false) releaseLoreDirty(node.id, gen); }, () => releaseLoreDirty(node.id, gen));
  };
  const ownForm = loreId && nodeOwnForm
    ? <LoreFormWatch onTouch={touchLore}>{nodeOwnForm}</LoreFormWatch>
    : nodeOwnForm;
  // 남이 잡은 노드의 폼은 읽기만: 입력·보내기는 끄되(disabled) 글은 읽고 고를 수 있게 둔다. AI 요청 칸은 team.css 가 숨긴다.
  // 팀 작품에서는 fieldset 을 늘 두고 disabled 만 바꾼다: 잠금이 생기거나 풀려도 폼이 다시 그려지지 않아 쓰던 칸의 포커스·임시 글이 남는다.
  // 팀 정보가 늦게 와도(coedit.on 이 나중에 켜져도) 다시 그리지 않게, 접속 표시를 보낼 수 있는 앱이면 처음부터 fieldset 을 둔다.
  const form = ownForm && (coedit.on || workspaceApi?.onPresence)
    ? <fieldset disabled={Boolean(coedit.lockedName)} className="oc-sv5__ro" {...(coedit.lockedName ? { 'data-studio': 'peer-lock' } : {})}>{ownForm}</fieldset>
    : ownForm;
  // 팀 작품에서 대화가 작품을 바꾸므로 보기 권한이거나 고른 노드를 남이 잡고 있으면 보내기를 막고 이유를 입력칸에 보인다.
  // 팀과 무관한 읽기 전용(플래그 꺼짐·받은 작품)은 예전 그대로 둔다.
  const chatHold = creation.making ? t('plugins-studio.v5MakeHold')
    : readOnly && coedit.on ? t('studio-team.viewOnlyChat')
      : coedit.lockedName ? t('studio-team.lockedChat', { name: coedit.lockedName }) : undefined;
  function nodeForm(node: FlowNode) {
    const isFresh = fresh?.node === node.id;
    if (graph.kind === 'chat') {
      return <CharChatForm pack={pack} node={node} image={url} onPack={next => { afterLore(node, savePack(next)); }} tour={node.id === tour?.id}
        // AI 요청은 보낸 순간 쓰던 글이 빈다. 바뀐 내용의 저장이 성공하면(또는 바뀐 것이 없으면) 고친 내용 표시를 지운다.
        onAsk={text => { afterLore(node, askNode(node, text)); }} model={model} busy={asking} fresh={isFresh} onKeep={keep} onUndo={undo} />;
    }
    const episodeId = node.ref.type === 'episode' ? node.ref.id : null;
    const target: ImageTarget | null = episodeId ? { kind: 'scene', id: episodeId } : null;
    const shown = target ? versionsFor(target) : { versions: [], at: -1 };
    return <NodeForm node={node} model={model} busy={asking} fresh={isFresh}
      values={nodeValues(pack, node)} images={shown.versions.map(url)} version={shown.at}
      {...(target ? { onVersion: (index: number) => pickVersion(target, index) } : {})}
      {...(editor?.draw && episodeId && target ? { onRedraw: () => { void drawPicture(node.id, episodePrompt(episodeId), target, episodeLook(episodeId)); } } : {})}
      drawing={drawing.has(node.id)} {...(drawErrors[node.id] ? { drawError: drawErrors[node.id] } : {})}
      onField={(key: NodeFieldKey, value: string) => {
        const next = setNodeField(packRef.current, node, key, value);
        if (!next) return;
        afterLore(node, savePack(next));
      }}
      onAsk={text => { afterLore(node, askNode(node, text)); }} onKeep={keep} onUndo={undo} />;
  }
  const look = useMemo(() => graph.kind === 'chat' ? charchatLook(pack, url) : storyLook(pack, url, () => undefined), [graph.kind, pack, url]);

  const run: ChatRunner = async (request, io) => {
    if (!editor?.chat) throw new Error(t('plugins-studio.v5Model'));
    const runId = 'chat-' + globalThis.crypto.randomUUID();
    const stop = () => { void editor.cancelChat?.(runId); };
    request.signal.addEventListener('abort', stop, { once: true });
    // The plan progress card follows the steps the runner announces.
    const offStep = editor.onChatStep?.(event => {
      const step = event.steps[event.current];
      if (event.runId === runId && step) io.progress(event.current + 1, event.steps.length, t(STEP_LABEL[step]), event.steps.map(s => t(STEP_LABEL[s])));
    });
    let reply: Awaited<ReturnType<NonNullable<typeof editor.chat>>>;
    setChatBusy(true);
    try {
      // An attached text file goes in ahead of the writer's words, under its name.
      const docs = request.context.flatMap(label => { const text = attached.current.get(label); return text ? [label + '\n' + text] : []; });
      reply = await editor.chat({ runId, packId, provider: request.provider as ChatProviderId, input: [...docs, ...request.input], context: [...request.context], plan: request.plan, depth: request.depth });
    } finally {
      setChatBusy(false);
      offStep?.();
      request.signal.removeEventListener('abort', stop);
    }
    if (reply.usage) setTokens(reply.usage);
    for (const step of reply.steps) io.step(t(STEP_LABEL[step]));
    const approve = reply.approve ?? { count: 1, credits: 0 };
    const answers = reply.questions?.length ? await io.ask(chatQuestions(reply.questions, approve.count, approve.credits)) : null;
    if (reply.approve && await io.approve(reply.approve) === 'deny') return { answer: t('plugins-studio.v5DeniedAnswer') };
    const changes = changeRecords(reply.changes ?? []);
    const records = changes.length ? (await applyChanges(changes)).records : [];
    // Pictures: what the runner drew, and a redraw of the focused episode when the writer chose it.
    const drawn = [...(reply.images ?? [])];
    if (answers?.includes(t('plugins-studio.v5QRedrawYes')) && editor.draw) {
      const node = graph.nodes.find(n => n.ref.type === 'episode' && request.context.includes(n.title)) ?? graph.nodes.find(n => n.ref.type === 'episode');
      if (node?.ref.type === 'episode') {
        io.step(t(STEP_LABEL.draw));
        const path = await drawPicture(node.id, episodePrompt(node.ref.id), { kind: 'scene', id: node.ref.id }, episodeLook(node.ref.id));
        if (path) drawn.push(path);
      }
    }
    return { answer: reply.answer || t('plugins-studio.v5DoneAnswer'), ...(records.length ? { changes: records } : {}), ...(drawn.length ? { images: drawn.map(url) } : {}) };
  };

  // Conversations: each is kept per work; the first one of a new work opens with the create run.
  const seed = useMemo<readonly SeedTurn[]>(() => {
    const kept = loadThreads(packId).find(x => x.id === threadId);
    if (kept) return kept.turns;
    // No conversation yet: the create run of this device, or what the work is about when it was made elsewhere.
    const created = threads.length === 0 ? creationOf(packId) ?? creationFallback(packRef.current) : null;
    return created && !created.askFirst && !created.making ? [creationSeed(packRef.current, created, url)] : [];
    // The seed is read once per conversation; later turns come back through onSnapshot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [packId, threadId]);
  const keepThread = useCallback((turns: readonly SeedTurn[]) => {
    turnsRef.current = turns;
    setThreads(saveThread(packId, { id: threadId, updatedAt: Date.now(), turns }));
  }, [packId, threadId]);
  const openThread = (id: string, turns?: readonly SeedTurn[]) => {
    if (turns) setThreads(saveThread(packId, { id, updatedAt: Date.now(), turns }));
    turnsRef.current = turns ?? [];
    setNotes([]);
    setThreadId(id);
  };
  const onCommand = (cmd: ChatCommand): boolean => {
    if (cmd === '/publish') { setModal('publish'); return true; }
    if (cmd === '/compact') { openThread(newThreadId(), compactTurns(turnsRef.current)); return true; }
    return false;
  };

  const sendFromCanvas = (item: CanvasItem, target: CanvasTarget, text: string) => {
    const current = packRef.current;
    const label = target.type === 'episode'
      ? (target.number !== undefined ? t('plugins-studio.v5NodeEpisode', { n: target.number }) : t('plugins-studio.v5NodeEnding')) + ' · ' + (current.story?.episodes.find(e => e.id === target.id)?.title ?? '')
      : target.type === 'character' ? (current.characters.find(c => c.id === target.id)?.name ?? '') + ' · ' + item.label : item.label;
    setOutbox({ id: 'canvas-' + globalThis.crypto.randomUUID(), text, context: [label] });
  };
  // A work made to be filled by hand (the production card's "upload" or "later") lays out empty tiles to upload into.
  const slots = useMemo(() => handFilled(creationOf(packId)), [packId, creation.making]);
  const canvas = useMemo(() => canvasModel(pack, url, tracks, { slots }), [pack, url, tracks, slots]);
  // An expression drawn before the set of six is whole lives in the work state: its tile shows the chosen version.
  const canvasItems = useMemo(() => canvas.items.map(item => {
    const target = canvas.targets.get(item.id);
    if (target?.type !== 'character' || !target.expression) return item;
    const chosen = layout.images?.[imageKey({ kind: 'character', id: target.id, expression: target.expression })]?.chosen;
    if (!chosen) return item;
    const { empty: _empty, ...rest } = item;
    return { ...rest, src: url(chosen) };
  }), [canvas, layout.images, url]);
  const canvasForm = (item: CanvasItem) => {
    const target = canvas.targets.get(item.id);
    if (!target) return null;
    const current = packRef.current;
    let text = '';
    const chips: string[] = [];
    const aspect = ratioOf(item);
    // The work's style (its first scene that names one) for a cover or person, and an episode's own scene style when it has one.
    const workStyle = current.story?.scenes?.find(s => s.artStyle)?.artStyle;
    let style = workStyle;
    let drawTarget: ImageTarget;
    if (target.type === 'episode') {
      const episode = current.story?.episodes.find(e => e.id === target.id);
      const scene = current.story?.scenes?.find(s => s.id === episode?.sceneId);
      text = scene?.header ?? episode?.goal ?? '';
      style = scene?.artStyle ?? workStyle;
      drawTarget = { kind: 'scene', id: target.id };
    } else if (target.type === 'background') {
      const scene = current.story?.scenes?.find(s => s.id === target.id);
      text = scene?.header ?? scene?.title ?? '';
      style = scene?.artStyle ?? workStyle;
      drawTarget = { kind: 'background', id: target.id };
    } else if (target.type === 'character') {
      const character = current.characters.find(c => c.id === target.id);
      text = target.expression ? item.label : character?.persona ?? '';
      drawTarget = { kind: 'character', id: target.id, ...(target.expression ? { expression: target.expression } : {}) };
    } else {
      text = current.manifest.tagline ?? current.manifest.name;
      drawTarget = { kind: 'cover' };
    }
    // The chips are what the drawing is asked for: the style, the tile's aspect and which version shows now.
    const shown = versionsFor(drawTarget);
    if (style) chips.push(style);
    chips.push(aspect);
    if (shown.versions.length) chips.push(t('plugins-studio.v5VersionOf', { current: shown.at + 1, total: shown.versions.length }));
    // A background is not a drawing target of the provider: its prompt goes to the chat, and the writer uploads its picture.
    const drawable = drawTarget.kind === 'background' ? null : drawTarget;
    const draw = editor?.draw && drawable ? (value: string) => { void drawPicture(item.id, value, drawable, { ...(style ? { style } : {}), aspect }); } : null;
    const upload = !frozen && editor?.importImage ? (file: File) => { void uploadPicture(item.id, file, drawTarget); } : undefined;
    return <CanvasPrompt key={item.id} text={text} chips={chips} busy={drawing.has(item.id)} error={drawErrors[item.id]}
      onSend={value => draw ? draw(value) : sendFromCanvas(item, target, value)} onUpload={upload} />;
  };

  // Attached text files ride along with the next chat turns whose context names them.
  const attached = useRef(new Map<string, string>());
  /** "+ add an image or file": a picture joins the work's assets, a text file joins the chat context; both show as a chip. */
  const importFile = async (file: File) => {
    if (ATTACH_IMAGES.includes(file.type)) {
      if (!editor?.importImage) return;
      const path = await editor.importImage(packId, await pngDataUrl(file));
      refreshAssets();
      addChip({ key: 'file:' + path, label: file.name });
      return;
    }
    if (!isTextFile(file)) throw new Error(t('plugins-studio.v5AttachKinds'));
    attached.current.set(file.name, (await file.text()).slice(0, MAX_ATTACHED_TEXT));
    addChip({ key: 'doc:' + file.name, label: file.name });
  };

  const expressions = graph.kind === 'chat' && pack.characters[0]
    ? Object.fromEntries(expressionSet(pack.characters[0]).map(e => [e.expr, url(e.path)])) as Partial<Record<Expression, string>>
    : undefined;
  // Docs: the about document first, then a story's episode scripts or a character chat's people and memory (lore).
  const about: DocEntry = { id: ABOUT_DOC, heading: t('plugins-studio.v5DocAbout'), text: pack.aboutText ?? '', placeholder: t('plugins-studio.v5DocAboutHint') };
  // A person's doc: the persona, then the ALTR fields (role, profile, traits…) under it. A story shows only the people who carry such fields.
  const personDoc = (c: Character): DocEntry => ({ id: 'characters/' + c.id + '/persona', heading: c.name, text: c.persona,
    extra: <PersonFields key={c.id} character={c} characters={pack.characters} readOnly={Boolean(frozen)}
      onSave={async apply => { await saveInTurn(current => ({ ...current, characters: current.characters.map(x => x.id === c.id ? apply(x) : x) })); }} /> });
  const docs = [about, ...graph.kind === 'chat'
    ? [...pack.characters.map(personDoc),
      ...pack.lore.map(l => ({ id: 'lore/' + l.id + '/content', heading: l.keys.join(', '), text: l.content }))]
    : [...(pack.story?.episodes ?? []).map(e => ({ id: 'episodes/' + e.id + '/body', heading: e.title, text: e.body ?? '' })),
      ...pack.characters.filter(hasPersonFields).map(personDoc)]];
  // The docs and items autosaves both write the story section: they take turns, and each builds its pack from the latest saved one.
  const saveInTurn = (build: (current: Pack) => Pack | null) => {
    const turn = docsTurn.current.then(async () => {
      const next = build(packRef.current);
      if (next && !await savePack(next)) throw new Error(t('plugins-studio.v5SaveFailed'));
    });
    docsTurn.current = turn.catch(() => undefined);
    return turn;
  };
  // An about document of only spaces is no document (saving it removes the file).
  const saveDocs = (changes: Readonly<Record<string, string>>) => saveInTurn(current => Object.entries(changes)
    .reduce((p, [path, text]) => path === ABOUT_DOC ? { ...p, aboutText: text.trim() ? text : '' } : writeStudioText(p, path, text) ?? p, current));
  // The detail page HTML (detail.html); an empty one removes the file and the reader's page falls back to the genre sections.
  const saveDetailHtml = (html: string) => saveInTurn(current => ({ ...current, detailHtml: html.trim() ? html : '' }));
  // Items (story.items) are saved with the story section; a pack without a story has no items.
  const saveItems = (items: Item[]) => saveInTurn(current => {
    if (!current.story) return null;
    const { items: _old, ...story } = current.story;
    return { ...current, story: items.length ? { ...story, items } : story };
  });
  const exportFile = async (kind: ExportKind) => {
    if (!editor?.exportFile) return undefined;
    const file = await editor.exportFile(packId, FORMATS[kind]);
    download(file.name, file.bytes);
    return file.name;
  };
  const copy = async (link: string) => { await navigator.clipboard?.writeText(link); };
  // ALTR World 게임(world.json): 고친 문서를 main 이 다시 검사하고(등급 필수) 바이트를 돌려준다.
  // 원격(웹·휴대폰)으로 연 화면은 world.json 을 내보내지 않으므로 내보내기 줄과 편집기를 아예 숨긴다(PC 에서만).
  const worldLink: WorldGameLink | undefined = frozen || remoteDevice || !editor?.exportFile ? undefined : {
    ...worldGame,
    onExport: async state => {
      const file = await editor.exportFile!(packId, 'world', state.doc);
      download(file.name, file.bytes);
      return file.name;
    },
    // World 올리기 줄은 앱이 연결(window.studioWorld 위 클라이언트)을 넣었을 때만 검사 칸의 내보내기 아래에 둔다.
    publish: worldPublishLink(worldPublish, packId, shareState?.access),
  };
  // 내보내기 메뉴로 열면 등급·검사 구역(내보내기 버튼이 있는 곳)을 바로 연다.
  const openWorldGame = (section?: WorldSection) => { worldGame.onOpen(true, section); setFocus({ panel: 'world', at: Date.now() }); };
  // 위 막대의 종류는 독자 상세 배지와 같은 판정: format: vn 스토리는 비주얼 노벨.
  const kindLabel = graph.kind === 'chat' ? t('plugins-studio.v5KindCharChat') : isVnPack(pack) ? t('plugins-studio.v5KindVn') : t('plugins-studio.v5KindStory');
  const me = { id: 'me', name: accountName || t('plugins-studio.v5Me') };
  const people = shareState?.members?.filter(member => member.kind !== 'invite').map(member => ({ id: member.id, name: member.name })) ?? [me];
  const shared = shareState?.access === 'edit' || shareState?.access === 'view';
  // A view-only link is the owner's: works opened with edit or view access never offer it.
  const linkShare = linkApi && linkState?.enabled && !shared ? {
    state: linkState, onState: setLinkState,
    publish: () => linkApi.publish(packId), rotate: () => linkApi.rotate(packId), revoke: () => linkApi.revoke(packId),
  } : undefined;
  const inviteShare = share && shareState?.enabled ? {
    state: shareState, onState: setShareState,
    invite: (email: string, role: 'edit' | 'view') => share.invite(packId, email, role),
    setRole: (kind: 'member' | 'invite', id: string, role: 'edit' | 'view') => share.setRole(packId, kind, id, role),
    revoke: (kind: 'member' | 'invite', id: string) => share.revoke(packId, kind, id),
  } : undefined;
  // 팀 작품이면 공유 패널의 공개 범위 사다리(비공개·팀)를 켠다. 바꾸기는 소유자·팀 관리자(work.manage)만.
  const visibilityShare = workspaceApi && teamWork.team ? {
    value: teamWork.team.work.visibility, teamName: teamWork.team.workspace.name, canManage: teamWork.team.work.manage, link: teamWork.team.work.link,
    onChange: async (next: WorkVisibility) => { await workspaceApi.setVisibility(teamWork.team!.work.workId, next); teamWork.reload(); },
  } : undefined;
  // View access: the chat, the node and canvas forms and the docs are off; the graph, canvas and preview stay readable.
  const locked = (node: ReactNode) => readOnly ? <fieldset disabled className="oc-sv5__ro" data-studio="view-only-lock">{node}</fieldset> : node;
  // 만드는 중에는 편집 칸만 잠근다: 대화 칸은 만들기 카드(제작 설정·다시 시도)를 눌러야 한다.
  const editLocked = (node: ReactNode) => frozen ? <fieldset disabled className="oc-sv5__ro" data-studio="view-only-lock">{node}</fieldset> : node;
  // The context ring: the provider's token count when it reports one, else an estimate from the conversation length.
  const usage: ContextUsage = tokens
    ? { used: tokens.inputTokens + tokens.outputTokens, limit: CONTEXT_LIMIT }
    : estimateUsage(threads.find(x => x.id === threadId)?.turns ?? seed);
  const pickFile = editor?.importImage ? () => fileRef.current?.click() : undefined;
  // 버전 기록: 넓은 폭은 위쪽 줄 저장 상태 옆, 900 미만은 예전처럼 탭 줄 오른쪽.
  const history = snapshots ? <VersionHistory list={listSnapshots} onRestore={restoreSnapshot} /> : null;

  return <div className="oc-sv5" data-studio="studio" data-pack={packId} data-view="work">
    <StudioRail {...props} onNav={to => narrow && to === 'assets' ? setFocus({ panel: 'assets', at: Date.now() }) : props.onNav(to)} />
    <div className="oc-sv5-main">
    <input ref={fileRef} type="file" accept={ATTACH_ACCEPT} hidden data-studio="attach-input"
      onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void importFile(file).catch(cause => setNotes(list => [...list, t('plugins-studio.v5AttachFailed', { name: file.name, reason: errorText(cause) })])); }} />
    <StudioTop title={pack.manifest.name} kind={kindLabel} published={publish.live} people={coedit.people ?? people} {...(shared ? { publishLocked: t('plugins-studio.v5PublishOwnerOnly') } : {})} {...(publish.link ? { previewLink: publish.link } : {})}
      onInvite={() => { setModal('invite'); void share?.state(packId).then(setShareState).catch(() => undefined); void linkApi?.state(packId).then(setLinkState).catch(() => undefined); }} onPublish={() => setModal('publish')} onExport={exportFile} onCopyLink={copy} saveFailed={saveIssue !== null}
      {...(narrow ? {} : { works: { current: packId, recent: props.works ?? [], onOpen: id => props.onOpenWork?.(id), onAll: () => props.onNav('works') } })}
      {...(!narrow && history ? { history } : {})} {...(worldLink ? { onWorldGame: openWorldGame } : {})} />
    {readOnly && coedit.on ? <ViewOnlyBar coedit={coedit} reason={t('plugins-studio.v5ViewOnlyBanner')} /> : null}
    {!readOnly && coedit.on && teamWork.team?.work.access === 'edit' ? <PublishRequestBar coedit={coedit} /> : null}
    {readOnly && !coedit.on ? <p className="oc-sv5__ro-note" role="note" data-studio="view-only">{t('plugins-studio.v5ViewOnlyBanner')}</p> : null}
    {!readOnly && creation.making ? <p className="oc-sv5__ro-note" role="note" data-studio="making-lock">{t('plugins-studio.v5MakeHold')}</p> : null}
    {behind && !coedit.saved ? <div className="oc-sv5__ro-note oc-sv5__pull-note" role="status" data-studio="share-behind">
      <span>{t('plugins-studio.v5PullLatestNote')}</span>
      <span className="oc-sv5-savealert__acts">
        <button type="button" data-studio="share-pull" disabled={pulling} onClick={() => { void pullLatest(); }}>{t('plugins-studio.v5PullLatest')}</button>
      </span>
    </div> : null}
    {pulled && !behind ? <p className="oc-sv5__ro-note" role="status" data-studio="share-pulled">{t('plugins-studio.v5PulledLatest')}</p> : null}
    {saveIssue ? <SaveAlert message={saveIssue.message} conflict={saveIssue.conflict} busy={mending}
      onRetry={() => { void retry(); }} onReloadKeep={() => { void reload(true); }} onReload={() => { void reload(false); }} /> : null}
    {coedit.saved && savedChecked === coedit.saved.at && !saveIssue ? <SavedNotice name={coedit.saved.name} busy={pulling}
      onShow={coedit.saved.node ? () => { select(coedit.saved!.node!); setFocus({ panel: 'flow', at: Date.now() }); } : undefined}
      onOpen={() => { coedit.dismissSaved(); void pullLatest(); }} onClose={coedit.dismissSaved} /> : null}
    {coedit.on ? <LockNotice key={selectedNode?.id ?? ''} coedit={coedit} onOpen={id => { select(id); setFocus({ panel: 'flow', at: Date.now() }); }} /> : null}
    <WorkShell thread={pack.manifest.name} focus={focus}
      {...(panel || hasWorld(pack) ? { initialTabs: worldTabs(pack, panel) } : {})}
      chat={locked(<StudioChat key={threadId} thread={pack.manifest.name} run={run} usage={usage} onApplyChanges={async changes => (await applyChanges(changes)).records} context={chips} seed={seed}
        onDropContext={dropChip} mentions={mentionNames(pack)}
        history={threadSummaries(threads, threadId, Date.now())} onOpenThread={id => openThread(id)} onNewChat={() => openThread(newThreadId())}
        onFork={turnId => openThread(newThreadId(), forkTurns(turnsRef.current, turnId))} onSnapshot={keepThread}
        notes={notes} outbox={outbox} onCommand={onCommand} {...(pickFile ? { onAttach: pickFile } : {})}
        lead={creation.card} {...(chatHold ? { hold: chatHold } : {})}
        providers={providers} provider={provider} onProvider={onProvider} />)}
      panels={{
        flow: <FlowBoard graph={graph} layout={layout} onLayout={saveLayout} selected={selected} onSelect={select} {...(frozen ? {} : { onAppend: append })}
          tour={tour?.id ?? null} form={frozen ? null : form} look={look} onFit={fitFlow} {...(coedit.on ? { peers: coedit.marks } : {})} />,
        world: <>
          {coedit.loreLockedBy !== undefined ? <p className="oc-sv5__ro-note" role="status" data-studio="lore-lock-note">
            {t('studio-team.loreLocked', { name: coedit.loreLockedBy || t('studio-team.anotherMember') })}</p> : null}
          <WorldPanel pack={pack} assetUrl={url} {...(frozen ? {} : { onSave: savePack })} {...(worldLink ? { game: worldLink } : {})} />
        </>,
        canvas: <CanvasBoard items={canvasItems} layout={layout} onLayout={saveLayout} {...(frozen ? {} : { form: canvasForm })} {...(pickFile && !frozen ? { onAddAsset: pickFile } : {})} />,
        preview: <PreviewPanel preview={preview} assetUrl={url} />,
        assets: <AssetsPanel {...(expressions ? { expressions } : {})} images={assets.map(path => ({ id: path, src: url(path) }))} />,
        page: <DetailPagePanel pack={pack} html={pack.detailHtml ?? ''} assetUrl={url} generating={chatBusy} picked={pickedSection}
          versions={detailVersions(threads)} address={publish.link ?? pack.manifest.name} {...(narrow ? { onOpenReader: () => store.getState().navigate({ name: 'detail', packId }) } : {})}
          {...(frozen ? {} : { onPick: (section: { id: string; label: string }) => { setPickedSection(section.id); addChip({ key: SECTION_CHIP, label: sectionChipLabel(section, detailSections(pack.detailHtml ?? '').filter(s => s.label === section.label).length > 1) }); },
            onRestore: (html: string) => { void saveDetailHtml(html).catch(() => undefined); } })} />,
        docs: editLocked(<DocsPanel docs={docs} onSave={saveDocs}>
          {pack.story ? <ItemsEditor items={pack.story.items ?? []} onSave={saveItems} /> : null}
        </DocsPanel>),
      }}
      tools={{ flow: <FlowTools layout={layout} onLayout={saveLayout} />, preview: <PreviewTools preview={preview} /> }}
      {...(narrow && history ? { extra: history } : {})}
      {...(coedit.on && teamWork.team ? { activity: <WorkspaceActivity items={coedit.activity} titles={new Map([[teamWork.team.work.workId, pack.manifest.name]])} />, onActivity: coedit.loadActivity } : {})}
      overlay={step !== null ? <Coach step={step} onNext={() => dispatch({ type: 'tour-next' })} onSkip={() => dispatch({ type: 'tour-end' })} /> : null} />
    {modal === 'invite' ? <SharePanel me={me} {...(publish.link ? { previewLink: publish.link } : {})} {...(inviteShare ? { share: inviteShare } : {})} {...(linkShare ? { link: linkShare } : {})}
      {...(visibilityShare ? { visibility: visibilityShare } : {})} linkOn={Boolean(linkState?.enabled)} onCopyLink={copy} onClose={() => setModal(null)} /> : null}
    {modal === 'publish' ? <WorkPublishModal pack={pack} publish={publish} {...(pack.manifest.cover ? { cover: url(pack.manifest.cover) } : {})}
      previewed={preview.played} onOpenPreview={() => { setModal(null); setFocus({ panel: 'preview', at: Date.now() }); }} onCopyLink={copy} onInvite={() => setModal('invite')} onClose={() => setModal(null)}
      onPackSaved={next => { packRef.current = next; onPack(next); }} /> : null}
    </div>
  </div>;
}
