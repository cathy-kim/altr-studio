import { chmod, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SecretCipher } from '@opencharacter/node/studio';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  accountId: string;
  email: string;
}

/** Electron safeStorage 인터페이스. 테스트에서 목 주입이 가능하도록 추출한다. */
export interface SafeStorageProvider {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

function isValidTokens(data: unknown): data is AuthTokens {
  return typeof data === 'object' && data !== null
    && typeof (data as Record<string, unknown>).accessToken === 'string'
    && typeof (data as Record<string, unknown>).refreshToken === 'string'
    && typeof (data as Record<string, unknown>).accountId === 'string'
    && typeof (data as Record<string, unknown>).email === 'string';
}

/**
 * 토큰을 `<home>/auth.bin`에 Electron safeStorage로 암호화해 저장한다.
 * 토큰 값은 절대 로그에 출력하지 않는다.
 */
export function createTokenStore(home: string, storage: SafeStorageProvider) {
  const path = join(home, 'auth.bin');
  return {
    async read(): Promise<AuthTokens | null> {
      try {
        const encrypted = await readFile(path);
        if (!storage.isEncryptionAvailable()) return null;
        const plainText = storage.decryptString(encrypted);
        const data: unknown = JSON.parse(plainText);
        return isValidTokens(data) ? data : null;
      } catch {
        return null;
      }
    },
    async write(tokens: AuthTokens): Promise<void> {
      if (!storage.isEncryptionAvailable()) throw new Error('safeStorage unavailable');
      const plainText = JSON.stringify(tokens);
      const encrypted = storage.encryptString(plainText);
      await writeFile(path, encrypted, { mode: 0o600 });
      // writeFile 의 mode 는 umask 를 거치므로 chmod 로 보강한다.
      await chmod(path, 0o600).catch(() => undefined);
    },
    async delete(): Promise<void> {
      await rm(path, { force: true });
    },
  };
}

export type TokenStore = ReturnType<typeof createTokenStore>;

/** safeStorage 를 토큰 파일(auth.enc) 암호기로 쓴다. 키체인을 못 쓰면 isAvailable 이 false 라 평문 0600 으로 남는다. */
export function secretCipherFrom(storage: SafeStorageProvider): SecretCipher {
  return {
    isAvailable: () => storage.isEncryptionAvailable(),
    encrypt: plainText => storage.encryptString(plainText),
    decrypt: encrypted => storage.decryptString(encrypted),
  };
}

export type RefreshedTokens = Pick<AuthTokens, 'accessToken' | 'refreshToken' | 'accountId'>;

/** 오리진별로 진행 중인 refresh. 마켓 요청과 릴레이가 같은 refresh 토큰을 두 번 쓰면 서버가 재사용으로 보고 계정 세션을 모두 끊는다. */
const refreshInflight = new Map<string, Promise<RefreshedTokens | null>>();

/**
 * refreshToken 으로 access 토큰을 갱신해 저장한다(single-flight: 동시 호출은 같은 Promise 를 공유).
 * 서버가 401 이면 세션 만료라 토큰을 지우고 onSignedOut 을 부른다. 네트워크 오류·다른 실패는 토큰을 지우지 않고 null.
 */
/** 갱신이 네트워크 오류·시간 초과·429·5xx 로 실패했을 때 다시 해 볼 간격. 끝까지 실패해도 토큰은 지우지 않는다. */
export const REFRESH_RETRY_DELAYS_MS = [1_000, 4_000] as const;

export function refreshHostedTokens(tokenStore: TokenStore, origin: string, onSignedOut?: () => void, fetchImpl: typeof fetch = fetch,
  retryDelaysMs: readonly number[] = REFRESH_RETRY_DELAYS_MS): Promise<RefreshedTokens | null> {
  const running = refreshInflight.get(origin);
  if (running) return running;
  const work = (async () => {
    try {
      const tokens = await tokenStore.read();
      if (!tokens) return null;
      // 응답을 못 받고 끝난 갱신도 같은 refresh 토큰으로 다시 보낸다. 서버는 다음 세션이 아직 안 쓰였으면 새 세션을 준다
      // (서버 /refresh 계약). 그래서 일시 오류는 로그아웃이 아니라 재시도 대상이다.
      let r: Response | undefined;
      for (let attempt = 0; ; attempt++) {
        try {
          r = await fetchImpl(new URL('/v1/auth/refresh', origin), {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refreshToken: tokens.refreshToken }),
            redirect: 'error', signal: AbortSignal.timeout(10_000),
          });
          if (r.ok || (r.status !== 429 && r.status < 500)) break;
        } catch { r = undefined; }
        const delay = retryDelaysMs[attempt];
        if (delay === undefined) return null;
        await new Promise(resolve => setTimeout(resolve, delay));
      }
      if (!r.ok) {
        // 401 은 세션 만료, 그 밖의 4xx 는 다시 보내도 같은 답이라 둘 다 로그아웃으로 본다(오프라인으로 영영 남지 않게).
        if (r.status >= 400 && r.status < 500) {
          await tokenStore.delete();
          onSignedOut?.();
        }
        return null;
      }
      const data: unknown = await r.json();
      if (typeof data === 'object' && data !== null
        && typeof (data as Record<string, unknown>).accessToken === 'string'
        && typeof (data as Record<string, unknown>).refreshToken === 'string'
        && typeof (data as Record<string, unknown>).accountId === 'string') {
        const { accessToken, refreshToken, accountId } = data as RefreshedTokens;
        // 기다리는 사이 로그아웃했거나 다른 계정으로 바뀌었으면 되살리지 않는다.
        if ((await tokenStore.read())?.refreshToken !== tokens.refreshToken) return null;
        await tokenStore.write({ ...tokens, accessToken, refreshToken, accountId });
        return { accessToken, refreshToken, accountId };
      }
      return null;
    } catch {
      return null;
    } finally {
      refreshInflight.delete(origin);
    }
  })();
  refreshInflight.set(origin, work);
  return work;
}
