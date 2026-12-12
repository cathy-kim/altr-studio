import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { access, mkdir, mkdtemp, readFile as fsReadFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConnectorError } from '@opencharacter/core/studio';
import type { ChildLike, SpawnLike } from './claude-code.ts';
import { cliEnv } from './win-exec.ts';

const DEFAULT_TIMEOUT_MS = 10 * 60_000;
/** 브라우저를 열기 전에 CLI 가 묻는 확인 문구. 이 문구를 본 뒤에 y 를 보낸다. */
const OPEN_PROMPT = /Do you want to continue\?\s*\[Y\/n\]/i;
const OUTPUT_LIMIT = 64 * 1024;
/** 중단 요청 뒤 CLI 가 끝나길 기다리는 시간. 넘으면 SIGKILL 로 올린다. */
const KILL_GRACE_MS = 2000;
/** signal.abort(IMMEDIATE_STOP) 로 끊으면 유예 없이 바로 SIGKILL 한다(앱 종료 경로). */
export const IMMEDIATE_STOP = 'immediate';
const LOGIN_SENTENCE = 'Reply with the single word ok.';
/**
 * Google 이 개인 계정(oauth-personal)의 Gemini CLI 사용을 끝냈을 때 CLI 가 내는 문구(2026-12-11 실측, CLI 0.71.1):
 * "This client is no longer supported for Gemini Code Assist for individuals ... migrate to Antigravity".
 */
export const GEMINI_CLI_DISCONTINUED = /no longer supported for Gemini Code Assist|migrate to Antigravity/i;
/** 임시 폴더에서 띄우므로 폴더 신뢰 확인을 건너뛰게 한다. 없으면 CLI 0.71 은 "not running in a trusted directory" 로 멈춘다. */
export const GEMINI_CLI_TRUST_ENV = { GEMINI_CLI_TRUST_WORKSPACE: 'true' } as const;

/** 앱이 만드는 Gemini CLI 홈. 사용자의 기본 로그인(~/.gemini)과 섞이지 않는다. CLI 는 GEMINI_CLI_HOME 아래 .gemini 를 쓴다. */
export function geminiAppHome(home: string): string {
  return join(home, 'gemini-cli');
}

const credsPath = (cliHome: string): string => join(cliHome, '.gemini', 'oauth_creds.json');
const accountsPath = (cliHome: string): string => join(cliHome, '.gemini', 'google_accounts.json');

async function exists(path: string): Promise<boolean> {
  try { await access(path); return true; } catch { return false; }
}

/** 앱 폴더에 Gemini CLI 의 Google 로그인(oauth_creds.json)이 있는지. 내용은 읽지 않는다. */
export function hasGeminiAppLogin(appHome: string): Promise<boolean> {
  return exists(credsPath(appHome));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** CLI 에 Google 로그인을 쓰라고 앱 폴더의 사용자 설정에 적는다. 다른 설정은 그대로 둔다. */
async function selectOauth(appHome: string): Promise<void> {
  const path = join(appHome, '.gemini', 'settings.json');
  let current: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(await fsReadFile(path, 'utf8'));
    if (isRecord(parsed)) current = parsed;
  } catch {
    // 없거나 깨졌으면 새로 쓴다.
  }
  const security = isRecord(current.security) ? current.security : {};
  const auth = isRecord(security.auth) ? security.auth : {};
  await mkdir(join(appHome, '.gemini'), { recursive: true });
  await writeFile(path, JSON.stringify({ ...current, security: { ...security, auth: { ...auth, selectedType: 'oauth-personal' } } }), { mode: 0o600 });
}

/**
 * Gemini CLI 에는 로그인 전용 명령이 없다. 앱 폴더에 Google 로그인을 고른 설정을 쓰고 짧은 비대화형 요청을 띄우면
 * CLI 가 "브라우저를 열까요? [Y/n]" 를 묻는다. 그때 y 를 보내면 CLI 가 스스로 브라우저를 열고 로그인이 끝나길 기다린다.
 * 로그인 주소는 출력되지 않으므로 앱이 열 주소는 없다. abort 나 10분 초과면 CLI 를 끝내고 거절한다.
 */
