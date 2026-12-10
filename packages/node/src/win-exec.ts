import { constants, readFileSync, statSync } from 'node:fs';
import { access } from 'node:fs/promises';
import { delimiter, join, win32 } from 'node:path';

export interface WinExecDeps {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  exists?: (path: string) => boolean;
  readFile?: (path: string) => string;
  // 상대 경로 명령을 찾을 기준 폴더(자식 프로세스의 cwd). 없으면 현재 프로세스 기준.
  cwd?: string;
}

function envValue(env: NodeJS.ProcessEnv, key: string): string | undefined {
  return env[key] ?? env[Object.keys(env).find(name => name.toLowerCase() === key.toLowerCase()) ?? key];
}

function isFile(path: string): boolean {
  try { return statSync(path).isFile(); } catch { return false; }
}

function findCommand(bin: string, env: NodeJS.ProcessEnv, exists: (path: string) => boolean, cwd?: string): string | undefined {
  if (/[\\/]/.test(bin) || win32.extname(bin)) {
    const path = cwd ? win32.resolve(cwd, bin) : bin;
    return exists(path) ? path : undefined;
  }
  const extensions = (envValue(env, 'PATHEXT') ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean);
  const batch = (ext: string) => /^\.(cmd|bat)$/i.test(ext);
  const ordered = [...extensions.filter(ext => !batch(ext)), ...extensions.filter(batch)];
  for (const dir of (envValue(env, 'PATH') ?? '').split(';').filter(Boolean)) {
    for (const ext of ordered) {
      const path = win32.join(dir.replace(/^"(.*)"$/, '$1'), bin + ext);
      if (exists(path)) return path;
    }
  }
  return undefined;
}

export function resolveCommand(bin: string, args: string[], deps: WinExecDeps = {}): { command: string; args: string[] } {
  if ((deps.platform ?? process.platform) !== 'win32') return { command: bin, args };
  const env = deps.env ?? process.env;
  const exists = deps.exists ?? isFile;
  const command = findCommand(bin, env, exists, deps.cwd);
  if (!command) return { command: bin, args };
  if (!/\.(cmd|bat)$/i.test(command)) return { command, args };
  const unsupported = () => Object.assign(new Error(`Unsupported Windows CLI shim: ${command}`), { code: 'EWINSHIM' });
  let body: string;
  try { body = (deps.readFile ?? (path => readFileSync(path, 'utf8')))(command); }
  catch { throw unsupported(); }
  // npm 셈의 실행 줄만 읽고 배치 명령은 실행하지 않는다.
  const target = body.split(/\r?\n/).map(line => line.trim()
    .replace(/^endLocal & goto #_undefined_# 2>NUL \|\| title %COMSPEC% &\s*/i, '')
    .replace(/^@/, ''))
    .map(line => line.match(/^(?:("%_prog%"|"%~dp0[\\/]node\.exe"|node(?:\.exe)?)\s+)?"(?:%dp0%|%~dp0)[\\/]?([^"\r\n]+\.(?:[cm]?js|exe))"\s+%\*\s*$/i))
    .find(match => match && (match[1] || /\.exe$/i.test(match[2]!)));
  const dir = win32.dirname(command);
  // Node 설치본의 npm.cmd·npx.cmd 는 cmd-shim 이 아니다. 같은 폴더에 딸린 npm 의 cli 스크립트로 푼다.
  const bundled = /^(npm|npx)\.cmd$/i.exec(win32.basename(command));
  const bundledScript = bundled && win32.join(dir, 'node_modules', 'npm', 'bin', `${bundled[1]!.toLowerCase()}-cli.js`);
  if (!target && !(bundledScript && exists(bundledScript))) throw unsupported();
  const script = target ? win32.resolve(dir, target[2]!) : bundledScript!;
  if (/\.exe$/i.test(script)) return { command: script, args };
  const localNode = win32.join(dir, 'node.exe');
  const node = exists(localNode) ? localNode : findCommand('node', { ...env, PATHEXT: '.EXE' }, exists);
  if (!node) throw Object.assign(new Error(`node.exe not found for Windows CLI shim: ${command}`), { code: 'ENOENT' });
  return { command: node, args: [script, ...args] };
}

export function cliEnv(source: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): NodeJS.ProcessEnv {
  // macOS 의 Claude Code 는 키체인 자격 항목을 USER 로 찾는다. 빠지면 로그인돼 있어도 no_credential 로 끝난다.
  const keys = ['HOME', 'USER', 'LOGNAME', 'USERPROFILE', 'PATH', 'SystemRoot', 'TMPDIR', 'TEMP', 'LANG', 'LC_ALL', 'XDG_CONFIG_HOME',
    'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy', 'NODE_EXTRA_CA_CERTS'];
  if (platform === 'win32') keys.push('PATHEXT', 'TMP', 'APPDATA', 'LOCALAPPDATA', 'ProgramData', 'ProgramFiles',
    'SystemDrive', 'windir', 'ComSpec', 'USERNAME', 'CLAUDE_CODE_GIT_BASH_PATH');
  const env: NodeJS.ProcessEnv = {};
  for (const key of keys) {
    const value = platform === 'win32' ? envValue(source, key) : source[key];
    if (value !== undefined) env[key] = value;
  }
  return env;
}

export async function onPath(bin: string, deps: WinExecDeps = {}): Promise<boolean> {
  const env = deps.env ?? process.env;
  if ((deps.platform ?? process.platform) === 'win32') return findCommand(bin, env, deps.exists ?? isFile) !== undefined;
  for (const dir of (env.PATH ?? '').split(delimiter).filter(Boolean)) {
    try { await access(join(dir, bin), constants.X_OK); return true; } catch { continue; }
  }
  return false;
}
