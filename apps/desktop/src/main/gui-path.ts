import { execFile } from 'node:child_process';

/**
 * Finder 에서 연 macOS 앱은 PATH 가 /usr/bin:/bin:/usr/sbin:/sbin 뿐이라 Claude Code 를 못 찾는다.
 * 흔한 CLI 설치 자리를 뒤에 붙인다. 이미 있는 것은 그대로 두고 겹치지 않게 한다.
 */
export function guiPath(current: string | undefined, homeDir: string): string {
  return mergePath(current, [`${homeDir}/.local/bin`, `${homeDir}/.claude/local`, '/opt/homebrew/bin', '/usr/local/bin'].join(':'));
}

/** current 뒤에 extra 의 폴더 중 없는 것만 순서대로 붙인다. */
export function mergePath(current: string | undefined, extra: string): string {
  const parts = (current ?? '').split(':').filter((p) => p !== '');
  for (const dir of extra.split(':')) {
    if (dir !== '' && !parts.includes(dir)) parts.push(dir);
  }
  return parts.join(':');
}

type Run = (file: string, args: string[], timeoutMs: number) => Promise<string>;

const run: Run = (file, args, timeoutMs) => new Promise((resolve, reject) => {
  execFile(file, args, { timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024 }, (error, stdout) => {
    if (error) reject(error);
    else resolve(stdout);
  });
});

const MARKER = '__OC_LOGIN_PATH__';

/**
 * 로그인 셸이 만드는 PATH. nvm·volta·asdf 처럼 셸 설정에서 붙는 폴더의 claude 를 찾으려고 읽는다.
 * 셸 설정이 출력하는 다른 글자와 섞이지 않게 표지 사이 값만 쓴다. 3초 안에 못 읽으면 undefined.
 */
export async function loginShellPath(shell: string | undefined, exec: Run = run): Promise<string | undefined> {
  if (!shell?.startsWith('/')) return undefined;
  try {
    const out = await exec(shell, ['-ilc', `printf '${MARKER}%s${MARKER}' "$PATH"`], 3000);
    const value = out.split(MARKER)[1];
    return value ? value.trim() : undefined;
  } catch {
    return undefined;
  }
}
