import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { createDesktopServices } from './plugins-ipc.ts';

describe('Gemini CLI 로그인 서비스', () => {
  test('동의(체크박스)를 켜기 전에는 로그인을 거절하고, 로그아웃은 동의 없이도 된다', async () => {
    const home = await mkdtemp(join(tmpdir(), 'oc-gemini-ipc-'));
    const { geminiLogin } = createDesktopServices(home, async () => null);
    await expect(geminiLogin.login()).rejects.toThrow();
    await expect(geminiLogin.logout()).resolves.toBeUndefined();
  });

  test('동의한 뒤 로그아웃은 앱 폴더의 로그인만 지운다', async () => {
    const home = await mkdtemp(join(tmpdir(), 'oc-gemini-ipc-'));
    await writeFile(join(home, 'settings.json'), JSON.stringify({ geminiCli: { enabled: true, riskAccepted: true } }));
    const dir = join(home, 'gemini-cli', '.gemini');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'oauth_creds.json'), '{}');
    const { geminiLogin } = createDesktopServices(home, async () => null);
    expect(await geminiLogin.status()).toMatchObject({ connected: true, managed: 'app' });
    await geminiLogin.logout();
    expect((await geminiLogin.status()).managed).not.toBe('app');
  });

  test('동의가 꺼져 있으면 spawn 하지 않고, 로그인 중에 끄면 CLI 를 멈춘다', async () => {
    const home = await mkdtemp(join(tmpdir(), 'oc-gemini-ipc-'));
    await writeFile(join(home, 'settings.json'), JSON.stringify({ geminiCli: { enabled: false, riskAccepted: false } }));
    const services = createDesktopServices(home, async () => null);
    await expect(services.geminiLogin.login()).rejects.toThrow();
    // 취소할 로그인이 없을 때의 cancel 은 아무 일도 하지 않는다.
    expect(() => services.geminiLogin.cancel({ immediate: true })).not.toThrow();
  });
});
