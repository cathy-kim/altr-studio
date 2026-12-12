// Studio 화면의 경로와 상태. Studio 를 품는 앱은 Studio 경로에 자기 경로를 더하고 상태를 확장할 수 있다.
// 화면 이동은 상태로만 한다(라우터 없음). Studio 단독 앱은 createStudioStore 로 저장소 하나를 만든다.
import type { ConnectionId } from '@opencharacter/core/studio';
import { createStore, type StoreApi } from 'zustand/vanilla';

/**
 * Studio 2단 화면. home 은 만들기, works·all-assets·sales·skills 는 사이드바의 작품·모든 에셋·판매·정산·스킬·도구다.
 * assets 는 작품 하나(packId)의 작업 화면을 에셋 탭으로 연다(앱 단위는 all-assets).
 */
export type StudioView = 'home' | 'works' | 'all-assets' | 'sales' | 'skills' | 'team' | 'assets' | 'styles' | 'projects';
/** Studio 화면 안 3단 탭. 작품(mine·shared) · 판매·정산(overview·published·payouts·register) · 스킬·도구(installed·market·add·history·desktop). */
export type StudioTab = 'mine' | 'shared' | 'overview' | 'published' | 'payouts' | 'register' | 'installed' | 'market' | 'add' | 'history' | 'desktop' | 'settings';
/** 지갑 같은 전체 화면에서 떠나온 Studio 화면으로 돌아오는 길. */
export type StudioReturn = { name: 'plugins'; view: 'studio'; studioView?: StudioView; studioTab?: StudioTab; packId?: string } | { name: 'plugins'; view: 'sales' };

/** Studio·플러그인 영역 경로. 'plugins' 이름은 이 경로만 쓴다(품는 앱의 경로도 다시 쓰지 않는다: pluginsRoute 가 이름으로 가려 읽는다). */
export type PluginsRoute = {
  name: 'plugins';
  view?: 'market' | 'detail' | 'manage' | 'add' | 'author' | 'sales' | 'studio' | 'wallet' | 'history' | 'desktop';
  studioView?: StudioView;
  studioTab?: StudioTab;
  pluginId?: string;
  packId?: string;
  registerWork?: boolean;
  walletTab?: 'charge';
  returnTo?: StudioReturn;
};

/**
 * Studio 가 앱에 여는 바깥 화면: AI 연결(끝나면 returnTo 로 돌아온다)·설정·서재·작품 상세. 품는 앱은 그 화면으로 옮기고,
 * Studio 단독 앱은 받지 않고 지금 화면에 머문다(studioOnlyRoute). waitFor: 이 공급자가 새로 연결되면 returnTo 로 바로 돌아간다.
 */
export type StudioExitRoute =
  | { name: 'connect'; returnTo?: StudioReturn; waitFor?: ConnectionId }
  | { name: 'settings' }
  | { name: 'library'; view?: 'recent' }
  | { name: 'detail'; packId: string; listingId?: string; characterId?: string };

/** Studio 화면이 가라고 부탁할 수 있는 경로. */
export type StudioRoute = PluginsRoute | StudioExitRoute;

/** Studio 를 품는 앱이 더한 Studio 밖 경로. Studio 는 이름만 보고 안을 읽지 않는다. */
export interface HostRoute {
  readonly name: string;
}

export type Theme = 'system' | 'light' | 'dark';

/** Studio 화면이 읽고 부르는 앱 상태. 품는 앱은 이것을 확장한 상태를 넣어도 된다. */
export interface StudioState {
  /** 지금 경로. 품는 앱에서는 Studio 밖 경로일 수도 있어 pluginsRoute 로 가려 읽는다. */
  route: StudioRoute | HostRoute;
  theme: Theme;
  /** 대화·팩 목록이 바뀌면 올린다(턴 끝·대화 시작·팩 바뀜 알림). 사이드바와 Studio 가 다시 읽는다. 화면 이동으로는 올리지 않는다. */
  revision: number;
  navigate: (route: StudioRoute) => void;
  bump: () => void;
}

/** Studio 화면이 보는 저장소: 읽기와 구독만 한다(쓰기는 navigate·bump 로). 품는 앱이 넣는 확장 저장소도 이 모양이면 된다. */
export type StudioStore = Pick<StoreApi<StudioState>, 'getState' | 'getInitialState' | 'subscribe'>;

/** 지금 경로가 Studio·플러그인 영역이면 그 경로, 아니면 undefined. */
export function pluginsRoute(route: StudioState['route']): PluginsRoute | undefined {
  return isPluginsRoute(route) ? route : undefined;
}

function isPluginsRoute(route: StudioState['route']): route is PluginsRoute {
  return route.name === 'plugins';
}

const THEME_KEY = 'opencharacter.theme';

function isTheme(value: unknown): value is Theme {
  return value === 'system' || value === 'light' || value === 'dark';
}

/** 저장해 둔 테마(Studio 단독 앱과 품는 앱이 같은 키를 쓴다). 없거나 못 읽으면 'system'. */
export function savedTheme(): Theme {
  try {
    const value = globalThis.localStorage?.getItem(THEME_KEY);
    return isTheme(value) ? value : 'system';
  } catch {
    return 'system';
  }
}

export function saveTheme(theme: Theme): void {
  try {
    globalThis.localStorage?.setItem(THEME_KEY, theme);
  } catch {
    // 저장하지 못해도 이번 실행에는 적용한다
  }
}

/**
 * Studio 단독 앱 저장소. route 는 늘 Studio 경로이고, navigate 는 accept 가 돌려준 경로로 옮긴다(지금 경로를 돌려주면 머문다).
 */
export function createStudioStore(initial: StudioRoute, accept: (next: StudioRoute, current: StudioRoute) => StudioRoute = next => next): StoreApi<StudioState & { route: StudioRoute }> {
  return createStore<StudioState & { route: StudioRoute }>()((set, get) => ({
    route: initial,
    theme: savedTheme(),
    revision: 0,
    navigate: (next) => {
      const current = get().route;
      const route = accept(next, current);
      if (route !== current) set({ route });
    },
    bump: () => set((s) => ({ revision: s.revision + 1 })),
  }));
}
