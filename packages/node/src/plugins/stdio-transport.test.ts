import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMcpClient, request } from '@opencharacter/core/studio';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createStdioTransport } from './stdio-transport.ts';
// Windows 에는 POSIX 권한 비트가 없어 Node 가 쓰기 가능한 파일·폴더를 늘 0o666 으로 보고한다(소유자 한정은 사용자 프로필 폴더 ACL 이 맡는다). 거기서는 읽기 전용이 아닌지만 본다.
const OWNER_ONLY_DIR = process.platform === 'win32' ? 0o666 : 0o700;

// libuv(src/win/process.c required_vars)가 Windows 자식 프로세스에 늘 채우는 변수.
const WINDOWS_REQUIRED_ENV = ['HOMEDRIVE', 'HOMEPATH', 'LOGONSERVER', 'SYSTEMDRIVE', 'SYSTEMROOT', 'TEMP', 'USERDOMAIN', 'USERNAME', 'USERPROFILE', 'WINDIR'];
let plugin: string;
beforeEach(() => { plugin = realpathSync(mkdtempSync(join(tmpdir(), 'stdio-'))); });
afterEach(() => rmSync(plugin, { recursive: true, force: true }));
const server = `
  require('node:readline').createInterface({input: process.stdin}).on('line', line => {
    const msg = JSON.parse(line);
    if (msg.id === undefined) return;
    const result = msg.method === 'initialize'
      ? {protocolVersion: msg.params.protocolVersion, serverInfo: {name:'fixture'}}
      : {cwd:process.cwd(), env:process.env};
    process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:msg.id,result}) + '\\n');
  });
`;
const start = (script = server) => createStdioTransport({ command: process.execPath, args: ['-e', script],
  cwd: join(plugin, '.run'), spawn, env: { PATH: '/usr/bin:/bin', LANG: 'C', HOME: plugin, OTHER: 'excluded' } });

test('stdio MCP가 실제 자식과 왕복하고 .run과 허용한 환경만 전달한다', async () => {
  const transport = start();
  try {
    expect((await createMcpClient(transport).initialize()).serverInfo.name).toBe('fixture');
    const [first, second] = await Promise.all([transport.send(request(2, 'inspect')), transport.send(request(3, 'inspect'))]);
    const cwd = join(plugin, '.run');
    expect(first?.result).toMatchObject({ cwd, env: { HOME: cwd, LANG: 'C', PATH: '/usr/bin:/bin' } });
    const keys = Object.keys((first?.result as {env: object}).env).filter(key => key !== '__CF_USER_TEXT_ENCODING').sort();
    if (process.platform === 'win32') {
      // Windows 의 libuv 는 넘긴 환경에 없는 필수 변수(HOMEDRIVE·USERPROFILE·TEMP 등)를 부모 환경에서 채워 넣는다. 그 목록과 우리가 넘기는 PATHEXT·SystemRoot 밖의 값(OTHER)은 없어야 한다.
      const allowed = ['HOME', 'LANG', 'PATH', 'PATHEXT', 'SYSTEMROOT', ...WINDOWS_REQUIRED_ENV];
      expect(keys).toEqual(expect.arrayContaining(['HOME', 'LANG', 'PATH']));
      expect(keys.filter(key => !allowed.includes(key.toUpperCase()))).toEqual([]);
    } else expect(keys).toEqual(['HOME', 'LANG', 'PATH']);
    expect(second?.id).toBe(3);
    expect(statSync(cwd).mode & 0o777).toBe(OWNER_ONLY_DIR);
  } finally { await transport.close(); }
  await expect(transport.send(request(4, 'ping'))).rejects.toThrow();
});

test('stdio 응답 대기 중 취소와 자식 종료를 전파한다', async () => {
  const transport = start('process.stdin.resume()');
  try {
    const controller = new AbortController();
    const pending = transport.send(request(1, 'ping'), controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    const stopped = expect(transport.send(request(2, 'ping'))).rejects.toThrow();
    await transport.close();
    await stopped;
  } finally { await transport.close(); }
});

test.each(['initialize', 'tools/list'])('%s 응답을 기다릴 때 취소하면 stdio 프로세스가 종료된다', async stage => {
  const marker = join(plugin, '.run', 'waiting');
  const script = server.replace('const result =', `if (msg.method === ${JSON.stringify(stage)}) {
    require('node:fs').writeFileSync('waiting', '1'); return;
  } const result =`);
  let closed = false;
  const client = createMcpClient(createStdioTransport({
    command: process.execPath, args: ['-e', script], cwd: join(plugin, '.run'), env: {},
    onStart: () => () => { closed = true; },
  }));
  const controller = new AbortController();
  const operation = (async () => {
    await client.initialize(controller.signal);
    await client.listTools(controller.signal);
  })();
  const result = operation.then(() => 'completed', (error: Error) => error.name);
  try {
    await vi.waitFor(() => expect(existsSync(marker)).toBe(true));
    controller.abort();
    await vi.waitFor(() => expect(closed).toBe(true));
    expect(await result).toBe('AbortError');
  } finally { await client.close(); }
});

test('stdio 격리 cwd가 링크면 자식을 시작하지 않는다', async () => {
  const other = join(plugin, 'other');
  mkdirSync(other);
  symlinkSync(other, join(plugin, '.run'));
  await expect(async () => { const t = start(); try { await t.send(request(1, 'ping')); } finally { await t.close(); } }).rejects.toThrow();
});
