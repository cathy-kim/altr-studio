/**
 * 가입 동의 데스크톱 전달 테스트:
 * - 화면 → IPC → 호스트 hostedAuth.verify 까지 consent 가 그대로 간다
 * - IPC 는 현재 버전이 아닌 동의 값을 거절한다
 * - 호스트는 /v1/auth/verify 요청 본문에 consent 를 싣는다
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { currentSignupConsent, type PluginApi } from '@opencharacter/core/studio';
import { createPluginClient, PLUGINS, type Command } from '../plugin-wire.ts';
import { createDesktopServices, registerPluginIpc } from './plugins-ipc.ts';
import { createPluginHost } from './plugin-host.ts';

const ORIGIN = 'https://market.example.com';
vi.mock('./plugin-market.ts', async importOriginal => ({
  ...await importOriginal<typeof import('./plugin-market.ts')>(), MARKET_ORIGIN: 'https://market.example.com',
}));
vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (plain: string) => Buffer.from('enc:' + plain),
    decryptString: (buf: Buffer) => buf.toString().slice(4),
  },
}));

const dirs: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function home() {
  const dir = await mkdtemp(join(tmpdir(), 'oc-hosted-consent-'));
  dirs.push(dir);
  return dir;
}

async function ipcClient(hostedAuth: NonNullable<PluginApi['hostedAuth']>) {
  const handlers = new Map<string, (event: unknown, command: Command) => unknown>();
  const services = createDesktopServices(await home(), async () => null);
  const unavailable = createPluginClient(async () => { throw new Error('unexpected'); }, () => () => {});
  registerPluginIpc({ handle: (c, f) => handlers.set(c, f), removeHandler: c => handlers.delete(c) },
    { ...unavailable.pluginApi, onEvent: () => () => {}, hostedAuth }, services, () => true, vi.fn());
  const invoke = async (cmd: Command) => structuredClone(await handlers.get(PLUGINS)!({}, structuredClone(cmd)));
  return { client: createPluginClient(invoke, () => () => {}), invoke };
}

function fakeAuth() {
  return { status: vi.fn(), start: vi.fn(), verify: vi.fn(async () => {}), logout: vi.fn() };
}

test('화면이 보낸 가입 동의가 IPC 를 거쳐 호스트 verify 로 그대로 간다', async () => {
  const auth = fakeAuth();
  const { client } = await ipcClient(auth);
  await client.pluginApi.hostedAuth!.verify('user@example.com', '123456', currentSignupConsent());
  expect(auth.verify).toHaveBeenCalledWith('user@example.com', '123456', currentSignupConsent());
});

test('동의 없이 보낸 verify 는 consent 없이 호스트로 간다(기존 계정 로그인)', async () => {
  const auth = fakeAuth();
  const { client } = await ipcClient(auth);
  await client.pluginApi.hostedAuth!.verify('user@example.com', '123456');
  expect(auth.verify).toHaveBeenCalledWith('user@example.com', '123456', undefined);
});

test('IPC 는 현재 버전이 아니거나 만 14세 확인이 빠진 동의를 거절한다', async () => {
  const auth = fakeAuth();
  const { invoke } = await ipcClient(auth);
  const base = { type: 'auth-verify', email: 'user@example.com', code: '123456' } as const;
  for (const consent of [
    { ...currentSignupConsent(), terms: '2000-01-01' },
    { ...currentSignupConsent(), ageConfirmed: false },
    'agree',
  ]) {
    await expect(invoke({ ...base, consent } as unknown as Command)).rejects.toThrow('invalid_consent');
  }
  expect(auth.verify).not.toHaveBeenCalled();
});

test('호스트는 /v1/auth/verify 요청 본문에 가입 동의를 싣는다', async () => {
  const dir = await home();
  const host = await createPluginHost({ home: dir, builtinDir: join(import.meta.dirname, '../../../../plugins/builtin'),
    engine: { getPack: async () => undefined, connections: async () => [] },
    pick: async () => null, workerUrl: new URL('file:///fixture'), isolated: true,
    connections: async () => [], connector: () => { throw Error('unexpected'); } });
  const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async url => {
    if (String(url) === ORIGIN + '/v1/auth/verify') {
      return Response.json({ accessToken: 'access', refreshToken: 'refresh', accountId: 'acct-1' });
    }
    throw Error('unexpected HTTP ' + String(url));
  });
  try {
    await host.api.hostedAuth!.verify('user@example.com', '123456', currentSignupConsent());
    const [url, init] = fetcher.mock.calls[0]!;
    expect(String(url)).toBe(ORIGIN + '/v1/auth/verify');
    expect(JSON.parse(String(init?.body))).toEqual({ email: 'user@example.com', code: '123456', consent: currentSignupConsent() });
    await expect(host.api.hostedAuth!.status()).resolves.toEqual({ signedIn: true, email: 'user@example.com', accountId: 'acct-1' });

    fetcher.mockClear();
    await host.api.hostedAuth!.verify('user@example.com', '654321');
    expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body))).toEqual({ email: 'user@example.com', code: '654321' });
  } finally { host.close?.(); }
});

test('서버의 consent_required 거절은 그 코드 그대로 화면에 올라간다', async () => {
  const dir = await home();
  const host = await createPluginHost({ home: dir, builtinDir: join(import.meta.dirname, '../../../../plugins/builtin'),
    engine: { getPack: async () => undefined, connections: async () => [] },
    pick: async () => null, workerUrl: new URL('file:///fixture'), isolated: true,
    connections: async () => [], connector: () => { throw Error('unexpected'); } });
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({ error: { code: 'consent_required', message: 'request failed' } }, { status: 400 }));
  try {
    await expect(host.api.hostedAuth!.verify('new@example.com', '123456')).rejects.toThrow('consent_required');
    await expect(host.api.hostedAuth!.status()).resolves.toEqual({ signedIn: false });
  } finally { host.close?.(); }
});
