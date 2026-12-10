import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  base64UrlEncode, chatgptAuthorizeUrl, chatgptExchangeCode, ConnectorError, createPkce,
  pollChatgptDevice, startChatgptDevice, type FetchLike, type TokenStore,
} from '@opencharacter/core/studio';

const CALLBACK_PORT = 1455;
const CALLBACK_PATH = '/auth/callback';
const DEFAULT_TIMEOUT_MS = 5 * 60_000;

/**
 * 브라우저에서 ChatGPT 계정으로 로그인하고, 이 기기의 127.0.0.1 콜백으로 코드를 받아 토큰을 저장한다.
 */
export async function loginChatGPT(options: {
  store: TokenStore;
  openUrl: (url: string) => void;
  showDeviceCode?: (userCode: string, verificationUrl: string) => void;
  timeoutMs?: number;
  /** abort 하면 콜백 서버를 닫고 거절한다. */
  signal?: AbortSignal;
}): Promise<void> {
  const { signal } = options;
  if (signal?.aborted) throw new ConnectorError('aborted', nodeMessages('signInCanceled'));
  const pkce = await createPkce((length) => new Uint8Array(randomBytes(length)));
  const state = base64UrlEncode(new Uint8Array(randomBytes(16)));

  const code = await new Promise<string | null>((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', `http://localhost:${CALLBACK_PORT}`);
      if (url.pathname !== CALLBACK_PATH) {
        res.writeHead(404).end();
        return;
      }
      const received = url.searchParams.get('code');
      const ok = url.searchParams.get('state') === state && received !== null;
      res.writeHead(ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(ok ? nodeMessages('pConnectedToOpencharacterYouCanCloseThisWindow') : nodeMessages('pCouldNotVerifySignInTryAgainP'));
      clearTimeout(timer);
      server.close();
      if (ok && received !== null) resolve(received);
      else reject(new ConnectorError('auth', nodeMessages('couldNotVerifyTheSignInResponse')));
    });
    const onAbort = (): void => {
      clearTimeout(timer);
      server.close();
      reject(new ConnectorError('aborted', nodeMessages('signInCanceled')));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    server.once('close', () => signal?.removeEventListener('abort', onAbort));
    const timer = setTimeout(() => {
      server.close();
      reject(new ConnectorError('auth', nodeMessages('loginTimedOut')));
    }, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    server.once('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (error.code === 'EADDRINUSE' && options.showDeviceCode) { resolve(null); return; }
      reject(new ConnectorError('unknown', nodeMessages('couldNotOpenPortCloseAnyCodexSignIn', { CALLBACK_PORT })));
    });
    server.listen(CALLBACK_PORT, '127.0.0.1', () => {
      options.openUrl(chatgptAuthorizeUrl({ challenge: pkce.challenge, state }));
    });
    if (signal?.aborted) onAbort();
  });

  if (signal?.aborted) throw new ConnectorError('aborted', nodeMessages('signInCanceled'));
  const request: FetchLike = (url, init) => fetch(url, { ...init, signal });
  let token;
  if (code === null) {
    const start = await startChatgptDevice(request, Date.now);
    if (signal?.aborted) throw new ConnectorError('aborted', nodeMessages('signInCanceled'));
    options.openUrl(start.verificationUri);
    options.showDeviceCode?.(start.userCode, start.verificationUri);
    token = await pollChatgptDevice(request, start, { now: Date.now, sleep: ms => sleep(ms, undefined, { signal }) });
  } else {
    token = await chatgptExchangeCode(request, { code, verifier: pkce.verifier }, Date.now);
  }
  if (signal?.aborted) throw new ConnectorError('aborted', nodeMessages('signInCanceled'));
  await options.store.save('chatgpt', token);
}
