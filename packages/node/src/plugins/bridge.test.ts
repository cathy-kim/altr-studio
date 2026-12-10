import { request } from 'node:http';
import { approvePlan, createPlan, createToolGateway, MCP_VERSIONS, type ApprovalPort, type ToolHandler } from '@opencharacter/core/studio';
import { describe, expect, test, vi } from 'vitest';
import { openPluginBridge } from './bridge.ts';

function fixture(runId = 'run') {
  const run = vi.fn(async () => ({ content: 'rendered' }));
  const handler: ToolHandler = { spec: { pluginId: 'studio', name: 'render', description: '렌더링',
    cost: 'external', effect: 'write', inputSchema: { type: 'object' } }, resources: () => [], estimateMilliwon: () => 2000, run };
  const handlers = new Map([['render', handler]]);
  const approval = vi.fn<ApprovalPort['request']>(async req => ({ requestId: req.id, decision: 'deny' }));
  const entitled = vi.fn(() => true);
  const gateway = createToolGateway({ handlers, approvals: { request: approval }, entitlements: { has: entitled },
    plugins: () => [{ id: 'studio', version: '1', kind: 'skill', trust: 'builtin',
      granted: { fs: { read: [], write: [] }, net: [], accounts: [], cost: 'external', adult: false } }],
    checkFs: () => ({ ok: false }), checkNet: async () => ({ ok: false }), connection: { canRun: () => true },
    now: Date.now, budget: { maxSteps: 8, maxRepeat: 3, maxInputTokens: 200000, deadlineMs: 1200000 } });
  const plan = approvePlan(createPlan(runId, 'goal', [], handlers), [], 0);
  const open = () => openPluginBridge(runId, { gateway, plan }, new AbortController().signal);
  return { run, approval, entitled, gateway, open };
}

type Bridge = Awaited<ReturnType<typeof openPluginBridge>>;
function post(bridge: Bridge, method: string, params: unknown = {}, headers: Record<string, string> = {}) {
  return fetch(bridge.url, { method: 'POST', headers: { authorization: 'Bearer ' + bridge.token,
    'content-type': 'application/json', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
}
const initialize = (b: Bridge) => post(b, 'initialize', { protocolVersion: MCP_VERSIONS[0] });

describe('브리지', () => {
  test('실행별 주소·토큰 격리, 잘못된 토큰은 401, Origin과 Host는 403, 닫으면 연결 거부', async () => {
    const a = await fixture('first').open();
    const b = await fixture('second').open();
    try {
      expect(new URL(a.url).hostname).toBe('127.0.0.1');
      expect(new URL(a.url).pathname).toBe('/mcp/first');
      expect(new URL(a.url).port).not.toBe(new URL(b.url).port);
      expect((await post(a, 'ping', {}, { authorization: 'Bearer ' + b.token })).status).toBe(401);
      for (const origin of ['', new URL(a.url).origin, 'https://example.com']) {
        expect((await post(a, 'ping', {}, { origin })).status).toBe(403);
      }
      const status = await new Promise(resolve => {
        const req = request(a.url, { method: 'POST', headers: { host: 'other.invalid', authorization: 'Bearer ' + a.token } },
          res => { res.resume(); resolve(res.statusCode); });
        req.end();
      });
      expect(status).toBe(403);
      expect((await post({ ...a, url: a.url + '/wrong' }, 'ping')).status).toBe(404);
      expect((await initialize(b)).status).toBe(200);
    } finally { await Promise.all([a.close(), b.close()]); }
    await expect(new Promise((resolve, reject) => {
      request(a.url, { agent: false }, resolve).on('error', reject).end();
    })).rejects.toMatchObject({ code: 'ECONNREFUSED' });
  });

  test('tools/call은 같은 게이트 승인·단계·비용을 사용하고 실행 중 회수를 재검사한다', async () => {
    const f = fixture();
    const bridge = await f.open();
    try {
      await initialize(bridge);
      const list = await (await post(bridge, 'tools/list')).json();
      expect(list.result.tools).toEqual([{ name: 'render', description: '렌더링', inputSchema: { type: 'object' } }]);
      const call = () => post(bridge, 'tools/call', { name: 'render', stepId: 'forged',
        arguments: { stepId: 'forged', cost: 'subscription', capMilliwon: 0 } }).then(r => r.json());
      expect((await call()).result).toMatchObject({ isError: true, content: [{ type: 'text', text: 'skipped: deny' }] });
      expect(f.approval.mock.calls[0]?.[0]).toMatchObject({ id: 'run:off-plan-1:1', stepId: 'off-plan-1',
        reason: 'off_plan', tool: 'render', cost: 'external', capMilliwon: 2000 });
      expect(f.run).not.toHaveBeenCalled();
      f.entitled.mockReturnValue(false);
      expect((await call()).result.isError).toBe(true);
      expect(f.gateway.log('run').steps.map(s => s.status)).toEqual(['skipped', 'denied']);
      const unknown = await (await post(bridge, 'tools/call', { name: 'missing' })).json();
      expect(unknown.result.isError).toBe(true);
      expect(f.gateway.log('run').budgetAfter.steps).toBe(3);
      expect(f.approval).toHaveBeenCalledOnce();
      expect(f.run).not.toHaveBeenCalled();
    } finally { await bridge.close(); }
  });

  test('실행 종료는 대기 중인 승인도 취소하고 게이트 기록이 끝난 뒤 반환한다', async () => {
    const f = fixture();
    f.approval.mockImplementation(() => new Promise(() => {}));
    const bridge = await f.open();
    try {
      await initialize(bridge);
      const pending = post(bridge, 'tools/call', { name: 'render' }).catch(() => undefined);
      await vi.waitFor(() => expect(f.approval).toHaveBeenCalledOnce());
      await bridge.close();
      await pending;
      expect(f.run).not.toHaveBeenCalled();
      expect(f.gateway.log('run').approvals[0]?.decision).toBe('aborted');
    } finally { await bridge.close(); }
  });
});
