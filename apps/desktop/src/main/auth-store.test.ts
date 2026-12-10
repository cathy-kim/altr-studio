import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { fileTokenStore, removeToken, useSecretCipher } from '@opencharacter/node/studio';
import { createTokenStore, refreshHostedTokens, secretCipherFrom, type AuthTokens, type SafeStorageProvider } from './auth-store.ts';
// Windows 에는 POSIX 권한 비트가 없어 Node 가 쓰기 가능한 파일·폴더를 늘 0o666 으로 보고한다(소유자 한정은 사용자 프로필 폴더 ACL 이 맡는다). 거기서는 읽기 전용이 아닌지만 본다.
const OWNER_ONLY = process.platform === 'win32' ? 0o666 : 0o600;

function mockStorage(): SafeStorageProvider {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (plain) => Buffer.from('enc:' + plain),
    decryptString: (buf) => buf.toString().slice(4),
  };
}

const TOKENS: AuthTokens = {
  accessToken: 'access-abc',
  refreshToken: 'refresh-xyz',
  accountId: 'acct-1',
  email: 'test@example.com',
};

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'oc-auth-test-')); });
afterEach(() => vi.restoreAllMocks());

describe('createTokenStore', () => {
  test('write → read 로 토큰을 복원한다', async () => {
    const store = createTokenStore(dir, mockStorage());
    await store.write(TOKENS);
    const result = await store.read();
    expect(result).toEqual(TOKENS);
  });

  test('저장 파일의 권한이 0o600 이다', async () => {
    const store = createTokenStore(dir, mockStorage());
    await store.write(TOKENS);
    const info = await stat(join(dir, 'auth.bin'));
    // 하위 세 옥텟만 비교 (rwxrwxrwx)
    expect(info.mode & 0o777).toBe(OWNER_ONLY);
  });

  test('파일이 없으면 read 는 null 을 반환한다', async () => {
    const store = createTokenStore(dir, mockStorage());
    expect(await store.read()).toBeNull();
  });

  test('delete 후 read 는 null 을 반환한다', async () => {
    const store = createTokenStore(dir, mockStorage());
    await store.write(TOKENS);
    await store.delete();
    expect(await store.read()).toBeNull();
  });

  test('암호화 불가 시 write 는 throws 하고 read 는 null 을 반환한다', async () => {
    const noEnc: SafeStorageProvider = {
      isEncryptionAvailable: () => false,
      encryptString: () => { throw new Error('unavailable'); },
      decryptString: () => { throw new Error('unavailable'); },
    };
    const store = createTokenStore(dir, noEnc);
    await expect(store.write(TOKENS)).rejects.toThrow('safeStorage unavailable');
    expect(await store.read()).toBeNull();
  });

  test('토큰 필드가 빠진 파일은 null 을 반환한다', async () => {
    const storage = mockStorage();
    const store = createTokenStore(dir, storage);
    // 의도적으로 잘못된 JSON 쓰기
    const enc = storage.encryptString(JSON.stringify({ accessToken: 'x' }));
    const path = join(dir, 'auth.bin');
    const { writeFile } = await import('node:fs/promises');
    await writeFile(path, enc);
    expect(await store.read()).toBeNull();
  });
});

describe('secretCipherFrom (API 키·OAuth 토큰 저장)', () => {
  afterEach(() => useSecretCipher(null));

  test('평문 auth.json 을 첫 읽기에서 암호화본으로 옮기고 평문을 지운다', async () => {
    const path = join(dir, 'auth.json');
    await writeFile(path, JSON.stringify({ chatgpt: { accessToken: 'PLAIN-TOKEN', refreshToken: 'R' }, 'openai-compatible': { accessToken: 'sk-key' } }), { mode: 0o600 });
    useSecretCipher(secretCipherFrom({ isEncryptionAvailable: () => true,
      encryptString: plain => Buffer.from(plain).reverse(), decryptString: buf => Buffer.from(buf).reverse().toString() }));
    const store = fileTokenStore(path);
    expect((await store.load('chatgpt'))?.accessToken).toBe('PLAIN-TOKEN');
    expect((await store.load('openai-compatible'))?.accessToken).toBe('sk-key');
    await expect(stat(path)).rejects.toThrow();
    const raw = await readFile(join(dir, 'auth.enc'), 'utf8');
    expect(raw).not.toContain('PLAIN-TOKEN');
    expect(raw).not.toContain('sk-key');
    await removeToken(path, 'chatgpt');
    expect(await store.load('chatgpt')).toBeNull();
  });

  test('암호화를 쓸 수 없으면 평문 0600 파일로 저장하고 토큰을 잃지 않는다', async () => {
    useSecretCipher(secretCipherFrom({ ...mockStorage(), isEncryptionAvailable: () => false }));
    const path = join(dir, 'auth.json');
    const store = fileTokenStore(path);
    await store.save('grok', { accessToken: 'G' });
    expect((await store.load('grok'))?.accessToken).toBe('G');
    expect((await stat(path)).mode & 0o777).toBe(OWNER_ONLY);
    await expect(stat(join(dir, 'auth.enc'))).rejects.toThrow();
  });
});

