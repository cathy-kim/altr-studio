import { getLocale } from '@opencharacter/core/locale';
import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ConnectorError, createChatGPTConnector, createDirectApiConnector, createGeminiConnector,
  createRefreshingTokenSource, directApiDetail, directApiPreset, GEMINI_PRESET, type ConnectionId, type ConnectionStatus, type Connector,
  refreshChatgptToken, type Executor, type FetchLike, type ProviderId, type StoredToken,
} from '@opencharacter/core/studio';
import { createClaudeCodeConnector, type SpawnLike } from '../claude-code.ts';
import { fileTokenStore, UnreadableSecretsError } from '../token-store.ts';
import { claudeAppConfigDir } from '../login-claude.ts';
import { geminiAppHome } from '../login-gemini.ts';
import { cliEnv, onPath } from '../win-exec.ts';
import { claudeStatus } from './claude-status.ts';
import { createGeminiCliConnector, geminiCliWarning } from './gemini-cli.ts';
import { createGrokConnection, createRefreshLock, type RefreshLock } from './grok-source.ts';
import { tokenDetails } from './token-details.ts';

export interface ConnectionsOptions {
  /** 사용자가 "다시 확인"을 눌렀거나 로그인·연결을 바꾼 직후처럼, 마지막 값 대신 새로 확인한 값을 기다린다. */
  fresh?: boolean;
}

/** 이보다 오래된 Claude 상태는 돌려준 뒤 뒤에서 다시 확인한다. */
const CLAUDE_STATUS_TTL_MS = 5000;

