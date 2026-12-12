import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, test } from 'vitest';
import type { SafeStorageProvider } from './auth-store.ts';
import { WORLD_AUTH_FILE, WORLD_SCOPE, WorldAuthError, createWorldAuth, resolveWorldOrigin, worldNetwork, worldPublishOrigin } from './studio-world-auth.ts';

const ORIGIN = 'http://127.0.0.1:9';
const b64url = (buf: Buffer) => buf.toString('base64url');

/** 암호화를 흉내 낸다: 파일에 평문 토큰이 남지 않는지 볼 수 있게 바이트를 뒤집는다. */
function storage(available = true): SafeStorageProvider {
  return {
    isEncryptionAvailable: () => available,
    encryptString: plain => Buffer.from([...Buffer.from(plain)].map(byte => byte ^ 0x5a)),
    decryptString: buf => Buffer.from([...buf].map(byte => byte ^ 0x5a)).toString(),
  };
}

interface TokenCall { grant: string; body: URLSearchParams }
/** World 의 OAuth 주소만 흉내 낸 가짜 서버(fetch). 토큰 교환 응답은 테스트가 바꾼다. */
function fakeWorld() {
  const calls: TokenCall[] = [];
  const registrations: Record<string, unknown>[] = [];
  const codes = new Map<string, { challenge: string; redirect: string; scope: string }>();
  let serial = 0;
  const state = {
    calls, registrations, codes,
    refreshReply: (): Response => json(200, { access_token: 'access-' + ++serial, refresh_token: 'refresh-' + serial, expires_in: 3600, token_type: 'Bearer' }),
    expiresIn: 3600,
    revocation: false,
    revokes: [] as URLSearchParams[],
  };
  function json(status: number, body: unknown, headers: Record<string, string> = {}) {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  }
  const fetch = async (raw: string, init: { method?: string; body?: string } = {}) => {
    const url = new URL(raw);
    if (url.pathname === '/mcp') {
      return json(401, { error: 'unauthorized' }, { 'WWW-Authenticate': `Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource", scope="mcp studio"` });
    }
    if (url.pathname === '/.well-known/oauth-protected-resource') return json(200, { resource: ORIGIN + '/mcp', authorization_servers: [ORIGIN] });
    if (url.pathname === '/.well-known/oauth-authorization-server') {
      return json(200, { issuer: ORIGIN, authorization_endpoint: ORIGIN + '/oauth/authorize', token_endpoint: ORIGIN + '/oauth/token',
        registration_endpoint: ORIGIN + '/oauth/register', code_challenge_methods_supported: ['S256'],
        ...(state.revocation && { revocation_endpoint: ORIGIN + '/oauth/revoke' }) });
    }
    if (url.pathname === '/oauth/register') {
      const body = JSON.parse(init.body ?? '{}') as Record<string, unknown>;
      registrations.push(body);
      return json(201, { client_id: 'client-' + registrations.length });
    }
    if (url.pathname === '/oauth/revoke') {
      state.revokes.push(new URLSearchParams(init.body ?? ''));
      return new Response(null, { status: 200 });
    }
    if (url.pathname === '/oauth/token') {
      const body = new URLSearchParams(init.body ?? '');
      const grant = body.get('grant_type') ?? '';
      calls.push({ grant, body });
      if (grant === 'authorization_code') {
        const issued = codes.get(body.get('code') ?? '');
        const verifier = body.get('code_verifier') ?? '';
        if (!issued || b64url(createHash('sha256').update(verifier).digest()) !== issued.challenge || issued.redirect !== body.get('redirect_uri')) {
          return json(400, { error: 'invalid_grant' });
        }
        return json(200, { access_token: 'access-0', refresh_token: 'refresh-0', expires_in: state.expiresIn, token_type: 'Bearer', scope: issued.scope });
      }
      return state.refreshReply();
    }
    return json(404, {});
  };
  return { ...state, state, fetch, json };
}

let home: string;
beforeEach(async () => { home = await mkdtemp(join(tmpdir(), 'oc-world-auth-')); });

