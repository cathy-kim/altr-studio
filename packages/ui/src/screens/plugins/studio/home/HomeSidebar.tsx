import { useRef, useState, type ReactNode } from 'react';
import { t } from '../../../../i18n/index.ts';
import { AssetImg } from '../../../../parts/AssetImg.tsx';
import { AppSwitcherSlot, STUDIO_ONLY, type AppId, type AppSet } from '../../../../layout/app-slot.tsx';
import { useMobileViewport } from '../../../../layout/mobile-viewport.ts';
import { useDismiss } from '../chat/useDismiss.ts';
import { HomeIcon, type HomeIconName } from './HomeIcons.tsx';
import { workMeta, type HomeWork } from './home-model.ts';
import { useProductSlots } from '../../../../product-slots.tsx';
import { WorkspaceSwitcher } from '../team/WorkspaceSwitcher.tsx';
import './home.css';

/** 넓은 폭 펼친 사이드바의 최근 작품 수. 전체 목록은 Studio › 작품. */
export const RECENT_WORKS = 5;

export type HomeSection = 'new' | 'works' | 'assets' | 'skills' | 'sales';
/**
 * Studio 2단 메뉴: 만들기 · 작품 · 모든 에셋 · 판매·정산 · 스킬·도구(여정 순서). 펼친 사이드바와 작업 화면 접힌 레일이
 * 같은 목록을 쓴다. 넷째 값은 레일 아이콘 아래 짧은 이름이다. 레일의 '에셋' 은 지금 작품의 에셋 탭이라 이름을 가른다.
 */
export const STUDIO_NAV: readonly [HomeSection, HomeIconName, string, string][] = [
  ['new', 'square-pen', 'plugins-studio.v5NavNew', 'plugins-studio.v5RailNew'],
  ['works', 'layers', 'plugins-studio.v5NavWorks', 'plugins-studio.v5RailWorks'],
  ['assets', 'image', 'plugins-studio.v5NavAssets', 'plugins-studio.v5RailAssets'],
  ['sales', 'receipt', 'plugins-studio.v5NavSales', 'plugins-studio.v5RailSales'],
  ['skills', 'wrench', 'plugins-studio.v5NavSkills', 'plugins-studio.v5RailSkills'],
];
/** 판매 조각(ProductSlots.sale)이 없는 공개 Studio 의 메뉴: '판매·정산' 자리가 무료 게시(작품 게시)다. */
const FREE_STUDIO_NAV: typeof STUDIO_NAV = STUDIO_NAV.map(([id, icon, label, short]) =>
  id === 'sales' ? [id, 'globe', 'plugins-studio.v5NavPublish', 'plugins-studio.v5RailPublish'] : [id, icon, label, short]);
/** 지금 앱의 Studio 2단 메뉴. 본 앱(판매 조각 있음)은 STUDIO_NAV 그대로다. */
export function useStudioNav(): typeof STUDIO_NAV {
  return useProductSlots().sale ? STUDIO_NAV : FREE_STUDIO_NAV;
}

interface HomeSidebarProps {
  readonly works: readonly HomeWork[];
  /** 왼쪽 아래 계정 칸(AI 연결 · 크레딧 · 설정). 두 앱이 같은 자리에 같은 칸을 둔다. */
  readonly account?: ReactNode;
  readonly onOpenWork: (id: string) => void;
  readonly onNav?: (section: HomeSection) => void;
  readonly onReplay: () => void;
  /** Set when the server announces work sharing: opens the invite code and shared works. */
  readonly onAcceptInvite?: () => void;
  /** The apps of this window for the switcher at the top ("ALTR Studio"), the way back to the library and World. */
  readonly apps?: AppSet;
  readonly onApp?: (app: AppId) => void;
  /** 지금 열린 2단 화면. 기본은 만들기(Studio 홈). 작업 화면은 작품이다. null 은 어느 메뉴도 켜지 않는다(계정 화면). */
  readonly current?: HomeSection | null;
  /** 작업 화면에서 지금 열린 작품: 최근 작품 줄에 표시만 한다(사이드바 모양은 어느 하위 화면에서나 같다). */
  readonly activeWork?: string;
}

