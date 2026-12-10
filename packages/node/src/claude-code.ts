import { nodeMessages } from '@opencharacter/core/locale/node-messages';
// 대화 글 머리말(상대·캐릭터·도구 결과)은 에이전트 프롬프트 문구를 쓴다. 단일 진입점의 부수효과에 기대지 않게 등록을 직접 가져온다.
import { agentPromptText } from '@opencharacter/core/locale/agent-prompt';
import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { untrusted, ConnectorError, type ChatEvent, type ChatRequest, type Connector } from '@opencharacter/core/studio';
import { cliEnv, resolveCommand } from './win-exec.ts';

export interface ChildLike {
  stdin: { end(text: string): void };
  stdout: AsyncIterable<string | Uint8Array>;
  stderr: AsyncIterable<string | Uint8Array>;
  /** 종료 코드. 신호로 끝나면 null. */
  exit: Promise<number | null>;
  kill(signal?: NodeJS.Signals): void;
}

export type SpawnLike = (bin: string, args: string[], options?: { cwd?: string; env?: NodeJS.ProcessEnv }) => ChildLike;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * `claude -p --output-format stream-json` 의 한 줄을 이벤트로 옮긴다. 관계없는 줄은 null.
 * 로그인·사용 한도 오류는 stderr 가 아니라 is_error 결과 줄로 오므로 여기서 ConnectorError 로 던진다.
 */
export function parseClaudeStreamLine(line: string, limit?: { resetAt?: number; detail?: string }): ChatEvent | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  if (parsed.type === 'stream_event' && isRecord(parsed.event)) {
    const delta = parsed.event.type === 'content_block_delta' ? parsed.event.delta : undefined;
    if (isRecord(delta) && delta.type === 'text_delta' && typeof delta.text === 'string') {
      return { type: 'text', delta: delta.text };
    }
    return null;
  }
  // 사용 한도 알림 줄은 다시 열리는 시각(초)을 실어 온다. 뒤따르는 오류 결과 줄이 그 시각을 쓴다.
  if (parsed.type === 'rate_limit_event' && isRecord(parsed.rate_limit_info)) {
    const resetsAt = parsed.rate_limit_info.resetsAt;
    if (limit && typeof resetsAt === 'number' && Number.isFinite(resetsAt)) limit.resetAt = resetsAt * 1000;
    return null;
  }
  if (parsed.type === 'result') {
    if (parsed.is_error === true) {
      const text = typeof parsed.result === 'string' ? parsed.result : '';
      if (parsed.api_error === 'no_credential' || /log ?in|logged in|unauthori|authenticat/i.test(text)) {
        throw new ConnectorError('auth', nodeMessages('signInToClaudeCodeByRunningClaudeIn'));
      }
      // 주간·세션 한도는 "You've hit your weekly limit" 로 오고 api_error 는 usage_limit_reached 다(2.1.x). 예전 문구만 보면 일반 종료 코드 오류로 가려진다.
      if (parsed.api_error === 'usage_limit_reached' || parsed.api_error_status === 429 || /usage limit|rate.?limit|hit your .{0,24}limit/i.test(text)) {
        throw new ConnectorError('rate_limit', nodeMessages('subscriptionUsageLimitReached'), 429, limit?.resetAt);
      }
      // 그 밖의 오류 문구는 뒤따르는 종료 코드 오류에 붙여 사용자에게 보인다.
      if (limit && text) limit.detail = text;
      return null;
    }
    const usage = isRecord(parsed.usage) ? parsed.usage : {};
    const { input_tokens: input, output_tokens: output } = usage;
    return {
      type: 'done',
      usage: { ...(typeof input === 'number' ? { input } : {}), ...(typeof output === 'number' ? { output } : {}) },
    };
  }
  return null;
}

/**
 * 실제로 떠 있는 자식에게만 신호를 보낸다. spawn 이 실패한 자식(없는 명령, pid 없음)에 kill 을 부르면 Node 가 pid 0 으로 보내
 * 이 프로세스가 속한 프로세스 그룹 전체(앱·시험 러너·셸)가 신호를 받는다. 이미 끝난 자식에도 보내지 않는다.
 */
