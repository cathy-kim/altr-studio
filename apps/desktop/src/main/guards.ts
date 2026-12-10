// 창과 세션을 잠그는 처리기. Electron 을 import 하지 않아 테스트에서 바로 쓴다.

interface Preventable {
  preventDefault(): void;
}

/** 카메라·마이크·위치·알림 등 모든 권한 요청을 거절한다. 앱은 어떤 권한도 쓰지 않는다. */
export function denyPermission(_contents: unknown, _permission: string, callback: (granted: boolean) => void): void {
  callback(false);
}

/** 권한 요청에 Electron 이 함께 주는 값. */
export interface PermissionDetails { requestingUrl?: string; isMainFrame?: boolean }

/** 앱 자신의 화면 주소인지 본다. 파일 화면은 같은 파일(쿼리·해시 무시), http(s) 개발 서버는 같은 origin 만. */
export function appScreenUrl(screens: readonly string[]): (url: string) => boolean {
  const key = (value: string) => {
    const parsed = new URL(value);
    return parsed.protocol === 'file:' ? 'file://' + parsed.pathname : parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.origin : null;
  };
  const allowed = new Set(screens.map(key).filter((value): value is string => value !== null));
  return url => {
    try { const value = key(url); return value !== null && allowed.has(value); } catch { return false; }
  };
}

/**
 * 권한 요청 처리기. 복사 버튼(초대 링크 복사 등)이 쓰는 clipboard-sanitized-write 만, 앱 메인 창의 메인 프레임이
 * 앱 자신의 화면 주소에서 요청할 때 허용한다. 클립보드 읽기·카메라·마이크·위치·알림 등 다른 권한은 모두 거절한다.
 */
export function appPermissions(isAppWindow: (contents: unknown) => boolean, isAppScreen: (url: string) => boolean) {
  return (contents: unknown, permission: string, callback: (granted: boolean) => void, details?: PermissionDetails): void => {
    callback(permission === 'clipboard-sanitized-write' && details?.isMainFrame === true && typeof details.requestingUrl === 'string'
      && isAppWindow(contents) && isAppScreen(details.requestingUrl));
  };
}

/**
 * 창 안 이동은 막고 주소는 바깥 브라우저로 넘긴다(openExternal 이 https 만 연다).
 * 리디렉트도 막는다. 리디렉트는 사용자가 누른 링크가 아니므로 바깥으로도 열지 않는다.
 */
export function navigationGuards(openExternal: (url: string) => void): {
  willNavigate: (event: Preventable, url: string) => void;
  willRedirect: (event: Preventable) => void;
} {
  return {
    willNavigate(event, url) {
      event.preventDefault();
      openExternal(url);
    },
    willRedirect(event) {
      event.preventDefault();
    },
  };
}

/** https 주소인지 본다. 주소가 아니거나 http·file 등 다른 스킴이면 false. */
export function isHttpsUrl(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

/** IPC 이벤트가 창의 메인 프레임에서 왔는지 본다. 서브프레임·다른 창·가짜 이벤트는 false. */
export function trustedSender(mainFrame: () => unknown): (event: unknown) => boolean {
  return event => typeof event === 'object' && event !== null && 'senderFrame' in event && event.senderFrame === mainFrame();
}

/** ipcMain.handle 처리기를 감싼다. 믿을 수 없는 보낸 곳이면 처리기를 부르지 않고 throw 한다. */
export function guardSender<E, A extends unknown[], R>(
  trusted: (event: unknown) => boolean, message: string, handler: (event: E, ...args: A) => R,
): (event: E, ...args: A) => R {
  return (event, ...args) => {
    if (!trusted(event)) throw new Error(message);
    return handler(event, ...args);
  };
}
