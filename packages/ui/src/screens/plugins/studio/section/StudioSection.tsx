import type { ReactNode } from 'react';
import { t, useI18n } from '../../../../i18n/index.ts';
import { useStudio } from '../../../../studio-context.ts';
import type { StudioTab } from '../../../../studio-store.ts';
import { Manage } from '../../Manage.tsx';
import { Market } from '../../Market.tsx';
import { PluginDetail } from '../../PluginDetail.tsx';
import { AddPlugin } from '../../AddPlugin.tsx';
import { RunHistory } from '../../RunHistory.tsx';
import { DeskPlugins } from '../../DeskPlugins.tsx';
import type { HomeWork } from '../home/home-model.ts';
import { AllAssets } from './AllAssets.tsx';
import { SalesBody } from './SalesBody.tsx';
import { WorksBody } from './WorksBody.tsx';
import { AppScreen } from './AppScreen.tsx';
import { TeamSection } from '../team/TeamSection.tsx';
import { useProductSlots } from '../../../../product-slots.tsx';
import { FREE_SALES_TABS, SALES_TABS, SKILLS_TABS, WORKS_TABS, studioSectionRoute, type StudioSection } from './studio-route.ts';
import '../home/home.css';
import './section.css';

const TITLE: Record<StudioSection, string> = {
  works: 'plugins-studio.v5NavWorks', 'all-assets': 'plugins-studio.v5NavAssets', sales: 'plugins-studio.v5NavSales', skills: 'plugins-studio.v5NavSkills', team: '',
};
const TAB_LABEL: Partial<Record<StudioTab, string>> = {
  mine: 'plugins-studio.v5WorksMine', shared: 'plugins-studio.v5WorksShared',
  overview: 'plugins-studio.v5SalesOverview', published: 'plugins-studio.v5SalesPublished', payouts: 'plugins-studio.v5SalesPayouts', register: 'plugins-studio.v5SalesRegister',
  installed: 'plugins-studio.v5SkillsInstalled', market: 'plugins-studio.v5SkillsMarket', add: 'plugins-studio.v5SkillsAdd', history: 'plugins-studio.v5SkillsHistory', desktop: 'plugins-studio.v5SkillsDesktop',
};

export interface StudioSectionProps {
  readonly section: StudioSection;
  readonly tab?: StudioTab | undefined;
  readonly packId?: string | undefined;
  readonly pluginId?: string | undefined;
  readonly registerWork?: boolean | undefined;
  readonly works: readonly HomeWork[];
  readonly onOpenWork: (id: string) => void;
  /** 그 작품의 작업 화면을 에셋 탭으로 연다(모든 에셋의 그림을 눌렀을 때). */
  readonly onOpenAssets: (id: string) => void;
  readonly onCreate: () => void;
  /** 작품 공유·보기 링크가 켜졌을 때 초대 수락 창을 연다. */
  readonly onAcceptInvite?: (() => void) | undefined;
}

/** 화면 안 3단 탭: 작품(내 작품·공유받은 작품) · 판매·정산(판매 조각이 없으면 무료 게시 둘) · 스킬·도구. 모든 에셋은 탭이 없다. */
function tabsOf(section: StudioSection, desktop: boolean, sale: boolean): readonly StudioTab[] {
  if (section === 'works') return WORKS_TABS;
  if (section === 'sales') return sale ? SALES_TABS : FREE_SALES_TABS;
  if (section === 'skills') return desktop ? SKILLS_TABS : SKILLS_TABS.filter(tab => tab !== 'desktop');
  return [];
}

/**
 * Studio 사이드바 옆 본문 카드 하나: 제목, 3단 탭, 그 화면. 도구·판매 화면은 Studio 틀 안에 그려(StudioFrame) 안의 이동도
 * Studio 를 떠나지 않는다. 앱 공통 화면은 Studio 처럼 어두운 면 위에 그린다.
 */
export function StudioSectionCard(props: StudioSectionProps) {
  useI18n();
  const { store, pluginApi } = useStudio();
  const sale = !!useProductSlots().sale;
  const { section } = props;
  // 팀 홈·설정은 제 머리(팀 로고·이름)를 그린다.
  if (section === 'team') return <TeamSection tab={props.tab} works={props.works} onOpenWork={props.onOpenWork} onCreate={props.onCreate} />;
  const tabs = tabsOf(section, !!pluginApi?.management, sale);
  const title = section === 'sales' && !sale ? 'plugins-studio.v5NavPublish' : TITLE[section];
  const tab = props.tab && tabs.includes(props.tab) ? props.tab : tabs[0];
  const go = (next: StudioTab) => store.getState().navigate(studioSectionRoute(section, next));
  let body: ReactNode;
  if (section === 'works') body = <WorksBody tab={tab === 'shared' ? 'shared' : 'mine'} works={props.works} onOpenWork={props.onOpenWork} onCreate={props.onCreate} onAcceptInvite={props.onAcceptInvite} />;
  else if (section === 'all-assets') body = <AllAssets works={props.works} onOpenAssets={props.onOpenAssets} />;
  else if (section === 'sales') body = <SalesBody tab={tab as 'overview' | 'published' | 'payouts' | 'register'} packId={props.packId} registerWork={props.registerWork} works={props.works} />;
  else body = <AppScreen>{skillsScreen(tab, props.pluginId, !!pluginApi?.management)}</AppScreen>;
  return <main className="oc-sv5h-card oc-sv5s" data-studio="section-card" data-section={section}>
    <header className="oc-sv5s-head">
      <h1 className="oc-sv5s-title">{t(title)}</h1>
      {tabs.length ? <div className="oc-sv5s-tabs" role="tablist" aria-label={t(title)}>
        {tabs.map(id => <button key={id} type="button" role="tab" className="oc-sv5s-tab" data-studio="section-tab" data-tab={id}
          aria-selected={id === tab} onClick={() => go(id)}>{t(TAB_LABEL[id] ?? '')}</button>)}
      </div> : null}
    </header>
    <div className="oc-sv5s-body" role={tabs.length ? 'tabpanel' : undefined}>{body}</div>
  </main>;
}

function skillsScreen(tab: StudioTab | undefined, pluginId: string | undefined, desktop: boolean): ReactNode {
  if (tab === 'market') return pluginId ? <PluginDetail key={pluginId} pluginId={pluginId} /> : <Market />;
  if (tab === 'add') return <AddPlugin />;
  if (tab === 'history') return <RunHistory />;
  if (tab === 'desktop' && desktop) return <DeskPlugins />;
  return <Manage />;
}
