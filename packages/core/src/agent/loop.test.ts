import { describe, expect, test, vi } from 'vitest';
import type { ChatEvent, ChatRequest, Connector } from '../connectors/types.ts';
import { ConnectorError } from '../connectors/types.ts';
import { createOpenAICompatibleConnector } from '../connectors/openai-compatible.ts';
import { createChatGPTConnector } from '../connectors/chatgpt.ts';
import { fakeFetch, streamResponse } from '../testing.ts';
import { approvePlan, createLoopExecutor, createPlan, createToolGateway } from './index.ts';
import type { BudgetPolicy, RunEvent, ToolHandler } from './types.ts';
import type { InstalledPluginView } from '../plugin/api.ts';

const plugin: InstalledPluginView = { id: 'studio', version: '1', trust: 'builtin', kind: 'skill',
  granted: { fs: { read: [], write: [] }, net: [], cost: 'subscription', accounts: [], adult: false } };
const done: ChatEvent = { type: 'done' };
const tool = (n: number, input: unknown = { n }): ChatEvent => ({ type: 'tool_call', id: 'call-' + n, name: 'read', input });

function startRun(turns: ChatEvent[][], options: Partial<BudgetPolicy> = {}, signal = new AbortController().signal, stream?: Connector['stream']) {
  const requests: ChatRequest[] = [];
  const connector: Connector = { id: 'grok', async *stream(req) {
    const turn = turns[requests.length];
    requests.push(structuredClone(req));
    if (!turn) throw new Error('unexpected request');
    yield* turn;
  } };
  if (stream) connector.stream = stream;
  const handler: ToolHandler = { spec: { name: 'read', pluginId: plugin.id, inputSchema: {}, description: 'read', effect: 'read', cost: 'subscription' },
    resources: () => [], estimateMilliwon: () => 0, run: vi.fn(async () => ({ content: 'untrusted tool output' })) };
  const handlers = new Map([['read', handler]]);
  const plan = approvePlan(createPlan('r', 'read', [{ tool: 'read', input: {} }], handlers), [], 0);
  const gateway = createToolGateway({ handlers, plugins: () => [plugin], approvals: { request: async () => 'timeout' },
    entitlements: { has: () => true }, connection: { canRun: () => true }, now: () => 0,
    budget: { maxSteps: 8, maxRepeat: 3, maxInputTokens: 200_000, deadlineMs: 900_000, ...options },
    checkNet: async () => ({ ok: false }), checkFs: () => ({ ok: false }) });
  const output = createLoopExecutor(connector).run({ plan, gateway, messages: [{ role: 'user', content: 'go' }], system: 'system', model: 'fake' }, signal);
  return { output, requests, gateway, run: handler.run };
}

async function execute(...args: Parameters<typeof startRun>) {
  const { output, requests, gateway, run } = startRun(...args);
  const events: RunEvent[] = [];
  for await (const event of output) events.push(event);
  return { events, requests, last: events.at(-1), log: gateway.log('r'), run };
}

