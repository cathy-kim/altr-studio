import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CreditPort, InstalledPlugin, RunEvent, ToolHandler } from '@opencharacter/core/studio';
import { expect, test, vi } from 'vitest';
import { desktopRuns } from './plugin-runs.ts';
import { createManagement } from './plugin-management.ts';
import { PluginStore } from '@opencharacter/node/studio';

const lookup = vi.hoisted(() => vi.fn());
vi.mock('node:dns/promises', () => ({ lookup }));

test('크레딧 도구 예약에 호스트가 실행하는 모델을 기록하고 성공하면 한 번 확정한다', async () => {
  const home = await mkdtemp(join(tmpdir(), 'oc-model-charge-'));
  const plugin: InstalledPlugin = { id: 'art', dir: home, enabled: true, trust: 'verified', version: '1', kind: 'remote-mcp',
    granted: { fs: { read: [], write: [] }, net: [], accounts: [], cost: 'credit', adult: false }, installedAt: 0 };
  const handler: ToolHandler = {
    spec: { pluginId: plugin.id, name: 'image', description: '', inputSchema: {}, effect: 'read', cost: 'credit' },
    resources: () => [], estimateMilliwon: () => 1000, run: async () => ({ content: 'done' }),
  };
  class Credits implements CreditPort {
    async hold(_req: Parameters<CreditPort['hold']>[0]) { return { ok: true, holdId: 'h', amountKrw: 1 } as const; }
    async capture() { return { ok: true, balance: 0 } as const; }
    async release() { return { ok: true, balance: 1 } as const; }
  }
  const credits = new Credits();
  const hold = vi.spyOn(credits, 'hold'), capture = vi.spyOn(Credits.prototype, 'capture');
  const runs = desktopRuns(home, async () => ({
    plugin, handlers: new Map([['image', handler]]), proposals: [{ tool: 'image', input: {} }], model: 'selected-model', system: '',
    connector: { id: 'chatgpt', stream: vi.fn() },
    execute(gateway, plan, signal) {
      const ctx = gateway.assignStep({ runId: plan.runId, plugin, plan, connection: 'chatgpt' }, 'image');
      return gateway.call(ctx, { id: 'call', name: 'image', input: {} }, signal);
    },
  }), () => plugin, credits);
  try {
    const plan = await runs.plan({ text: '/image', connection: 'chatgpt', mentions: [], refs: [] });
    const done = new Promise<RunEvent>(resolve => runs.onEvent(event => { if (event.type === 'done') resolve(event); }));
    await runs.run(plan, plan.steps.map(step => step.stepId));
    expect(await done).toMatchObject({ stop: 'completed' });
    expect(hold).toHaveBeenCalledWith(expect.objectContaining({ model: 'selected-model', pluginId: 'art', tool: 'image' }));
    expect(capture).toHaveBeenCalledTimes(1);
  } finally { runs.close(); await rm(home, { recursive: true, force: true }); }
});

test('직접 실행에서 잔액이 부족하면 실패를 알리고 실행 기록에 저장한다', async () => {
  const home = await mkdtemp(join(tmpdir(), 'oc-run-credit-'));
  const plugin: InstalledPlugin = { id: 'cover', dir: home, enabled: true, trust: 'builtin', version: '1', kind: 'skill',
    granted: { fs: { read: [], write: [] }, accounts: [], net: [], cost: 'credit', adult: false }, installedAt: 0 };
  const name = 'webtoon_cover_credit';
  const run = vi.fn<ToolHandler['run']>(async () => ({ content: 'image' }));
  const handler: ToolHandler = { spec: { pluginId: plugin.id, name, description: '', inputSchema: {}, effect: 'write', cost: 'credit' },
    resources: () => [], estimateMilliwon: () => 1000, run };
  const credits = { hold: vi.fn(async () => ({ ok: false as const, code: 402 as const })), capture: vi.fn(), release: vi.fn() };
  const runs = desktopRuns(home, async () => ({
    plugin, handlers: new Map([[name, handler]]), proposals: [{ tool: name, input: {} }], model: '', system: '',
    execute(gateway, plan, signal) {
      const ctx = gateway.assignStep({ runId: plan.runId, plugin, plan, connection: 'chatgpt' }, name);
      return gateway.call(ctx, { id: 'call', name, input: {} }, signal);
    },
  }), () => plugin, credits);
  const events: RunEvent[] = [];
  runs.onEvent(event => events.push(event));
  try {
    const plan = await runs.plan({ text: '/webtoon-cover', connection: 'chatgpt', mentions: [], refs: [] });
    await runs.run(plan, plan.steps.map(step => step.stepId));
    await vi.waitFor(() => expect(events.at(-1)?.type).toBe('done'));
    expect(events).toContainEqual(expect.objectContaining({ type: 'tool', result: expect.objectContaining({ content: 'insufficient_credit' }) }));
    expect(events.at(-1)).toMatchObject({ type: 'done', stop: 'error' });
    const record = JSON.parse(await readFile(join(home, 'plugins/runs', plan.runId + '.json'), 'utf8'));
    expect(record).toMatchObject({ stop: 'error', skipped: [{ reason: 'insufficient_credit' }] });
    expect(run).not.toHaveBeenCalled();
    expect(credits.capture).not.toHaveBeenCalled();
  } finally { runs.close(); await rm(home, { recursive: true, force: true }); }
});

