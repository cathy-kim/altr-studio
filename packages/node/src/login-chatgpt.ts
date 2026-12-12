import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { randomBytes, randomUUID } from 'node:crypto';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  base64UrlEncode, chatgptAgentAuthorizeUrl, chatgptAgentExchangeCode, ConnectorError, createPkce, isChatgptAgentHostUuid,
  parseChatgptAgentCallback, pollChatgptDevice, startChatgptDevice, type FetchLike, type TokenStore,
} from '@opencharacter/core/studio';
import { defaultHome } from './token-store.ts';

const CALLBACK_PORT = 1455;
const CALLBACK_PATH = '/auth/callback';
const DEFAULT_TIMEOUT_MS = 5 * 60_000;
const HOST_ID_FILE = 'chatgpt-agent-host-id';

/** 이 설치를 가리키는 에이전트 호스트 UUID. 처음 한 번 만들어 OC 홈에 0600 으로 두고 다시 쓴다. */
export async function chatgptAgentHostUuid(home: string): Promise<string> {
  const path = join(home, HOST_ID_FILE);
  let corrupt = false;
  try {
    const saved = (await readFile(path, 'utf8')).trim();
    if (isChatgptAgentHostUuid(saved)) return saved;
    corrupt = true;
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
  }
  const created = randomUUID();
  await mkdir(home, { recursive: true, mode: 0o700 });
  try {
    // 동시에 두 로그인이 만들면 먼저 쓴 쪽 값을 쓴다. 내용이 깨진 파일은 덮어쓴다.
    await writeFile(path, `${created}\n`, { mode: 0o600, flag: corrupt ? 'w' : 'wx' });
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
    const winner = (await readFile(path, 'utf8')).trim();
    if (isChatgptAgentHostUuid(winner)) return winner;
    throw error;
  }
  await chmod(path, 0o600);
  return created;
}

/**
 * 브라우저에서 ChatGPT 계정으로 로그인(Sign in with ChatGPT for agents)하고, 이 기기의 127.0.0.1 콜백으로
 * 코드와 발급된 client id 를 받아 토큰을 저장한다. 포트가 막혀 있고 showDeviceCode 가 있으면 예전 디바이스 로그인으로 대체한다.
 */
export async function loginChatGPT(options: {
  store: TokenStore;
  openUrl: (url: string) => void;
  showDeviceCode?: (userCode: string, verificationUrl: string) => void;
  /** 에이전트 호스트 id 파일을 두는 OC 홈. 없으면 기본 홈. */
  home?: string;
  /** 콜백 서버 포트. OpenAI 에 등록된 redirect 가 1455 라 실제 흐름은 기본값을 쓴다(시험용). */
  callbackPort?: number;
  timeoutMs?: number;
  /** abort 하면 콜백 서버를 닫고 거절한다. */
  signal?: AbortSignal;
}): Promise<void> {
  const { signal } = options;
  if (signal?.aborted) throw new ConnectorError('aborted', nodeMessages('signInCanceled'));
  const hostUuid = await chatgptAgentHostUuid(options.home ?? defaultHome());
  const pkce = await createPkce((length) => new Uint8Array(randomBytes(length)));
  const state = base64UrlEncode(new Uint8Array(randomBytes(16)));
  const nonce = base64UrlEncode(new Uint8Array(randomBytes(16)));

  const port = options.callbackPort ?? CALLBACK_PORT;
  const grant = await new Promise<{ code: string; clientId: string } | null>((resolve, reject) => {
    // 어느 경로로 끝나든 듣기를 멈추고 남은 연결(브라우저가 미리 열어 둔 빈 연결 포함)을 끊는다.
    // 남겨 두면 다음 로그인의 콜백이 이 서버로 와 state 불일치로 끊긴다.
    const close = (): void => {
      clearTimeout(timer);
      server.close();
      server.closeAllConnections();
    };
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
      if (url.pathname !== CALLBACK_PATH) {
        res.writeHead(404).end();
        return;
      }
      const headers = { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' };
      // 사용자가 거절하는 등 인증 서버가 error 로 돌려보내면 바로 끝낸다.
      if (url.searchParams.get('error') !== null) {
        res.writeHead(400, headers).end(nodeMessages('pCouldNotVerifySignInTryAgainP'), close);
        reject(new ConnectorError('auth', nodeMessages('couldNotVerifyTheSignInResponse')));
        return;
      }
      let received: { code: string; clientId: string } | undefined;
      try { received = parseChatgptAgentCallback(url, state); } catch { received = undefined; }
      // state 가 다르거나 값이 빠진 요청(다른 로그인의 늦은 콜백 등)은 400 만 주고 계속 기다린다.
      if (!received) {
        res.writeHead(400, headers).end(nodeMessages('pCouldNotVerifySignInTryAgainP'));
        return;
      }
      const grant = received;
      res.writeHead(200, headers).end(nodeMessages('pConnectedToOpencharacterYouCanCloseThisWindow'), close);
      resolve(grant);
    });
    const onAbort = (): void => {
      close();
      reject(new ConnectorError('aborted', nodeMessages('signInCanceled')));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    server.once('close', () => signal?.removeEventListener('abort', onAbort));
    const timer = setTimeout(() => {
      close();
      reject(new ConnectorError('auth', nodeMessages('loginTimedOut')));
    }, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    server.once('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (error.code === 'EADDRINUSE' && options.showDeviceCode) { resolve(null); return; }
      reject(new ConnectorError('unknown', nodeMessages('couldNotOpenPortCloseAnyCodexSignIn', { CALLBACK_PORT: port })));
    });
    server.listen(port, '127.0.0.1', () => {
      options.openUrl(chatgptAgentAuthorizeUrl({ hostUuid, challenge: pkce.challenge, state, nonce }));
    });
    if (signal?.aborted) onAbort();
  });

  if (signal?.aborted) throw new ConnectorError('aborted', nodeMessages('signInCanceled'));
  const request: FetchLike = (url, init) => fetch(url, { ...init, signal });
  let token;
  if (grant === null) {
    const start = await startChatgptDevice(request, Date.now);
    if (signal?.aborted) throw new ConnectorError('aborted', nodeMessages('signInCanceled'));
    options.openUrl(start.verificationUri);
    options.showDeviceCode?.(start.userCode, start.verificationUri);
    token = await pollChatgptDevice(request, start, { now: Date.now, sleep: ms => sleep(ms, undefined, { signal }) });
  } else {
    token = await chatgptAgentExchangeCode(request, { code: grant.code, verifier: pkce.verifier, clientId: grant.clientId }, Date.now);
  }
  if (signal?.aborted) throw new ConnectorError('aborted', nodeMessages('signInCanceled'));
  await options.store.save('chatgpt', token);
}