export interface ConnectionRegistry {
  connectorFor(id: ConnectionId, model: string): Connector;
  /** 연결 상태. Claude 상태는 마지막 값을 바로 돌려주고 뒤에서 갱신한다. fresh 면 새로 확인한 값을 기다린다. */
  connections(options?: ConnectionsOptions): Promise<ConnectionStatus[]>;
  pluginConnector(id: ProviderId, model: string, billing?: 'subscription' | 'personal-api'): Connector | Executor;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

async function readSettings(home: string) {
  let settings: Record<string, unknown> = {};
  try { settings = record(JSON.parse(await readFile(join(home, 'settings.json'), 'utf8'))); }
  catch (error) {
    if (!(error instanceof SyntaxError || (error instanceof Error && 'code' in error && error.code === 'ENOENT'))) throw error;
  }
  const { baseUrl, model } = record(settings.openaiCompatible);
  const cli = record(settings.geminiCli);
  return {
    api: typeof baseUrl === 'string' && typeof model === 'string' ? { baseUrl, model } : undefined,
    geminiCli: cli.enabled === true,
    riskAccepted: cli.riskAccepted === true,
    claudeConfigDir: typeof settings.claudeConfigDir === 'string' ? settings.claudeConfigDir : undefined,
  };
}

export function createConnectionRegistry(deps: {
  home: string; fetch: FetchLike; spawn: SpawnLike; now: () => number; lock?: RefreshLock; claudeExecutor?: Executor;
}): ConnectionRegistry {
  const { home, fetch, now } = deps;
  const store = fileTokenStore(join(home, 'auth.json'));
  const lock = deps.lock ?? createRefreshLock(home);
  const grok = createGrokConnection({ store, now, fetch, lock });
  // 갱신 토큰은 한 번 쓰면 바뀔 수 있어 프로세스 사이에서도 한 번만 갱신한다. 락을 잡은 뒤 다른 프로세스가 이미 바꿨으면 그 토큰을 쓴다.
  const chatgpt = createChatGPTConnector({ fetch, tokens: createRefreshingTokenSource({
    provider: 'chatgpt', store, now, refresh: t => lock.withLock('chatgpt', async () => {
      const current = await store.load('chatgpt');
      if (current && current.accessToken !== t.accessToken) return current;
      return refreshChatgptToken(fetch, t, now);
    }),
  }) });
  const apiKey = { async get() {
    const token = await store.load('openai-compatible');
    if (!token) throw new ConnectorError('auth', nodeMessages('directApiKeyIsMissing'));
    return { accessToken: token.accessToken };
  } };
  const cliSpawn = (configDir?: string): SpawnLike => (bin, args, options) => {
    const env = cliEnv();
    if (bin === 'gemini' && options?.env?.GEMINI_CLI_HOME) env.GEMINI_CLI_HOME = options.env.GEMINI_CLI_HOME;
    if (bin === 'gemini' && options?.env?.GEMINI_CLI_TRUST_WORKSPACE) env.GEMINI_CLI_TRUST_WORKSPACE = options.env.GEMINI_CLI_TRUST_WORKSPACE;
    if (bin === 'claude') env.CLAUDE_CONFIG_DIR = configDir ?? process.env.CLAUDE_CONFIG_DIR;
    return deps.spawn(bin, args, { ...options, env });
  };
  // Claude 상태 확인(claude auth status)은 1초 남짓 걸린다. 같은 프로필·언어의 마지막 값을 바로 돌려주고(stale-while-revalidate),
  // 오래됐으면 뒤에서 다시 확인한다. 동시에 들어온 확인은 진행 중인 한 번을 같이 기다린다. 값이 없을 때와 fresh 일 때만 기다린다.
  let claude: { key: string; value?: ConnectionStatus; checkedAt: number; pending?: Promise<ConnectionStatus> } | undefined;
  function checkClaude(dir: string | undefined, fresh: boolean): Promise<ConnectionStatus> {
    const key = JSON.stringify([dir ?? null, getLocale()]);
    if (claude?.key !== key) claude = { key, checkedAt: -Infinity };
    const entry = claude;
    // 앱 전용 계정 폴더면 화면이 연결 해제를 보인다. 사용자의 기본 Claude Code 로그인은 끊지 않는다.
    const managed = dir === claudeAppConfigDir(home) ? 'app' : 'external';
    const revalidate = (): Promise<ConnectionStatus> => entry.pending ??= claudeStatus({ spawn: cliSpawn(dir), onPath, managed })
      .then((status) => { entry.value = status; entry.checkedAt = now(); return status; })
      .finally(() => { entry.pending = undefined; });
    if (fresh || entry.value === undefined) return revalidate();
    if (entry.checkedAt + CLAUDE_STATUS_TTL_MS <= now()) revalidate().catch(() => undefined);
    return Promise.resolve(entry.value);
  }
  const limits = new Map<ConnectionId, number | undefined>();
  function limitDetail(resetAt?: number) {
    const message = nodeMessages('subscriptionUsageLimitReached');
    if (resetAt === undefined) return message;
    // 주간 창처럼 오늘이 지나서 풀리면 시각만으로는 오늘로 읽힌다. 다른 날이면 날짜를 붙인다.
    const reset = new Date(resetAt);
    const sameDay = reset.toDateString() === new Date(now()).toDateString();
    const time = reset.toLocaleString(getLocale(), sameDay
      ? { hour: '2-digit', minute: '2-digit' }
      : { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    return message + ' · ' + nodeMessages('untilReset', { time });
  }
  function subscription(connector: Connector, id: 'chatgpt' | 'grok'): Connector {
    return { id, async *stream(req, signal) {
      try {
        yield* connector.stream(req, signal);
        limits.delete(id);
      } catch (error) {
        if (!(error instanceof ConnectorError) || error.kind !== 'rate_limit' || error.status !== 429) throw error;
        const { resetAt } = error;
        limits.set(id, resetAt);
        throw new ConnectorError('rate_limit', limitDetail(resetAt), 429, resetAt);
      }
    } };
  }
  const connectorFor: ConnectionRegistry['connectorFor'] = (id) => {
    if (id === 'chatgpt') return subscription(chatgpt, id);
    if (id === 'grok') return subscription(grok, id);
    return { id, async *stream(req, signal) {
      const settings = await readSettings(home);
      if (id === 'claude') {
        yield* createClaudeCodeConnector({ spawn: cliSpawn(settings.claudeConfigDir) }).stream(req, signal);
      } else {
        if (!settings.api) throw new ConnectorError('auth', nodeMessages('directApiConnectionIsNotConfigured'));
        yield* createDirectApiConnector({ baseUrl: settings.api.baseUrl, tokens: apiKey, fetch }).stream(req, signal);
      }
    } };
  };
  return {
    connectorFor,
    async connections(options) {
      const { api, claudeConfigDir } = await readSettings(home);
      const ids = ['chatgpt', 'grok', 'claude', 'openai-compatible'] as const;
      return Promise.all(ids.map(async (id): Promise<ConnectionStatus> => {
        if (id === 'claude') return checkClaude(claudeConfigDir, options?.fresh === true);
        let token: StoredToken | null;
        try { token = await store.load(id); } catch (error) {
          if (!(error instanceof UnreadableSecretsError)) throw error;
          return { id, connected: false, unreadable: true };
        }
        const connected = token !== null;
        const details = token ? tokenDetails(id, token) : {};
        if (id === 'openai-compatible') {
          const p = directApiPreset(api?.baseUrl);
          return { id, connected: connected && !!api, ...(api && { detail: directApiDetail(api.baseUrl, api.model) }), ...(p && { preset: p }), ...details };
        }
        const resetAt = limits.get(id);
        if (!connected || (resetAt !== undefined && resetAt <= now())) limits.delete(id);
        return { id, connected, ...(limits.has(id) && { detail: limitDetail(resetAt) }), ...details };
      }));
    },
    pluginConnector(id, model, billing) {
      if (id === 'claude') {
        if (!deps.claudeExecutor) throw new ConnectorError('refused', nodeMessages('claudePluginBridgeIsNotConnected'));
        return deps.claudeExecutor;
      }
      if (id !== 'gemini') return connectorFor(id, model);
      return { id, async *stream(req, signal) {
        const settings = await readSettings(home);
        if (billing && billing !== (settings.geminiCli ? 'subscription' : 'personal-api')) {
          throw new ConnectorError('refused', nodeMessages('geminiExecutionMethodChangedReviewThePlanAndCost'));
        }
        if (settings.geminiCli) {
          if (!settings.riskAccepted) throw new ConnectorError('refused', geminiCliWarning());
          yield* createGeminiCliConnector(cliSpawn(), { appHome: geminiAppHome(home) }).stream(req, signal);
          return;
        }
        if (settings.api?.baseUrl.replace(/\/$/, '') !== GEMINI_PRESET.baseUrl) throw new ConnectorError('auth', nodeMessages('connectAnApiKeyToTheGeminiPreset'));
        yield* createGeminiConnector({ tokens: apiKey, fetch }).stream(req, signal);
      } };
    },
  };
}
