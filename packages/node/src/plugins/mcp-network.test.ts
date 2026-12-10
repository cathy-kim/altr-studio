import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';
import type { RequestOptions } from 'node:https';
import { expect, test, vi } from 'vitest';
import { createHttpTransport, request as rpcRequest } from '@opencharacter/core/studio';
import { createNodeMcpNetwork } from './mcp-network.ts';

const io = vi.hoisted(() => ({ lookup: vi.fn(), request: vi.fn() }));
vi.mock('node:dns/promises', () => ({ lookup: io.lookup }));
vi.mock('node:https', () => ({ request: io.request }));

test('HTTP Node adapter uses the checked IP on the socket and the original authority for TLS and Host', async () => {
  io.lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
  io.request.mockImplementation((_url: URL, options: RequestOptions, accept: (res: Readable) => void) => {
    expect(options).toMatchObject({ hostname: '93.184.216.34', servername: 'tools.example', agent: false,
      headers: { Host: 'tools.example:8443' } });
    return Object.assign(new EventEmitter(), { end() {
      const res = Readable.from(['{"jsonrpc":"2.0","id":1,"result":{}}'].map(s => new TextEncoder().encode(s)));
      accept(Object.assign(res, { statusCode: 200, headersDistinct: { 'content-type': ['application/json'] } }));
    } });
  });
  const transport = createHttpTransport({ ...createNodeMcpNetwork(), url: 'https://tools.example:8443/mcp' });
  await expect(transport.send(rpcRequest(1, 'ping'))).resolves.toMatchObject({ id: 1, result: {} });
  expect(io.request).toHaveBeenCalledOnce();
});
