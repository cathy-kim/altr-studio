import { createServer } from 'node:net';
import { expect, test, vi } from 'vitest';
import { CHATGPT_DEVICE } from '@opencharacter/core/studio';
import { loginChatGPT } from './login-chatgpt.ts';

test('콜백 포트 충돌 시 디바이스 코드를 표시하고 승인된 토큰만 저장한다', async () => {
  const occupied = createServer();
  await new Promise<void>((resolve, reject) => {
    occupied.once('error', (e: NodeJS.ErrnoException) => e.code === 'EADDRINUSE' ? resolve() : reject(e));
    occupied.listen(1455, '127.0.0.1', resolve);
  });
  const save = vi.fn();
  const openUrl = vi.fn();
  const showDeviceCode = vi.fn();
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json({ device_auth_id: 'd', user_code: 'ABCD' }))
    .mockResolvedValueOnce(Response.json({ access_token: 'device-token' }));
  try {
    vi.stubGlobal('fetch', request);
    const options = { store: { load: async () => null, save }, openUrl, showDeviceCode };
    await loginChatGPT(options);
    expect(openUrl.mock.calls).toEqual([[CHATGPT_DEVICE.verificationUrl]]);
    expect(showDeviceCode.mock.calls).toEqual([['ABCD', CHATGPT_DEVICE.verificationUrl]]);
    expect(request.mock.calls.map(([url]) => url)).toEqual([CHATGPT_DEVICE.userCodeUrl, CHATGPT_DEVICE.tokenUrl]);
    expect(save.mock.calls).toEqual([['chatgpt', { accessToken: 'device-token' }]]);
  } finally {
    vi.unstubAllGlobals();
    if (occupied.listening) await new Promise<void>(resolve => occupied.close(() => resolve()));
  }
});
