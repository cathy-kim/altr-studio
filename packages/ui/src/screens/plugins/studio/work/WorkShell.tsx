import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { t, useI18n } from '../../../../i18n/index.ts';
import { DEFAULT_TABS, closePanel, closedPanels, showPanel, type Panel, type TabsState } from './tabs.ts';
import { WorkIcon, type WorkIconName } from './WorkIcons.tsx';
import { useMobileViewport } from '../../../../layout/mobile-viewport.ts';

const PANEL_META: Record<Panel, { label: string; icon: WorkIconName }> = {
  flow: { label: 'plugins-studio.v5TabFlow', icon: 'branch' },
  canvas: { label: 'plugins-studio.v5TabCanvas', icon: 'layers' },
  preview: { label: 'plugins-studio.v5TabPreview', icon: 'eye' },
  world: { label: 'plugins-world.worldTab', icon: 'globe' },
  assets: { label: 'plugins-studio.v5TabAssets', icon: 'image' },
  docs: { label: 'plugins-studio.v5TabDocs', icon: 'file' },
  page: { label: 'plugins-studio.v5TabPage', icon: 'layout' },
};

/**
 * 넓은 폭 작업 화면의 탭 묶음: 만드는 순서대로 구성 · 그림 · 확인.
 * 일곱 탭이 늘 같은 자리에 보이고 닫기 · "+" 메뉴는 없다. 한 탭에 집중하는 것은 "크게 보기" 가 맡는다.
 */
export const TAB_GROUPS: readonly (readonly [string, readonly Panel[]])[] = [
  ['plugins-studio.v5TabGroupBuild', ['flow', 'world', 'docs']],
  ['plugins-studio.v5TabGroupArt', ['canvas', 'assets']],
  ['plugins-studio.v5TabGroupCheck', ['preview', 'page']],
];

interface WorkShellProps {
  /** The chat thread title shown on the floating chat header. */
  readonly thread: string;
  /** Chat column content (the chat ticket fills it). */
  readonly chat?: ReactNode;
  /** Body of each panel; a panel without content renders an empty body. */
  readonly panels?: Partial<Record<Panel, ReactNode>>;
  /** Tools that sit at the right of the tab strip for the active panel. */
  readonly tools?: Partial<Record<Panel, ReactNode>>;
  readonly initialTabs?: TabsState;
  /** Brings a panel forward when `at` changes, such as the publish modal's "open preview". */
  readonly focus?: { readonly panel: Panel; readonly at: number } | null;
  /** Drawn last inside the work body, such as the onboarding coach that rings a [data-tour] target. */
  readonly overlay?: ReactNode;
  /** Sits at the right of the tab strip on every panel, such as the version history. */
  readonly extra?: ReactNode;
  /** 팀 작품이면 대화 칸 위에 대화·활동 탭을 두고 활동 탭에 이것을 그린다. onActivity 는 활동 탭을 열 때 부른다. */
  readonly activity?: ReactNode;
  readonly onActivity?: () => void;
}

/** The Studio work screen body: the chat column and the tab card (the rail is WorkRail). Maximizing the card floats the chat over it. */
export function WorkShell({ thread, chat, panels, tools, initialTabs = DEFAULT_TABS, overlay, focus, extra, activity, onActivity }: WorkShellProps) {
  useI18n();
  const [tabs, setTabs] = useState(initialTabs);
  useEffect(() => { if (focus) setTabs(state => showPanel(state, focus.panel)); }, [focus]);
  const [max, setMax] = useState(false);
  const [folded, setFolded] = useState(false);
  // 900 미만(좁은 틀)은 예전 탭 줄(열고 닫기 · "+" 메뉴)을 그대로 둔다.
  const fixed = !useMobileViewport();
  const toggleMax = () => { setMax(m => !m); setFolded(false); };
  // 넓은 폭: 대화 칸은 오른쪽 360 고정, 크게 보기 때는 오른쪽 접힌 막대(누르면 360 칸으로 돌아온다).
  // 900 미만은 예전 그대로(왼쪽 칸, 크게 보기 때 떠 있는 창 · 접힌 알약).
  return <div className="oc-sv5-body" data-studio="work" data-max={max || undefined} data-wide={fixed || undefined}>
    {fixed && max
      ? <button type="button" className="oc-sv5-chatbar" data-studio="chat-bar" aria-label={t('plugins-studio.v5AskAi')} title={t('plugins-studio.v5AskAi')} onClick={toggleMax}>
        <WorkIcon name="chat" size={16} /><VerticalLabel text={t('plugins-studio.v5AskAi')} />
      </button>
      : <ChatColumn thread={thread} float={max} folded={folded} onFold={setFolded} onDock={toggleMax}>
        {activity ? <ChatTabs chat={chat} activity={activity} {...(onActivity ? { onActivity } : {})} /> : chat}
      </ChatColumn>}
    <TabCard tabs={tabs} onTabs={setTabs} max={max} onMax={toggleMax} panels={panels} tools={tools} extra={extra} fixed={fixed} />
    {overlay}
  </div>;
}

