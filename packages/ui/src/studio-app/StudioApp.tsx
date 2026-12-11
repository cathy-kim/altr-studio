import type { LocaleSettingsApi, PluginApi, StudioHostApi } from '@opencharacter/core/studio';
import { useEffect, useState } from 'react';
import { StudioContext, useStudioState, type PickImport, type StudioContextValue, type WorldPublishApi } from '../studio-context.ts';
import { LocaleGate, MessagesReady, useLocalePreferences } from '../i18n/LocaleGate.tsx';
import type { HostedImages } from '../hosted-images.ts';
import type { AuthorTools } from '../screens/plugins/AuthorRegister.tsx';
import { FirstUseConsent } from '../screens/plugins/FirstUseConsent.tsx';
import { Studio } from '../screens/plugins/studio/Studio.tsx';
import { studioRouteFor } from '../screens/plugins/studio/section/studio-route.ts';
import { createStudioStore, pluginsRoute, type StudioRoute } from '../studio-store.ts';
import { usePopupGuard } from '../parts/popupGuard.ts';

/** Studio 단독 앱이 여는 첫 경로: 본 앱에서 Studio 로 들어갈 때와 같다(작품이 있으면 최근 작품 작업 화면, 없으면 Studio 홈). */
export const STUDIO_START: StudioRoute = { name: 'plugins', view: 'studio' };

/**
 * Studio 단독 앱의 경로 규칙. Studio 안 경로(plugins/studio·plugins/sales)는 그대로, 플러그인 영역 경로(마켓·관리·올리기 등)는
 * Studio 안 같은 화면으로 옮긴다. 이 앱에 없는 화면(서재·채팅·World·설정·연결·지갑)으로 가라는 요청은 받지 않고 지금 화면에 머문다.
 */
export function studioOnlyRoute(next: StudioRoute, current: StudioRoute): StudioRoute {
  const route = pluginsRoute(studioRouteFor(next));
  if (route && (route.view === 'studio' || route.view === 'sales')) return route;
  return current;
}

export interface StudioAppProps {
  /** 앱 호스트. Studio 는 연결 상태·팩 읽기·로그인 이벤트만 쓴다(본 앱 엔진도 이 모양을 갖는다). */
  engine: StudioHostApi;
  pluginApi: PluginApi;
  /** 올리기·판매 화면의 도구. 없으면 판매·정산은 쓸 수 없다는 안내만 둔다. */
  authorTools?: AuthorTools;
  localeSettings?: LocaleSettingsApi;
  packAsset?: (packId: string, relativePath: string) => string;
  hostedImages?: HostedImages;
  pickImport?: PickImport;
  /** 팩 목록이 바뀌면 부른다(가져오기·삭제·설치·Studio 편집). Studio 가 다시 읽도록 revision 을 올린다. */
  onPacksChanged?: (listener: () => void) => () => void;
  /** ALTR World 올리기(세계 게임 편집기의 올리기 줄). 없으면 그 줄을 그리지 않는다. 주소가 설정되지 않은 빌드는 '연결 꺼짐' 안내를 보인다. */
  worldPublish?: WorldPublishApi;
}

/**
 * Studio 만 여는 앱 루트(공개 빌드의 진입 화면). 서재·Story·World 화면과 앱 전환기를 조립하지 않는다:
 * 전환기 자리(AppSlotContext)를 끼우지 않으므로 Studio 는 자기 이름만 보이고 다른 앱으로 옮기지 않는다.
 */
export function StudioApp(props: StudioAppProps) {
  // 화면마다 만든 메뉴·팝오버가 화면 밖으로 나가면 안쪽으로 다시 놓는다(모달·팝업 기본 동작).
  usePopupGuard();
  const content = <StudioRoot {...props} />;
  return <MessagesReady>{props.localeSettings ? <LocaleGate api={props.localeSettings}>{content}</LocaleGate> : content}</MessagesReady>;
}

function StudioRoot({ engine, pluginApi, authorTools, packAsset, hostedImages, pickImport, onPacksChanged, worldPublish }: StudioAppProps) {
  const market = useLocalePreferences()?.state.market ?? 'KR';
  const [store] = useState(() => createStudioStore(STUDIO_START, studioOnlyRoute));
  useEffect(() => onPacksChanged?.(() => { store.getState().bump(); }), [onPacksChanged, store]);
  const value: StudioContextValue = {
    engine, market, store, pluginApi,
    ...(authorTools ? { authorTools } : {}), ...(packAsset ? { packAsset } : {}), ...(hostedImages ? { hostedImages } : {}), ...(pickImport ? { pickImport } : {}),
    ...(worldPublish ? { worldPublish } : {}),
  };
  return (
    <StudioContext.Provider value={value}>
      <StudioTheme />
      <div data-app="studio-only" className="flex h-full min-h-0 bg-bg text-text">
        <main className="min-h-0 min-w-0 flex-1 overflow-y-auto"><StudioScreen /></main>
      </div>
      {pluginApi.management && <FirstUseConsent />}
    </StudioContext.Provider>
  );
}

function StudioScreen() {
  const packId = useStudioState(s => pluginsRoute(s.route)?.packId);
  return <Studio key={packId} packId={packId} />;
}

/** 본 앱과 같은 테마 규칙: 사용자가 고른 테마, '시스템' 이면 Studio 작업 공간은 넓은 폭 어둡게 · 900 미만 밝게. */
function StudioTheme() {
  const theme = useStudioState(s => s.theme);
  useEffect(() => {
    const root = globalThis.document?.documentElement;
    if (!root) return undefined;
    const narrow = theme === 'system' ? globalThis.matchMedia?.('(max-width: 899px)') : undefined;
    const sync = () => {
      if (theme !== 'system') root.dataset.theme = theme;
      else root.dataset.theme = narrow?.matches ? 'light' : 'dark';
    };
    sync();
    narrow?.addEventListener('change', sync);
    return () => { narrow?.removeEventListener('change', sync); delete root.dataset.theme; };
  }, [theme]);
  return null;
}
