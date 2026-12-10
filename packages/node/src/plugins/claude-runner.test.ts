import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { createMcpClient, createToolGateway, type ApprovedPlan, type RunEvent, type ToolGatewayDeps } from '@opencharacter/core/studio';
import { expect, test, vi } from 'vitest';
import type { SpawnLike } from '../claude-code.ts';
import { createClaudeBridgeExecutor } from './claude-runner.ts';
// Windows 에는 POSIX 권한 비트가 없어 Node 가 쓰기 가능한 파일·폴더를 늘 0o666 으로 보고한다(소유자 한정은 사용자 프로필 폴더 ACL 이 맡는다). 거기서는 읽기 전용이 아닌지만 본다.
const OWNER_ONLY = process.platform === 'win32' ? 0o666 : 0o600;
const OWNER_ONLY_DIR = process.platform === 'win32' ? 0o666 : 0o700;

function input(overrides: Partial<ToolGatewayDeps> = {}) {
  const gateway = createToolGateway({ plugins: () => [], handlers: new Map(),
    approvals: { request: async () => 'timeout' }, entitlements: { has: () => false }, connection: { canRun: () => false },
    checkFs: () => ({ ok: false }), checkNet: async () => ({ ok: false }), now: Date.now,
    budget: { maxSteps: 8, maxRepeat: 3, maxInputTokens: 200000, deadlineMs: 1200000 }, ...overrides });
  const plan: ApprovedPlan = { runId: 'run', goal: 'goal', steps: [], estimateTotalKrw: 0, approvedAt: 0, approvedSteps: new Set() };
  return { gateway, plan, system: 'system', messages: [{ role: 'user' as const, content: 'hello' }], model: 'haiku' };
}

test.each(['success', 'spawn-error', 'stdin-error', 'abort'] as const)('브리지 Claude 설정·인자·환경과 종료 시 파일·포트 회수 (%s)', async mode => {
  const controller = new AbortController();
  let path = '', url = '', bearer = '';
  const kill = vi.fn();
  let fileMode: number | undefined, dirMode: number | undefined, transport: unknown;
  const end = vi.fn(() => { if (mode === 'stdin-error') throw new Error('pipe'); });
  const spawn = vi.fn<SpawnLike>((_bin, args) => {
    path = args[args.indexOf('--mcp-config') + 1]!;
    const config = JSON.parse(readFileSync(path, 'utf8')).mcpServers.oc;
    transport = config.type;
    url = config.url;
    bearer = config.headers.Authorization;
    fileMode = statSync(path).mode & 0o777;
    dirMode = statSync(dirname(path)).mode & 0o777;
    if (mode === 'spawn-error') throw new Error(bearer);
    const exit = mode === 'abort' ? new Promise<null>(resolve => {
      kill.mockImplementation(() => resolve(null));
      queueMicrotask(() => controller.abort());
    }) : Promise.resolve(0);
    return { stdin: { end }, stdout: (async function* () { yield JSON.stringify({ type: 'result', result: 'reply', is_error: false }); })(),
      stderr: (async function* () {})(), exit, kill };
  });
  const events: RunEvent[] = [];
  for await (const e of createClaudeBridgeExecutor({ spawn }).run(input(), controller.signal)) events.push(e);
  expect(spawn).toHaveBeenCalledOnce();
  expect([transport, fileMode, dirMode]).toEqual(['http', OWNER_ONLY, OWNER_ONLY_DIR]);
  expect(/^Bearer [A-Za-z0-9_-]{43}$/.test(bearer)).toBe(true);
  const [bin, args, options] = spawn.mock.calls[0]!;
  expect(bin).toBe('claude');
  expect(args).toContain('-p');
  expect(args).toContain('--strict-mcp-config');
  for (const [flag, value] of [['--tools', ''], ['--setting-sources', ''], ['--allowedTools', 'mcp__oc__*']] as const) {
    expect(args).toContain(flag);
    expect(args[args.indexOf(flag) + 1]).toBe(value);
  }
  expect(options?.env?.MCP_TOOL_TIMEOUT).toBe('1200000');
  expect(JSON.stringify([args, options, events, end.mock.calls]).includes(bearer.slice(7))).toBe(false);
  expect(existsSync(dirname(path))).toBe(false);
  await expect(fetch(url)).rejects.toMatchObject({ cause: { code: 'ECONNREFUSED' } });
  expect(events.at(-1)).toMatchObject({ type: 'done', stop: { success: 'completed', abort: 'aborted', 'spawn-error': 'error', 'stdin-error': 'error' }[mode] });
  if (mode === 'success') expect(events).toContainEqual({ type: 'text', delta: 'reply' });
  if (mode === 'abort') expect(kill).toHaveBeenCalled();
});