export function signalChild(child: Pick<ChildProcess, 'pid' | 'exitCode' | 'signalCode' | 'kill'>, signal?: NodeJS.Signals): void {
  if (typeof child.pid !== 'number' || child.pid <= 0 || child.exitCode !== null || child.signalCode !== null) return;
  child.kill(signal);
}

export const spawnCli: SpawnLike = (bin, args, options) => {
  const { command, args: argv } = resolveCommand(bin, args, { env: options?.env ?? process.env });
  const child = nodeSpawn(command, argv, { ...options, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const exit = new Promise<number | null>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code) => resolve(code));
  });
  // 자식이 입력을 읽기 전에 끝나면 EPIPE 가 난다. 종료 코드로 처리하므로 여기서는 삼킨다.
  child.stdin.on('error', () => undefined);
  return {
    stdin: { end: (text) => child.stdin.end(text) },
    stdout: child.stdout,
    stderr: child.stderr,
    exit,
    kill: (signal) => { signalChild(child, signal); },
  };
};

/**
 * 자식 프로세스에 넘기는 환경 변수. 앱 전체 env(API 키·토큰 등)를 상속시키지 않고
 * 실행·로그인 상태 읽기에 필요한 것만 허용한다(plugins/claude-runner.ts 와 같은 목록).
 */
/** 인증·네트워크·설정 경로에 필요한 이름만 통과시킨다(이전의 전체 상속과 같은 로그인·프록시 동작을 유지). */
// macOS 의 Claude Code 는 키체인 항목을 USER 로 찾는다. USER 가 없으면 로그인돼 있어도 no_credential 로 끝난다.
const ENV_ALLOWED = /^(PATH|HOME|USER|LOGNAME|USERPROFILE|SystemRoot|TMPDIR|TEMP|TMP|SHELL|LANG|LC_.*|XDG_.*|ANTHROPIC_.*|CLAUDE_.*|(http|https|no|all)_proxy|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE|SSL_CERT_DIR)$/i;

export function claudeCodeEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && ENV_ALLOWED.test(key)) env[key] = value;
  }
  return env;
}

/**
 * 발화 본문의 둘째 줄부터 두 칸 들여 쓴다. 본문 안에 "캐릭터: …"·"[도구 결과 x] …" 같은 줄을
 * 넣어도 줄머리가 아니라서 역할 표지로 읽히지 않는다. 역할 표지는 우리가 붙인 줄머리뿐이다.
 */
function indentContinuation(text: string): string {
  return text.replace(/\r\n?/g, '\n').split('\n').map((line, i) => (i === 0 ? line : `  ${line}`)).join('\n');
}

/** Claude Code 는 대화 기록을 받는 인자가 없어, 기록을 한 개의 프롬프트로 펼쳐 stdin 으로 넘긴다. */
function transcript(req: ChatRequest): string {
  const only = req.messages.length === 1 ? req.messages[0] : undefined;
  if (req.purpose === 'compaction' && only?.role === 'user') return only.content;
  const text = agentPromptText(req.locale ?? 'ko');
  const lines = req.messages.flatMap((m) => {
    if (m.role === 'tool') {
      const name = m.name.replace(/[\]\[\r\n]/g, ' ');
      return [`[${text('toolResult')} ${name}] ${indentContinuation(untrusted('tool-result', m.content))}`];
    }
    if (m.role === 'assistant' && !m.content && m.toolCalls?.length) return [];
    return [`${text(m.role === 'user' ? 'user' : 'character')}: ${indentContinuation(m.content)}`];
  });
  return `${text('transcript')}\n\n${lines.join('\n\n')}`;
}

async function readAll(stream: AsyncIterable<string | Uint8Array>): Promise<string> {
  const decoder = new TextDecoder();
  let text = '';
  for await (const chunk of stream) text += typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
  return text;
}

/**
 * 이 기기에 설치·로그인된 Claude Code 를 실행해 Claude 구독으로 답을 받는다.
 * 토큰을 읽지 않는다. 시스템 프롬프트를 우리 것으로 바꾸고 도구·사용자 설정·MCP 를 모두 끈다.
 */