describe('refreshHostedTokens 일시 오류 재시도', () => {
  const ORIGIN = 'https://market.example';
  async function storeWith(tokens: AuthTokens) {
    const store = createTokenStore(dir, mockStorage());
    await store.write(tokens);
    return store;
  }
  const ok = (refreshToken: string) => new Response(JSON.stringify({ accessToken: 'a-' + refreshToken, refreshToken, accountId: 'acct-1' }), { status: 200 });

  test('네트워크 오류·5xx 뒤 같은 refresh 토큰으로 다시 보내 성공하면 저장한다', async () => {
    const store = await storeWith(TOKENS);
    const sent: string[] = [];
    const replies: Array<() => Response> = [() => { throw new TypeError('fetch failed'); }, () => new Response('', { status: 502 }), () => ok('refresh-2')];
    const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => { sent.push(JSON.parse(String(init?.body)).refreshToken); return replies.shift()!(); });
    const signedOut = vi.fn();
    const result = await refreshHostedTokens(store, ORIGIN, signedOut, fetchImpl as unknown as typeof fetch, [0, 0]);
    expect(result?.refreshToken).toBe('refresh-2');
    expect(sent).toEqual(['refresh-xyz', 'refresh-xyz', 'refresh-xyz']);
    expect((await store.read())?.refreshToken).toBe('refresh-2');
    expect(signedOut).not.toHaveBeenCalled();
  });

  test('끝까지 일시 오류면 null 이고 토큰은 지우지 않는다', async () => {
    const store = await storeWith(TOKENS);
    const fetchImpl = vi.fn(async () => new Response('', { status: 503 }));
    const signedOut = vi.fn();
    expect(await refreshHostedTokens(store, ORIGIN, signedOut, fetchImpl as unknown as typeof fetch, [0, 0])).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(await store.read()).toEqual(TOKENS);
    expect(signedOut).not.toHaveBeenCalled();
  });

  test('401 은 다시 시도하지 않고 토큰을 지우고 로그아웃을 알린다', async () => {
    const store = await storeWith(TOKENS);
    const fetchImpl = vi.fn(async () => new Response('', { status: 401 }));
    const signedOut = vi.fn();
    expect(await refreshHostedTokens(store, ORIGIN, signedOut, fetchImpl as unknown as typeof fetch, [0, 0])).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(await store.read()).toBeNull();
    expect(signedOut).toHaveBeenCalledTimes(1);
  });

  test('기다리는 사이 로그아웃했으면 늦게 온 갱신 결과를 저장하지 않는다', async () => {
    const store = await storeWith(TOKENS);
    const fetchImpl = vi.fn(async () => { await store.delete(); return ok('refresh-2'); });
    expect(await refreshHostedTokens(store, ORIGIN, undefined, fetchImpl as unknown as typeof fetch, [0, 0])).toBeNull();
    expect(await store.read()).toBeNull();
  });

  test('401 이 아닌 4xx(429 제외)도 로그아웃으로 본다', async () => {
    const store = await storeWith(TOKENS);
    const signedOut = vi.fn();
    const fetchImpl = vi.fn(async () => new Response('', { status: 400 }));
    expect(await refreshHostedTokens(store, ORIGIN, signedOut, fetchImpl as unknown as typeof fetch, [0, 0])).toBeNull();
    expect(await store.read()).toBeNull();
    expect(signedOut).toHaveBeenCalledTimes(1);
  });
});
