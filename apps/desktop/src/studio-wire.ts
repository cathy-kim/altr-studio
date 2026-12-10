// 메인과 렌더러가 함께 쓰는 Studio 호스트 IPC 약속(메서드 목록·채널 이름·응답 모양)과 렌더러 쪽 StudioHost.
// Studio 단독 빌드는 이것만 쓰고, 본 앱의 엔진 와이어는 같은 채널·응답 모양에 대화 메서드를 더한다.
// 렌더러 번들이 메인 모듈(src/main/**)을 값으로 끌어오지 않도록 메인 밖에 둔다. Electron 을 import 하지 않는다.
import { ConnectorError, type ErrorKind, type LoginEvent, type StudioHost } from '@opencharacter/core/studio';
import { rendererMessages } from './locale/messages/rendererMessages.ts';

export type StudioHostMethod = Exclude<keyof StudioHost, 'onEvent'>;

/** IPC 로 여는 Studio 호스트 메서드. onEvent 는 engine:event 로 따로 보낸다. */
export const STUDIO_HOST_METHODS = [
  'connections', 'setApiConnection', 'disconnect', 'login', 'cancelLogin',
  'listPacks', 'getPack', 'importPack', 'removePack',
] as const satisfies readonly StudioHostMethod[];

// StudioHost 에 메서드가 늘면 여기서 타입 오류가 난다.
type Missing = Exclude<StudioHostMethod, (typeof STUDIO_HOST_METHODS)[number]>;
const COVERS_ALL: [Missing] extends [never] ? true : Missing = true;
void COVERS_ALL;

export const EVENT_CHANNEL = 'engine:event';
export const channelOf = (method: string): string => `engine:${method}`;

export type Wire = { ok: true; value: unknown } | { ok: false; error: { message: string; kind?: ErrorKind } };

function isErrorKind(value: unknown): value is ErrorKind {
  return value === 'auth' || value === 'rate_limit' || value === 'refused' || value === 'network' || value === 'aborted' || value === 'unknown';
}

export interface RendererBridge<Event = LoginEvent> {
  invoke(method: string, args: unknown[]): Promise<unknown>;
  onEvent(fn: (e: Event) => void): () => void;
}

function isWire(value: unknown): value is Wire {
  if (typeof value !== 'object' || value === null || !('ok' in value)) return false;
  return value.ok === true ? 'value' in value : 'error' in value;
}

/** 메인이 돌려준 와이어 응답을 값으로 푼다. 실패는 연결 오류(kind 가 있으면)나 일반 오류로 던진다. */
export function wireCaller(bridge: Pick<RendererBridge<unknown>, 'invoke'>): (method: string, args: unknown[]) => Promise<unknown> {
  return async (method, args) => {
    const result = await bridge.invoke(method, args);
    if (!isWire(result)) throw new Error(rendererMessages('invalidEngineResponse', { method }));
    if (result.ok) return result.value;
    const kind = result.error.kind;
    throw isErrorKind(kind) ? new ConnectorError(kind, result.error.message) : new Error(result.error.message);
  };
}

/** 렌더러 쪽 StudioHost. 메인이 돌려준 값을 그대로 믿는다(메인이 신뢰 경계 안쪽이다). */
export function createIpcStudioHost(bridge: RendererBridge): StudioHost {
  const call = wireCaller(bridge);
  const methods = Object.fromEntries(STUDIO_HOST_METHODS.map((m) => [m, (...args: unknown[]) => call(m, args)]));
  // 메서드 목록은 COVERS_ALL 로 StudioHost 와 맞춰 두었다. 결과 타입은 메인의 호스트가 보장한다.
  return { ...methods, onEvent: (listener) => bridge.onEvent(listener) } as StudioHost;
}
