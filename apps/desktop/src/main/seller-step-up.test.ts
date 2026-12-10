import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PluginStore } from '@opencharacter/node/studio';
import { afterEach, expect, test, vi } from 'vitest';
import { desktopMarket } from './plugin-market.ts';

// 판매·정산 인증: 앱이 서버 경로로 요청을 옮기고 오류를 화면이 쓸 수 있게 바꾸는지 본다. 번호는 가상 번호다.
const homes: string[] = [];
afterEach(async () => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); await Promise.all(homes.splice(0).map(h => rm(h, { recursive: true, force: true }))); });

async function market() {
  const home = await mkdtemp(join(tmpdir(), 'oc-step-up-'));
  homes.push(home);
  return desktopMarket(new PluginStore(home), async () => null,
    { OC_SERVER_URL: 'http://127.0.0.1:8765', OC_SERVER_BEARER: 'fixture', OC_SERVER_ACCOUNT_ID: 'dev' },
    false, undefined, undefined, false, false, undefined, undefined, async () => false).catalog;
}

test('인증 단계는 /v1/account 아래 경로로 보내고, 실패하면 서버 문구를 그대로 보여 준다', async () => {
  const calls: { url: string; body: unknown }[] = [];
  const replies = [Response.json({ sent: true, phone: '+82••••••0001' }),
    Response.json({ error: { code: 'invalid_code', message: '코드가 올바르지 않습니다.' } }, { status: 401 })];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return replies.shift()!;
  });
  const catalog = await market();
  await catalog.author.stepUp!({ action: 'phone-start', phone: '010-0000-0001' });
  await expect(catalog.author.stepUp!({ action: 'email-check', code: '000000', purpose: 'sell_start' })).rejects.toThrow('코드가 올바르지 않습니다.');
  expect(calls).toEqual([
    { url: 'http://127.0.0.1:8765/v1/account/phone/start', body: { phone: '010-0000-0001' } },
    { url: 'http://127.0.0.1:8765/v1/account/step-up/email/check', body: { code: '000000', purpose: 'sell_start' } },
  ]);
  await expect(catalog.author.stepUp!({ action: 'login' } as never)).rejects.toThrow();
});

test('첫 유료 게시의 403 step_up_required 는 코드 그대로 넘겨 화면이 인증 단계를 열게 한다', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    Response.json({ error: { code: 'step_up_required', message: '인증이 필요합니다.' } }, { status: 403 }));
  const catalog = await market();
  const manifest = { id: 'story', manifestVersion: 1, version: '1.0.0', name: 'Story', command: '/story',
    author: { id: 'dev', name: 'Writer' }, license: 'personal', contains: { skills: [], mcp: [] },
    chat: true, runs_on: ['desktop'], tools: [], files: {}, originConfirmed: true,
    permissions: { fs: { read: [], write: [] }, net: [], accounts: [], cost: 'subscription', adult: false }, price: { mode: 'once', krw: 100 } };
  await expect(catalog.author.register({ manifest, originConfirmed: true, licenseConfirmed: true } as never)).rejects.toThrow(/^step_up_required$/);
});

test('운영 마켓에서 틀린 코드(400 invalid_code)는 토큰 갱신·재전송·로그아웃 없이 서버 문구로 끝난다', async () => {
  vi.stubEnv('OC_MARKET_ORIGIN', 'https://market.example.invalid');
  vi.resetModules();
  const { desktopMarket: hostedMarket } = await import('./plugin-market.ts');
  const paths: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: URL | string) => {
    paths.push(new URL(String(url)).pathname);
    return Response.json({ error: { code: 'invalid_code', message: '코드가 올바르지 않습니다.' } }, { status: 400 });
  }));
  const remove = vi.fn(async () => undefined);
  const signedOut = vi.fn();
  const tokens = { read: async () => ({ accessToken: 'a', refreshToken: 'r', accountId: 'acct', email: 'seller@example.invalid' }),
    write: async () => undefined, delete: remove };
  const home = await mkdtemp(join(tmpdir(), 'oc-step-up-hosted-'));
  homes.push(home);
  const { catalog } = hostedMarket(new PluginStore(home), async () => null, {}, false, undefined, undefined, false, true, tokens as never, signedOut);
  await expect(catalog.author.stepUp!({ action: 'email-check', code: '000000', purpose: 'sell_start' })).rejects.toThrow('코드가 올바르지 않습니다.');
  expect(paths).toEqual(['/v1/account/step-up/email/check']);
  expect(remove).not.toHaveBeenCalled();
  expect(signedOut).not.toHaveBeenCalled();
});
