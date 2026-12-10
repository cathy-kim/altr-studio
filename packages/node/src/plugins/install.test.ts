import { generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildOcplugin, deterministicZip, getLocale, setLocale, signingPayload, type PluginManifest } from '@opencharacter/core/studio';
import { zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { createPluginManager } from './install.ts';
import { PluginStore } from './store.ts';
// Windows 에는 POSIX 권한 비트가 없어 Node 가 쓰기 가능한 파일·폴더를 늘 0o666 으로 보고한다(소유자 한정은 사용자 프로필 폴더 ACL 이 맡는다). 거기서는 읽기 전용이 아닌지만 본다.
const OWNER_ONLY = process.platform === 'win32' ? 0o666 : 0o600;

const skill = 'skills/example/SKILL.md';
const bytes = Buffer.from('---\nname: example\ndescription: Example\n---\nhello');
const manifest: PluginManifest = {
  manifestVersion: 1, id: 'example', version: '1.0.0', name: 'Example', command: '/example',
  contains: { skills: [skill], mcp: [] }, chat: false, runs_on: ['desktop'],
  permissions: { fs: { read: ['plugin:**'], write: [] }, net: ['example.com'], accounts: [], cost: 'subscription', adult: false },
  tools: [], price: { mode: 'free' }, license: 'personal', author: { id: 'example', name: 'Example' },
};
const consent = manifest.permissions;

test('설치 미리보기는 검증한 꾸러미의 해당 언어판을 쓰며 동의 대상은 하나다', async () => {
  const manager = createPluginManager({ confirmStdio: async () => false, store });
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  await store.importTrustedKeys([{ kid: 'market', scope: 'prod', publicKey: publicKey.export({ format: 'jwk' }).x! }]);
  const files = [{ path: skill, bytes }, { path: 'skills/example/SKILL.ja.md', bytes: Buffer.from('---\nname: example\ndescription: 執筆\n---\n原稿を読む。') }];
  const { manifest: edition } = await buildOcplugin({ manifest: { ...manifest, name: '작가 도우미', listing: { description: '집필을 돕습니다.' },
    locales: { ja: { name: '執筆アシスタント', description: '執筆をお手伝いします。' } } }, files });
  edition.signature = { alg: 'ed25519', keyId: 'market', sig: sign(null, signingPayload(edition), privateKey).toString('base64url') };
  const { zip } = await buildOcplugin({ manifest: edition, files, origin: 'market' });
  const installer = manager.fromSource(async () => ({ zip, origin: 'market' }));
  const src = { market: manifest.id };
  const original = getLocale();
  try {
    setLocale('ko');
    const ko = await installer.inspect(src);
    expect(ko).toMatchObject({ title: '작가 도우미', description: '집필을 돕습니다.', trust: 'verified' });
    setLocale('ja');
    expect(await installer.inspect(src)).toMatchObject({ title: '執筆アシスタント', description: '執筆をお手伝いします。', target: ko.target });
    expect((await installer.install(src, ko.permissions, ko.target)).id).toBe(manifest.id);
  } finally { setLocale(original); }
});
const bundle = (overrides: Partial<PluginManifest> = {}) => buildOcplugin({ manifest: { ...manifest, ...overrides }, files: [{ path: skill, bytes }] });
let home: string;
let store: PluginStore;
beforeEach(() => { home = realpathSync(mkdtempSync(join(tmpdir(), 'oc-install-'))); store = new PluginStore(home); });
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe('설치', () => {
  test('검사와 동의를 거친 새 내장 버전으로 교체하고 이전 설치와 다운그레이드를 차단한다', async () => {
    const manager = createPluginManager({ confirmStdio: async () => false, store });
    const install = async (version: string) => {
      const { zip } = await bundle({ version });
      const target = (await manager.inspectBundled(zip)).target;
      return manager.installBundled(zip, consent, target);
    };
    const old = await install('1.9.0');
    await manager.setEnabled(old.id, false);
    const newer = await install('1.10.0');
    expect(newer.enabled).toBe(false);
    expect(existsSync(old.dir)).toBe(false);
    await expect(install('1.9.0')).rejects.toThrow();
    expect((await manager.list()).map(p => p.version)).toEqual(['1.10.0']);
  });
  test('최소 읽기 권한을 유지하고 선택한 쓰기·네트워크·실행 범위만 저장한다', async () => {
    const manager = createPluginManager({ confirmStdio: async () => true, store, developerMode: true });
    const permissions = { ...consent, fs: { ...consent.fs, write: ['pack:**'] } };
    const { zip } = await bundle({ permissions });
    const installer = manager.fromSource(async () => ({ zip, origin: 'file' }));
    const src = { file: 'chosen' };
    const preview = await installer.inspect(src);
    const granted = { ...consent, net: [] };
    await expect(installer.install(src, { ...granted, fs: { read: [], write: [] } }, preview.target)).rejects.toThrow(/consent/);
    const scope = { provider: 'chatgpt' as const, packId: 'my-story' };
    await expect(installer.install(src, granted, preview.target, scope)).resolves.toMatchObject({ granted, scope });
    expect((await manager.forRun(manifest.id)).granted).toEqual(granted);
  });
  test('동의한 버전이나 내용이 달라지면 게시 전에 거절한다', async () => {
    const manager = createPluginManager({ confirmStdio: async () => false, store });
    let zip = (await bundle()).zip;
    const source = { skillUrl: 'https://example.com/skill' };
    const installer = manager.fromSource(async () => ({ zip, origin: 'file' }));
    const preview = await installer.inspect(source);
    expect(preview).toMatchObject({ permissions: consent, version: '1.0.0', trust: 'local-unsigned' });
    zip = (await buildOcplugin({ manifest, files: [{ path: skill, bytes: Buffer.concat([bytes, Buffer.from(' changed')]) }] })).zip;
    await expect(installer.install(source, consent, preview.target)).rejects.toThrow('INSTALL_TARGET_CHANGED');
    zip = (await bundle({ version: '2.0.0' })).zip;
    await expect(installer.install(source, consent, preview.target)).rejects.toThrow('INSTALL_TARGET_CHANGED');
    expect(await manager.list()).toEqual([]);
    const updated = await installer.inspect(source);
    expect(updated.target.digest).not.toBe(preview.target.digest);
    await expect(installer.install(source, updated.permissions, updated.target)).resolves.toMatchObject({ version: '2.0.0' });
  });

  test('임시 폴더에서 게시하고 켜기·끄기·권한 회수·제거를 저장한다', async () => {
    const manager = createPluginManager({ confirmStdio: async () => false, store });
    const plugin = await manager.install((await bundle()).zip, 'file', consent);
    const dir = join(home, 'plugins', 'example@1.0.0');
    expect(plugin).toMatchObject({ dir, enabled: true, trust: 'local-unsigned', granted: consent });
    expect(readFileSync(join(dir, skill))).toEqual(bytes);
    expect(readdirSync(join(home, 'plugins', '.staging'))).toEqual([]);
    expect(statSync(join(home, 'plugins', 'state.json')).mode & 0o777).toBe(OWNER_ONLY);
    await manager.setEnabled('example', false);
    await expect(manager.forRun('example')).rejects.toThrow(/disabled/);
    await manager.setEnabled('example', true);
    await Promise.all([manager.revoke('example', { net: consent.net }), manager.revoke('example', { fs: consent.fs })]);
    expect((await createPluginManager({ confirmStdio: async () => false, store: new PluginStore(home) }).forRun('example')).granted)
      .toEqual({ ...consent, net: [], fs: { read: [], write: [] } });
    await manager.remove('example');
    expect(await manager.list()).toEqual([]);
    expect(existsSync(dir)).toBe(false);
  });

  test('zip-slip·symlink·항목 초과를 거절하고 상태와 외부 파일을 만들지 않는다', async () => {
    const manager = createPluginManager({ confirmStdio: async () => false, store });
    const inputs = [
      [deterministicZip({ '../sentinel': bytes }), /경로/],
      [zipSync({ link: [bytes, { os: 3, attrs: 0o120777 * 65536 }] }), /링크/],
      [deterministicZip(Object.fromEntries(Array.from({ length: 2001 }, (_, i) => [String(i), new Uint8Array()]))), /항목/],
    ] as const;
    for (const [zip, reason] of inputs) await expect(manager.install(zip, 'file', consent)).rejects.toThrow(reason);
    expect(await manager.list()).toEqual([]);
    expect(existsSync(join(home, 'sentinel'))).toBe(false);
  });

  test('서명·권한·출처를 게시 전에 확인한다', async () => {
    const manager = createPluginManager({ confirmStdio: async () => false, store });
    const stdio = await bundle({ contains: { skills: [], mcp: [{ id: 'local', transport: 'stdio', command: 'node', args: [] }] } });
    await expect(manager.install(stdio.zip, 'file', consent)).rejects.toThrow(/local-mcp/);
    const { zip } = await bundle();
    await expect(manager.install(zip, 'market', consent)).rejects.toThrow(/missing_signature/);
    await expect(manager.install(zip, 'file', { ...consent, net: ['other.example'] })).rejects.toThrow(/consent/);
    expect(await manager.list()).toEqual([]);
  });

  test('동시 설치 중 한 번만 게시하며 미래 상태 버전은 보존한다', async () => {
    const manager = createPluginManager({ confirmStdio: async () => false, store });
    const { zip } = await bundle();
    const attempts = await Promise.allSettled([manager.install(zip, 'file', consent), manager.install(zip, 'file', consent)]);
    expect(attempts.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    const path = join(home, 'plugins', 'state.json');
    const future = JSON.stringify({ version: 2, plugins: await manager.list(), newField: true });
    writeFileSync(path, future);
    expect(await manager.list()).toHaveLength(1);
    await expect(manager.remove('example')).rejects.toThrow(/version/);
    expect(readFileSync(path, 'utf8')).toBe(future);
    expect(existsSync(join(home, 'plugins', 'example@1.0.0', skill))).toBe(true);
  });

  test('staging 디렉터리 링크를 따라가지 않는다', async () => {
    const dest = join(home, 'other');
    mkdirSync(dest);
    mkdirSync(join(home, 'plugins'), { recursive: true });
    symlinkSync(dest, join(home, 'plugins', '.staging'));
    await expect(createPluginManager({ confirmStdio: async () => false, store }).install((await bundle()).zip, 'file', consent)).rejects.toThrow();
    expect(readdirSync(dest)).toEqual([]);
  });

  test('게시 후 상태 저장 실패 시 설치를 되돌리고 재시도할 수 있다', async () => {
    class FailingStore extends PluginStore {
      override saveState() {
        expect(existsSync(join(this.root, 'example@1.0.0', skill))).toBe(true);
        throw new Error('write failed');
      }
    }
    const { zip } = await bundle();
    await expect(createPluginManager({ confirmStdio: async () => false, store: new FailingStore(home) }).install(zip, 'file', consent)).rejects.toThrow('write failed');
    expect(existsSync(join(store.root, 'example@1.0.0'))).toBe(false);
    expect(readdirSync(join(store.root, '.staging'))).toEqual([]);
    await expect(createPluginManager({ confirmStdio: async () => false, store }).install(zip, 'file', consent)).resolves.toMatchObject({ enabled: true });
  });

  test('설치된 stdio 선언으로만 실행하고 비활성 상태를 재확인한다', async () => {
    const manager = createPluginManager({ confirmStdio: async () => true, store, developerMode: true });
    const server = { id: 'fixture', transport: 'stdio' as const, command: process.execPath, args: ['-e', 'process.stdin.resume()'] };
    const { zip } = await bundle({ contains: { skills: [], mcp: [server] } });
    await manager.install(zip, 'file', consent);
    await expect(manager.openStdio('example', 'unregistered')).rejects.toThrow(/server/);
    await (await manager.openStdio('example', 'fixture')).close();
    await manager.setEnabled('example', false);
    await expect(manager.openStdio('example', 'fixture')).rejects.toThrow(/disabled/);
    await manager.setEnabled('example', true);
    await manager.revoke('example', { net: consent.net });
    await expect(manager.openStdio('example', 'fixture')).rejects.toThrow(/revoked/);
  });

  test('stdio 플러그인은 확인 콜백이 승인해야만 설치되고, 콜백은 명령과 인자를 그대로 받는다', async () => {
    const server = { id: 'fixture', transport: 'stdio' as const, command: 'node', args: ['-e', 'x'] };
    const { zip } = await bundle({ contains: { skills: [], mcp: [server] } });
    const seen: unknown[] = [];
    const deny = createPluginManager({ store, developerMode: true, confirmStdio: async info => { seen.push(info); return false; } });
    await expect(deny.install(zip, 'file', consent)).rejects.toThrow();
    expect(await deny.list()).toEqual([]);
    expect(seen).toEqual([{ pluginId: 'example', name: 'Example', commands: [{ command: 'node', args: ['-e', 'x'] }] }]);
    const allow = createPluginManager({ store, developerMode: true, confirmStdio: async () => true });
    expect((await allow.install(zip, 'file', consent)).id).toBe('example');
  });

  test('stdio 가 없는 플러그인에는 확인을 묻지 않는다', async () => {
    let asked = 0;
    const manager = createPluginManager({ store, confirmStdio: async () => { asked += 1; return false; } });
    await manager.install((await bundle()).zip, 'file', consent);
    expect(asked).toBe(0);
  });

  test('설치 영수증과 달라진 manifest는 실행 전에 거절한다', async () => {
    const manager = createPluginManager({ confirmStdio: async () => false, store });
    const entry = await manager.install((await bundle()).zip, 'file', consent);
    const path = join(entry.dir, 'plugin.json');
    const changed = JSON.parse(readFileSync(path, 'utf8'));
    changed.name = 'Changed after installation';
    writeFileSync(path, JSON.stringify(changed));
    await expect(manager.forRun(entry.id)).rejects.toThrow(/manifest/);
  });

});
