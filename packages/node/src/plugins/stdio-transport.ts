import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { spawn as nodeSpawn, type ChildProcessByStdio, type SpawnOptionsWithStdioTuple } from 'node:child_process';
import { lstatSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { decodeJsonRpc, encodeJsonRpc, type JsonRpcMessage, type McpTransport } from '@opencharacter/core/studio';
import { privateDir } from './store.ts';
import { cliEnv, resolveCommand } from '../win-exec.ts';

type SpawnLike = (command: string, args: string[], options: SpawnOptionsWithStdioTuple<'pipe', 'pipe', 'ignore'>)
  => ChildProcessByStdio<Writable, Readable, null>;
interface Options { command: string; args: string[]; cwd: string; env: Record<string, string>; spawn?: SpawnLike;
  onStart?: (pid: number) => () => void }
interface Pending { resolve(msg: JsonRpcMessage): void; reject(error: Error): void }

export function createStdioTransport({ command, args, cwd, env, spawn = nodeSpawn, onStart }: Options): McpTransport {
  if (!isAbsolute(cwd) || basename(cwd) !== '.run' || !lstatSync(dirname(cwd)).isDirectory()) throw new Error(nodeMessages('invalidStdioCwd'));
  const run = realpathSync(privateDir(cwd));
  const resolved = resolveCommand(command, args, { env, cwd: run });
  const childEnv: NodeJS.ProcessEnv = { PATH: env.PATH ?? '', HOME: run, ...(env.LANG ? { LANG: env.LANG } : {}) };
  if (process.platform === 'win32') {
    const parent = cliEnv();
    childEnv.PATH = cliEnv(env).PATH ?? '';
    for (const key of ['SystemRoot', 'PATHEXT']) if (parent[key] !== undefined) childEnv[key] = parent[key];
  }
  const child = spawn(resolved.command, resolved.args, { cwd: run, shell: false, windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'], env: childEnv });
  const pending = new Map<string | number, Pending>();
  const closed = new Promise<void>(resolve => child.once('close', () => resolve()));
  if (child.pid && onStart) child.once('close', onStart(child.pid));
  let stopped: Error | undefined;
  function stop(error: Error) {
    if (stopped) return;
    stopped = error;
    for (const p of pending.values()) p.reject(error);
    pending.clear();
    child.stdin.destroy();
    child.stdout.destroy();
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      const timer = setTimeout(() => child.kill('SIGKILL'), 500);
      timer.unref();
      void closed.then(() => clearTimeout(timer));
    }
  }
  child.on('error', stop);
  child.stdin.on('error', stop);
  child.stdout.on('error', stop);
  child.stdout.once('end', () => stop(new Error(nodeMessages('mcpStdioEnded'))));
  child.once('close', () => stop(new Error(nodeMessages('mcpStdioClosed'))));

  let chunks: Buffer[] = [];
  let size = 0;
  child.stdout.on('data', (data: Buffer) => {
    try {
      let start = 0;
      while (start < data.length) {
        const newline = data.indexOf(10, start);
        const end = newline < 0 ? data.length : newline;
        size += end - start;
        if (size > 5 * 1024 * 1024) throw new Error(nodeMessages('mcpStdioFrameTooLarge'));
        chunks.push(data.subarray(start, end));
        if (newline < 0) break;
        const msg = decodeJsonRpc(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size)));
        chunks = [];
        size = 0;
        if (msg.id !== undefined && msg.method === undefined) pending.get(msg.id)?.resolve(msg);
        start = newline + 1;
      }
    } catch { stop(new Error(nodeMessages('invalidMcpStdioFrame'))); }
  });
  return {
    async send(msg, signal) {
      if (stopped) throw stopped;
      signal?.throwIfAborted();
      const line = encodeJsonRpc(msg) + '\n';
      const { id } = msg;
      if (id === undefined) {
        await new Promise<void>((resolve, reject) => child.stdin.write(line, error => error ? reject(error) : resolve()));
        return;
      }
      if (pending.has(id)) throw new Error(nodeMessages('duplicateMcpRequestId'));
      const abort = () => stop(new DOMException(nodeMessages('operationAborted'), 'AbortError'));
      try {
        return await new Promise<JsonRpcMessage>((resolve, reject) => {
          pending.set(id, { resolve, reject });
          signal?.addEventListener('abort', abort, { once: true });
          child.stdin.write(line, error => { if (error) stop(error); });
        });
      } finally {
        signal?.removeEventListener('abort', abort);
        pending.delete(id);
      }
    },
    async close() { stop(new Error(nodeMessages('mcpStdioClosed'))); await closed; },
  };
}
