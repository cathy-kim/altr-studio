import { desktopMessages } from './locale/messages/desktopMessages.ts';
// 메인 쪽 Studio 호스트 IPC 등록. Electron 을 import 하지 않아 테스트에서 바로 쓴다.
import { ConnectorError, validationErrorText, type ImportResult, type LoginEvent, type PackSummary, type StudioHost } from '@opencharacter/core/studio';
import { channelOf, STUDIO_HOST_METHODS, type Wire } from '../studio-wire.ts';

export interface IpcMainLike {
  handle(channel: string, fn: (event: unknown, ...args: unknown[]) => unknown): void;
}

export interface RegisterOptions {
  /** 팩 안 절대 경로를 렌더러용 주소로 바꾼다. 바꿀 수 없으면 undefined(경로를 보내지 않는다). */
  toAssetUrl: (path: string) => string | undefined;
  /** 이 이벤트가 신뢰하는 창의 메인 프레임에서 온 것인지. 아니면 호스트를 부르지 않고 거절한다. */
  trusted: (event: unknown) => boolean;
}

function toRenderer(pack: PackSummary, toAssetUrl: RegisterOptions['toAssetUrl']): PackSummary {
  const { coverPath, characters, images, ...rest } = pack;
  const cover = coverPath !== undefined ? toAssetUrl(coverPath) : undefined;
  // 이미지북 그림도 표지처럼 oc-asset 주소로만 내보낸다. 팩 밖을 가리키는 항목은 뺀다.
  const imageUrls = (images ?? []).flatMap(({ label, path }) => {
    const url = toAssetUrl(path);
    return url !== undefined ? [{ label, path: url }] : [];
  });
  return {
    ...rest,
    ...(cover !== undefined ? { coverPath: cover } : {}),
    ...(imageUrls.length > 0 ? { images: imageUrls } : {}),
    characters: characters.map(({ portraitPath, ...c }) => {
      const portrait = portraitPath !== undefined ? toAssetUrl(portraitPath) : undefined;
      return { ...c, ...(portrait !== undefined ? { portraitPath: portrait } : {}) };
    }),
  };
}

/**
 * 호스트(Studio 호스트·본 앱 엔진) 메서드 하나를 불러 와이어 응답으로 바꾼다. 보낸 쪽이 신뢰하는 창이 아니면 부르지 않는다.
 * PackSummary 를 돌려주는 결과(listPacks·importPack)는 팩 안 절대 경로를 oc-asset 주소로 바꾼다. 인자 형식은 호스트가 검사한다.
 */
export async function callHostMethod(host: object, method: string, event: unknown, args: unknown[], options: RegisterOptions): Promise<Wire> {
  if (!options.trusted(event)) return { ok: false, error: { message: desktopMessages('invalidSender') } };
  try {
    if (method === 'listPacks') {
      const packs: PackSummary[] = await Reflect.apply(Reflect.get(host, method) as () => Promise<PackSummary[]>, host, []);
      return { ok: true, value: packs.map((p) => toRenderer(p, options.toAssetUrl)) };
    }
    if (method === 'importPack') {
      const result: ImportResult = await Reflect.apply(Reflect.get(host, method) as (...a: unknown[]) => Promise<ImportResult>, host, args);
      return { ok: true, value: result.ok ? { ok: true, pack: toRenderer(result.pack, options.toAssetUrl) } : result };
    }
    // forgetFact 처럼 선택 메서드는 호스트에 없을 수 있다. 없으면 아래 catch 가 오류로 돌려준다.
    const fn: unknown = Reflect.get(host, method);
    if (typeof fn !== 'function') throw new TypeError(method);
    const value: unknown = await Reflect.apply(fn, host, args);
    return { ok: true, value };
  } catch (error) {
    const message = validationErrorText(error) ?? (error instanceof Error ? error.message : String(error));
    return { ok: false, error: { message, ...(error instanceof ConnectorError ? { kind: error.kind } : {}) } };
  }
}

/**
 * Studio 단독 빌드의 호스트 IPC: STUDIO_HOST_METHODS 만 engine:<method> 로 등록하고 로그인 이벤트를 send 로 넘긴다.
 * 돌려주는 함수는 이벤트 전달을 멈춘다(창이 닫힐 때).
 */
export function registerStudioHostIpc(ipc: IpcMainLike, host: StudioHost, send: (e: LoginEvent) => void, options: RegisterOptions): () => void {
  let open = true;
  for (const method of STUDIO_HOST_METHODS) {
    ipc.handle(channelOf(method), (event, ...args): Promise<Wire> => callHostMethod(host, method, event, args, options));
  }
  const off = host.onEvent((event) => {
    if (open) send(event);
  });
  return () => {
    open = false;
    off();
  };
}