/** 팀 작품의 대화 칸: 대화 · 활동 탭(활동은 이 작품의 팀 활동 목록). */
function ChatTabs({ chat, activity, onActivity }: { readonly chat: ReactNode; readonly activity: ReactNode; readonly onActivity?: () => void }) {
  const [tab, setTab] = useState<'chat' | 'activity'>('chat');
  const pick = (next: 'chat' | 'activity') => { setTab(next); if (next === 'activity') onActivity?.(); };
  const ids = useId();
  // 탭 목록 안에서 좌우 화살표·Home·End 로 옮기고 그 탭에 포커스를 준다.
  const onKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const order = ['chat', 'activity'] as const;
    const at = order.indexOf(tab);
    const moves: Record<string, number> = { ArrowRight: at + 1, ArrowLeft: at - 1 + order.length, Home: 0, End: order.length - 1 };
    const index = moves[event.key];
    const next = index === undefined ? undefined : order[index % order.length];
    if (!next) return;
    event.preventDefault();
    pick(next);
    document.getElementById(ids + '-tab-' + next)?.focus();
  };
  return <div className="oc-sv5-chattabs" data-studio="chat-tabs">
    <div role="tablist" className="oc-sv5-chattabs__list" aria-label={t('studio-team.chatTabs')} onKeyDown={onKey}>
      {(['chat', 'activity'] as const).map(id => <button key={id} type="button" role="tab" id={ids + '-tab-' + id} aria-controls={ids + '-panel-' + id} aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} data-studio="chat-tab" data-value={id}
        onClick={() => pick(id)}>{t(id === 'chat' ? 'studio-team.tabChat' : 'studio-team.activity')}</button>)}
    </div>
    {/* 대화는 내리지 않고 숨긴다(쓰던 입력·스크롤을 잃지 않게). */}
    <div className="oc-sv5-chattabs__body" role="tabpanel" id={ids + '-panel-chat'} aria-labelledby={ids + '-tab-chat'} data-studio="chat-tab-chat" hidden={tab !== 'chat'}>{chat}</div>
    <div className="oc-sv5-chattabs__body oc-sv5-chattabs__activity" role="tabpanel" id={ids + '-panel-activity'} aria-labelledby={ids + '-tab-activity'} data-studio="chat-tab-activity" hidden={tab !== 'activity'}>{tab === 'activity' ? activity : null}</div>
  </div>;
}

/** 세로 막대 글자: 글자를 바로 세우고, 'AI' 같은 라틴 · 숫자 묶음은 한 칸에 가로로 넣는다(text-combine-upright). */
function VerticalLabel({ text }: { readonly text: string }) {
  return <span>{text.split(/([A-Za-z0-9]+)/).filter(Boolean).map((part, i) => /^[A-Za-z0-9]+$/.test(part) && part.length <= 4
    ? <span key={i} className="oc-sv5-chatbar__combine">{part}</span> : part)}</span>;
}

interface ChatColumnProps {
  readonly thread: string;
  readonly float: boolean;
  readonly folded: boolean;
  readonly onFold: (folded: boolean) => void;
  readonly onDock: () => void;
  readonly children: ReactNode;
}

function ChatColumn({ thread, float, folded, onFold, onDock, children }: ChatColumnProps) {
  if (!float) return <section className="oc-sv5-card oc-sv5-chat" data-studio="chat" data-tour="chat" aria-label={t('plugins-studio.v5AskAi')}>{children}</section>;
  if (folded) return <button type="button" className="oc-sv5-chatpill" data-studio="chat-pill" onClick={() => onFold(false)}>
    <i aria-hidden="true" />{t('plugins-studio.v5AskAi')}
  </button>;
  return <section className="oc-sv5-card oc-sv5-chat oc-sv5-chat--float" data-studio="chat-float" aria-label={thread}>
    <div className="oc-sv5-strip oc-sv5-strip--float">
      <span className="oc-sv5-strip__title">{thread}</span>
      <span className="oc-sv5-strip__end">
        <button type="button" className="oc-sv5-iconbtn" data-studio="chat-dock" aria-label={t('plugins-studio.v5OpenAsPanel')} title={t('plugins-studio.v5OpenAsPanel')} onClick={onDock}><WorkIcon name="dock" /></button>
        <button type="button" className="oc-sv5-iconbtn" data-studio="chat-fold" aria-label={t('plugins-studio.v5Fold')} title={t('plugins-studio.v5Fold')} onClick={() => onFold(true)}><WorkIcon name="minus" /></button>
      </span>
    </div>
    {children}
  </section>;
}