export function createClaudeCodeConnector(options: { bin?: string; spawn?: SpawnLike; platform?: NodeJS.Platform } = {}): Connector {
  const spawn = options.spawn ?? spawnCli;
  const bin = options.bin ?? 'claude';

  return {
    id: 'claude',
    async *stream(req: ChatRequest, signal?: AbortSignal): AsyncIterable<ChatEvent> {
      const aborted = (): ConnectorError => new ConnectorError('aborted', nodeMessages('cancelledRequest'));
      if (signal?.aborted) throw aborted();
      let child: ChildLike | undefined;
      const isWindows = (options.platform ?? process.platform) === 'win32';
      // 작업 폴더를 빈 임시 폴더로 격리한다. 사용자 홈·프로젝트의 파일과 설정을 읽지 못하게 한다.
      let dir: string;
      try {
        dir = await mkdtemp(join(tmpdir(), 'oc-claude-code-'));
      } catch {
        throw new ConnectorError('unknown', nodeMessages('couldNotStartClaudeCodeCheckThatItIs'));
      }
      let exited = false;
      const stop = (): void => { if (!exited) child?.kill(); };
      const onAbort = (): void => stop();
      try {
        let prompt = ['--system-prompt', req.system];
        // Windows 명령줄은 32,767자까지라 긴 시스템 프롬프트는 격리 폴더의 파일로 넘긴다.
        if (isWindows) {
          const path = join(dir, 'system.txt');
          await writeFile(path, req.system, { mode: 0o600 });
          prompt = ['--system-prompt-file', path];
        }
        if (signal?.aborted) throw aborted();
        try {
          child = spawn(bin, [
            '-p', '--model', req.model, ...prompt,
            '--tools', '', '--setting-sources', '', '--strict-mcp-config', '--disable-slash-commands',
            '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
          ], { cwd: dir, env: { ...claudeCodeEnvironment(), ...(isWindows ? cliEnv(process.env, 'win32') : {}) } });
        } catch (error) {
          const missing = typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
          throw new ConnectorError('unknown', nodeMessages(missing
            ? 'installClaudeCodeAndSignInThenTryAgain' : 'couldNotStartClaudeCodeCheckThatItIs'));
        }
        signal?.addEventListener('abort', onAbort, { once: true });
        const stderr = readAll(child.stderr).catch(() => '');
        let spawnError: unknown;
        const exit = child.exit.then(
          (code) => {
            exited = true;
            return code;
          },
          (error: unknown) => {
            exited = true;
            spawnError = error;
            return -1;
          },
        );
        child.stdin.end(transcript(req));
        const decoder = new TextDecoder();
        let buffer = '';
        let finished = false;
        const limit: { resetAt?: number; detail?: string } = {};
        for await (const chunk of child.stdout) {
          buffer += typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
          let newline = buffer.indexOf('\n');
          while (newline >= 0) {
            const event = parseClaudeStreamLine(buffer.slice(0, newline), limit);
            buffer = buffer.slice(newline + 1);
            if (signal?.aborted) throw aborted();
            if (event) {
              if (event.type === 'done') finished = true;
              yield event;
            }
            newline = buffer.indexOf('\n');
          }
        }
        const code = await exit;
        if (signal?.aborted) throw aborted();
        if (spawnError !== undefined) {
          const missing = typeof spawnError === 'object' && spawnError !== null && 'code' in spawnError && spawnError.code === 'ENOENT';
          throw new ConnectorError('unknown', missing
            ? nodeMessages('installClaudeCodeAndSignInThenTryAgain')
            : nodeMessages('couldNotStartClaudeCode'));
        }
        if (code !== 0) {
          const message = await stderr;
          const detail = (limit.detail ?? message).replace(/\s+/g, ' ').trim().slice(0, 200);
          const kind = /log ?in|logged in|unauthorized|authenticat/i.test(message) ? 'auth' : 'unknown';
          throw new ConnectorError(kind, kind === 'auth'
            ? nodeMessages('signInToClaudeCodeByRunningClaudeIn')
            : nodeMessages('claudeCodeExitedWithAnErrorExitCode', { code: String(code) }) + (detail ? ` · ${detail}` : ''));
        }
        if (!finished) yield { type: 'done' };
      } finally {
        signal?.removeEventListener('abort', onAbort);
        stop();
        await rm(dir, { recursive: true, force: true }).catch(() => undefined);
      }
    },
  };
}
