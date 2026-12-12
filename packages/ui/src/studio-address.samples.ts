// 주소 왕복 시험 표본(Studio 몫 시험과 Studio 를 품는 앱의 시험이 함께 쓴다). 시험 함수를 부르지 않는 파일이라 두 곳에서 읽어도 시험이 겹치지 않는다.
import type { PluginsRoute, StudioRoute, StudioTab, StudioView } from './studio-store.ts';

const VIEWS: Record<StudioView, true> = { home: true, works: true, 'all-assets': true, sales: true, skills: true, team: true, assets: true, styles: true, projects: true };
const TABS: Record<StudioTab, true> = { mine: true, shared: true, overview: true, published: true, payouts: true, register: true, installed: true, market: true, add: true, history: true, desktop: true, settings: true };
const PLUGIN_VIEWS: Record<NonNullable<PluginsRoute['view']>, true> = { market: true, detail: true, manage: true, add: true, author: true, sales: true, studio: true, wallet: true, history: true, desktop: true };

const studioViews = Object.keys(VIEWS) as StudioView[];
const studioTabs = Object.keys(TABS) as StudioTab[];
const pluginViews = Object.keys(PLUGIN_VIEWS) as Array<NonNullable<PluginsRoute['view']>>;

/** Studio 경로 모든 종류: Studio 화면×탭, 플러그인 화면, 남는 필드 하나씩, 바깥 화면 넷. */
export const STUDIO_SAMPLES: StudioRoute[] = [
  { name: 'plugins' },
  ...pluginViews.map((view): StudioRoute => ({ name: 'plugins', view })),
  ...studioViews.map((studioView): StudioRoute => ({ name: 'plugins', view: 'studio', studioView })),
  ...studioTabs.map((studioTab): StudioRoute => ({ name: 'plugins', view: 'studio', studioView: 'sales', studioTab })),
  { name: 'plugins', view: 'studio', studioTab: 'installed' },
  { name: 'plugins', view: 'studio', studioView: 'sales', studioTab: 'published', packId: 'pack/한글 id?&=' },
  { name: 'plugins', view: 'author', packId: 'p1', registerWork: true },
  { name: 'plugins', view: 'detail', pluginId: 'plugin.one' },
  { name: 'plugins', view: 'market', studioView: 'skills', studioTab: 'market' },
  { name: 'plugins', view: 'wallet', walletTab: 'charge', returnTo: { name: 'plugins', view: 'studio', studioView: 'assets', studioTab: 'mine', packId: 'p2' } },
  { name: 'plugins', view: 'wallet', returnTo: { name: 'plugins', view: 'sales' } },
  { name: 'connect' },
  { name: 'connect', returnTo: { name: 'plugins', view: 'studio', studioView: 'works' } },
  { name: 'settings' },
  { name: 'library' },
  { name: 'library', view: 'recent' },
  { name: 'detail', packId: 'p3' },
  { name: 'detail', packId: 'p3', listingId: 'l1', characterId: 'c1' },
];
