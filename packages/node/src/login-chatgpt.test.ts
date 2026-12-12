import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { get } from 'node:http';
import { connect, createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { CHATGPT_DEVICE } from '@opencharacter/core/studio';
import { chatgptAgentHostUuid, loginChatGPT } from './login-chatgpt.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const GRANT = {
  access_token: 'agent-token', refresh_token: 'agent-refresh', id_token: 'id', expires_in: 3600,
  scope: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct',
};
const tempHome = () => mkdtemp(join(tmpdir(), 'oc-login-chatgpt-'));

afterEach(() => { vi.unstubAllGlobals(); });

/** 실제 1455 대신 쓸 빈 포트를 하나 얻는다. */
async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  await new Promise<void>(resolve => server.close(() => resolve()));
  return port;
}

/** 포트를 잡아 둔다(포트 충돌 재현용). */
async function occupy(port: number): Promise<Server> {
  const server = createServer();
  await new Promise<void>(resolve => server.listen(port, '127.0.0.1', resolve));
  return server;
}

/** 브라우저 대신 콜백 주소를 연다. 전역 fetch 는 토큰 교환용으로 막아 두므로 node:http 로 부른다. */
function hitCallback(port: number, query: Record<string, string>): Promise<number> {
  const url = `http://127.0.0.1:${port}/auth/callback?${new URLSearchParams(query).toString()}`;
  return new Promise((resolve, reject) => {
    get(url, { agent: false }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode ?? 0)); }).on('error', reject);
  });
}

test('에이전트 로그인 URL 을 열고, 콜백의 client_id 로 교환해 clientId 를 포함해 저장하며 host id 파일을 재사용한다', async () => {
  const home = await tempHome();
  const port = await freePort();
  const save = vi.fn();
  const request = vi.fn(async () => Response.json(GRANT));
  const opened: URL[] = [];
  const login = () => loginChatGPT({
    store: { load: async () => null, save }, home, callbackPort: port,
    openUrl: (raw) => {
      const url = new URL(raw);
      opened.push(url);
      void hitCallback(port, { code: 'C', state: url.searchParams.get('state') ?? '', client_id: 'issued-1' });
    },
  });
  vi.stubGlobal('fetch', request);
  await login();
  await login();
  const [first, second] = opened;
  expect(`${first?.origin}${first?.pathname}`).toBe('https://auth.openai.com/api/accounts/authorize');
  expect(first?.searchParams.get('client_id')).toBe('dynamic_agent_client');
  expect(first?.searchParams.get('agent_name_hint')).toBe('ALTR Story');
  // 콜백 포트를 바꿔도 등록된 redirect 는 1455 그대로다.
  expect(first?.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:1455/auth/callback');
  const hostId = (await readFile(join(home, 'chatgpt-agent-host-id'), 'utf8')).trim();
  expect(first?.searchParams.get('ext_agent_host_id')).toBe(`urn:uuid:${hostId}`);
  expect(second?.searchParams.get('ext_agent_host_id')).toBe(`urn:uuid:${hostId}`);
  if (process.platform !== 'win32') expect((await stat(join(home, 'chatgpt-agent-host-id'))).mode & 0o777).toBe(0o600);
  const calls = request.mock.calls as unknown as [string, { body: string }][];
  expect(calls[0]?.[0]).toBe('https://auth.openai.com/api/accounts/oauth/token');
  expect(new URLSearchParams(calls[0]?.[1].body).get('client_id')).toBe('issued-1');
  expect(save.mock.calls[0]).toEqual(['chatgpt', expect.objectContaining({ accessToken: 'agent-token', refreshToken: 'agent-refresh', clientId: 'issued-1' })]);
});

test('state 불일치·client_id 누락 콜백은 400 만 주고 기다리다가 올바른 콜백으로 끝난다', async () => {
  const port = await freePort();
  const save = vi.fn();
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(GRANT)));
  const statuses: number[] = [];
  let hits: Promise<void> = Promise.resolve();
  await loginChatGPT({
    store: { load: async () => null, save }, home: await tempHome(), callbackPort: port,
    openUrl: (raw) => {
      const state = new URL(raw).searchParams.get('state') ?? '';
      hits = (async () => {
        statuses.push(await hitCallback(port, { code: 'C', state: 'other', client_id: 'issued-1' }));
        statuses.push(await hitCallback(port, { code: 'C', state }));
        statuses.push(await hitCallback(port, { code: 'C', state, client_id: 'issued-1' }));
      })();
    },
  });
  await hits;
  expect(statuses).toEqual([400, 400, 200]);
  expect(save).toHaveBeenCalledTimes(1);
});

