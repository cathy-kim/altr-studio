import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { setTimeout as sleep } from 'node:timers/promises';
import { ConnectorError, GROK, grokTokenUrl, pollDeviceToken, startDeviceFlow, type DeviceStart, type FetchLike, type TokenStore } from '@opencharacter/core/studio';

const nodeFetch: FetchLike = (url, init) => fetch(url, init);

/** 기기 코드 방식으로 Grok 계정에 로그인한다. show 로 받은 주소와 코드를 사용자가 브라우저에서 승인한다. */
export async function loginGrok(options: { store: TokenStore; show: (start: DeviceStart) => void; signal?: AbortSignal }): Promise<void> {
  const { signal } = options;
  const aborted = (): ConnectorError => new ConnectorError('aborted', nodeMessages('signInCanceled'));
  if (signal?.aborted) throw aborted();
  const tokenUrl = await grokTokenUrl(nodeFetch);
  const start = await startDeviceFlow(nodeFetch, GROK, Date.now);
  options.show(start);
  const token = await pollDeviceToken(nodeFetch, { tokenUrl, clientId: GROK.clientId }, start, {
    now: Date.now,
    // abort 하면 기다리던 폴링이 바로 멈춘다.
    sleep: async (ms) => {
      try {
        await sleep(ms, undefined, signal ? { signal } : {});
      } catch {
        throw aborted();
      }
    },
  });
  if (signal?.aborted) throw aborted();
  await options.store.save('grok', token);
}
