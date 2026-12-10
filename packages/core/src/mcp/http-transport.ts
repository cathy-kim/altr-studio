import { EngineMessageError } from '../locale/messages/engineMessages.ts';
import { isRecord } from '../auth/oauth.ts';
import { parseSse } from '../connectors/sse.ts';
import { decodeJsonRpc, encodeJsonRpc, notification } from './jsonrpc.ts';
import { abortable, boundedBody, deadline, legacyMode, requireOk, sendHttp, type HttpOptions, type RemoteTransport } from './remote-http.ts';
import { createLegacySseTransport } from './sse-legacy.ts';
import { MCP_VERSIONS, type JsonRpcMessage } from './types.ts';

export { createMcpUrlPolicy, createPinnedMcpNetwork, McpHttpError } from './remote-http.ts';

export function createHttpTransport(o: HttpOptions): RemoteTransport {
  const lifetime = new AbortController();
  let session: string | undefined;
  let version: string | undefined;
  let init: JsonRpcMessage | undefined;
  let renewal: Promise<void> | undefined;
  let needsRenewal = false;
  let legacy: RemoteTransport | undefined;

  async function post(msg: JsonRpcMessage, signal: AbortSignal) {
    return sendHttp(o, o.url, { method: 'POST', headers: {
      Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json',
      ...(session ? { 'Mcp-Session-Id': session } : {}), ...(version ? { 'MCP-Protocol-Version': version } : {}),
    }, body: encodeJsonRpc(msg), signal });
  }

  async function receive(res: Response, msg: JsonRpcMessage) {
    await requireOk(res);
    if (msg.id === undefined || !msg.method) { await res.body?.cancel(); return; }
    const body = boundedBody(res, o.maxBytes);
    const type = res.headers.get('content-type')?.split(';')[0];
    if (type === 'application/json') {
      const answer = decodeJsonRpc(await new Response(body).text());
      if (answer.id === msg.id && !answer.method) return answer;
    } else if (type === 'text/event-stream') {
      try {
        for await (const event of parseSse(body)) {
          if ((event.event && event.event !== 'message') || !event.data) continue;
          const answer = decodeJsonRpc(event.data);
          if (answer.id === msg.id && !answer.method) return answer;
        }
      } finally { await body.cancel(); }
    } else { await body.cancel(); }
    throw new EngineMessageError('missingMatchingMcpResponse');
  }

  async function initialize(res: Response, msg: JsonRpcMessage) {
    const reply = await receive(res, msg);
    const selected = isRecord(reply?.result) ? reply.result.protocolVersion : undefined;
    if (typeof selected === 'string' && MCP_VERSIONS.some(v => v === selected)) {
      init = msg;
      version = selected;
      session = res.headers.get('mcp-session-id') ?? undefined;
    }
    return reply;
  }

  async function renew() {
    session = version = undefined;
    const signal = deadline(lifetime.signal);
    const message = init!;
    const reply = await initialize(await post(message, signal), message);
    if (!version || !reply || reply.error) throw new EngineMessageError('mcpSessionRenewalFailed');
    const ready = notification('notifications/initialized');
    await receive(await post(ready, signal), ready);
    needsRenewal = false;
  }

  function recover(signal: AbortSignal) {
    renewal ??= renew().finally(() => { renewal = undefined; });
    const current = renewal;
    return abortable(signal, () => current);
  }

  return {
    get [legacyMode]() { return !!legacy; },
    async send(msg, signal) {
      const timeout = deadline(signal, lifetime.signal);
      timeout.throwIfAborted();
      if (legacy) return legacy.send(msg, timeout);
      if (needsRenewal) await recover(timeout);
      const previous = session;
      let res = await post(msg, timeout);
      if (msg.method === 'initialize') {
        if (!previous && [400, 404, 405, 415].includes(res.status)) {
          await res.body?.cancel();
          legacy = createLegacySseTransport(o);
          return legacy.send(msg, timeout);
        }
        return initialize(res, msg);
      }
      if (res.status === 404 && previous && init) {
        await res.body?.cancel();
        if (previous === session) needsRenewal = true;
        if (needsRenewal) await recover(timeout);
        res = await post(msg, timeout);
        if (res.status === 404) needsRenewal = true;
      }
      return receive(res, msg);
    },
    async close() { lifetime.abort(); await legacy?.close(); },
  };
}
