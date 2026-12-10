import { EngineMessageError } from '../locale/messages/engineMessages.ts';
import { isRecord } from '../auth/oauth.ts';
import { parseSse } from '../connectors/sse.ts';
import { decodeJsonRpc, encodeJsonRpc } from './jsonrpc.ts';
import { boundedBody, checkedUrl, deadline, policyFor, legacyMode, requireOk, sendHttp, type HttpOptions, type RemoteTransport } from './remote-http.ts';
import { MCP_LEGACY_VERSION, type JsonRpcMessage } from './types.ts';

interface Reply {
  resolve(message: JsonRpcMessage): void;
  reject(reason: unknown): void;
}

export function createLegacySseTransport(o: HttpOptions): RemoteTransport {
  const lifetime = new AbortController();
  const pending = new Map<string | number, Reply>();
  let endpoint: Promise<string> | undefined;

  async function listen(ready: (url: string) => void) {
    const response = await sendHttp(o, o.url, { method: 'GET', headers: { Accept: 'text/event-stream' }, signal: lifetime.signal });
    await requireOk(response);
    if (response.headers.get('content-type')?.split(';')[0] !== 'text/event-stream') {
      await response.body?.cancel();
      throw new EngineMessageError('expectedMcpEventStream');
    }
    let connected = false;
    for await (const event of parseSse(boundedBody(response, o.maxBytes))) {
      if (!connected && event.event === 'endpoint') {
        const url = await checkedUrl(new URL(event.data, response.url || o.url).href, policyFor(o), lifetime.signal);
        if (url.origin !== new URL(o.url).origin) throw new EngineMessageError('mcpEndpointOriginRejected');
        ready(url.href);
        connected = true;
      } else if (connected && (!event.event || event.event === 'message')) {
        const msg = decodeJsonRpc(event.data);
        if (!msg.method && msg.id !== undefined) pending.get(msg.id)?.resolve(msg);
      }
    }
    throw new EngineMessageError('mcpEventStreamClosed');
  }

  return {
    [legacyMode]: true,
    async send(msg, signal) {
      const timeout = deadline(signal, lifetime.signal);
      timeout.throwIfAborted();
      endpoint ??= new Promise((resolve, reject) => {
        const opening = AbortSignal.timeout(30_000);
        const stopOpening = () => lifetime.abort(opening.reason);
        opening.addEventListener('abort', stopOpening, { once: true });
        void listen(url => {
          opening.removeEventListener('abort', stopOpening);
          resolve(url);
        }).catch(error => {
          opening.removeEventListener('abort', stopOpening);
          lifetime.abort(error);
          reject(error);
          for (const reply of pending.values()) reply.reject(error);
        });
      });
      const id = msg.id;
      if (id !== undefined && pending.has(id)) throw new EngineMessageError('duplicateMcpRequestId');
      let abort: () => void;
      const cancelled = new Promise<never>((_, reject) => { abort = () => reject(timeout.reason); });
      timeout.addEventListener('abort', abort!, { once: true });
      try {
        const url = await Promise.race([endpoint, cancelled]);
        const message = msg.method === 'initialize'
          ? { ...msg, params: { ...(isRecord(msg.params) ? msg.params : {}), protocolVersion: MCP_LEGACY_VERSION, protocolVersions: [MCP_LEGACY_VERSION] } }
          : msg;
        const reply = id === undefined ? undefined : new Promise<JsonRpcMessage>((resolve, reject) => pending.set(id, { resolve, reject }));
        const post = sendHttp(o, url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: encodeJsonRpc(message), signal: timeout })
          .then(async res => { await requireOk(res); await res.body?.cancel(); });
        const [result] = await Promise.race([Promise.all([reply, post]), cancelled]);
        return result;
      } finally {
        timeout.removeEventListener('abort', abort!);
        if (id !== undefined) pending.delete(id);
      }
    },
    async close() { lifetime.abort(new EngineMessageError('mcpTransportClosed')); },
  };
}