interface TabCardProps {
  readonly tabs: TabsState;
  readonly onTabs: (next: TabsState) => void;
  readonly max: boolean;
  readonly onMax: () => void;
  readonly panels?: Partial<Record<Panel, ReactNode>>;
  readonly tools?: Partial<Record<Panel, ReactNode>>;
  readonly extra?: ReactNode;
  /** 넓은 폭: 일곱 탭을 묶음으로 늘 보인다(TAB_GROUPS). */
  readonly fixed: boolean;
}

function TabCard({ tabs, onTabs, max, onMax, panels, tools, extra, fixed }: TabCardProps) {
  const [adding, setAdding] = useState(false);
  const addRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!adding) return;
    const away = (e: PointerEvent) => { if (!addRef.current?.contains(e.target as Node)) setAdding(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAdding(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [adding]);
  const closed = closedPanels(tabs);
  const maxLabel = max ? t('plugins-studio.v5RestoreSize') : t('plugins-studio.v5Maximize');
  const tab = (panel: Panel, closable: boolean) => {
    const on = panel === tabs.active;
    return <span key={panel} className="oc-sv5-tab" data-on={on || undefined}>
      <button type="button" role="tab" id={'oc-sv5-tab-' + panel} aria-selected={on} aria-controls="oc-sv5-panel" data-studio="tab" data-panel={panel} data-tour={panel === 'preview' ? 'play' : undefined}
        onClick={() => onTabs(showPanel(tabs, panel))}>
        <WorkIcon name={PANEL_META[panel].icon} size={15} />{t(PANEL_META[panel].label)}
      </button>
      {closable && on && tabs.open.length > 1 ? <button type="button" className="oc-sv5-tab__x" data-studio="tab-close" aria-label={t('plugins-studio.v5CloseTab')} title={t('plugins-studio.v5CloseTab')}
        onClick={() => onTabs(closePanel(tabs, panel))}><WorkIcon name="x" size={13} strokeWidth={2} /></button> : null}
    </span>;
  };
  return <section className="oc-sv5-card oc-sv5-tabcard">
    <div className="oc-sv5-strip">
      {fixed ? <div role="tablist" className="oc-sv5-tabs" data-studio="tab-groups">
        {TAB_GROUPS.map(([label, group]) => <span key={label} role="presentation" className="oc-sv5-tabgroup" data-studio="tab-group">
          <span className="oc-sv5-tabgroup__label" aria-hidden="true">{t(label)}</span>
          {group.map(panel => tab(panel, false))}
        </span>)}
      </div> : <><div role="tablist" className="oc-sv5-tabs">
        {tabs.open.map(panel => tab(panel, true))}
      </div>
      <div className="oc-sv5-addtab" ref={addRef}>
        <button type="button" className="oc-sv5-iconbtn" data-studio="tab-add" aria-label={t('plugins-studio.v5AddPanel')} title={t('plugins-studio.v5AddPanel')}
          aria-haspopup="menu" aria-expanded={adding} onClick={() => setAdding(a => !a)}><WorkIcon name="plus" /></button>
        {adding ? <div className="oc-sv5-pop oc-sv5-pop--add" role="menu" aria-label={t('plugins-studio.v5AddPanel')}>
          {closed.map(panel => <button key={panel} type="button" role="menuitem" className="oc-sv5-pop__row" data-panel={panel}
            onClick={() => { onTabs(showPanel(tabs, panel)); setAdding(false); }}>
            <WorkIcon name={PANEL_META[panel].icon} size={14} />{t(PANEL_META[panel].label)}
          </button>)}
          {closed.length ? null : <p className="oc-sv5-pop__hint">{t('plugins-studio.v5AllPanelsOpen')}</p>}
        </div> : null}
      </div></>}
      <span className="oc-sv5-strip__end">
        {tools?.[tabs.active]}
        {extra}
        <button type="button" className="oc-sv5-iconbtn" data-studio="maximize" aria-pressed={max} aria-label={maxLabel} title={maxLabel} onClick={onMax}>
          <WorkIcon name={max ? 'minimize' : 'maximize'} size={15} />
        </button>
      </span>
    </div>
    <div className="oc-sv5-panel" id="oc-sv5-panel" role="tabpanel" aria-labelledby={'oc-sv5-tab-' + tabs.active} data-studio="body" data-panel={tabs.active}>
      {panels?.[tabs.active]}
    </div>
  </section>;
}
