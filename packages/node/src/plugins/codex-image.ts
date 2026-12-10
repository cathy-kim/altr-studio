import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { execFile } from 'node:child_process';
import { mkdtemp, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';

import type { CoverImage } from '../refs/import.ts';
import { cliEnv, resolveCommand } from '../win-exec.ts';

export type ImageExec = (bin: string, args: string[], prompt: string, signal: AbortSignal, refs?: readonly CoverImage[]) => Promise<string>;

const exec: ImageExec = async (bin, args, prompt, signal, refs = []) => {
  const cwd = await mkdtemp(join(tmpdir(), 'oc-image-'));
  try {
    const attachments: string[] = [];
    for (const [index, ref] of refs.entries()) {
      const path = join(cwd, 'ref-' + index + '.' + ref.mimeType.split('/')[1]);
      await writeFile(path, ref.bytes, { mode: 0o600, flag: 'wx', signal });
      attachments.push('--image', path);
    }
    const resolved = resolveCommand(bin, [...args.slice(0, -1), ...attachments, '-']);
    const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: homedir(), CODEX_HOME: process.env.CODEX_HOME };
    if (process.platform === 'win32') {
      const parent = cliEnv();
      env.PATH = parent.PATH;
      for (const key of ['USERPROFILE', 'SystemRoot', 'PATHEXT', 'APPDATA', 'LOCALAPPDATA']) {
        if (parent[key] !== undefined) env[key] = parent[key];
      }
    }
    const stdout = await new Promise<string>((resolve, reject) => {
      const child = execFile(resolved.command, resolved.args, {
        cwd, signal, timeout: 180_000, maxBuffer: 64 * 1024, windowsHide: true, env,
      }, (error, out) => error ? reject(new Error(nodeMessages('codexImageGenerationFailed'))) : resolve(out));
      child.stdin?.on('error', reject);
      child.stdin?.end(prompt);
    });
    const output = stdout.trim();
    if (!isAbsolute(output) || !output.endsWith('.png')) throw new Error(nodeMessages('missingCodexImagePath'));
    const root = await realpath(join(process.env.CODEX_HOME ?? join(homedir(), '.codex'), 'generated_images'));
    const path = await realpath(output);
    const local = relative(root, path);
    if (!local || local === '..' || local.startsWith('..' + sep) || isAbsolute(local)) throw new Error(nodeMessages('invalidCodexImagePath'));
    const file = await stat(path);
    if (!file.isFile() || !file.size) throw new Error(nodeMessages('emptyCodexImage'));
    return path;
  } finally { await rm(cwd, { recursive: true, force: true }); }
};

export function codexImage(skill: string, text: string, signal: AbortSignal, execute: ImageExec = exec, refs?: readonly CoverImage[]) {
  const disabled = ['shell_tool', 'unified_exec', 'apps', 'plugins', 'multi_agent', 'multi_agent_v2', 'computer_use', 'browser_use', 'hooks'];
  const args = ['exec', '--ignore-user-config', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'read-only',
    ...disabled.flatMap(feature => ['--disable', feature]), '-c', 'web_search="disabled"', '--enable', 'image_generation', '-'];
  return execute('codex', args, [
    'Use the image_generation tool once. Return only the absolute path of the generated PNG.',
    skill.trim(), nodeMessages('theFollowingJsonStringDescribesTheImageSubject'), JSON.stringify(text),
  ].join('\n'), signal, refs);
}