/**
 * The home sidebar: sections, recent works, and at the bottom help and the account cell. Wide (900 and up): five recent
 * works, the invite entry lives in 작품 › 공유받은 작품, and the tour replay sits under 도움말. Narrow keeps the
 * old sidebar.
 */
export function HomeSidebar({ works, account, onOpenWork, onNav, onReplay, onAcceptInvite, apps = STUDIO_ONLY, onApp, current = 'new', activeWork }: HomeSidebarProps) {
  const wide = !useMobileViewport();
  const recent = wide ? works.slice(0, RECENT_WORKS) : works;
  const nav = useStudioNav();
  return <nav className="oc-sv5h-side" data-studio="home-side" data-ui="studio.sidebar" aria-label="ALTR Studio">
    <div className="oc-sv5h-brand oc-switch-slot" data-studio="home-switcher"><AppSwitcherSlot current="studio" apps={apps} onPick={app => onApp?.(app)} /></div>
    <WorkspaceSwitcher works={works} />
    {nav.map(([id, icon, label]) => <button key={id} type="button" className="oc-sv5h-nav" data-studio="home-nav" data-nav={id}
      aria-current={id === current ? 'page' : undefined} data-on={id === current || undefined} onClick={() => onNav?.(id)}>
      <HomeIcon name={icon} />{t(label)}
    </button>)}
    {works.length ? <div className="oc-sv5h-sec">{t('plugins-studio.v5RecentWorks')}</div> : null}
    <div className="oc-sv5h-works">
      {recent.map(work => <button key={work.id} type="button" className="oc-sv5h-work" data-studio="home-work" data-work={work.id}
        aria-current={work.id === activeWork ? 'page' : undefined} data-on={work.id === activeWork || undefined} onClick={() => onOpenWork(work.id)}>
        <WorkCover work={work} />
        <span><b>{work.title}</b><small data-status={work.status}>{workMeta(work)}</small></span>
      </button>)}
    </div>
    <div className="oc-sv5h-side__end">
      {onAcceptInvite && !wide ? <button type="button" className="oc-sv5h-nav" data-studio="share-accept-open" onClick={onAcceptInvite}><HomeIcon name="layers" />{t('plugins-studio.v5AcceptInvite')}</button> : null}
      {wide ? <HelpMenu onReplay={onReplay} />
        : <button type="button" className="oc-sv5h-nav" data-studio="replay-onboarding" onClick={onReplay}><HomeIcon name="info" />{t('plugins-studio.v5ReplayOnboarding')}</button>}
      {account}
    </div>
  </nav>;
}

/** 사이드바 아래 "도움말": 처음 안내 다시 보기(첫 안내 팝업 · 종류 카드 · 코치 투어를 다시 켠다). */
function HelpMenu({ onReplay }: { readonly onReplay: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useDismiss(box, open, () => setOpen(false));
  return <div className="oc-sv5h-help" ref={box}>
    {open ? <div className="oc-sv5-pop oc-sv5h-help__pop" role="menu" aria-label={t('plugins-studio.v5Help')}>
      <button type="button" role="menuitem" className="oc-sv5-pop__row" data-studio="replay-onboarding" onClick={() => { setOpen(false); onReplay(); }}>
        <HomeIcon name="info" />{t('plugins-studio.v5ReplayOnboarding')}
      </button>
    </div> : null}
    <button type="button" className="oc-sv5h-nav" data-studio="help" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      <HomeIcon name="info" />{t('plugins-studio.v5Help')}
    </button>
  </div>;
}

/** A recent work's cover; the initial stands in while it loads, when it fails or when the work has none. */
function WorkCover({ work }: { readonly work: HomeWork }) {
  const [broken, setBroken] = useState(false);
  if (!work.cover || broken) return <i aria-hidden="true">{work.title.slice(0, 1)}</i>;
  return <AssetImg src={work.cover} alt="" onError={() => setBroken(true)} />;
}