/** 시스템 브라우저 흉내: 동의 화면 주소를 검사하고 루프백 주소로 코드를 돌려준다. */
function browser(world: ReturnType<typeof fakeWorld>, opened: URL[], reply: 'code' | 'deny' | 'none' | 'invite_required' = 'code') {
  return async (raw: string) => {
    const url = new URL(raw);
    opened.push(url);
    if (reply === 'none') return;
    const redirect = new URL(url.searchParams.get('redirect_uri')!);
    if (reply === 'deny') {
      redirect.searchParams.set('error', 'access_denied');
    } else if (reply === 'invite_required') {
      redirect.searchParams.set('error', 'invite_required');
    } else {
      const code = 'code-' + opened.length;
      world.codes.set(code, { challenge: url.searchParams.get('code_challenge')!, redirect: redirect.href, scope: url.searchParams.get('scope') ?? '' });
      redirect.searchParams.set('code', code);
    }
    redirect.searchParams.set('state', url.searchParams.get('state')!);
    // 열기를 기다리지 않고 돌려준다(시스템 브라우저는 따로 돈다).
    setTimeout(() => { void fetch(redirect).then(res => res.text()); }, 0);
  };
}

function auth(world: ReturnType<typeof fakeWorld>, opened: URL[] = [], options: { available?: boolean; reply?: 'code' | 'deny' | 'none' | 'invite_required'; timeoutMs?: number; now?: () => number } = {}) {
  return createWorldAuth({
    origin: ORIGIN, home, storage: storage(options.available ?? true),
    network: worldNetwork(ORIGIN, () => { throw new Error('pinned network is for https only'); }, world.fetch),
    openUrl: browser(world, opened, options.reply), ...(options.timeoutMs && { timeoutMs: options.timeoutMs }), ...(options.now && { now: options.now }),
  });
}

async function homeBytes(): Promise<string> {
  const names = await readdir(home);
  return (await Promise.all(names.map(name => readFile(join(home, name), 'latin1')))).join('\n');
}

describe('worldPublishOrigin', () => {
  test('설정이 없으면 null: 주소를 코드에 박아 두지 않는다', () => {
    expect(worldPublishOrigin(undefined)).toBeNull();
    expect(worldPublishOrigin('  ')).toBeNull();
  });
  test('https 와 이 기기(127.0.0.1·localhost)의 http 만 받고 경로는 버린다', () => {
    expect(worldPublishOrigin('https://world.example.com/a/b')).toBe('https://world.example.com');
    expect(worldPublishOrigin('http://127.0.0.1:8766/')).toBe('http://127.0.0.1:8766');
    expect(worldPublishOrigin('http://localhost:8766')).toBe('http://127.0.0.1:8766');
    expect(worldPublishOrigin('http://world.example.com')).toBeNull();
    expect(worldPublishOrigin('https://user:pw@world.example.com')).toBeNull();
    expect(worldPublishOrigin('ftp://world.example.com')).toBeNull();
  });
});

