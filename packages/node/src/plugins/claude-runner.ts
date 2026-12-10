import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ReadableStream } from 'node:stream/web';
import type { Executor, RunEvent, StopReason } from '@opencharacter/core/studio';
import { spawnCli, type ChildLike, type SpawnLike } from '../claude-code.ts';
import { openPluginBridge } from './bridge.ts';
import { cliEnv } from '../win-exec.ts';

interface Dependencies { spawn?: SpawnLike; bridge?: typeof openPluginBridge; bin?: string; platform?: NodeJS.Platform }
type Input = Parameters<Executor['run']>[0];

// 채팅 커넥터와 같은 환경을 넘긴다(Windows 는 PATHEXT·APPDATA·git-bash 경로가 있어야 Claude Code 가 뜬다).
function cliEnvironment(platform: NodeJS.Platform) {
  const env: NodeJS.ProcessEnv = { ...cliEnv(process.env, platform), MCP_TOOL_TIMEOUT: '1200000' };
  if (process.env.CLAUDE_CONFIG_DIR !== undefined) env.CLAUDE_CONFIG_DIR = process.env.CLAUDE_CONFIG_DIR;
  return env;
}

async function readResult(stdout: ChildLike['stdout']) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stdout) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size > 5 * 1024 * 1024) throw new Error(nodeMessages('claudeResultTooLarge'));
    chunks.push(bytes);
  }
  const result: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!result || typeof result !== 'object' || !('type' in result) || result.type !== 'result' ||
      !('is_error' in result) || result.is_error !== false || !('result' in result) || typeof result.result !== 'string')
    throw new Error(nodeMessages('invalidClaudeResult'));
  return result.result;
}

async function drain(stream: ChildLike['stderr']) {
  for await (const chunk of stream) void chunk;
}

async function execute(deps: Dependencies, input: Input, parent: AbortSignal, emit: (event: RunEvent) => void) {
  const { gateway, plan, model, messages, system } = input;
  const { runId } = plan;
  if (!gateway.remainingMs || !gateway.admitInput || !gateway.finish) throw new Error(nodeMessages('bridgeRequiresRunBudgets'));
  const remaining = gateway.remainingMs(runId);
  const stopRun = new AbortController();
  const signal = AbortSignal.any([parent, stopRun.signal]);
  const timer = setTimeout(() => stopRun.abort(), remaining);
  let stop: StopReason = 'error';
  let bridge: Awaited<ReturnType<typeof openPluginBridge>> | undefined;
  let dir: string | undefined;
  let child: ChildLike | undefined;
  let exited = false;
  const kill = () => { if (!exited) child?.kill('SIGKILL'); };
  try {
    if (remaining <= 0) stopRun.abort();
    signal.throwIfAborted();
    const prompt = JSON.stringify({ goal: plan.goal, messages });
    const limit = gateway.admitInput(runId, Math.ceil((system.length + prompt.length) / 3));
    if (limit) stop = limit;
    else {
      bridge = await (deps.bridge ?? openPluginBridge)(runId, { plan, gateway, onTool(event) {
        emit(event);
        if (gateway.log(runId).stop) stopRun.abort();
      } }, signal);
      dir = await mkdtemp(join(tmpdir(), 'oc-claude-'));
      const path = join(dir, 'mcp.json');
      await writeFile(path, JSON.stringify({ mcpServers: { oc: { type: 'http', url: bridge.url,
        headers: { Authorization: 'Bearer ' + bridge.token } } } }), { mode: 0o600, flag: 'wx' });
      const platform = deps.platform ?? process.platform;
      // Windows 명령줄은 32,767자까지라 긴 시스템 프롬프트는 파일로 넘긴다.
      let systemArgs = ['--system-prompt', system];
      if (platform === 'win32') {
        const systemPath = join(dir, 'system.txt');
        await writeFile(systemPath, system, { mode: 0o600, flag: 'wx' });
        systemArgs = ['--system-prompt-file', systemPath];
      }
      signal.throwIfAborted();
      child = (deps.spawn ?? spawnCli)(deps.bin ?? 'claude', ['-p', '--model', model, ...systemArgs,
        '--mcp-config', path, '--strict-mcp-config', '--tools', '', '--setting-sources', '', '--allowedTools', 'mcp__oc__*',
        '--disable-slash-commands', '--no-session-persistence', '--output-format', 'json'], { cwd: dir, env: cliEnvironment(platform) });
      signal.addEventListener('abort', kill, { once: true });
      if (signal.aborted) kill();
      const done = Promise.all([child.exit.finally(() => { exited = true; }), readResult(child.stdout), drain(child.stderr)]);
      try { child.stdin.end(prompt); } catch (error) {
        kill();
        await done.catch(() => {});
        throw error;
      }
      const [code, text] = await done;
      if (code === 0 && !signal.aborted && !text.includes(bridge.token)) {
        emit({ type: 'text', delta: text });
        stop = 'completed';
      }
    }
  } catch { stop = 'error'; }
  finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', kill);
    kill();
    try { await bridge?.close(); }
    finally { if (dir) await rm(dir, { recursive: true, force: true }); }
  }
  if (signal.aborted) stop = 'aborted';
  const record = gateway.finish(runId, stop);
  emit({ type: 'done', stop: record.stop ?? stop, record });
}

export function createClaudeBridgeExecutor(deps: Dependencies = {}): Executor {
  return { kind: 'cli-bridge', async *run(input, parent) {
    const consumer = new AbortController();
    const signal = AbortSignal.any([parent, consumer.signal]);
    let finished: Promise<void> | undefined;
    const events = new ReadableStream<RunEvent>({
      start(controller) {
        finished = execute(deps, input, signal, event => {
          if (!consumer.signal.aborted) controller.enqueue(event);
        }).then(() => { if (!consumer.signal.aborted) controller.close(); }, error => controller.error(error));
      },
      cancel() { consumer.abort(); return finished; },
    });
    try { yield* events; }
    finally { consumer.abort(); await finished; }
  } };
}
