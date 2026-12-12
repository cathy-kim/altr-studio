import type { ReactNode } from 'react';
import { t, useI18n } from '../../../../i18n/index.ts';
import { useAssetSrc } from '../../../../parts/asset-src.ts';
import { HomeIcon } from '../home/HomeIcons.tsx';
import { useStudioNav, type HomeSection } from '../home/HomeSidebar.tsx';

export interface RailWork {
  readonly id: string;
  readonly title: string;
  readonly cover?: string;
}

interface WorkRailProps {
  /** 맨 위 왼쪽 위 자리: 접힌 앱 전환기(로고 + 앱 이름 + ⇕). 이 자리에는 다른 동작을 두지 않는다. */
  readonly switcher?: ReactNode;
  /** 맨 아래 계정 칸(얼굴). */
  readonly account?: ReactNode;
  /** Studio 2단 메뉴(펼친 사이드바와 같은 목록, 아이콘 아래 짧은 이름). 첫 줄이 만들기다. '에셋' 은 지금 작품의 에셋 탭이다. */
  readonly onNav: (section: HomeSection) => void;
  readonly works?: readonly RailWork[];
  readonly activeWork?: string;
  readonly onOpenWork?: (id: string) => void;
}

/**
 * 작업 화면의 접힌 사이드바(폭 56). 맨 위 전환기, 그 아래 Studio 메뉴 아이콘과 짧은 이름, 최근 작품, 맨 아래 계정 칸.
 * 옛 레일 맨 위 '+'(새로 만들기)는 메뉴 첫 아이콘(만들기)으로 옮겼다.
 */
export function WorkRail({ switcher, account, onNav, works = [], activeWork, onOpenWork }: WorkRailProps) {
  useI18n();
  const nav = useStudioNav();
  return <nav className="oc-sv5-rail" data-studio="rail" data-ui="studio.rail" aria-label="ALTR Studio">
    {switcher ? <div className="oc-switch-slot" data-compact="">{switcher}</div> : null}
    <div className="oc-sv5-rail__menu">
      {nav.map(([id, icon, label, short]) => <button key={id} type="button" className="oc-sv5-rail__item oc-sv5-rail__item--nav" data-studio={id === 'new' ? 'rail-new' : 'rail-nav'} data-nav={id}
        title={t(id === 'assets' ? short : label)} onClick={() => onNav(id)}>
        <HomeIcon name={icon} /><span className="oc-sv5-rail__label">{t(short)}</span>
      </button>)}
      {works.length ? <span className="oc-sv5-rail__rule" aria-hidden="true" /> : null}
      {works.map(work => <button key={work.id} type="button" className="oc-sv5-rail__item" data-studio="rail-work" aria-label={work.title} title={work.title}
        aria-current={work.id === activeWork ? 'page' : undefined} onClick={() => onOpenWork?.(work.id)}>
        <RailCover work={work} />
      </button>)}
    </div>
    {account ? <div className="oc-sv5-rail__end">{account}</div> : null}
  </nav>;
}

/** A rail thumbnail: the cover once it can be drawn (on a remote device, after it arrives), the title's first letter until then. */
function RailCover({ work }: { work: RailWork }) {
  const cover = useAssetSrc(work.cover);
  return cover ? <img src={cover} alt="" /> : <span aria-hidden="true">{work.title.slice(0, 1)}</span>;
}