test('브리지 executor는 CLI의 MCP 호출에서 tool 이벤트와 같은 실행 기록을 반환한다', async () => {
  const context = input({ plugins: () => [{ id: 'studio', version: '1', kind: 'skill', trust: 'builtin',
    granted: { fs: { read: [], write: [] }, net: [], accounts: [], cost: 'subscription', adult: false } }],
    entitlements: { has: () => true }, connection: { canRun: () => true },
    handlers: new Map([['echo', { spec: { name: 'echo', description: 'echo', pluginId: 'studio', inputSchema: { type: 'object' },
      cost: 'subscription', effect: 'read' }, resources: () => [], estimateMilliwon: () => 0,
      run: async () => ({ content: 'hello' }) }]]) });
  const spawn: SpawnLike = (_bin, args) => {
    const path = args[args.indexOf('--mcp-config') + 1]!;
    const { url, headers } = JSON.parse(readFileSync(path, 'utf8')).mcpServers.oc;
    const client = createMcpClient({ async send(message) {
      const res = await fetch(url, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(message) });
      return res.status === 202 ? undefined : res.json();
    }, close: async () => {} });
    return { stdin: { end() {} }, exit: Promise.resolve(0), kill() {}, stderr: (async function* () {})(),
      stdout: (async function* () {
        await client.initialize();
        const [tool] = await client.listTools();
        const result = await client.callTool(tool!.name, {});
        yield JSON.stringify({ type: 'result', is_error: result.isError, result: result.content });
      })() };
  };
  const events: RunEvent[] = [];
  for await (const event of createClaudeBridgeExecutor({ spawn }).run(context, new AbortController().signal)) events.push(event);
  expect(events).toMatchObject([{ type: 'tool', result: { status: 'ok' } }, { type: 'text', delta: 'hello' },
    { type: 'done', stop: 'completed', record: { steps: [{ tool: 'echo', callSeq: 1 }] } }]);
});

test('Windows 에서는 시스템 프롬프트를 파일로 넘기고 Windows 환경 변수를 같이 넘긴다', async () => {
  let systemFile = '', systemText = '', args: string[] = [], env: NodeJS.ProcessEnv | undefined;
  const spawn: SpawnLike = (_bin, a, options) => {
    args = a;
    env = options?.env;
    systemFile = a[a.indexOf('--system-prompt-file') + 1]!;
    systemText = readFileSync(systemFile, 'utf8');
    return { stdin: { end() {} }, exit: Promise.resolve(0), kill() {}, stderr: (async function* () {})(),
      stdout: (async function* () { yield JSON.stringify({ type: 'result', is_error: false, result: 'ok' }); })() };
  };
  const saved = process.env.APPDATA;
  process.env.APPDATA = 'C:\\Users\\me\\AppData\\Roaming';
  try {
    const events: RunEvent[] = [];
    for await (const e of createClaudeBridgeExecutor({ spawn, platform: 'win32' }).run(input(), new AbortController().signal)) events.push(e);
    expect(events.at(-1)).toMatchObject({ type: 'done', stop: 'completed' });
  } finally {
    if (saved === undefined) delete process.env.APPDATA; else process.env.APPDATA = saved;
  }
  expect(args).not.toContain('--system-prompt');
  expect(systemText).toBe('system');
  expect(existsSync(systemFile)).toBe(false);
  expect(env?.APPDATA).toBe('C:\\Users\\me\\AppData\\Roaming');
  expect(env?.MCP_TOOL_TIMEOUT).toBe('1200000');
});
