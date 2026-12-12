import { describe, expect, test, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ChildLike, SpawnLike } from './claude-code.ts';
import { createGeminiCliConnector } from './connections/gemini-cli.ts';
import { geminiAppHome, geminiCliStatus, IMMEDIATE_STOP, loginGemini, logoutGemini } from './login-gemini.ts';

async function* chunks(...items: string[]) { for (const item of items) yield item; }
const PROMPT = 'Opening authentication page in your browser. Do you want to continue? [Y/n]: ';

async function tmp() { return mkdtemp(join(tmpdir(), 'oc-gemini-')); }
async function writeCreds(cliHome: string, account?: string) {
  await mkdir(join(cliHome, '.gemini'), { recursive: true });
  await writeFile(join(cliHome, '.gemini', 'oauth_creds.json'), '{"access_token":"SECRET"}');
  if (account) await writeFile(join(cliHome, '.gemini', 'google_accounts.json'), JSON.stringify({ active: account, old: [] }));
}

describe('loginGemini', () => {
  test('앱 폴더에 Google 로그인을 고르는 설정을 쓰고, 확인 문구를 본 뒤 y 를 보내고, 자격이 생기면 끝난다', async () => {
    const appHome = join(await tmp(), 'gemini-cli');
    const end = vi.fn();
    const spawn = vi.fn<SpawnLike>((): ChildLike => ({
      stdin: { end }, stdout: chunks(PROMPT), stderr: chunks(), kill: vi.fn(), exit: writeCreds(appHome).then(() => 0),
    }));
    await loginGemini({ spawn, appHome });
    expect(spawn.mock.calls[0]?.[0]).toBe('gemini');
    expect(spawn.mock.calls[0]?.[1]).toContain('-p');
    expect(spawn.mock.calls[0]?.[2]?.env?.GEMINI_CLI_HOME).toBe(appHome);
    expect(end).toHaveBeenCalledExactlyOnceWith('y\n');
    const settings = JSON.parse(await readFile(join(appHome, '.gemini', 'settings.json'), 'utf8'));
    expect(settings.security.auth.selectedType).toBe('oauth-personal');
  });

  test('로그인 뒤 요청이 개인 로그인 종료로 거절되면 앱 자격을 지우고 API 키 연결을 안내한다', async () => {
    const appHome = join(await tmp(), 'gemini-cli');
    const ended = 'This client is no longer supported for Gemini Code Assist for individuals. Please migrate to Antigravity.';
    const spawn = vi.fn<SpawnLike>((): ChildLike => ({
      stdin: { end: vi.fn() }, stdout: chunks(PROMPT), stderr: chunks(ended), kill: vi.fn(), exit: writeCreds(appHome).then(() => 1),
    }));
    await expect(loginGemini({ spawn, appHome })).rejects.toMatchObject({ kind: 'auth' });
    expect(spawn.mock.calls[0]?.[2]?.env?.GEMINI_CLI_TRUST_WORKSPACE).toBe('true');
    expect((await geminiCliStatus({ appHome, userHome: join(appHome, 'nobody') })).connected).toBe(false);
  });

  test('확인 문구가 나오기 전에는 입력을 보내지 않는다', async () => {
    const appHome = join(await tmp(), 'gemini-cli');
    const end = vi.fn();
    const spawn: SpawnLike = () => ({ stdin: { end }, stdout: chunks('starting\n'), stderr: chunks(), kill: vi.fn(), exit: Promise.resolve(1) });
    await expect(loginGemini({ spawn, appHome })).rejects.toMatchObject({ kind: 'auth' });
    expect(end).not.toHaveBeenCalled();
  });

  test('종료 코드가 0 이 아니어도 자격 파일이 생겼으면 성공이다', async () => {
    const appHome = join(await tmp(), 'gemini-cli');
    const spawn: SpawnLike = () => ({ stdin: { end: vi.fn() }, stdout: chunks(PROMPT), stderr: chunks(), kill: vi.fn(), exit: writeCreds(appHome).then(() => 1) });
    await expect(loginGemini({ spawn, appHome })).resolves.toBeUndefined();
  });

  test('로그인 요청도 임시 폴더에서 도구·확장·MCP 를 막고 실행한다', async () => {
    const appHome = join(await tmp(), 'gemini-cli');
    const spawn = vi.fn<SpawnLike>((): ChildLike => ({ stdin: { end: vi.fn() }, stdout: chunks(PROMPT), stderr: chunks(), kill: vi.fn(), exit: writeCreds(appHome).then(() => 0) }));
    await loginGemini({ spawn, appHome });
    const [, args, options] = spawn.mock.calls[0]!;
    expect(args).toEqual(expect.arrayContaining(['--policy', '--admin-policy', '--extensions', 'none', '--allowed-mcp-server-names', 'oc-no-servers']));
    expect(options?.cwd).toContain('oc-gemini-login-');
    expect(options?.cwd).not.toBe(appHome);
  });

  test('kill 해도 exit·파이프가 풀리지 않는 CLI 는 abort 즉시 거절하고 유예 뒤 SIGKILL 을 보낸다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const appHome = join(await tmp(), 'gemini-cli');
      const kill = vi.fn();
      const hang = (): AsyncIterable<string> => ({ [Symbol.asyncIterator]: () => ({ next: () => new Promise<never>(() => undefined) }) });
      const spawn: SpawnLike = () => ({ stdin: { end: vi.fn() }, stdout: hang(), stderr: hang(), kill, exit: new Promise<never>(() => undefined) });
      const controller = new AbortController();
      const result = loginGemini({ spawn, appHome, signal: controller.signal });
      const settled = expect(result).rejects.toMatchObject({ kind: 'aborted' });
      await vi.waitFor(() => expect(spawn).toBeDefined());
      await new Promise((resolve) => setImmediate(resolve));
      controller.abort();
      await settled;
      expect(kill).toHaveBeenCalledWith();
      expect(kill).not.toHaveBeenCalledWith('SIGKILL');
      await vi.advanceTimersByTimeAsync(2000);
      expect(kill).toHaveBeenCalledWith('SIGKILL');
    } finally {
      vi.useRealTimers();
    }
  });

  test('0 으로 끝나도 자격 파일이 없으면 실패한다', async () => {
    const appHome = join(await tmp(), 'gemini-cli');
    const spawn: SpawnLike = () => ({ stdin: { end: vi.fn() }, stdout: chunks(PROMPT), stderr: chunks(), kill: vi.fn(), exit: Promise.resolve(0) });
    await expect(loginGemini({ spawn, appHome })).rejects.toMatchObject({ kind: 'auth' });
  });

  test('abort 하면 CLI 를 끝내고 aborted 로 거절한다', async () => {
    const appHome = join(await tmp(), 'gemini-cli');
    const kill = vi.fn();
    let finish: (code: number | null) => void = () => undefined;
    const exit = new Promise<number | null>((resolve) => { finish = resolve; });
    kill.mockImplementation(() => finish(null));
    const spawn: SpawnLike = () => ({ stdin: { end: vi.fn() }, stdout: chunks(), stderr: chunks(), kill, exit });
    const controller = new AbortController();
    const result = loginGemini({ spawn, appHome, signal: controller.signal });
    controller.abort();
    await expect(result).rejects.toMatchObject({ kind: 'aborted' });
    expect(kill).toHaveBeenCalled();
  });

  test('시간이 지나면 CLI 를 끝내고 auth 로 거절한다', async () => {
    const appHome = join(await tmp(), 'gemini-cli');
    let finish: (code: number | null) => void = () => undefined;
    const exit = new Promise<number | null>((resolve) => { finish = resolve; });
    const spawn: SpawnLike = () => ({ stdin: { end: vi.fn() }, stdout: chunks(), stderr: chunks(), kill: () => finish(null), exit });
    await expect(loginGemini({ spawn, appHome, timeoutMs: 10 })).rejects.toMatchObject({ kind: 'auth' });
  });

  test('gemini 가 없으면(ENOENT) 설치 안내로 거절한다', async () => {
    const appHome = join(await tmp(), 'gemini-cli');
    const spawn: SpawnLike = () => { throw Object.assign(new Error('spawn gemini ENOENT'), { code: 'ENOENT' }); };
    await expect(loginGemini({ spawn, appHome })).rejects.toThrow(/Gemini CLI/);
  });
});