export async function loginGemini(options: {
  spawn: SpawnLike;
  appHome: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<void> {
  const { signal } = options;
  const canceled = (): ConnectorError => new ConnectorError('aborted', nodeMessages('signInCanceled'));
  if (signal?.aborted) throw canceled();
  await selectOauth(options.appHome);
  const env = { ...cliEnv(), ...GEMINI_CLI_TRUST_ENV, GEMINI_CLI_HOME: options.appHome };
  // 로그인용 짧은 요청도 도구·확장·MCP 를 못 쓰게 가둔 임시 폴더에서 돌린다(커넥터와 같은 정책).
  const cwd = await mkdtemp(join(tmpdir(), 'oc-gemini-login-'));
  try {
    await mkdir(join(cwd, '.gemini'));
    await writeFile(join(cwd, '.gemini/settings.json'), JSON.stringify({ tools: { core: [] }, hooksConfig: { enabled: false } }));
    const policy = join(cwd, 'text-only.toml');
    await writeFile(policy, '[[rule]]\ntoolName = "*"\ndecision = "deny"\npriority = 999\n');
    await runLogin(options, env, cwd, policy, canceled);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

async function runLogin(
  options: { spawn: SpawnLike; appHome: string; signal?: AbortSignal; timeoutMs?: number },
  env: NodeJS.ProcessEnv, cwd: string, policy: string, canceled: () => ConnectorError,
): Promise<void> {
  const { signal } = options;
  let running: ChildLike;
  try {
    running = options.spawn('gemini', [
      '-p', LOGIN_SENTENCE, '-o', 'json', '--policy', policy, '--admin-policy', policy,
      '--allowed-mcp-server-names', 'oc-no-servers', '--extensions', 'none',
    ], { cwd, env });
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
  let answered = false;
  const watch = async (stream: AsyncIterable<string | Uint8Array>): Promise<void> => {
    const decoder = new TextDecoder();
    for await (const chunk of stream) {
      if (output.length >= OUTPUT_LIMIT) continue;
      // 답한 뒤에도 모은다: 로그인 뒤 요청이 서비스 종료로 거절됐는지 봐야 한다.
      output = (output + (typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true }))).slice(0, OUTPUT_LIMIT);
      if (!answered && OPEN_PROMPT.test(output)) {
        answered = true;
        running.stdin.end('y\n');
      }
    }
  };
  try {
    // 중단되면 CLI 나 그 자식이 파이프를 쥐고 있어도 기다리지 않고 바로 거절한다.
    const finished = Promise.all([running.exit, watch(running.stdout), watch(running.stderr)]);
    // 중단으로 먼저 거절한 뒤 늦게 실패하는 쪽이 unhandledRejection 이 되지 않게 한다.
    finished.catch(() => undefined);
    await Promise.race([finished, stoppedSignal]);
    if (stopped) throw stopped;
    // Google 이 이 계정 종류를 끊었으면 자격이 생겨도 쓸 수 없다. 남은 앱 자격은 지우고 API 키 연결을 안내한다.
    if (GEMINI_CLI_DISCONTINUED.test(output)) {
      await logoutGemini(options.appHome);
      throw new ConnectorError('auth', nodeMessages('geminiCliPersonalSignInEnded'));
    }
    // 자격 파일이 생겼으면 성공이다. 뒤따르는 짧은 요청이 실패해 종료 코드가 0 이 아니어도 로그인은 된 것이다.
    if (!await hasGeminiAppLogin(options.appHome)) throw new ConnectorError('auth', nodeMessages('geminiSignInFailed'));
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
  return new ConnectorError('auth', nodeMessages(missing ? 'installGeminiCliAndSignInThenTryAgain' : 'geminiSignInFailed'));
}

export interface GeminiCliStatus {
  connected: boolean;
  /** 로그인한 Google 계정 이메일. */
  account?: string;
  /** app: 앱 전용 폴더 로그인, external: 사용자의 기본 ~/.gemini 로그인. */
  managed?: 'app' | 'external';
}

/**
 * 파일만 보고 판정한다. 앱 폴더 자격이 있으면 app, 없고 기본 폴더에 있으면 external, 둘 다 없으면 연결 안 됨.
 * 토큰 파일은 존재만 확인하고 열지 않는다. 계정 이메일은 google_accounts.json 의 active 만 읽는다.
 */
export async function geminiCliStatus(options: {
  appHome: string;
  userHome: string;
  readFile?: (path: string) => Promise<string>;
  exists?: (path: string) => Promise<boolean>;
}): Promise<GeminiCliStatus> {
  const has = options.exists ?? exists;
  const read = options.readFile ?? ((path: string) => fsReadFile(path, 'utf8'));
  const managed = await has(credsPath(options.appHome)) ? 'app' : await has(credsPath(options.userHome)) ? 'external' : undefined;
  if (managed === undefined) return { connected: false };
  let account: string | undefined;
  try {
    const parsed: unknown = JSON.parse(await read(accountsPath(managed === 'app' ? options.appHome : options.userHome)));
    if (isRecord(parsed) && typeof parsed.active === 'string' && parsed.active !== '') account = parsed.active;
  } catch {
    // 계정 파일이 없어도 로그인은 되어 있다.
  }
  return { connected: true, ...(account !== undefined && { account }), managed };
}

/** 앱 폴더의 Google 로그인만 지운다. 사용자의 기본 ~/.gemini 는 건드리지 않는다. */
export async function logoutGemini(appHome: string): Promise<void> {
  await rm(credsPath(appHome), { force: true });
  await rm(accountsPath(appHome), { force: true });
}