describe('native tool loop', () => {
  test.each(['text', 'tool'] as const)('%s 이벤트에서 구독을 닫으면 종료 기록을 한 번 확정하고 해제할 수 있다', async type => {
    const { output, gateway, run } = startRun([type === 'text' ? [{ type: 'text', delta: 'hi' }, tool(1), done] : [tool(1), tool(2), done]]);
    const finish = vi.spyOn(gateway, 'finish');
    for await (const event of output) {
      expect(event.type).toBe(type);
      break;
    }
    expect(finish).toHaveBeenCalledOnce();
    const record = gateway.log('r');
    expect(record.stop).toBe('aborted');
    expect(record.budgetAfter.inputTokens).toBeGreaterThan(0);
    expect(run).toHaveBeenCalledTimes(type === 'tool' ? 1 : 0);
    gateway.forget?.('r');
    expect(gateway.log('r').budgetAfter.inputTokens).toBe(0);
  });

  test.each(['chatgpt', 'openai-compatible'] as const)('%s 조기 EOF는 오류로 기록하고 대기 중 도구를 실행하지 않는다', async provider => {
    const events = provider === 'chatgpt' ? [
      { type: 'response.output_text.delta', delta: 'hi' },
      { type: 'response.output_item.done', item: { type: 'function_call', call_id: '1', name: 'read', arguments: '{}' } },
    ] : [{ choices: [{ delta: { content: 'hi', tool_calls: [{ id: '1', function: { name: 'read', arguments: '{}' } }] } }] }];
    const { fetch } = fakeFetch([streamResponse(events.map(event => 'data: ' + JSON.stringify(event) + '\n\n'))]);
    const tokens = { get: async () => ({ accessToken: 'test' }) };
    const connector = provider === 'chatgpt' ? createChatGPTConnector({ fetch, tokens })
      : createOpenAICompatibleConnector({ fetch, tokens, baseUrl: 'https://example.test' });
    const result = await execute([], {}, undefined, connector.stream);
    expect(result.events).toMatchObject([{ type: 'text' }, { type: 'done', stop: 'error', record: { connectorError: { kind: 'network' } } }]);
    expect(result.run).not.toHaveBeenCalled();
  });
  test('세 호출 뒤 완료하고 assistant.toolCalls 다음에 각 role:tool을 재전송한다', async () => {
    const { events, requests, last, log } = await execute([
      [tool(1), done], [{ type: 'text', delta: 'checking' }, tool(2), done], [tool(3), done], [{ type: 'text', delta: 'finished' }, done],
    ]);
    expect(last).toMatchObject({ type: 'done', stop: 'completed', record: { stop: 'completed' } });
    expect(log.steps).toHaveLength(3);
    expect(events.filter(e => e.type === 'tool')).toHaveLength(3);
    expect(requests.map(r => r.system)).toEqual(['system', 'system', 'system', 'system']);
    expect(requests[0]?.tools?.map(t => t.name)).toEqual(['read']);
    expect(requests[1]?.messages.slice(1)).toMatchObject([
      { role: 'assistant', content: '', toolCalls: [{ id: 'call-1', name: 'read', input: { n: 1 } }] },
      { role: 'tool', toolCallId: 'call-1', content: 'untrusted tool output' },
    ]);
    expect(requests[2]?.messages.slice(3)).toMatchObject([
      { role: 'assistant', content: 'checking', toolCalls: [{ id: 'call-2' }] },
      { role: 'tool', toolCallId: 'call-2' },
    ]);
    expect(requests[3]?.messages.slice(0, 5)).toEqual(requests[2]?.messages);
    expect(requests[3]?.messages.slice(5)).toMatchObject([
      { role: 'assistant', toolCalls: [{ id: 'call-3' }] }, { role: 'tool', toolCallId: 'call-3' },
    ]);
  });
  test('같은 응답의 병렬 tool call은 assistant 하나와 순서대로 대응하는 결과들로 전달한다', async () => {
    const { requests } = await execute([[tool(1), tool(2), done], [done]]);
    expect(requests[1]?.messages.slice(1)).toMatchObject([
      { role: 'assistant', toolCalls: [{ id: 'call-1' }, { id: 'call-2' }] },
      { role: 'tool', toolCallId: 'call-1' }, { role: 'tool', toolCallId: 'call-2' },
    ]);
  });
  test('한 응답에 9개 호출이 와도 8개만 실행하고 max_steps를 기록한다', async () => {
    const { requests, run, last, log } = await execute([[...Array.from({ length: 9 }, (_, i) => tool(i)), done]]);
    expect(run).toHaveBeenCalledTimes(8);
    expect(requests).toHaveLength(1);
    expect(last).toMatchObject({ type: 'done', stop: 'max_steps' });
    expect(log.stop).toBe('max_steps');
  });
  test('키 순서가 달라도 같은 입력의 세 번째 호출에서 repeat로 멈춘다', async () => {
    const { last, run } = await execute([[tool(1, { a: 1, b: 2 }), done], [tool(2, { b: 2, a: 1 }), done], [tool(3, { a: 1, b: 2 }), done]]);
    expect(run).toHaveBeenCalledTimes(2);
    expect(last).toMatchObject({ stop: 'repeat', record: { stop: 'repeat' } });
  });
  test('요청을 보내기 전에 전체 입력 토큰을 누적해서 예산을 검사한다', async () => {
    const turns = [[tool(1), done], [done]];
    const full = await execute(turns);
    const { requests, last } = await execute(turns, { maxInputTokens: full.log.budgetAfter.inputTokens - 1 });
    expect(requests).toHaveLength(1);
    expect(last).toMatchObject({ stop: 'token_budget' });
  });
  test('중단 신호·끊긴 스트림을 완료로 기록하지 않는다', async () => {
    const cancelled = await execute([], {}, AbortSignal.abort());
    expect(cancelled.requests).toHaveLength(0);
    expect(cancelled.last).toMatchObject({ stop: 'aborted' });
    const incomplete = await execute([[tool(1)]]);
    expect(incomplete.run).not.toHaveBeenCalled();
    expect(incomplete.last).toMatchObject({ stop: 'error' });
  });
  test('미노출 tool도 denied를 기록·재전송하고 다음 정상 호출을 실행한다', async () => {
    const missing: ChatEvent = { type: 'tool_call', id: 'bad', name: 'missing', input: {} };
    const { requests, last, log, run } = await execute([[missing, tool(2), done], [done]]);
    expect(last).toMatchObject({ stop: 'completed' });
    expect(log.skipped).toMatchObject([{ tool: 'missing' }]);
    expect(log.steps.map(step => step.status)).toEqual(['denied', 'ok']);
    expect(log.approvals).toHaveLength(0);
    expect(run).toHaveBeenCalledOnce();
    expect(requests[1]?.messages.slice(2)).toMatchObject([
      { role: 'tool', toolCallId: 'bad', isError: true }, { role: 'tool', toolCallId: 'call-2', isError: false },
    ]);
    const repeat = await execute([[missing, done], [missing, done], [missing, done]]);
    expect(repeat.last).toMatchObject({ stop: 'repeat' });
    expect(repeat.run).not.toHaveBeenCalled();
    const many = Array.from({ length: 9 }, (_, i) => ({ ...missing, id: String(i), input: i }));
    expect((await execute([[...many, done]])).last).toMatchObject({ stop: 'max_steps' });
  });
  test('연결 오류 종류·재개 시각만 기록하고 멈춘 스트림도 마감에 종료한다', async () => {
    const failed = await execute([], {}, undefined, async function* () {
      throw new ConnectorError('rate_limit', 'private provider message', 429, 100_000);
    });
    expect(failed.log.connectorError).toEqual({ kind: 'rate_limit', resetAt: 100_000 });
    expect(JSON.stringify(failed.log)).not.toContain('private provider message');
    vi.useFakeTimers();
    try {
      const pending = execute([], { deadlineMs: 2000 }, undefined, async function* () { await new Promise(() => {}); });
      await vi.advanceTimersByTimeAsync(2000);
      expect((await pending).last).toMatchObject({ stop: 'aborted' });
    } finally { vi.useRealTimers(); }
  });
});
