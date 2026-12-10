import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import {
  ConnectorError, createGrokConnector, grokRefresh, grokTokenUrl,
  type Connector, type FetchLike, type StoredToken, type TokenStore,
} from '@opencharacter/core/studio';

import type { RefreshLock } from '../file-lock.ts';
export { createRefreshLock, type RefreshLock } from '../file-lock.ts';

export function createGrokConnection(deps: {
  store: TokenStore; fetch: FetchLike; now: () => number; lock: RefreshLock;
}): Connector {
  const inFlight = new Map<string, Promise<StoredToken>>();
  const load = async () => {
    const token = await deps.store.load('grok');
    if (!token) throw new ConnectorError('auth', nodeMessages('grokIsNotConnected'));
    return token;
  };
  const fresh = (t: StoredToken) => t.expiresAt === undefined || t.expiresAt - deps.now() > 3_600_000;
  const refresh = (observed: string, forced: boolean) => {
    const pending = inFlight.get(observed);
    if (pending) return pending;
    const flight = deps.lock.withLock('grok', async () => {
      const current = await load();
      if (current.accessToken !== observed || (!forced && fresh(current))) return current;
      const signal = AbortSignal.timeout(20_000);
      const fetch: FetchLike = (url, init) => deps.fetch(url, { ...init, signal });
      const next = await grokRefresh(fetch, await grokTokenUrl(fetch), current, deps.now);
      await deps.store.save('grok', next);
      return next;
    }).finally(() => { inFlight.delete(observed); });
    inFlight.set(observed, flight);
    return flight;
  };
  return createGrokConnector({
    tokens: { async get() {
      const token = await load();
      const { accessToken } = fresh(token) ? token : await refresh(token.accessToken, false);
      return { accessToken };
    } },
    async fetch(url, init) {
      const response = await deps.fetch(url, init);
      if (response.status !== 401 || init.signal?.aborted) return response;
      await response.body?.cancel();
      const rejected = init.headers.Authorization!.slice('Bearer '.length);
      const token = await refresh(rejected, true);
      if (init.signal?.aborted) throw new ConnectorError('aborted', nodeMessages('cancelledRequest'));
      return deps.fetch(url, { ...init, headers: { ...init.headers, Authorization: 'Bearer ' + token.accessToken } });
    },
  });
}
