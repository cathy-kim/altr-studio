import { describe, expect, test } from 'vitest';
import { request } from './jsonrpc.ts';
import { createMcpServer, type McpTool } from './server.ts';

const card: McpTool = {
  name: 'show_card',
  title: 'Show card',
  description: '카드를 보여 준다',
  inputSchema: { type: 'object', properties: {} },
  annotations: { readOnlyHint: true },
  _meta: { ui: { resourceUri: 'ui://test/card.html' } },
  call: () => ({
    blocks: [{ type: 'text', text: '카드' }, { type: 'image', data: 'AAAA', mimeType: 'image/webp' }],
    structuredContent: { id: 'card' },
    meta: { note: 'x' },
  }),
};

async function started(server = createMcpServer({
  name: 'rich', tools: [card], instructions: '사용 안내',
  resources: [{ uri: 'ui://test/card.html', name: 'card', mimeType: 'text/html;profile=mcp-app',
    read: () => ({ text: '<html></html>', meta: { ui: { csp: { resourceDomains: ['https://a.example'] } } } }) }],
})) {
  const init = await server.handle(request(1, 'initialize', { protocolVersion: '2025-11-25' }));
  return { server, init };
}

describe('MCP server rich results and resources', () => {
  test('initialize advertises resources and instructions only when given', async () => {
    const { init } = await started();
    expect(init?.result).toMatchObject({ capabilities: { tools: {}, resources: {} }, instructions: '사용 안내' });
    const plain = await createMcpServer({ name: 'plain' }).handle(request(1, 'initialize', { protocolVersion: '2025-11-25' }));
    expect(plain?.result).toMatchObject({ capabilities: { tools: {} } });
    expect((plain?.result as { capabilities: object }).capabilities).not.toHaveProperty('resources');
  });

  test('tools/list carries title, annotations and _meta', async () => {
    const { server } = await started();
    const list = await server.handle(request(2, 'tools/list', {}));
    expect(list?.result).toEqual({ tools: [{
      name: 'show_card', title: 'Show card', description: '카드를 보여 준다',
      inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri: 'ui://test/card.html' } },
    }] });
  });

  test('tools/call returns image blocks, structuredContent and _meta', async () => {
    const { server } = await started();
    const reply = await server.handle(request(3, 'tools/call', { name: 'show_card', arguments: {} }));
    expect(reply?.result).toEqual({
      content: [{ type: 'text', text: '카드' }, { type: 'image', data: 'AAAA', mimeType: 'image/webp' }],
      structuredContent: { id: 'card' }, _meta: { note: 'x' }, isError: false,
    });
  });

  test('resources/list and resources/read serve the ui resource with csp meta', async () => {
    const { server } = await started();
    expect((await server.handle(request(4, 'resources/list', {})))?.result).toEqual({ resources: [
      { uri: 'ui://test/card.html', name: 'card', mimeType: 'text/html;profile=mcp-app' },
    ] });
    expect((await server.handle(request(5, 'resources/read', { uri: 'ui://test/card.html' })))?.result).toEqual({ contents: [{
      uri: 'ui://test/card.html', mimeType: 'text/html;profile=mcp-app', text: '<html></html>',
      _meta: { ui: { csp: { resourceDomains: ['https://a.example'] } } },
    }] });
    expect((await server.handle(request(6, 'resources/read', { uri: 'ui://nope' })))?.error?.code).toBe(-32602);
  });

  test('resource read failures do not leak details', async () => {
    const server = createMcpServer({ name: 'r', resources: [{ uri: 'ui://x', name: 'x', mimeType: 'text/html',
      read: () => { throw new Error('secret-path'); } }] });
    await server.handle(request(1, 'initialize', { protocolVersion: '2025-11-25' }));
    const reply = await server.handle(request(2, 'resources/read', { uri: 'ui://x' }));
    expect(reply?.error).toEqual({ code: -32603, message: 'Resource failed' });
  });
});

describe('MCP input schema bounds', () => {
  test('enforces string, array and number bounds', async () => {
    const server = createMcpServer({ name: 'b', tools: [{ name: 't', description: 'd', call: () => ({ content: 'ok', isError: false }),
      inputSchema: { type: 'object', properties: { s: { type: 'string', minLength: 1, maxLength: 3 },
        a: { type: 'array', items: { type: 'string' }, maxItems: 1 }, n: { type: 'number', minimum: 0, maximum: 1 } } } }] });
    await server.handle(request(1, 'initialize', { protocolVersion: '2025-11-25' }));
    const call = (args: object) => server.handle(request(2, 'tools/call', { name: 't', arguments: args }));
    expect((await call({ s: 'abc', a: ['x'], n: 1 }))?.result).toMatchObject({ isError: false });
    for (const bad of [{ s: '' }, { s: 'abcd' }, { a: ['x', 'y'] }, { n: 2 }]) expect((await call(bad))?.error?.code).toBe(-32602);
    expect(() => createMcpServer({ name: 'x', tools: [{ name: 'y', description: 'd', call: () => ({ content: '', isError: false }),
      inputSchema: { type: 'string', maxLength: 'x' } }] })).toThrow();
  });
});

describe('MCP server tool error text', () => {
  const failing: McpTool = {
    name: 'fail', description: '항상 실패', inputSchema: { type: 'object', properties: {} },
    call: () => ({ content: '작품을 찾을 수 없습니다.', isError: true }),
  };
  async function callFail(exposeToolErrors?: boolean) {
    const server = createMcpServer({ name: 'e', tools: [failing], ...(exposeToolErrors === undefined ? {} : { exposeToolErrors }) });
    await server.handle(request(1, 'initialize', { protocolVersion: '2025-11-25' }));
    return (await server.handle(request(2, 'tools/call', { name: 'fail', arguments: {} })))?.result;
  }

  test('redacts tool error text by default', async () => {
    expect(await callFail()).toEqual({ content: [{ type: 'text', text: 'Tool failed' }], isError: true });
  });

  test('passes tool error text through when exposeToolErrors is set', async () => {
    expect(await callFail(true)).toEqual({ content: [{ type: 'text', text: '작품을 찾을 수 없습니다.' }], isError: true });
  });
});
