import { describe, expect, test } from 'vitest';
import { cliEnv, onPath, resolveCommand, type WinExecDeps } from './win-exec.ts';

const root = 'C:\\npm';
const script = root + '\\node_modules\\@anthropic-ai\\claude-code\\cli.js';
const shim = '@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n  SET PATHEXT=%PATHEXT:;.JS;=;%\r\n)\r\n\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*\r\n';
function deps(files: string[], body = shim, env: NodeJS.ProcessEnv = { PATH: root + ';C:\\node' }): WinExecDeps {
  return { platform: 'win32', env, exists: path => files.some(file => file.toLowerCase() === path.toLowerCase()), readFile: () => body };
}

describe('resolveCommand', () => {
  test('비 Windows는 파일을 조회하지 않고 인자를 그대로 둔다', () => {
    const args = ['a & b', '한글'];
    expect(resolveCommand('claude', args, { platform: 'darwin', exists: () => { throw Error('unexpected'); } }))
      .toEqual({ command: 'claude', args });
  });
  test('cmd보다 exe와 com을 먼저 찾는다', () => {
    expect(resolveCommand('claude', [], deps([root + '\\claude.cmd', root + '\\claude.exe']))).toEqual({ command: root + '\\claude.EXE', args: [] });
  });
  test('PATHEXT의 같은 종류 안 순서와 대소문자 없는 환경 키를 따른다', () => {
    const options = deps([root + '\\claude.exe', root + '\\claude.com', root + '\\claude.cmd'], '',
      { Path: root, Pathext: '.CMD;.EXE;.COM' });
    expect(resolveCommand('claude', [], options).command).toBe(root + '\\claude.EXE');
  });
  test.each([true, false])('npm 셈을 node로 실행한다 (로컬 node: %s)', local => {
    const node = local ? root + '\\node.exe' : 'C:\\node\\node.EXE';
    const args = ['-p', 'a & b', '한글'];
    expect(resolveCommand('claude', args, deps([root + '\\claude.cmd', node])))
      .toEqual({ command: node, args: [script, ...args] });
  });
  test('옛 npm 셈의 %~dp0 경로를 읽는다', () => {
    expect(resolveCommand('claude', ['x'], deps([root + '\\claude.cmd', root + '\\node.exe'],
      '@IF EXIST "%~dp0\\node.exe" (\r\n  "%~dp0\\node.exe" "%~dp0\\node_modules\\x\\cli.js" %*\r\n) ELSE (\r\n  node "%~dp0\\node_modules\\x\\cli.js" %*\r\n)')))
      .toEqual({ command: root + '\\node.exe', args: [root + '\\node_modules\\x\\cli.js', 'x'] });
  });
  test('셈 대상이 exe이면 node 없이 직접 실행한다', () => {
    expect(resolveCommand('claude', ['x'], deps([root + '\\claude.cmd'], '@"%~dp0\\node_modules\\x\\cli.exe" %*')))
      .toEqual({ command: root + '\\node_modules\\x\\cli.exe', args: ['x'] });
  });
  test.each(['.cmd', '.bat'])('일반 배치 %s는 EWINSHIM이다', ext => {
    expect(() => resolveCommand('claude', [], deps([root + '\\claude' + ext], '@echo hello'))).toThrow(expect.objectContaining({ code: 'EWINSHIM' }));
  });
  test('node가 없으면 ENOENT이다', () => {
    expect(() => resolveCommand('claude', [], deps([root + '\\claude.cmd']))).toThrow(expect.objectContaining({ code: 'ENOENT' }));
  });
  test('못 찾으면 원래 이름과 인자를 돌려준다', () => {
    expect(resolveCommand('claude', ['x'], deps([]))).toEqual({ command: 'claude', args: ['x'] });
  });
  test.each(['C:\\other\\claude.exe', 'other/claude', 'claude.exe'])('명시 경로·확장자 %s는 한 파일만 확인한다', bin => {
    const checked: string[] = [];
    expect(resolveCommand(bin, [], { platform: 'win32', exists: path => { checked.push(path); return false; } })).toEqual({ command: bin, args: [] });
    expect(checked).toEqual([bin]);
  });
  test('상대 경로 명령은 넘긴 cwd 기준으로 찾는다', () => {
    expect(resolveCommand('bin\\server.exe', ['x'], { ...deps(['C:\\plug\\.run\\bin\\server.exe']), cwd: 'C:\\plug\\.run' }))
      .toEqual({ command: 'C:\\plug\\.run\\bin\\server.exe', args: ['x'] });
  });
  test('Node 설치본의 npx.cmd 는 딸린 npx-cli.js 를 node 로 실행한다', () => {
    const dir = 'C:\\node';
    expect(resolveCommand('npx', ['-y', 'pkg'], deps([dir + '\\npx.cmd', dir + '\\node.exe', dir + '\\node_modules\\npm\\bin\\npx-cli.js'],
      '@ECHO OFF\r\nSET "NPX_CLI_JS=%~dp0\\node_modules\\npm\\bin\\npx-cli.js"\r\n"%NODE_EXE%" "%NPX_CLI_JS%" %*\r\n', { PATH: dir })))
      .toEqual({ command: dir + '\\node.exe', args: [dir + '\\node_modules\\npm\\bin\\npx-cli.js', '-y', 'pkg'] });
  });
  test('npm 모양의 echo는 실행 대상으로 받아들이지 않는다', () => {
    expect(() => resolveCommand('claude', [], deps([root + '\\claude.cmd'], '@echo "%dp0%\\node_modules\\x\\cli.js" %*')))
      .toThrow(expect.objectContaining({ code: 'EWINSHIM' }));
  });
});

describe('cliEnv', () => {
  const keys = ['HOME', 'USER', 'LOGNAME', 'USERPROFILE', 'PATH', 'SystemRoot', 'TMPDIR', 'TEMP', 'LANG', 'LC_ALL', 'XDG_CONFIG_HOME',
    'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy', 'NODE_EXTRA_CA_CERTS'];
  const extra = ['PATHEXT', 'TMP', 'APPDATA', 'LOCALAPPDATA', 'ProgramData', 'ProgramFiles', 'SystemDrive', 'windir', 'ComSpec', 'USERNAME', 'CLAUDE_CODE_GIT_BASH_PATH'];
  const source = Object.fromEntries([...keys, ...extra, 'SECRET'].map(key => [key, key]));
  test('비 Windows의 기존 허용 목록과 같다', () => {
    expect(cliEnv(source, 'darwin')).toEqual(Object.fromEntries(keys.map(key => [key, key])));
  });
  test('Windows 허용 키만 추가하고 없는 값은 넣지 않는다', () => {
    expect(cliEnv(source, 'win32')).toEqual(Object.fromEntries([...keys, ...extra].map(key => [key, key])));
    expect(cliEnv({ Path: root, systemroot: 'C:\\Windows' }, 'win32')).toEqual({ PATH: root, SystemRoot: 'C:\\Windows' });
    expect(cliEnv({}, 'win32')).toEqual({});
  });
});

test('onPath는 Windows PATHEXT 파일을 확인하고 셈을 실행·해석하지 않는다', async () => {
  expect(await onPath('claude', deps([root + '\\claude.cmd'], 'unrecognized'))).toBe(true);
  expect(await onPath('claude', deps([]))).toBe(false);
  expect(await onPath('C:\\other\\claude.exe', deps(['C:\\other\\claude.exe']))).toBe(true);
});
