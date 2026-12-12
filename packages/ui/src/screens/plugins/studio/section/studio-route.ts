import { createContext, useContext } from 'react';
import { useStudio } from '../../../../studio-context.ts';
import { pluginsRoute, type HostRoute, type PluginsRoute, type StudioRoute, type StudioTab, type StudioView } from '../../../../studio-store.ts';

/** Studio 사이드바의 2단 화면 가운데 작업 화면이 아닌 넷과 팀 홈(작업공간 전환기에서 연다). 만들기(home)는 Studio 홈 그대로다. */
export type StudioSection = 'works' | 'all-assets' | 'sales' | 'skills' | 'team';
export const STUDIO_SECTIONS: readonly StudioSection[] = ['works', 'all-assets', 'sales', 'skills', 'team'];

export const WORKS_TABS = ['mine', 'shared'] as const satisfies readonly StudioTab[];
export const SALES_TABS = ['overview', 'published', 'payouts', 'register'] as const satisfies readonly StudioTab[];
/** 판매 조각(ProductSlots.sale)이 없는 공개 Studio 의 같은 화면: 무료 게시(게시한 작품·작품 파일 등록)만. */
export const FREE_SALES_TABS = ['published', 'register'] as const satisfies readonly SalesTab[];
export const SKILLS_TABS = ['installed', 'market', 'add', 'history', 'desktop'] as const satisfies readonly StudioTab[];
export type WorksTab = (typeof WORKS_TABS)[number];
export type SalesTab = (typeof SALES_TABS)[number];
export type SkillsTab = (typeof SKILLS_TABS)[number];

export function isStudioSection(view: StudioView | undefined): view is StudioSection {
  return !!view && (STUDIO_SECTIONS as readonly string[]).includes(view);
}

/** Studio 안 2단 화면 하나(와 그 안 3단 탭)의 경로. */
export function studioSectionRoute(section: StudioSection, tab?: StudioTab, extra: { packId?: string; pluginId?: string; registerWork?: boolean } = {}): PluginsRoute {
  return { name: 'plugins', view: 'studio', studioView: section, ...(tab ? { studioTab: tab } : {}), ...extra };
}

/**
 * 플러그인 영역(plugins/*) 경로를 Studio 안 같은 화면으로 옮긴다. Studio 안에 그린 도구·판매 화면이
 * 옛 경로로 이동하면 Studio 를 떠나 서재 틀의 플러그인 영역으로 나가므로, Studio 틀 안에서는 이 대응을 거친다.
 * 지갑·Studio 자체·플러그인 밖 경로는 그대로 둔다. 본 앱 경로(서재·채팅 등)도 받는다(넓은 폭 경로 대응, my-works-route).
 */
export function studioRouteFor<R extends HostRoute>(route: R): R | PluginsRoute {
  const plugins = pluginsRoute(route);
  if (!plugins) return route;
  switch (plugins.view) {
    case 'manage': return studioSectionRoute('skills', 'installed');
    // 보기 없는 plugins 경로는 플러그인 마켓을 그린다(App RouteScreen 마지막 줄).
    case undefined:
    case 'market': return studioSectionRoute('skills', 'market');
    case 'detail': return studioSectionRoute('skills', 'market', plugins.pluginId ? { pluginId: plugins.pluginId } : {});
    case 'add': return studioSectionRoute('skills', 'add');
    case 'history': return studioSectionRoute('skills', 'history');
    case 'desktop': return studioSectionRoute('skills', 'desktop');
    case 'sales': return studioSectionRoute('sales', 'overview');
    case 'author':
      // 게시 모드(packId 만)는 게시한 작품 › {작품}, 목록·작품 등록 모드는 작품 파일 등록.
      if (plugins.packId && !plugins.registerWork) return studioSectionRoute('sales', 'published', { packId: plugins.packId });
      return studioSectionRoute('sales', 'register', plugins.packId ? { packId: plugins.packId, registerWork: true } : {});
    default: return route;
  }
}

/** Studio 틀 안에 그린 화면인지. 플러그인 화면들은 이 값으로 이동 목적지를 Studio 안으로 바꾼다. */
export const StudioFrame = createContext(false);

/** 화면 이동. Studio 틀 안이면 플러그인 경로를 Studio 안 같은 화면으로 옮긴다(틀 밖은 그대로). */
export function useStudioNavigate(): (route: StudioRoute) => void {
  const inStudio = useContext(StudioFrame);
  const { store } = useStudio();
  return route => store.getState().navigate(inStudio ? studioRouteFor(route) : route);
}
