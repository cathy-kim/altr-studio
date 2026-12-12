import { engineMessages } from '../locale/messages/engineMessages.ts';
import { ConnectorError, type AccessToken, type TokenSource } from '../connectors/types.ts';
import type { ProviderId } from '@brnd-corp/altr-pack';
import { chatgptAgentClientId } from './chatgpt-agent.ts';

export interface StoredToken {
  accessToken: string;
  refreshToken?: string;
  /** epoch ms */
  expiresAt?: number;
  accountId?: string;
  /** 에이전트 로그인(Sign in with ChatGPT for agents)이 발급한 client id. 있으면 에이전트 토큰이다. */
  clientId?: string;
}

export interface TokenStore {
  load(provider: ProviderId): Promise<StoredToken | null>;
  save(provider: ProviderId, token: StoredToken): Promise<void>;
}

export interface RefreshingOptions {
  provider: ProviderId;
  store: TokenStore;
  refresh: (token: StoredToken) => Promise<StoredToken>;
  now?: () => number;
  /** 만료 이만큼 전부터 갱신한다. */
  skewMs?: number;
}

const DEFAULT_SKEW_MS = 120_000;

function toAccess(token: StoredToken): AccessToken {
  const clientId = chatgptAgentClientId(token);
  return {
    accessToken: token.accessToken,
    ...(token.accountId !== undefined ? { accountId: token.accountId } : {}),
    ...(clientId !== undefined ? { clientId } : {}),
  };
}

/** 저장된 토큰을 돌려주고, 만료가 가까우면 갱신해 저장한다. 동시에 불려도 갱신은 한 번만 한다. */
export function createRefreshingTokenSource(options: RefreshingOptions): TokenSource {
  const now = options.now ?? Date.now;
  const skewMs = options.skewMs ?? DEFAULT_SKEW_MS;
  let inFlight: Promise<StoredToken> | undefined;

  const refreshOnce = (token: StoredToken): Promise<StoredToken> => {
    inFlight ??= (async () => {
      try {
        const next = await options.refresh(token);
        await options.store.save(options.provider, next);
        return next;
      } finally {
        inFlight = undefined;
      }
    })();
    return inFlight;
  };

  return {
    async get(): Promise<AccessToken> {
      const token = await options.store.load(options.provider);
      if (!token) throw new ConnectorError('auth', engineMessages('isNotConnected', { provider: options.provider }));
      const fresh = token.expiresAt === undefined || token.expiresAt - now() > skewMs;
      return toAccess(fresh ? token : await refreshOnce(token));
    },
  };
}