describe('createWorldAuth 로그인', () => {
  test('동적 등록(비밀 없음)·PKCE S256·루프백으로 scope "mcp studio" 토큰을 받아 world-auth.bin 에 암호화해 둔다', async () => {
    const world = fakeWorld();
    const opened: URL[] = [];
    const session = auth(world, opened);
    expect(await session.status()).toEqual({ signedIn: false });
    await session.signIn();

    expect(world.registrations).toHaveLength(1);
    expect(world.registrations[0]).toMatchObject({ token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'] });
    const authorize = opened[0]!;
    expect(authorize.origin + authorize.pathname).toBe(ORIGIN + '/oauth/authorize');
    expect(authorize.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authorize.searchParams.get('scope')).toBe(WORLD_SCOPE);
    expect(WORLD_SCOPE).toBe('mcp studio');
    expect(new URL(authorize.searchParams.get('redirect_uri')!).hostname).toBe('127.0.0.1');
    expect(world.calls.map(call => call.grant)).toEqual(['authorization_code']);
    expect(world.calls[0]!.body.get('client_secret')).toBeNull();

    expect(await session.status()).toEqual({ signedIn: true });
    expect(await session.auth()).toBe('Bearer access-0');
    expect(await readdir(home)).toEqual([WORLD_AUTH_FILE]);
    // 파일에는 평문 토큰이 없다.
    const bytes = await homeBytes();
    expect(bytes).not.toContain('access-0');
    expect(bytes).not.toContain('refresh-0');
  });

  test('다시 연 세션(같은 home)도 저장한 토큰을 읽는다', async () => {
    const world = fakeWorld();
    await auth(world).signIn();
    expect(await auth(world).auth()).toBe('Bearer access-0');
  });

  test('safeStorage 를 못 쓰면 파일을 쓰지 않고 이 세션 동안만 메모리에 둔다', async () => {
    const world = fakeWorld();
    const session = auth(world, [], { available: false });
    await session.signIn();
    expect(await readdir(home)).toEqual([]);
    expect(await session.auth()).toBe('Bearer access-0');
    expect(await auth(world, [], { available: false }).status()).toEqual({ signedIn: false });
  });

  test('브라우저에서 거절하면 sign_in_canceled, 돌아오지 않으면 sign_in_timeout 이고 토큰을 만들지 않는다', async () => {
    const world = fakeWorld();
    await expect(auth(world, [], { reply: 'deny' }).signIn()).rejects.toMatchObject({ code: 'sign_in_canceled' });
    await expect(auth(world, [], { reply: 'none', timeoutMs: 30 }).signIn()).rejects.toMatchObject({ code: 'sign_in_timeout' });
    expect(world.calls).toEqual([]);
    expect(await readdir(home)).toEqual([]);
  });

  test('브라우저에서 invite_required 오류로 돌아오면 invite_required 를 낸다', async () => {
    const world = fakeWorld();
    await expect(auth(world, [], { reply: 'invite_required' }).signIn()).rejects.toMatchObject({ code: 'invite_required' });
    expect(world.calls).toEqual([]);
    expect(await readdir(home)).toEqual([]);
  });

  test('cancelSignIn 은 기다리는 로그인을 sign_in_canceled 로 끝낸다', async () => {
    const world = fakeWorld();
    const session = auth(world, [], { reply: 'none' });
    const pending = session.signIn();
    await new Promise(resolve => setTimeout(resolve, 10));
    session.cancelSignIn();
    await expect(pending).rejects.toBeInstanceOf(WorldAuthError);
    await expect(pending).rejects.toMatchObject({ code: 'sign_in_canceled' });
  });

  test('signOut 은 저장한 토큰 파일을 지운다', async () => {
    const world = fakeWorld();
    const session = auth(world);
    await session.signIn();
    await session.signOut();
    expect(await readdir(home)).toEqual([]);
    expect(await session.status()).toEqual({ signedIn: false });
    await expect(session.auth()).rejects.toMatchObject({ code: 'login_required' });
  });
});

describe('createWorldAuth 로그아웃 해지', () => {
  test('서버가 revocation_endpoint 를 알리면 로그아웃 때 refresh 토큰을 해지(RFC 7009)하고 파일을 지운다', async () => {
    const world = fakeWorld();
    world.state.revocation = true;
    const session = auth(world);
    await session.signIn();
    await session.signOut();
    expect(world.state.revokes.map(body => Object.fromEntries(body))).toEqual([{ token: 'refresh-0', token_type_hint: 'refresh_token', client_id: 'client-1' }]);
    expect(await readdir(home)).toEqual([]);
  });

  test('해지 주소가 없거나 해지가 실패해도 로그아웃(파일 삭제)은 끝난다', async () => {
    const world = fakeWorld();
    const session = auth(world);
    await session.signIn();
    await session.signOut();
    expect(world.state.revokes).toEqual([]);
    expect(await readdir(home)).toEqual([]);
  });
});

describe('createWorldAuth 갱신', () => {
  test('만료가 가까우면 refresh 를 한 번 하고 회전한 refresh 토큰을 암호화해 저장한다', async () => {
    const world = fakeWorld();
    let now = 1_000_000;
    const session = auth(world, [], { now: () => now });
    await session.signIn();
    now += 3_600_000;
    expect(await session.auth()).toBe('Bearer access-1');
    expect(world.calls.map(call => call.grant)).toEqual(['authorization_code', 'refresh_token']);
    expect(world.calls[1]!.body.get('refresh_token')).toBe('refresh-0');
    expect(world.calls[1]!.body.get('client_id')).toBe('client-1');
    const bytes = await homeBytes();
    expect(bytes).not.toContain('refresh-1');
    expect(await auth(world, [], { now: () => now }).auth()).toBe('Bearer access-1');
  });

  test('401 을 받은 토큰은 refresh 를 한 번만 한다(동시에 불려도)', async () => {
    const world = fakeWorld();
    const session = auth(world);
    await session.signIn();
    const results = await Promise.all([session.refreshAuth('Bearer access-0'), session.refreshAuth('Bearer access-0')]);
    expect(results).toEqual(['Bearer access-1', 'Bearer access-1']);
    expect(world.calls.filter(call => call.grant === 'refresh_token')).toHaveLength(1);
    // 이미 바뀐 토큰을 거절했다고 하면 새로 갱신하지 않고 지금 토큰을 준다.
    expect(await session.refreshAuth('Bearer access-0')).toBe('Bearer access-1');
    expect(world.calls.filter(call => call.grant === 'refresh_token')).toHaveLength(1);
  });

  test('refresh 가 invalid_grant(invite_required) 면 토큰을 지우고 invite_required 를 낸다', async () => {
    const world = fakeWorld();
    const session = auth(world);
    await session.signIn();
    world.state.refreshReply = () => world.json(400, { error: 'invalid_grant', error_description: 'invite_required' });
    await expect(session.refreshAuth('Bearer access-0')).rejects.toMatchObject({ code: 'invite_required' });
    expect(await readdir(home)).toEqual([]);
    expect(await session.status()).toEqual({ signedIn: false });
  });

  test('그 밖의 invalid_grant 는 토큰을 지우고 login_required', async () => {
    const world = fakeWorld();
    const session = auth(world);
    await session.signIn();
    world.state.refreshReply = () => world.json(400, { error: 'invalid_grant' });
    await expect(session.refreshAuth('Bearer access-0')).rejects.toMatchObject({ code: 'login_required' });
    expect(await readdir(home)).toEqual([]);
  });

  test('429 는 rate_limited 이고 토큰을 지우지 않는다(조용히 다시 보내지 않는다)', async () => {
    const world = fakeWorld();
    const session = auth(world);
    await session.signIn();
    world.state.refreshReply = () => world.json(429, { error: 'rate_limited' });
    await expect(session.refreshAuth('Bearer access-0')).rejects.toMatchObject({ code: 'rate_limited' });
    expect(world.calls.filter(call => call.grant === 'refresh_token')).toHaveLength(1);
    expect(await session.status()).toEqual({ signedIn: true });
  });

  test('오류 문구에 토큰 값을 싣지 않는다', async () => {
    const world = fakeWorld();
    const session = auth(world);
    await session.signIn();
    world.state.refreshReply = () => world.json(500, { error: 'refresh-0 access-0' });
    const error = await session.refreshAuth('Bearer access-0').catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(WorldAuthError);
    expect(String((error as Error).message)).not.toMatch(/access-0|refresh-0/);
  });
});

describe('resolveWorldOrigin', () => {
  const DEFAULT = 'https://world.altr.io';

  test('값이 없거나 빈 문자열이면 defaultOrigin 을 돌려준다', () => {
    expect(resolveWorldOrigin(undefined, DEFAULT)).toBe(DEFAULT);
    expect(resolveWorldOrigin('', DEFAULT)).toBe(DEFAULT);
    expect(resolveWorldOrigin('  ', DEFAULT)).toBe(DEFAULT);
    expect(resolveWorldOrigin(null, DEFAULT)).toBe(DEFAULT);
  });

  test('유효한 https 주소는 경로를 제거한 origin 을 돌려준다', () => {
    expect(resolveWorldOrigin('https://world.example.com/path', DEFAULT)).toBe('https://world.example.com');
  });

  test('유효한 로컬 http 주소도 받는다', () => {
    expect(resolveWorldOrigin('http://127.0.0.1:9000', DEFAULT)).toBe('http://127.0.0.1:9000');
  });

  test('off 면 경고 없이 null 을 돌려준다(일부러 끈다)', () => {
    const warns: unknown[] = [];
    const original = console.warn;
    console.warn = (...args: unknown[]) => { warns.push(args[0]); };
    try {
      expect(resolveWorldOrigin('off', DEFAULT)).toBeNull();
      expect(resolveWorldOrigin(' OFF ', DEFAULT)).toBeNull();
      expect(warns).toHaveLength(0);
    } finally {
      console.warn = original;
    }
  });

  test('유효하지 않은 값이 있으면 경고 후 null 을 돌려준다', () => {
    const warns: unknown[] = [];
    const original = console.warn;
    console.warn = (...args: unknown[]) => { warns.push(args[0]); };
    try {
      const result = resolveWorldOrigin('ftp://bad.origin', DEFAULT);
      expect(result).toBeNull();
      expect(warns).toHaveLength(1);
      expect(String(warns[0])).toContain('ftp://bad.origin');
    } finally {
      console.warn = original;
    }
  });
});
