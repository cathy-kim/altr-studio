/**
 * 운영 서명 키 고정 목록 및 범위 판별 유틸리티.
 *
 * __BUILD_PROD_KEYS__ 는 electron-vite 의 `define` 옵션으로 빌드 시 주입된다.
 * 소스에는 declare 만 있으므로 테스트 환경에서는 ReferenceError → try/catch 로 빈 배열 반환.
 */

/** 빌드 시 CI 가 주입하는 운영 ed25519 서명 공개 키(base64url) 목록. */
declare const __BUILD_PROD_KEYS__: string[];

/**
 * http://127.0.0.1, http://localhost, http://[::1] 중 하나이면 true.
 * https 나 그 외 URL 은 false.
 */
export function isLocalDevUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const { hostname, protocol } = new URL(url);
    return protocol === 'http:' && (hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]');
  } catch { return false; }
}

/**
 * OC_SERVER_URL 과 OPENCHARACTER_E2E 를 기반으로 서명 범위를 결정한다(배포 빌드는 항상 'prod').
 * 로컬 주소(127.0.0.1 / localhost / [::1]) 이거나 E2E 테스트 플래그가 있으면 'local-dev',
 * 그 외(https 호스팅, 서버 없음)는 'prod'.
 */
export function signerScope(serverUrl: string | undefined, e2e: string | undefined, isPackaged: boolean): 'local-dev' | 'prod' {
  // 배포 빌드는 환경변수로 local-dev 로 내려갈 수 없다. 같은 사용자 권한의 프로세스가 env 를 정할 수 있기 때문이다.
  if (isPackaged) return 'prod';
  return isLocalDevUrl(serverUrl) || e2e === '1' ? 'local-dev' : 'prod';
}

// 앱 시작 때 index.ts 가 app.isPackaged 로 정한다. 정하기 전에는 배포 빌드로 본다(FAIL CLOSED).
let packagedBuild = true;
export function setPackagedBuild(value: boolean): void { packagedBuild = value; }
export function isPackagedBuild(): boolean { return packagedBuild; }

/**
 * 고정된 운영 서명 공개 키 목록을 반환한다.
 *
 * @param isPackaged - Electron `app.isPackaged` 값. false 이면 OC_PROD_SIGNER_PUBLIC_KEYS env 오버라이드를 허용한다.
 */
export function getPinnedProdKeys(isPackaged: boolean): string[] {
  if (!isPackaged) {
    const env = process.env.OC_PROD_SIGNER_PUBLIC_KEYS;
    if (env) return env.split(',').map(k => k.trim()).filter(Boolean);
  }
  // __BUILD_PROD_KEYS__ 는 빌드 시 electron-vite define 으로 주입된다.
  // 테스트 환경처럼 주입이 없으면 ReferenceError → 빈 배열(FAIL CLOSED).
  try {
    return __BUILD_PROD_KEYS__;
  } catch {
    return [];
  }
}
