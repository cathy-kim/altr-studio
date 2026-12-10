import { describe, expect, test, vi } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ChildLike, SpawnLike } from './claude-code.ts';
import { claudeStatus } from './connections/claude-status.ts';
import { tokenDetails } from './connections/token-details.ts';
import { loginClaude } from './login-claude.ts';
import { IMMEDIATE_STOP } from './login-gemini.ts';

async function* lines(...chunks: string[]) { for (const c of chunks) yield c; }

function child(stdout: string[], code: number | null, killed?: () => void): ChildLike {
  return { stdin: { end: () => undefined }, stdout: lines(...stdout), stderr: lines(), exit: Promise.resolve(code), kill: () => killed?.() };
}

describe('loginClaude', () => {
  test('OSC8 로 감싼 로그인 주소를 뽑아 열고, 앱 계정 폴더로 claude auth login 을 띄운다', async () => {
    const dir = join(await mkdtemp(join(tmpdir(), 'oc-claude-')), 'claude-code');
    const url = 'https://claude.ai/oauth/authorize?code=true&client_id=abc&state=xyz';
    const spawn = vi.fn<SpawnLike>(() => child(['Opening browser to sign in…\n', "If the browser didn't open, visit:\n\x1b]8;;" + url + '\x07' + url + '\x1b]8;;\x07\n'], 0));
    const openUrl = vi.fn();
    await loginClaude({ spawn, configDir: dir, openUrl });
    expect(openUrl).toHaveBeenCalledExactlyOnceWith(url);
    expect(spawn.mock.calls[0]?.[1]).toEqual(['auth', 'login', '--claudeai']);
    expect(spawn.mock.calls[0]?.[2]?.env?.CLAUDE_CONFIG_DIR).toBe(dir);
  });

  test('CLI 가 0 이 아닌 코드로 끝나면 auth 오류로 거절한다', async () => {
    const dir = join(await mkdtemp(join(tmpdir(), 'oc-claude-')), 'claude-code');
    await expect(loginClaude({ spawn: () => child([], 1), configDir: dir, openUrl: () => undefined })).rejects.toMatchObject({ kind: 'auth' });
  });
});

describe('loginClaude 중단 처리', () => {
  const hang = (): AsyncIterable<string> => ({ [Symbol.asyncIterator]: () => ({ next: () => new Promise<never>(() => undefined) }) });
  const stuck = (kill: ChildLike['kill'], exit: Promise<number | null> = new Promise<never>(() => undefined)): SpawnLike =>
    () => ({ stdin: { end: () => undefined }, stdout: hang(), stderr: hang(), kill, exit });
  const tmp = async () => join(await mkdtemp(join(tmpdir(), 'oc-claude-')), 'claude-code');

  test('kill 해도 풀리지 않는 CLI 는 abort 즉시 거절하고 2초 뒤 SIGKILL 을 보낸다', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const kill = vi.fn();
      const controller = new AbortController();
      const result = loginClaude({ spawn: stuck(kill), configDir: await tmp(), openUrl: () => undefined, signal: controller.signal });
      const settled = expect(result).rejects.toMatchObject({ kind: 'aborted' });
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

  test('IMMEDIATE_STOP 으로 끊으면 유예 없이 SIGKILL 이 한 번만 간다', async () => {
    const kill = vi.fn();
    const controller = new AbortController();
    const result = loginClaude({ spawn: stuck(kill), configDir: await tmp(), openUrl: () => undefined, signal: controller.signal });
    const settled = expect(result).rejects.toMatchObject({ kind: 'aborted' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    controller.abort(IMMEDIATE_STOP);
    await settled;
    expect(kill).toHaveBeenCalledExactlyOnceWith('SIGKILL');
  });

  test('중단으로 거절한 뒤 exit 가 늦게 실패해도 unhandledRejection 이 없다', async () => {
    const seen = vi.fn();
    process.on('unhandledRejection', seen);
    try {
      let fail: (error: Error) => void = () => undefined;
      const exit = new Promise<number | null>((_resolve, reject) => { fail = reject; });
      const controller = new AbortController();
      const result = loginClaude({ spawn: stuck(vi.fn(), exit), configDir: await tmp(), openUrl: () => undefined, signal: controller.signal });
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
});

describe('claudeStatus JSON', () => {
  test('claude auth status --json 의 이메일·요금제·만료를 싣는다', async () => {
    const json = JSON.stringify({ loggedIn: true, email: 'me@example.com', subscriptionType: 'max', planTier: 'max_20x', loginExpiresAt: '2027-01-04T16:22:12.088Z', orgId: 'secret-org' });
    const status = await claudeStatus({ spawn: () => child([json], 0), onPath: async () => true, managed: 'external' });
    expect(status).toMatchObject({ connected: true, account: 'me@example.com', plan: 'Max 20x', expiresAt: Date.parse('2027-01-04T16:22:12.088Z'), managed: 'external' });
    expect(JSON.stringify(status)).not.toContain('secret-org');
  });

  test('loggedIn false 면 연결 안 됨이다', async () => {
    const status = await claudeStatus({ spawn: () => child([JSON.stringify({ loggedIn: false })], 1), onPath: async () => true });
    expect(status.connected).toBe(false);
  });
});

describe('tokenDetails', () => {
  test('직접 API 키는 끝 4자리만 보인다', () => {
    expect(tokenDetails('openai-compatible', { accessToken: 'AIzaSyVerySecretKey1234' })).toEqual({ tokenHint: '••••1234' });
    expect(tokenDetails('openai-compatible', { accessToken: 'short' })).toEqual({ tokenHint: '••••' });
  });
  test('구독 토큰은 refresh token 이 있으면 자동 갱신이다', () => {
    expect(tokenDetails('grok', { accessToken: 'a', refreshToken: 'r', expiresAt: 5 })).toEqual({ autoRefresh: true, expiresAt: 5 });
  });
});
