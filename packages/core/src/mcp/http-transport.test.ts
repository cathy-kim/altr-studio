/// <reference types="node" />
import { createServer, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { afterEach, describe, expect, test, vi } from 'vitest';
import * as mcp from './index.ts';

const stops: (() => void)[] = [];
afterEach(() => { for (const stop of stops.splice(0).reverse()) stop(); });

async function fixture(handler: Parameters<typeof createServer>[1]) {
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  stops.push(() => { server.closeAllConnections(); server.close(); });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('fixture address');
  const origin = 'http://127.0.0.1:' + address.port;
  return { url: origin + '/mcp', fetch, policy: { allow: (url: string) => new URL(url).origin === origin } };
}

describe('MCP HTTP', () => {
  test('JSON initialize, session and version headers, SSE tool list and one session renewal', async () => {
    let generations = 0;
    const calls: [string, unknown, unknown][] = [];
    const opts = await fixture(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      const msg = JSON.parse(body);
      calls.push([msg.method, req.headers['mcp-session-id'], req.headers['mcp-protocol-version']]);
      if (msg.method === 'initialize') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Mcp-Session-Id': String(++generations) });
        res.end(JSON.stringify(mcp.response(msg.id, { protocolVersion: '2025-06-18', serverInfo: { name: 'fixture' } })));
      } else if (!msg.id) res.writeHead(202).end();
      else if (generations === 1) res.writeHead(404).end();
      else {
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
        res.write('data: ' + JSON.stringify(mcp.notification('progress')) + '\r\n\r\n');
        res.write('data: ' + JSON.stringify(mcp.response(msg.id, { tools: [] })) + '\r\n\r\n');
      }
    });
    const client = mcp.createMcpClient(mcp.createHttpTransport(opts));
    await client.initialize();
    await expect(client.listTools()).resolves.toEqual([]);
    expect(calls).toEqual([
      ['initialize', undefined, undefined], ['notifications/initialized', '1', '2025-06-18'],
      ['tools/list', '1', '2025-06-18'], ['initialize', undefined, undefined],
      ['notifications/initialized', '2', '2025-06-18'], ['tools/list', '2', '2025-06-18'],
    ]);
    await client.close();
  });

  test('405 switches to 2024-11-05 endpoint events and correlates replies over the open GET', async () => {
    let stream: ServerResponse | undefined;
    const versions: string[] = [];
    const opts = await fixture(async (req, res) => {
      if (req.url === '/mcp' && req.method === 'POST') return void res.writeHead(405).end();
      if (req.method === 'GET') {
        stream = res;
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write('event: endpoint\ndata: /messages?session=fake\n\n');
        return;
      }
      let body = '';
      for await (const chunk of req) body += chunk;
      const msg = JSON.parse(body);
      const init = msg.method === 'initialize';
      if (init) versions.push(msg.params.protocolVersion);
      if (msg.id) stream?.write('event: message\ndata: ' + JSON.stringify(mcp.response(msg.id,
        init ? { protocolVersion: '2024-11-05', serverInfo: { name: 'old' } } : {})) + '\n\n');
      res.writeHead(202).end();
    });
    const client = mcp.createMcpClient(mcp.createHttpTransport(opts));
    await expect(client.initialize()).resolves.toMatchObject({ protocolVersion: '2024-11-05' });
    await Promise.all([client.ping(), client.ping()]);
    expect(versions).toEqual(['2024-11-05']);
    await client.close();
  });

  test('caps response bytes and checks redirect destinations before a second request', async () => {
    const opts = await fixture((_req, res) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(' '.repeat(64)));
    await expect(mcp.createHttpTransport({ ...opts, maxBytes: 32 }).send(mcp.request(1, 'ping'))).rejects.toThrow(/limit/i);
    let hits = 0;
    const redirect = await fixture((_req, res) => { hits++; res.writeHead(307, { Location: 'http://127.0.0.1:1/private' }).end(); });
    await expect(mcp.createHttpTransport(redirect).send(mcp.request(1, 'ping'))).rejects.toThrow(/policy|origin/i);
    expect(hits).toBe(1);
    const policy = mcp.createMcpUrlPolicy(async () => ['93.184.216.34', '192.168.1.3']);
    await expect(policy.allow('https://fixture.example/mcp')).resolves.toBe(false);
  });

  test('retries a rejected credential once and preserves the second 401 challenge', async () => {
    const authorizations: (string | undefined)[] = [];
    const opts = await fixture((req, res) => {
      authorizations.push(req.headers.authorization);
      res.writeHead(401, { 'WWW-Authenticate': 'Bearer realm="fixture"' }).end();
    });
    const transport = mcp.createHttpTransport({ ...opts, auth: async () => 'Bearer old',
      refreshAuth: async rejected => rejected === 'Bearer old' ? 'Bearer new' : undefined });
    await expect(transport.send(mcp.request(1, 'initialize'))).rejects.toMatchObject({ status: 401, wwwAuthenticate: 'Bearer realm="fixture"' });
    expect(authorizations).toEqual(['Bearer old', 'Bearer new']);
  });

  test('connects only to the validated address and rechecks each redirect', async () => {
    let redirected = false;
    const destinations: string[] = [];
    const network = mcp.createPinnedMcpNetwork(async () => redirected ? ['127.0.0.1'] : ['93.184.216.34'],
      async (_url, _init, address) => {
        destinations.push(address);
        redirected = true;
        return new Response(null, { status: 307, headers: { Location: '/redirect' } });
      });
    const url = 'https://music.example/mcp';
    await expect(mcp.createHttpTransport({ ...network, url }).send(mcp.request(1, 'ping'))).rejects.toThrow(/policy/);
    expect(destinations).toEqual(['93.184.216.34']);
    const raw = vi.fn(async () => Response.json(mcp.response(1, {})));
    await expect(mcp.createHttpTransport({ url, fetch: raw, policy: { allow: () => true } }).send(mcp.request(1, 'ping'))).rejects.toThrow(/pinned/i);
    expect(raw).not.toHaveBeenCalled();
  });

  test.each(['policy', 'auth', 'refresh'])('aborts while %s is pending without sending a later request', async stage => {
    const controller = new AbortController();
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const wait = async () => { controller.abort(new Error('fixture abort')); await pending; };
    const raw = vi.fn(async () => new Response(null, { status: 401 }));
    const transport = mcp.createHttpTransport({ url: 'https://93.184.216.34', fetch: raw,
      policy: { async allow() { if (stage === 'policy') await wait(); return true; } },
      auth: async () => { if (stage === 'auth') await wait(); return 'Bearer fixture'; },
      refreshAuth: async () => { await wait(); return 'Bearer second'; } });
    try {
      const result = transport.send(mcp.request(1, 'ping'), controller.signal);
      await expect(Promise.race([result, new Promise(resolve => setTimeout(resolve, 100, 'still waiting'))])).rejects.toThrow('fixture abort');
    } finally { release(); }
    expect(raw).toHaveBeenCalledTimes(stage === 'refresh' ? 1 : 0);
  });

  test('completes a fresh handshake on the next call after a failed 404 recovery', async () => {
    const methods: string[] = [];
    let generation = 0;
    const opts = await fixture(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      const msg = JSON.parse(body);
      methods.push(msg.method);
      if (msg.method === 'initialize') {
        if (++generation === 2) return void res.writeHead(503).end();
        res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': String(generation) });
        return void res.end(JSON.stringify(mcp.response(msg.id, { protocolVersion: '2025-03-26', serverInfo: { name: 'fixture' } })));
      }
      if (!msg.id) return void res.writeHead(202).end();
      if (generation < 3) return void res.writeHead(404).end();
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(mcp.response(msg.id, {})));
    });
    const client = mcp.createMcpClient(mcp.createHttpTransport(opts));
    await client.initialize();
    await expect(client.ping()).rejects.toMatchObject({ status: 503 });
    await client.ping();
    expect(methods).toEqual(['initialize', 'notifications/initialized', 'ping', 'initialize', 'initialize', 'notifications/initialized', 'ping']);
    await client.close();
  });
});