describe('loginGemini 중단 처리', () => {
  test('중단으로 거절한 뒤 exit 가 늦게 실패해도 unhandledRejection 이 없다', async () => {
    const appHome = join(await tmp(), 'gemini-cli');
    const seen = vi.fn();
    process.on('unhandledRejection', seen);
    try {
      let fail: (error: Error) => void = () => undefined;
      const exit = new Promise<number | null>((_resolve, reject) => { fail = reject; });
      const spawn: SpawnLike = () => ({ stdin: { end: vi.fn() }, stdout: chunks(), stderr: chunks(), kill: vi.fn(), exit });
      const controller = new AbortController();
      const result = loginGemini({ spawn, appHome, signal: controller.signal });
      const settled = expect(result).rejects.toMatchObject({ kind: 'aborted' });
      await new Promise((resolve) => setTimeout(resolve, 20));
      controller.abort();
      await settled;
      fail(new Error('late'));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(seen).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', seen);
    }
  });

  test('IMMEDIATE_STOP 으로 끊으면 유예 없이 바로 SIGKILL 이다', async () => {
    const appHome = join(await tmp(), 'gemini-cli');
    const kill = vi.fn();
    const spawn: SpawnLike = () => ({ stdin: { end: vi.fn() }, stdout: chunks(), stderr: chunks(), kill, exit: new Promise<never>(() => undefined) });
    const controller = new AbortController();
    const result = loginGemini({ spawn, appHome, signal: controller.signal });
    const settled = expect(result).rejects.toMatchObject({ kind: 'aborted' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    controller.abort(IMMEDIATE_STOP);
    await settled;
    expect(kill).toHaveBeenCalledExactlyOnceWith('SIGKILL');
  });
});

describe('geminiCliStatus', () => {
  test('앱 폴더 자격이 있으면 app, 계정은 google_accounts.json 의 active', async () => {
    const root = await tmp();
    await writeCreds(geminiAppHome(root), 'me@example.com');
    const status = await geminiCliStatus({ appHome: geminiAppHome(root), userHome: join(root, 'user') });
    expect(status).toEqual({ connected: true, account: 'me@example.com', managed: 'app' });
  });

  test('앱 폴더에 없고 기본 폴더에 있으면 external', async () => {
    const root = await tmp();
    await writeCreds(join(root, 'user'), 'user@example.com');
    const status = await geminiCliStatus({ appHome: geminiAppHome(root), userHome: join(root, 'user') });
    expect(status).toEqual({ connected: true, account: 'user@example.com', managed: 'external' });
  });

  test('둘 다 없으면 연결 안 됨이고 토큰 파일은 읽지 않는다', async () => {
    const root = await tmp();
    const readFile = vi.fn(async (_path: string) => '');
    expect(await geminiCliStatus({ appHome: geminiAppHome(root), userHome: join(root, 'user'), readFile })).toEqual({ connected: false });
    await writeCreds(geminiAppHome(root));
    const status = await geminiCliStatus({ appHome: geminiAppHome(root), userHome: join(root, 'user'), readFile });
    expect(status.connected).toBe(true);
    expect(readFile.mock.calls.every(([path]) => !String(path).endsWith('oauth_creds.json'))).toBe(true);
    expect(JSON.stringify(status)).not.toContain('SECRET');
  });
});

describe('logoutGemini', () => {
  test('앱 폴더의 로그인만 지우고 기본 폴더는 건드리지 않는다', async () => {
    const root = await tmp();
    await writeCreds(geminiAppHome(root), 'me@example.com');
    await writeCreds(join(root, 'user'), 'user@example.com');
    await logoutGemini(geminiAppHome(root));
    expect(await geminiCliStatus({ appHome: geminiAppHome(root), userHome: join(root, 'user') })).toMatchObject({ managed: 'external' });
    expect((await geminiCliStatus({ appHome: geminiAppHome(root), userHome: join(root, 'nobody') })).connected).toBe(false);
  });
});

describe('createGeminiCliConnector 앱 폴더 로그인', () => {
  const req = { model: 'gemini-2.5-flash', system: 's', messages: [{ role: 'user' as const, content: 'hi' }] };
  const run = async (appHome: string) => {
    const spawn = vi.fn<SpawnLike>(() => ({ stdin: { end: vi.fn() }, stdout: chunks('{"response":"ok"}'), stderr: chunks(), kill: vi.fn(), exit: Promise.resolve(0) }));
    for await (const event of createGeminiCliConnector(spawn, { appHome }).stream(req)) void event;
    return spawn;
  };

  test('앱 폴더 자격이 있으면 GEMINI_CLI_HOME 을 넘긴다', async () => {
    const appHome = geminiAppHome(await tmp());
    await writeCreds(appHome);
    expect((await run(appHome)).mock.calls[0]?.[2]?.env?.GEMINI_CLI_HOME).toBe(appHome);
  });

  test('없으면 GEMINI_CLI_HOME 은 넘기지 않고, 임시 폴더 신뢰 확인은 늘 건너뛴다', async () => {
    const appHome = geminiAppHome(await tmp());
    const env = (await run(appHome)).mock.calls[0]?.[2]?.env;
    expect(env?.GEMINI_CLI_HOME).toBeUndefined();
    expect(env?.GEMINI_CLI_TRUST_WORKSPACE).toBe('true');
  });

  test('Google 이 개인 로그인을 끝냈다는 CLI 출력은 API 키 연결 안내로 바꾼다', async () => {
    const appHome = geminiAppHome(await tmp());
    const ended = 'This client is no longer supported for Gemini Code Assist for individuals. Please migrate to Antigravity.';
    const spawn: SpawnLike = () => ({ stdin: { end: vi.fn() }, stdout: chunks(''), stderr: chunks(ended), kill: vi.fn(), exit: Promise.resolve(1) });
    const stream = createGeminiCliConnector(spawn, { appHome }).stream(req);
    await expect((async () => { for await (const event of stream) void event; })()).rejects.toMatchObject({ kind: 'auth', message: expect.stringMatching(/API 키|API key/) });
  });
});