test('데스크톱은 DNS 전체 응답을 검사하고 승인된 주소를 도구에 전달한다', async () => {
  const home = await mkdtemp(join(tmpdir(), 'oc-run-dns-'));
  const host = 'media.example';
  const url = 'https://' + host + '/music';
  const plugin: InstalledPlugin = { id: 'music', dir: home, enabled: true, trust: 'verified', version: '1', kind: 'remote-mcp',
    granted: { fs: { read: [], write: [] }, net: [host], accounts: [], cost: 'subscription', adult: false }, installedAt: 0 };
  const run = vi.fn<ToolHandler['run']>(async () => ({ content: 'done' }));
  const handler: ToolHandler = {
    spec: { pluginId: plugin.id, name: 'music', description: '', inputSchema: {}, effect: 'read', cost: 'subscription' },
    resources: () => [{ kind: 'net', url }], estimateMilliwon: () => 0, run,
  };
  const runs = desktopRuns(home, async () => ({
    plugin, handlers: new Map([['music', handler]]), proposals: [], model: 'fixture', system: '',
    connector: { id: 'chatgpt', stream: vi.fn() },
    execute(gateway, plan, signal) {
      const ctx = gateway.assignStep({ runId: plan.runId, plugin, plan, connection: 'chatgpt' }, 'music');
      return gateway.call(ctx, { id: 'call', name: 'music', input: {} }, signal);
    },
  }), () => plugin);
  async function call(addresses: string[]) {
    lookup.mockResolvedValue(addresses.map(address => ({ family: 4, address })));
    const events: RunEvent[] = [];
    const off = runs.onEvent(event => events.push(event));
    try {
      const plan = await runs.plan({ text: '/music', connection: 'chatgpt', mentions: [], refs: [] });
      await runs.run(plan, []);
      await vi.waitFor(() => expect(events.at(-1)?.type).toBe('done'));
      return events.find(event => event.type === 'tool')?.result.status;
    } finally { off(); }
  }
  try {
    expect(await call(['8.8.8.8', '127.0.0.1'])).toBe('denied');
    expect(run).not.toHaveBeenCalled();
    expect(await call(['8.8.8.8', '8.8.4.4'])).toBe('ok');
    expect(lookup).toHaveBeenCalledWith(host, expect.objectContaining({ all: true }));
    expect(run).toHaveBeenCalledWith({}, expect.any(AbortSignal), [{ kind: 'net', url, address: '8.8.8.8' }]);
  } finally {
    runs.close();
    await rm(home, { recursive: true, force: true });
  }
});

test('크레딧 몫 계산이 없는 빌드(Studio 단독)는 계획 비용 전체를 현금 상한으로 보고, 본 앱은 넘긴 계산으로 크레딧 몫을 나눈다', async () => {
  const home = await mkdtemp(join(tmpdir(), 'oc-run-costs-'));
  const plugin: InstalledPlugin = { id: 'art', dir: home, enabled: true, trust: 'verified', version: '1', kind: 'remote-mcp',
    granted: { fs: { read: [], write: [] }, net: [], accounts: [], cost: 'credit', adult: false }, installedAt: 0 };
  const handler: ToolHandler = {
    spec: { pluginId: plugin.id, name: 'image', description: '', inputSchema: {}, effect: 'read', cost: 'credit' },
    resources: () => [], estimateMilliwon: () => 1500, run: async () => ({ content: 'done' }),
  };
  const credits: CreditPort = { hold: async () => ({ ok: true, holdId: 'h', amountKrw: 2 }), capture: async () => ({ ok: true, balance: 0 }), release: async () => ({ ok: true, balance: 2 }) };
  const allowance = async (planCosts?: Parameters<typeof desktopRuns>[6]) => {
    const management = createManagement(new PluginStore(home), async () => null);
    const beforeRun = vi.spyOn(management, 'beforeRun').mockResolvedValue(undefined);
    const runs = desktopRuns(home, async () => ({
      plugin, handlers: new Map([['image', handler]]), proposals: [{ tool: 'image', input: {} }], model: 'm', system: '',
      execute(gateway, plan, signal) {
        const ctx = gateway.assignStep({ runId: plan.runId, plugin, plan, connection: 'chatgpt' }, 'image');
        return gateway.call(ctx, { id: 'call', name: 'image', input: {} }, signal);
      },
    }), () => plugin, credits, undefined, management, planCosts);
    try {
      const plan = await runs.plan({ text: '/image', connection: 'chatgpt', mentions: [], refs: [] });
      const done = new Promise<RunEvent>(resolve => runs.onEvent(event => { if (event.type === 'done') resolve(event); }));
      await runs.run(plan, plan.steps.map(step => step.stepId));
      await done;
      return beforeRun.mock.calls[0]?.[2];
    } finally { runs.close(); management.close(); }
  };
  try {
    const cashOnly = await allowance();
    expect(cashOnly).toMatchObject({ capKrw: 1.5 });
    expect(cashOnly).not.toHaveProperty('capCredits');
    expect(await allowance(plans => ({ krw: 0, credits: plans[0]!.estimateTotalKrw }))).toMatchObject({ capKrw: 0, capCredits: 1.5 });
  } finally { await rm(home, { recursive: true, force: true }); }
});
