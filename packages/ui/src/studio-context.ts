// Studio 화면 컨텍스트. Studio 가 앱에 기대는 몫만 담는다: 호스트(연결 상태·팩 읽기·이벤트), 플러그인 API, 호스팅 이미지,
// 저장소, 팩 그림 주소, 올리기 도구, 가져오기 고르기, 원격 그림 풀기. Studio 를 품는 앱은 이 컨텍스트에 값을 넣는다.
// 앱이 이 모양을 확장한 값을 넣어도 Studio 화면은 여기 적힌 몫만 읽는다.
import { t } from './i18n/index.ts';
import type { Market, PluginApi, StudioHostApi, StudioHostEvent } from '@opencharacter/core/studio';
import { createContext, useContext, useEffect, useRef } from 'react';
import { useStore } from 'zustand';
import type { HostedImages } from './hosted-images.ts';
import type { AuthorTools } from './screens/plugins/AuthorRegister.tsx';
import type { StudioState, StudioStore } from './studio-store.ts';

export type PickImport = () => Promise<{ kind: 'folder' | 'card' | 'ocpack'; path: string } | null>;

/**
 * Studio 를 다른 기기(웹 등)에서 원격으로 열 때 앱이 넣는 몫. 있으면 Studio 는 원격으로 연 것으로 보고 올리기 같은 PC 전용 일은 설명으로 바꾼다.
 * 앱은 원격 화면에 필요한 다른 몫을 더해 이것을 확장할 수 있다.
 */
export interface StudioRemote {
  /**
   * 팩 그림 주소를 이 브라우저가 그릴 수 있는 주소로. 바로 알면 주소(못 그리면 undefined), 받는 중이면 Promise 를 돌려준다.
   * 같은 그림을 받는 동안에는 같은 Promise 여야 한다.
   */
  resolveAsset?(src: string): string | undefined | Promise<string | undefined>;
}

/** World 올리기 실패 코드(메인이 돌려준다). 문구는 올리기 줄(WorldPublishBar)이 고른다. */
export type WorldPublishCode =
  | 'not_configured' | 'login_required' | 'invite_required' | 'creator_required' | 'rate_limited'
  | 'sign_in_canceled' | 'sign_in_timeout' | 'invalid_world' | 'tier_required' | 'unconfirmed' | 'conflict'
  | 'not_found' | 'busy' | 'unavailable';
/** World 검사가 거절한 칸 하나(segye.world/1 검사기의 WorldError 와 같은 모양). */
export interface WorldPublishError { readonly path: string; readonly code: string; readonly message: string }
export interface WorldPublishFailure { readonly ok: false; readonly code: WorldPublishCode; readonly errors?: readonly WorldPublishError[] }
export interface WorldPublishSubmission {
  readonly id: number;
  readonly name: string;
  readonly status: 'pending' | 'approved' | 'rejected';
  readonly reviewReason?: string;
  readonly at?: string;
}
type WorldPublishDone = { readonly ok: true };
type WorldPublishReply = { readonly ok: true; readonly submission: WorldPublishSubmission } | WorldPublishFailure;

/**
 * 메인 프로세스의 World 연결(로그인·시험 플레이·공개 신청). 토큰은 메인에만 있고 Studio 화면은 결과 코드만 받는다.
 * 데스크톱은 프리로드의 app:studio-world 채널 위에 만든다(plugin-wire createStudioWorldClient). World 주소는 여기에도 화면에도 없다.
 */
export interface WorldPublishApi {
  status(): Promise<{ readonly configured: boolean; readonly signedIn: boolean }>;
  signIn(): Promise<WorldPublishDone | WorldPublishFailure>;
  cancelSignIn(): Promise<unknown>;
  signOut(): Promise<unknown>;
  preview(workId: string, world: unknown, overwrite: boolean): Promise<WorldPublishDone | WorldPublishFailure>;
  submit(world: unknown, resend: boolean): Promise<WorldPublishReply>;
  submissions(): Promise<{ readonly ok: true; readonly submissions: readonly WorldPublishSubmission[] } | WorldPublishFailure>;
  unpublish(id: number): Promise<WorldPublishReply>;
}

export interface StudioContextValue {
  /** 앱 호스트: 연결 상태·팩 읽기·이벤트. 앱은 이 모양을 확장한 호스트를 넣어도 된다. */
  engine: StudioHostApi;
  store: StudioStore;
  market?: Market;
  pluginApi?: PluginApi;
  /** 올리기 화면(팩 출판)이 Studio 틀 안에서도 열리도록 같은 도구를 여기에도 둔다. */
  authorTools?: AuthorTools;
  hostedImages?: HostedImages;
  pickImport?: PickImport;
  packAsset?: (packId: string, relativePath: string) => string;
  remote?: StudioRemote;
  /**
   * ALTR World 올리기(세계 게임 로그인·시험 플레이·공개 신청). 데스크톱 렌더러가 프리로드 window.studioWorld 위에 만들어 넣는다.
   * 없으면(웹·원격·테스트) 세계 게임 편집기에 올리기 줄을 그리지 않는다.
   */
  worldPublish?: WorldPublishApi;
}

export const StudioContext = createContext<StudioContextValue | null>(null);

export function useStudio(): StudioContextValue {
  const value = useContext(StudioContext);
  if (!value) throw new Error(t('plugins-studio.outsideStudio'));
  return value;
}

export function usePluginApi(): PluginApi {
  const value = useStudio().pluginApi;
  if (!value) throw new Error(t('plugins-studio.pluginApiMissing'));
  return value;
}

export function useStudioState<T>(selector: (s: StudioState) => T): T {
  return useStore(useStudio().store, selector);
}

/** 호스트 이벤트를 듣는다. 듣는 함수가 바뀌어도 다시 구독하지 않는다. */
export function useHostEvents(listener: (event: StudioHostEvent) => void): void {
  const { engine } = useStudio();
  const latest = useRef(listener);
  latest.current = listener;
  useEffect(() => engine.onEvent((event) => latest.current(event)), [engine]);
}
