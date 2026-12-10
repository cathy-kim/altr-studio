import { desktopMessages } from './locale/messages/desktopMessages.ts';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createOpenAICompatibleConnector, type ConnectionId, type ConnectionStatus } from '@opencharacter/core/studio';
import type { ConnectionRegistry } from '@opencharacter/node/studio';

export function createPackModel(env: NodeJS.ProcessEnv) {
  const scope = new AsyncLocalStorage<true>();
  const model = env.OC_PACK_CREDIT_MODEL?.trim();
  const base = env.OC_PACK_CREDIT_BASE_URL;
  let connector;
  if (base || model) {
    const url = new URL(base ?? '');
    if (!model || url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username || url.password || url.search || url.hash) {
      throw new Error(desktopMessages('setTheCreditModelNameAndLocalHttpAddress'));
    }
    const key = env.OC_PACK_CREDIT_API_KEY;
    connector = createOpenAICompatibleConnector({ baseUrl: url.href, tokens: { get: async () => ({ accessToken: key ?? '' }) },
      fetch: (address, init) => {
        if (new URL(address).origin !== url.origin) throw new Error(desktopMessages('creditModelAddressMismatch'));
        const headers = new Headers(init.headers);
        if (!key) headers.delete('authorization');
        return fetch(address, { ...init, headers, redirect: 'error' });
      },
    });
  }
  const platform = connector;
  return {
    model,
    provider: platform ? 'openai-compatible' as const : undefined,
    run<T>(operation: () => Promise<T>): Promise<T> {
      if (!platform) throw new Error(desktopMessages('setUpACreditModelOnThisDevice'));
      return scope.run(true, operation);
    },
    engineOptions(personal: Pick<ConnectionRegistry, 'connections' | 'connectorFor'>) {
      if (!platform) return { connectorFor: personal.connectorFor, connections: personal.connections };
      return {
        async connections(options?: { fresh?: boolean }): Promise<ConnectionStatus[]> {
          return scope.getStore() ? [{ id: 'openai-compatible', connected: true }] : personal.connections(options);
        },
        connectorFor(provider: ConnectionId, modelName: string) {
          if (!scope.getStore()) return personal.connectorFor(provider, modelName);
          if (!platform || provider !== 'openai-compatible' || modelName !== model) throw new Error(desktopMessages('checkTheApprovedCreditModel'));
          return platform;
        },
      };
    },
  };
}
