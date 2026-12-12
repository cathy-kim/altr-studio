import type { ConnectionStatus, Pack, PackSummary } from '@opencharacter/core/studio';
import { useCallback, useEffect, useRef, useState } from 'react';
import { t, useI18n } from '../../../i18n/index.ts';
import { useStudio, useStudioState } from '../../../studio-context.ts';
import { pluginsRoute } from '../../../studio-store.ts';
import { PROVIDER_LABELS } from '../../../labels.ts';
import type { ChatOutbox, ProviderOption } from './chat/chat-model.ts';
import { type CreateRequest, type HomeAttachment, type WorkStatus } from './home/home-model.ts';
import type { HomeSection } from './home/HomeSidebar.tsx';
import { StudioHome } from './home/StudioHome.tsx';
import { useOnboarding } from './home/useOnboarding.ts';
import { accountNameOf, draftFromRequest, exampleArtStyles, homeWork, mixExamples, summaryExample, welcomeDemo } from './studio-model.ts';
import { creationOf, rememberCreation } from './state/chat-threads.ts';
import { startCreation } from './state/creation.ts';
import { byRecent, readRecentWorks, touchRecentWork, workToOpen, workToRecord } from './state/recent-works.ts';
import { workStatuses } from './publish.ts';
import { StudioWork } from './StudioWork.tsx';
import { AcceptInviteModal } from './modals/AcceptInviteModal.tsx';
import { useAppSet, useOpenApp } from '../../../layout/app-slot.tsx';
import { AccountCell } from '../../../layout/AccountCell.tsx';
import { useMobileViewport } from '../../../layout/mobile-viewport.ts';
import { HomeSidebar } from './home/HomeSidebar.tsx';
import { StudioSectionCard } from './section/StudioSection.tsx';
import { isStudioSection, studioSectionRoute, type StudioSection } from './section/studio-route.ts';
import './studio.css';

/**
 * Set when a work is opened from the home, so the work screen runs the tour that follows the welcome popup; a request
 * sent to build in an existing work rides along as that work's first chat turn.
 */
const fromHome: { pending: boolean; firstTurn?: { readonly packId: string; readonly turn: ChatOutbox } } = { pending: false };

const REFERENCE_TYPES = '.txt,.md,text/plain,text/markdown';

/** Opens the file picker for reference notes and reads the picked files as text. */
function pickReferences(): Promise<{ name: string; text: string }[]> {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = REFERENCE_TYPES;
    input.multiple = true;
    input.addEventListener('change', () => {
      const files = Array.from(input.files ?? []);
      void Promise.all(files.map(async f => ({ name: f.name, text: await f.text().catch(() => '') }))).then(resolve);
    }, { once: true });
    input.addEventListener('cancel', () => resolve([]), { once: true });
    input.click();
  });
}

interface Examples { readonly list: readonly PackSummary[]; readonly packs: readonly Pack[] }
const NO_EXAMPLES: Examples = { list: [], packs: [] };
/** Cards in the example grid, and story examples read in full for the welcome demo and the art styles. */
const GRID_LIMIT = 12;
const READ_LIMIT = 3;

/**
 * The Studio route (plugins/studio and plugins/sales). The home opens when there is no work yet or the route asks for it;
 * a sidebar screen (works, all assets, sales and payouts, skills and tools) when the route names one; otherwise the work
 * screen of the routed work, or of the most recent one.
 */
