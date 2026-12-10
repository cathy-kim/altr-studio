import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createMcpServer, decodeJsonRpc, encodeJsonRpc, response, type ApprovedPlan,
  type InstalledPluginView, type JsonRpcMessage, type RunEvent, type ToolGateway } from '@opencharacter/core/studio';

interface BridgeContext {
  plan: ApprovedPlan;
  gateway: ToolGateway;
  onTool?: (event: Extract<RunEvent, { type: 'tool' }>) => void;
}

export async function openPluginBridge(runId: string, { plan, gateway, onTool }: BridgeContext, parent: AbortSignal) {
  parent.throwIfAborted();
  if (plan.runId !== runId || !gateway.plugins || !gateway.rejectCall) throw new Error(nodeMessages('invalidBridgeContext'));
  const rejectCall = gateway.rejectCall.bind(gateway);
  const path = '/mcp/' + encodeURIComponent(runId);
  const token = randomBytes(32).toString('base64url');
  const authorization = Buffer.from('Bearer ' + token);
  const lifetime = new AbortController();
  const signal = AbortSignal.any([parent, lifetime.signal]);
  const plugins = new Map<string, InstalledPluginView>();
  async function dispatch(name: string, input: unknown) {
    const call = { id: randomUUID(), name, input };
    const plugin = plugins.get(name);
    const result = plugin
      ? await gateway.call(gateway.assignStep({ runId, plan, plugin, connection: 'claude' }, name), call, signal)
      : await rejectCall(runId, call, signal);
    onTool?.({ type: 'tool', call, result });
    return { content: result.status === 'skipped' ? 'skipped: ' + result.content : result.content, isError: result.isError };
  }
  const tools = gateway.plugins().flatMap(plugin => gateway.tools({ runId, plugin, connection: 'claude' }).map(spec => {
    if (plugins.has(spec.name)) throw new Error(nodeMessages('duplicateMcpTool'));
    plugins.set(spec.name, plugin);
    return { name: spec.name, description: spec.description, inputSchema: spec.inputSchema,
      call: (input: unknown) => dispatch(spec.name, input) };
  }));
  const mcp = createMcpServer({ name: 'oc', version: '1', tools });
  let initialized = false;
  async function handle(message: JsonRpcMessage) {
    if (message.method === 'tools/call') {
      if (message.id === undefined) throw new Error(nodeMessages('toolCallRequiresARequestId'));
      const params = message.params;
      if (initialized && params && typeof params === 'object' && 'name' in params &&
          typeof params.name === 'string' && !plugins.has(params.name)) {
        const result = await dispatch(params.name, 'arguments' in params ? params.arguments : {});
        return response(message.id, { content: [{ type: 'text', text: result.content }], isError: true });
      }
    }
    const reply = await mcp.handle(message, signal);
    if (message.method === 'initialize' && reply?.result) initialized = true;
    return reply;
  }

  let host: string;
  async function serve(req: IncomingMessage, res: ServerResponse) {
    const end = (status: number) => { res.writeHead(status).end(); };
    if (req.headersDistinct.host?.length !== 1 || req.headers.host !== host || req.headers.origin !== undefined) return end(403);
    const presented = Buffer.from(req.headers.authorization ?? '');
    if (req.headersDistinct.authorization?.length !== 1 || presented.length !== authorization.length ||
        !timingSafeEqual(presented, authorization)) return end(401);
    if (req.url !== path) return end(404);
    if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return end(405); }
    if (req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json') return end(415);
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > 5 * 1024 * 1024) return end(413);
      chunks.push(chunk);
    }
    signal.throwIfAborted();
    const reply = await handle(decodeJsonRpc(Buffer.concat(chunks).toString('utf8')));
    if (!reply) return end(202);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(encodeJsonRpc(reply));
  }
  const pending = new Set<Promise<void>>();
  const server = createServer((req, res) => {
    const work = serve(req, res).catch(() => { if (!res.destroyed) res.writeHead(400).end(); });
    pending.add(work);
    void work.then(() => pending.delete(work));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error(nodeMessages('bridgeFailedToBindTcp'));
  host = '127.0.0.1:' + address.port;
  let closing: Promise<void> | undefined;
  function close() {
    if (closing) return closing;
    parent.removeEventListener('abort', onAbort);
    lifetime.abort();
    const stopped = new Promise<void>(resolve => server.close(() => resolve()));
    server.closeAllConnections();
    closing = Promise.all([stopped, mcp.close(), ...pending]).then(() => undefined);
    return closing;
  }
  function onAbort() { void close(); }
  parent.addEventListener('abort', onAbort, { once: true });
  if (parent.aborted) { await close(); parent.throwIfAborted(); }
  return { url: 'http://' + host + path, token, close };
}
