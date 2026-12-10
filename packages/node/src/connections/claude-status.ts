import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import type { ConnectionStatus } from '@opencharacter/core/studio';
import type { SpawnLike } from '../claude-code.ts';

export async function readCliOutput(stream: AsyncIterable<string | Uint8Array>, limit: number): Promise<string> {
  const decoder = new TextDecoder();
  let text = '';
  for await (const chunk of stream) {
    if (text.length < limit) text += (typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true })).slice(0, limit - text.length);
  }
  return (text + decoder.decode()).slice(0, limit);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 'max_20x' 를 'Max 20x' 처럼 화면에 보일 이름으로 바꾼다. */
function planName(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const words = value.split(/[_\s]+/).filter(Boolean);
  if (words.length === 0) return undefined;
  return words.map((word, i) => (i === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word)).join(' ');
}

/**
 * `claude auth status` 가 낸 JSON(새 CLI)을 읽는다. JSON 이 아니면(옛 CLI) undefined 라서 종료 코드로 판단한다.
 * 이메일·요금제·만료 시각만 꺼내고 조직 id 같은 나머지는 버린다.
 */
function parseStatus(stdout: string): Pick<ConnectionStatus, 'connected' | 'account' | 'plan' | 'expiresAt'> | undefined {
  let parsed: unknown;
  try { parsed = JSON.parse(stdout); } catch { return undefined; }
  if (!isRecord(parsed) || typeof parsed.loggedIn !== 'boolean') return undefined;
  if (!parsed.loggedIn) return { connected: false };
  const plan = planName(parsed.planTier) ?? planName(parsed.subscriptionType);
  const expiresAt = typeof parsed.loginExpiresAt === 'string' ? Date.parse(parsed.loginExpiresAt) : Number.NaN;
  return {
    connected: true,
    ...(typeof parsed.email === 'string' && parsed.email !== '' && { account: parsed.email }),
    ...(plan !== undefined && { plan }),
    ...(Number.isFinite(expiresAt) && { expiresAt }),
  };
}

export async function claudeStatus(deps: {
  spawn: SpawnLike; onPath: (bin: string) => Promise<boolean>;
  /** 앱이 만든 계정 폴더(app)인지 사용자의 기본 Claude Code 로그인(external)인지. 상태에 그대로 싣는다. */
  managed?: 'app' | 'external';
}): Promise<ConnectionStatus> {
  const id = 'claude';
  const usage = nodeMessages('usesYourSubscriptionAllowance');
  const managed = deps.managed !== undefined ? { managed: deps.managed } : {};
  try {
    const child = deps.spawn('claude', ['auth', 'status']);
    const timeout = setTimeout(() => child.kill(), 5000);
    try {
      child.stdin.end('');
      const [code, stderr, stdout] = await Promise.all([child.exit, readCliOutput(child.stderr, 4096), readCliOutput(child.stdout, 8192)]);
      const status = parseStatus(stdout);
      if (status?.connected) return { id, ...status, detail: usage, ...managed };
      if (status) return { id, connected: false, detail: nodeMessages('claudeSignInRequired'), ...managed };
      if (code === 0) return { id, connected: true, detail: usage, ...managed };
      if (/unknown (?:command|subcommand).*\b(auth|status)\b/i.test(stderr) && await deps.onPath('claude')) {
        return { id, connected: true, detail: nodeMessages('installedSignInCheckUnsupported') + usage, ...managed };
      }
      return { id, connected: false, detail: nodeMessages('claudeSignInRequired'), ...managed };
    } finally {
      clearTimeout(timeout);
    }
  } catch (error) {
    // 설치 안 됨(ENOENT)과 그 밖의 실행 실패를 나눠 안내한다.
    const missing = typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
    return { id, connected: false, detail: nodeMessages(missing ? 'installClaudeCodeAndSignInThenTryAgain' : 'checkYourClaudeCodeInstallationAndSignIn'), ...managed };
  }
}
