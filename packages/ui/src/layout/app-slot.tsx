import { createContext, useCallback, useContext, type ComponentType } from 'react';
import { t } from '../i18n/index.ts';
import './app-slot.css';

/** 창 하나 안의 앱들. 서재(읽고 대화) · Studio(만들고 올리기) · World(Beta). settings 는 앱이 아니지만 ⌘, 와 설정 화면 표시에 쓴다. */
export type AppId = 'library' | 'studio' | 'world' | 'settings';
/** 켜진 앱. Studio 는 플러그인 API 가 있을 때, World 는 World Beta 가 켜졌을 때만. */
export interface AppSet { studio: boolean; world: boolean }
/** 전환기를 끼우지 않은 빌드(Studio 하나뿐)의 앱 목록. */
export const STUDIO_ONLY: AppSet = { studio: true, world: false };

// 앱을 떠나기 전에 물어볼 곳(열린 편집기). 하나만 둔다. 전환기·단축키가 이동 전에 기다린다.
let leaveGuard: (() => Promise<boolean>) | undefined;
/** 앱 전환 전 확인을 건다. 돌려준 함수로 푼다. */
export function setAppLeaveGuard(guard: () => Promise<boolean>): () => void {
  leaveGuard = guard;
  return () => { if (leaveGuard === guard) leaveGuard = undefined; };
}
/** 앱을 옮겨도 되면 true. 편집기가 저장할 수 없고 사용자가 머물기를 고르면 false. */
export function canLeaveApp(): Promise<boolean> { return leaveGuard ? leaveGuard() : Promise.resolve(true); }

export interface AppSwitcherProps {
  current: AppId;
  apps: AppSet;
  onPick(app: AppId): void;
  /** 접힌 레일(폭 56) 맨 위 모양: 앱 아이콘 위, 앱 이름 + ⇕ 아래. 메뉴는 레일 오른쪽으로 연다. */
  compact?: boolean;
  /** 900 미만 위 줄 전환기: 예전처럼 메뉴 끝에 '설정' 줄을 둔다(넓은 폭은 계정 칸으로 옮겼다). */
  withSettings?: boolean;
  /** 지금 화면이 current 앱 위에 뜬 계정 화면(설정 · AI 연결 · 지갑)이다. current 를 골라도 그 앱으로 돌아간다. */
  away?: boolean;
}

/**
 * 앱 전환기 자리. Studio 는 전환기를 직접 알지 않는다: 서재·World 가 함께 있는 본 앱이 켜진 앱 목록과 전환기,
 * 앱을 여는 방법을 여기 넣는다. 아무것도 넣지 않은 빌드는 Studio 하나뿐이라 전환기 대신 앱 이름만 보인다.
 */
export interface AppSlot {
  readonly apps: AppSet;
  readonly Switcher: ComponentType<AppSwitcherProps>;
  open(app: AppId): void;
}

export const AppSlotContext = createContext<AppSlot | null>(null);

/** 이 창에서 켜진 앱들. 전환기를 끼우지 않았으면 Studio 하나. */
export function useAppSet(): AppSet {
  return useContext(AppSlotContext)?.apps ?? STUDIO_ONLY;
}

/** 다른 앱으로 옮기는 함수. 열린 편집기가 머물기를 고르면 그대로 있고, 전환기를 끼우지 않은 빌드에서는 아무것도 하지 않는다. */
export function useOpenApp(): (app: AppId) => void {
  const slot = useContext(AppSlotContext);
  return useCallback((app: AppId) => { void canLeaveApp().then(ok => { if (ok) slot?.open(app); }); }, [slot]);
}

/** 전환기를 그릴 자리. 끼운 전환기가 없으면 앱 이름만 둔다. */
export function AppSwitcherSlot(props: AppSwitcherProps) {
  const Switcher = useContext(AppSlotContext)?.Switcher;
  if (Switcher) return <Switcher {...props} />;
  return <span className="oc-switch__app" data-app-solo="">{t('screenShell.appStudio')}</span>;
}