export function Studio({ packId }: { packId?: string }) {
  useI18n();
  const { store, engine, pluginApi, packAsset } = useStudio();
  const studioView = useStudioState(s => pluginsRoute(s.route)?.studioView);
  const studioTab = useStudioState(s => pluginsRoute(s.route)?.studioTab);
  const salesRoute = useStudioState(s => pluginsRoute(s.route)?.view === 'sales');
  const pluginId = useStudioState(s => pluginsRoute(s.route)?.pluginId);
  const registerWork = useStudioState(s => pluginsRoute(s.route)?.registerWork);
  // 900 미만 폭(좁은 틀·모바일 웹)은 옛 이동을 그대로 둔다. 넓은 데스크톱만 Studio 안 2단 화면으로 간다.
  const narrow = useMobileViewport();
  // 옛 plugins/sales(플러그인 메뉴 '판매 · 정산')도 넓은 폭에서는 같은 판매·정산 화면 하나로 연다(같은 이름 목적지 둘 해소).
  const section: StudioSection | undefined = isStudioSection(studioView) ? studioView : salesRoute && !narrow ? 'sales' : undefined;
  const onboarding = useOnboarding();
  const apps = useAppSet();
  const [packs, setPacks] = useState<readonly PackSummary[] | null>(null);
  const [examples, setExamples] = useState<Examples>(NO_EXAMPLES);
  // Work sharing: the "accept invite" entry shows only when the server announces it.
  const share = pluginApi?.share;
  const [shareOn, setShareOn] = useState(false);
  const [accepting, setAccepting] = useState(false);
  useEffect(() => {
    let live = true;
    void share?.enabled().then(on => { if (live) setShareOn(on); }).catch(() => undefined);
    return () => { live = false; };
  }, [share]);
  // View-only links: the same entry also opens a pasted link when the server announces them.
  const link = pluginApi?.link;
  const [linkOn, setLinkOn] = useState(false);
  useEffect(() => {
    let live = true;
    void link?.enabled().then(on => { if (live) setLinkOn(on); }).catch(() => undefined);
    return () => { live = false; };
  }, [link]);
  const [connections, setConnections] = useState<readonly ConnectionStatus[]>([]);
  // The subscriptions were read once: until then a work being made shows no connect card.
  const [connectionsKnown, setConnectionsKnown] = useState(false);
  const [provider, setProvider] = useState('');
  const [accountName, setAccountName] = useState<string>();
  const [statuses, setStatuses] = useState<Readonly<Record<string, WorkStatus>>>({});
  const references = useRef(new Map<string, string>());
  // The home's request for an existing work, kept by this mount (the route remounts Studio per work) and sent once.
  const [homeTurn] = useState(() => fromHome.firstTurn);
  useEffect(() => { fromHome.firstTurn = undefined; }, []);
  // The work opened from the home keeps its tour across later renders (examples load after the work list).
  const tourFor = useRef<string | null>(null);
  useEffect(() => {
    let live = true;
    // Works are the packs this device may edit: bundled and store packs answer not editable (or fail the check).
    const editable = async (pack: PackSummary) => {
      const access = pluginApi?.editor?.access;
      if (!access) return true;
      return access.call(pluginApi.editor, pack.id).then(a => a.editable, () => false);
    };
    const exampleIds = pluginApi?.editor?.examples?.().catch(() => []) ?? Promise.resolve([]);
    void Promise.all([engine.listPacks().catch(() => []), engine.connections().catch(() => []), exampleIds]).then(async ([list, status, ids]) => {
      const shown = new Set(ids);
      const local = list.filter(p => p.local && !shown.has(p.id));
      const flags = await Promise.all(local.map(editable));
      if (!live) return;
      const works = local.filter((_, i) => flags[i]);
      setPacks(works);
      // Published and selling works say so in the sidebar; the market answers after the home shows.
      if (pluginApi) void workStatuses(pluginApi, works.map(p => p.id), new Date().toISOString().slice(0, 7)).then(next => { if (live) setStatuses(next); }, () => undefined);
      setConnections(status);
      setConnectionsKnown(true);
      setProvider(current => current || status.find(c => c.connected)?.id || '');
      // Examples come from the library list; only a few stories are read in full (demo, art styles), after the home shows.
      const examplesList = ids.flatMap(id => list.find(p => p.id === id) ?? []);
      setExamples({ list: examplesList, packs: [] });
      const stories = examplesList.filter(p => p.kind === 'story').slice(0, READ_LIMIT);
      const found = await Promise.all(stories.map(p => engine.getPack(p.id).catch(() => null)));
      if (live) setExamples({ list: examplesList, packs: found.filter((p): p is Pack => p !== null) });
    });
    void pluginApi?.hostedAuth?.status().then(auth => { if (live && auth.signedIn) setAccountName(accountNameOf(auth.email)); }, () => undefined);
    return () => { live = false; };
  }, [engine, pluginApi]);
  const navigate = store.getState().navigate;
  const openWork = useCallback((id: string) => navigate({ name: 'plugins', view: 'studio', packId: id }), [navigate]);
  const openFromHome = useCallback((id: string) => { fromHome.pending = true; openWork(id); }, [openWork]);
  // The Studio switcher leaves for another app once the open editor may be left. Where each app opens (Story: the reader's
  // last Story screen on wide windows, the library when narrow) is the app's own, given through the switcher slot.
  const switchApp = useOpenApp();
  const openHome = useCallback(() => navigate({ name: 'plugins', view: 'studio', studioView: 'home' }), [navigate]);
  // 연 작품을 기억해 '최근 작품'(팩 목록은 폴더 이름 순)이 방금 만들거나 연 작품을 앞에 둔다.
  // packId 없이 열면 폴더 이름 순 첫 작품이 아니라 최근 연 작품을 연다.
  const recent = readRecentWorks();
  const openedWork = workToRecord({ home: studioView === 'home', section: Boolean(section) }, packId, packs, recent);
  useEffect(() => { if (openedWork) touchRecentWork(openedWork); }, [openedWork]);
  if (!packs) return <div className="oc-sv5" data-studio="studio" />;

  const providers: ProviderOption[] = connections.filter(c => c.connected).map(c => ({ id: c.id, name: PROVIDER_LABELS[c.id] }));
  // Library summaries already carry renderer image addresses (oc-asset on the desktop, a pack reference on the web).
  // A work still being made says so in the lists until its draft run finishes.
  const works = byRecent(packs, recent).map(pack => homeWork(pack, pack.coverPath, creationOf(pack.id)?.making ? 'making' : statuses[pack.id]));
  // 넓은 데스크톱(빈 작품 채우기가 있을 때)은 만들기를 누르면 빈 작품을 먼저 만들어 바로 작업 화면으로 간다.
  // 질문·제작 설정 카드·계획·진행은 작업 화면 대화 칸에서 이어진다. 좁은 폭·원격은 옛 흐름(다 만든 뒤 이동) 그대로.
  const instant = !narrow && Boolean(pluginApi?.editor?.fill);
  const target = studioView === 'home' ? undefined : workToOpen(packId, packs, recent);
  const create = async (request: CreateRequest) => {
    if (!pluginApi?.editor) return;
    const texts = request.references.map(r => references.current.get(r.id) ?? '').filter(Boolean);
    // Building in an existing work opens that work and sends the request (with what came along) as its first turn.
    if (request.baseWorkId) {
      const draft = draftFromRequest({ ...request, kind: 'auto' }, { references: texts });
      const turn = [draft.role, ...(request.artStyle || texts.length ? [draft.lore] : [])].filter(Boolean).join('\n\n');
      fromHome.firstTurn = { packId: request.baseWorkId, turn: { id: 'home-' + globalThis.crypto.randomUUID(), text: turn } };
      openFromHome(request.baseWorkId);
      return;
    }
    if (instant) {
      const { draft, record } = startCreation(request, texts, Date.now());
      const id = await pluginApi.editor.create(draft);
      rememberCreation(id, record);
      openFromHome(id);
      return;
    }
    const startedAt = Date.now();
    const id = await pluginApi.editor.create(draftFromRequest(request, { references: texts }));
    // The work's first conversation opens with this run: the request, how long it took, what it made.
    rememberCreation(id, { text: request.text, startedAt, endedAt: Date.now(), ...(request.production ? { production: request.production } : {}) });
    openFromHome(id);
  };
  const addReferences = async (): Promise<HomeAttachment[]> => {
    const picked = await pickReferences();
    return picked.flatMap(file => {
      if (!file.text.trim()) return [];
      const id = 'ref-' + globalThis.crypto.randomUUID();
      references.current.set(id, file.text);
      return [{ id, label: file.name }];
    });
  };
  // Studio 2단 메뉴: 다섯 모두 Studio 안 화면이다. 좁은 폭은 옛 목적지 그대로.
  const nav = (to: HomeSection) => {
    if (narrow) {
      if (to === 'works') navigate({ name: 'library' });
      else if (to === 'assets' && packs[0]) navigate({ name: 'plugins', view: 'studio', studioView: 'assets', packId: packs[0].id });
      else if (to === 'skills') navigate({ name: 'plugins', view: 'manage' });
      else if (to === 'sales') navigate({ name: 'plugins', view: 'author' });
      else openHome();
      return;
    }
    if (to === 'works') navigate(studioSectionRoute('works'));
    else if (to === 'assets') navigate(studioSectionRoute('all-assets'));
    else if (to === 'skills') navigate(studioSectionRoute('skills'));
    else if (to === 'sales') navigate(studioSectionRoute('sales'));
    else openHome();
  };
  const openAssets = (id: string) => navigate({ name: 'plugins', view: 'studio', studioView: 'assets', packId: id });
  const openSkills = () => navigate(narrow ? { name: 'plugins', view: 'manage' } : studioSectionRoute('skills', 'installed'));
  const acceptInvite = (share && shareOn) || (link && linkOn) ? () => setAccepting(true) : undefined;
  const inviteModal = accepting ? <AcceptInviteModal {...(share && shareOn ? { share } : {})} {...(link && linkOn ? { link } : {})} onClose={() => setAccepting(false)}
    onOpenWork={id => { setAccepting(false); openFromHome(id); }} /> : null;
  const url = (id: string) => (path: string) => packAsset ? packAsset(id, path) : path;
  const exampleCards = mixExamples(examples.list.map(pack => summaryExample(pack, path => path)), GRID_LIMIT);
  const demoPack = examples.packs.find(pack => welcomeDemo(pack, url(pack.manifest.id)));
  const demo = demoPack ? welcomeDemo(demoPack, url(demoPack.manifest.id)) : undefined;

  if (section) {
    const returnTo = { name: 'plugins', view: 'studio', studioView: section, ...(studioTab ? { studioTab } : {}) } as const;
    return <div className="oc-sv5" data-studio="studio" data-view={section}>
      <div className="oc-sv5h" data-studio="section">
        <HomeSidebar current={section === 'team' ? null : section === 'all-assets' ? 'assets' : section} works={works} account={<AccountCell returnTo={returnTo} />}
          onOpenWork={openWork} onNav={nav} apps={apps} onApp={switchApp} {...(acceptInvite ? { onAcceptInvite: acceptInvite } : {})}
          onReplay={() => { onboarding.dispatch({ type: 'replay' }); openHome(); }} />
        <StudioSectionCard section={section} tab={studioTab} packId={packId} pluginId={pluginId} registerWork={registerWork}
          works={works} onOpenWork={openWork} onOpenAssets={openAssets} onCreate={openHome} onAcceptInvite={acceptInvite} />
      </div>
      {inviteModal}
    </div>;
  }
  if (!target) {
    return <div className="oc-sv5" data-studio="studio" data-view="home">
      <StudioHome onboarding={onboarding} works={works} examples={exampleCards} {...(demo ? { demo } : {})}
        account={<AccountCell returnTo={{ name: 'plugins', view: 'studio', studioView: 'home' }} />}
        providers={providers} artStyles={exampleArtStyles(examples.packs)}
        provider={provider} onProvider={setProvider} subscriptions={connections.map(c => ({ id: c.id, name: PROVIDER_LABELS[c.id], connected: c.connected }))}
        onSubscription={() => navigate({ name: 'connect' })} onNav={nav} onReference={pluginApi?.editor ? addReferences : undefined}
        onSkills={openSkills} apps={apps} onApp={switchApp} instant={instant}
        onCreate={create} onOpenWork={openFromHome} {...(acceptInvite ? { onAcceptInvite: acceptInvite } : {})} />
      {inviteModal}
    </div>;
  }
  if (fromHome.pending) { tourFor.current = target; fromHome.pending = false; }
  const tour = tourFor.current === target;
  const firstTurn = homeTurn?.packId === target ? homeTurn.turn : undefined;
  return <StudioWork key={target} packId={target} tour={tour} {...(firstTurn ? { firstTurn } : {})} {...(accountName ? { accountName } : {})} {...(studioView === 'assets' ? { panel: 'assets' as const } : {})} works={works} onboarding={onboarding} providers={providers} providersKnown={connectionsKnown} provider={provider}
    onProvider={setProvider} onNav={to => narrow && to === 'assets' ? openAssets(target) : nav(to)} onOpenWork={openWork} apps={apps} onApp={switchApp}
    onReplay={() => { onboarding.dispatch({ type: 'replay' }); openHome(); }} {...(acceptInvite ? { onAcceptInvite: acceptInvite } : {})} />;
}