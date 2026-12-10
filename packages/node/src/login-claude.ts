import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { ConnectorError } from '@opencharacter/core/studio';
import type { ChildLike, SpawnLike } from './claude-code.ts';
import { readCliOutput } from './connections/claude-status.ts';
import { IMMEDIATE_STOP } from './login-gemini.ts';
import { cliEnv } from './win-exec.ts';

const DEFAULT_TIMEOUT_MS = 10 * 60_000;
/** 출력에서 찾는 로그인 주소. OSC8 링크(ESC ] 8 ;; 주소 BEL)의 이스케이프·종결 문자 앞에서 끊는다. */
const LOGIN_URL = /https:\/\/(?:[\w-]+\.)*(?:claude\.ai|claude\.com|anthropic\.com)\/[^\s\x07\x1b"'<>]*oauth\/authorize[^\s\x07\x1b"'<>]*/;
/** 주소를 찾으려고 모아 두는 출력 길이 한도. */
const OUTPUT_LIMIT = 64 * 1024;
/** 중단 요청 뒤 CLI 가 끝나길 기다리는 시간. 넘으면 SIGKILL 로 올린다. */
const KILL_GRACE_MS = 2000;

/** 앱이 만드는 Claude Code 계정 폴더. 사용자의 기본 Claude Code 로그인(~/.claude)과 섞이지 않는다. */
export function claudeAppConfigDir(home: string): string {
  return join(home, 'claude-code');
}

/**
 * `claude auth login --claudeai` 를 configDir 계정 폴더로 띄운다. 출력에 찍힌 로그인 주소를 openUrl 로 넘기고,
 * 사용자가 브라우저에서 승인해 CLI 가 0 으로 끝나면 성공이다. abort 나 10분 초과면 CLI 를 끝내고 거절한다.
 */
export async function loginClaude(options: {
  spawn: SpawnLike;
  configDir: string;
  openUrl: (url: string) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<void> {
  const { signal } = options;
  const canceled = (): ConnectorError => new ConnectorError('aborted', nodeMessages('signInCanceled'));
  if (signal?.aborted) throw canceled();
  await mkdir(options.configDir, { recursive: true });
  const env = { ...cliEnv(), CLAUDE_CONFIG_DIR: options.configDir };
  let running: ChildLike;
  try {
    running = options.spawn('claude', ['auth', 'login', '--claudeai'], { env });
  } catch (error) {
    throw notStarted(error);
  }
  let stopped: ConnectorError | undefined;
  let onStopped: () => void = () => undefined;
  const stoppedSignal = new Promise<void>((resolve) => { onStopped = resolve; });
  let killTimer: ReturnType<typeof setTimeout> | undefined;
  const stop = (reason: ConnectorError, immediate = false): void => {
    if (stopped) return;
    stopped = reason;
    if (immediate) running.kill('SIGKILL');
    else {
      running.kill();
      killTimer = setTimeout(() => running.kill('SIGKILL'), KILL_GRACE_MS);
    }
    onStopped();
  };
  const onAbort = (): void => stop(canceled(), signal?.reason === IMMEDIATE_STOP);
  signal?.addEventListener('abort', onAbort, { once: true });
  if (signal?.aborted) onAbort();
  const timer = setTimeout(() => stop(new ConnectorError('auth', nodeMessages('loginTimedOut'))), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  let output = '';
  let opened = false;
  const watch = async (stream: AsyncIterable<string | Uint8Array>): Promise<void> => {
    const decoder = new TextDecoder();
    for await (const chunk of stream) {
      if (opened || output.length >= OUTPUT_LIMIT) continue;
      output = (output + (typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true }))).slice(0, OUTPUT_LIMIT);
      const url = LOGIN_URL.exec(output)?.[0];
      // 주소가 줄 끝에서 잘려 왔을 수 있어, 뒤에 공백·종결 문자가 온 뒤에야 연다.
      if (url !== undefined && output.length > output.indexOf(url) + url.length) {
        opened = true;
        options.openUrl(url);
      }
    }
  };
  try {
    // 중단되면 CLI 나 그 자식이 파이프를 쥐고 있어도 기다리지 않고 바로 거절한다.
    const finished = Promise.all([running.exit, watch(running.stdout), watch(running.stderr)]);
    // 중단으로 먼저 거절한 뒤 늦게 실패하는 쪽이 unhandledRejection 이 되지 않게 한다.
    finished.catch(() => undefined);
    const [code] = await Promise.race([finished, stoppedSignal.then(() => [] as never[])]);
    if (stopped) throw stopped;
    if (code !== 0) throw new ConnectorError('auth', nodeMessages('claudeSignInFailed'));
  } catch (error) {
    if (stopped) throw stopped;
    if (error instanceof ConnectorError) throw error;
    throw notStarted(error);
  } finally {
    clearTimeout(timer);
    // 정상 종료면 SIGKILL 예약을 거둔다. 중단된 경우는 유예가 지나면 그대로 올라간다.
    if (!stopped) clearTimeout(killTimer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/** CLI 를 띄우지 못한 경우. 설치 안 됨(ENOENT)과 그 밖의 실패를 나눠 안내한다. */
function notStarted(error: unknown): ConnectorError {
  const missing = typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
  return new ConnectorError('auth', nodeMessages(missing ? 'installClaudeCodeAndSignInThenTryAgain' : 'claudeSignInFailed'));
}

/**
 * 앱 계정 폴더의 Claude Code 로그인을 끊는다. 성공하면 true. 실패해도 호출한 쪽은 설정에서 폴더를 빼지만,
 * 토큰이 남았을 수 있으므로 경고를 남긴다(macOS 키체인 항목은 폴더별 접미어로 나뉘어 기본 로그인과 섞이지 않는다).
 */
export async function logoutClaude(options: { spawn: SpawnLike; configDir: string }): Promise<boolean> {
  try {
    const child = options.spawn('claude', ['auth', 'logout'], { env: { ...cliEnv(), CLAUDE_CONFIG_DIR: options.configDir } });
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      child.kill();
      killTimer = setTimeout(() => child.kill('SIGKILL'), KILL_GRACE_MS);
    }, 15_000);
    try {
      child.stdin.end('');
      const [code] = await Promise.all([child.exit, readCliOutput(child.stdout, 0), readCliOutput(child.stderr, 0)]);
      if (code === 0) return true;
    } finally {
      clearTimeout(timer);
      clearTimeout(killTimer);
    }
  } catch {
    // CLI 가 없거나 실행되지 않았다. 아래에서 경고만 남긴다.
  }
  console.warn('[claude] app-folder logout did not finish; its sign-in may remain in', options.configDir);
  return false;
}