test('콜백에 error 가 오면 저장하지 않고 바로 거절한다', async () => {
  const port = await freePort();
  const save = vi.fn();
  await expect(loginChatGPT({
    store: { load: async () => null, save }, home: await tempHome(), callbackPort: port,
    openUrl: () => { void hitCallback(port, { error: 'access_denied' }); },
  })).rejects.toMatchObject({ kind: 'auth' });
  expect(save).not.toHaveBeenCalled();
  // 서버가 닫혀 포트를 다시 쓸 수 있다.
  await new Promise<void>(resolve => occupy(port).then(s => s.close(() => resolve())));
});

test('성공·취소·시간 초과 모두 남은 연결까지 닫고 포트를 놓는다', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(GRANT)));
  const spare = (port: number) => new Promise<{ closed: Promise<void> }>((resolve) => {
    // 브라우저가 미리 열어 두는 빈 연결을 흉내 낸다.
    const socket = connect(port, '127.0.0.1', () => resolve({ closed: new Promise(done => socket.once('close', () => done())) }));
    socket.on('error', () => undefined);
  });
  // 성공
  let port = await freePort();
  const idle: { current?: { closed: Promise<void> } } = {};
  await loginChatGPT({
    store: { load: async () => null, save: vi.fn() }, home: await tempHome(), callbackPort: port,
    openUrl: (raw) => {
      const state = new URL(raw).searchParams.get('state') ?? '';
      void spare(port).then((s) => { idle.current = s; return hitCallback(port, { code: 'C', state, client_id: 'issued-1' }); });
    },
  });
  await idle.current?.closed;
  // 취소
  port = await freePort();
  const controller = new AbortController();
  const aborted = loginChatGPT({
    store: { load: async () => null, save: vi.fn() }, home: await tempHome(), callbackPort: port, signal: controller.signal,
    openUrl: () => { void spare(port).then((s) => { idle.current = s; controller.abort(); }); },
  });
  await expect(aborted).rejects.toMatchObject({ kind: 'aborted' });
  await idle.current?.closed;
  // 시간 초과
  port = await freePort();
  let ready: () => void = () => undefined;
  const connected = new Promise<void>(resolve => { ready = resolve; });
  const timedOut = loginChatGPT({
    store: { load: async () => null, save: vi.fn() }, home: await tempHome(), callbackPort: port, timeoutMs: 200,
    openUrl: () => { void spare(port).then((s) => { idle.current = s; ready(); }); },
  });
  await connected;
  await expect(timedOut).rejects.toMatchObject({ kind: 'auth' });
  await idle.current?.closed;
  const again = await occupy(port);
  await new Promise<void>(resolve => again.close(() => resolve()));
});

test('host id 는 동시에 만들어도 하나로 모이고, 깨진 파일은 새 UUID 로 바꾼다', async () => {
  const home = await tempHome();
  const ids = await Promise.all([chatgptAgentHostUuid(home), chatgptAgentHostUuid(home), chatgptAgentHostUuid(home)]);
  expect(new Set(ids).size).toBe(1);
  expect(ids[0]).toMatch(UUID);
  expect((await readFile(join(home, 'chatgpt-agent-host-id'), 'utf8')).trim()).toBe(ids[0]);
  await writeFile(join(home, 'chatgpt-agent-host-id'), 'broken');
  const replaced = await chatgptAgentHostUuid(home);
  expect(replaced).toMatch(UUID);
  expect(await chatgptAgentHostUuid(home)).toBe(replaced);
});

test('콜백 포트 충돌 시 디바이스 코드를 표시하고 승인된 토큰만 저장한다', async () => {
  const port = await freePort();
  const occupied = await occupy(port);
  const save = vi.fn();
  const openUrl = vi.fn();
  const showDeviceCode = vi.fn();
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json({ device_auth_id: 'd', user_code: 'ABCD' }))
    .mockResolvedValueOnce(Response.json({ access_token: 'device-token' }));
  try {
    vi.stubGlobal('fetch', request);
    await loginChatGPT({ store: { load: async () => null, save }, openUrl, showDeviceCode, home: await tempHome(), callbackPort: port });
    expect(openUrl.mock.calls).toEqual([[CHATGPT_DEVICE.verificationUrl]]);
    expect(showDeviceCode.mock.calls).toEqual([['ABCD', CHATGPT_DEVICE.verificationUrl]]);
    expect(request.mock.calls.map(([url]) => url)).toEqual([CHATGPT_DEVICE.userCodeUrl, CHATGPT_DEVICE.tokenUrl]);
    expect(save.mock.calls).toEqual([['chatgpt', { accessToken: 'device-token' }]]);
  } finally {
    await new Promise<void>(resolve => occupied.close(() => resolve()));
  }
});

test('포트 충돌이고 디바이스 코드 표시가 없으면 기존 오류로 끝난다', async () => {
  const port = await freePort();
  const occupied = await occupy(port);
  try {
    await expect(loginChatGPT({ store: { load: async () => null, save: vi.fn() }, openUrl: vi.fn(), home: await tempHome(), callbackPort: port }))
      .rejects.toMatchObject({ kind: 'unknown' });
  } finally {
    await new Promise<void>(resolve => occupied.close(() => resolve()));
  }
});
