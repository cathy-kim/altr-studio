import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { appendUpdateLog, installLocation, manifestSigningPayload, prepareUpdate, readSwapFailures, swapScript, SWAP_STATUS_FILE, UpdateStageError } from './app-update.ts';

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const pair = generateKeyPairSync('ed25519');
const publicKey = pair.publicKey.export({ format: 'jwk' }).x as string;
const bytes = Buffer.from('dmg-bytes');
const body = { version: '0.7.0', file: 'ALTR-Studio-0.7.0-arm64.dmg', sha256: sha(bytes) };
const update = { ...body, signature: sign(null, manifestSigningPayload(body), pair.privateKey).toString('base64url'), url: 'https://example.invalid/x.dmg', installable: true };
const download = (async () => new Response(bytes)) as unknown as typeof fetch;
const exe = (bundle: string) => join(bundle, 'Contents/MacOS/ALTR Studio');
// 앱이 스스로 바꿔 끼우는 갱신은 macOS 의 .app 번들(hdiutil·codesign·ditto·/bin/bash)만 한다. Windows 는 installable 이 false 라
// 내려받기 페이지로 보내므로 이 경로를 타지 않고, 번들 경로(…/Contents/MacOS)도 POSIX 구분자로 찾는다. 그래서 Windows 에서는 건너뛴다.
const macBundleOnly = process.platform === 'win32';

describe('installLocation', () => {
  it.skipIf(macBundleOnly)('is dmg when the app runs from a mounted disk image', async () => {
    const readOnly = async () => { throw Object.assign(new Error('EROFS: read-only file system'), { code: 'EROFS' }); };
    await expect(installLocation(exe('/Volumes/ALTR Studio/ALTR Studio.app'), readOnly)).resolves.toBe('dmg');
  });
  it.skipIf(macBundleOnly)('is ok on a writable external volume (only a read-only mounted image counts as dmg)', async () => {
    await expect(installLocation(exe('/Volumes/External/Applications/ALTR Studio.app'), async () => {})).resolves.toBe('ok');
  });
  it.skipIf(macBundleOnly)('is translocated when macOS runs a quarantined copy from a read-only spot', async () => {
    await expect(installLocation(exe('/private/var/folders/ab/cd/T/AppTranslocation/0A1B-2C3D/d/ALTR Studio.app'))).resolves.toBe('translocated');
  });
  it.skipIf(macBundleOnly)('is ok when the folder holding the bundle is writable', async () => {
    const root = mkdtempSync(join(tmpdir(), 'oc-loc-'));
    await expect(installLocation(exe(join(root, 'ALTR Studio.app')))).resolves.toBe('ok');
  });
  it.skipIf(macBundleOnly)('is unwritable when the folder holding the bundle cannot be written', async () => {
    const denied = async () => { throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' }); };
    await expect(installLocation(exe('/Applications/ALTR Studio.app'), denied)).resolves.toBe('unwritable');
  });
  it('is no-bundle outside an .app bundle', async () => {
    await expect(installLocation('/usr/local/bin/electron')).resolves.toBe('no-bundle');
    await expect(installLocation('C:\\Program Files\\ALTR Studio\\ALTR Studio.exe')).resolves.toBe('no-bundle');
  });
});

describe.skipIf(macBundleOnly)('prepareUpdate stages', () => {
  const stageOf = async (ports: Partial<Parameters<typeof prepareUpdate>[1]> & { exePath: string }) => {
    const root = mkdtempSync(join(tmpdir(), 'oc-stage-'));
    let fetched = 0;
    const error = await prepareUpdate(update, {
      publicKey, pid: 1, tmp: root, spawnDetached: () => {},
      fetch: (async (...args: Parameters<typeof fetch>) => { fetched++; return download(...args); }) as typeof fetch,
      run: async (_file, args) => { const mount = args[args.indexOf('-mountpoint') + 1] ?? ''; mkdirSync(join(mount, 'ALTR Studio.app'), { recursive: true }); return ''; },
      ...ports,
    }).then(() => null, (cause: unknown) => cause);
    return { error: error as UpdateStageError | null, fetched, root };
  };

  it('stops at the location stage before downloading anything when run from a dmg', async () => {
    const { error, fetched } = await stageOf({ exePath: exe('/Volumes/ALTR Studio/ALTR Studio.app'), canWrite: async () => { throw new Error('EROFS: read-only file system'); } });
    expect(error).toBeInstanceOf(UpdateStageError);
    expect(error?.stage).toBe('location');
    expect(error?.location).toBe('dmg');
    expect(fetched).toBe(0);
  });

  it('tags a download failure with the download stage and keeps the original message', async () => {
    const root = mkdtempSync(join(tmpdir(), 'oc-stage-'));
    const { error } = await stageOf({ exePath: exe(join(root, 'ALTR Studio.app')), fetch: (async () => new Response(null, { status: 502 })) as unknown as typeof fetch });
    expect(error?.stage).toBe('download');
    expect(error?.message).toBe('download failed: 502');
  });

  it('tags a network error thrown by fetch with the download stage', async () => {
    const root = mkdtempSync(join(tmpdir(), 'oc-stage-'));
    const { error } = await stageOf({ exePath: exe(join(root, 'ALTR Studio.app')), fetch: (async () => { throw new TypeError('net::ERR_CONNECTION_RESET'); }) as unknown as typeof fetch });
    expect(error?.stage).toBe('download');
    expect(error?.message).toContain('ERR_CONNECTION_RESET');
  });

  it('tags a failed mount with the mount stage', async () => {
    const root = mkdtempSync(join(tmpdir(), 'oc-stage-'));
    const { error } = await stageOf({ exePath: exe(join(root, 'ALTR Studio.app')), run: async () => { throw new Error('hdiutil: attach failed - no mountable file systems'); } });
    expect(error?.stage).toBe('mount');
    expect(error?.message).toContain('no mountable file systems');
  });

  it('tags a signature check failure on the new app with the verify stage', async () => {
    const root = mkdtempSync(join(tmpdir(), 'oc-stage-'));
    const { error } = await stageOf({
      exePath: exe(join(root, 'ALTR Studio.app')),
      run: async (file, args) => {
        if (file === 'hdiutil') { const mount = args[args.indexOf('-mountpoint') + 1] ?? ''; if (args[0] === 'attach') mkdirSync(join(mount, 'ALTR Studio.app'), { recursive: true }); return ''; }
        if (file === 'codesign' && args[0] === '-dv') return args[2]?.includes('/mount/') ? 'TeamIdentifier=ZZZZZZZZZZ\n' : 'TeamIdentifier=YYYYYYYYYY\n';
        return '';
      },
    });
    expect(error?.stage).toBe('verify');
    expect(error?.message).toBe('signature mismatch: ZZZZZZZZZZ');
  });

  it('a successful run still creates the swap script (stages do not change the happy path)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'oc-stage-'));
    let script = '';
    const { error } = await stageOf({ exePath: exe(join(root, 'ALTR Studio.app')), tmp: root, spawnDetached: path => { script = path; } });
    expect(error).toBeNull();
    expect(readFileSync(script, 'utf8')).toContain('ditto');
    expect(readdirSync(root).some(n => n.startsWith('opencharacter-update-'))).toBe(true);
  });
});

describe('appendUpdateLog', () => {
  it('appends one JSON line per event under logs/update.log', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'oc-log-'));
    await appendUpdateLog(dir, { event: 'update.install_failed', from: '0.6.13', to: '0.6.15', stage: 'location', message: 'dmg' }, () => '2026-11-28T00:00:00.000Z');
    await appendUpdateLog(dir, { event: 'update.check_failed', from: '0.6.13', message: 'x' }, () => '2026-11-28T00:00:01.000Z');
    const lines = readFileSync(join(dir, 'logs', 'update.log'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
    expect(lines).toEqual([
      { ts: '2026-11-28T00:00:00.000Z', event: 'update.install_failed', from: '0.6.13', to: '0.6.15', stage: 'location', message: 'dmg' },
      { ts: '2026-11-28T00:00:01.000Z', event: 'update.check_failed', from: '0.6.13', message: 'x' },
    ]);
  });
  it('never throws when the log cannot be written', async () => {
    await expect(appendUpdateLog('/dev/null/not-a-dir', { event: 'update.check_failed', message: 'x' })).resolves.toBeUndefined();
  });
});

describe.skipIf(macBundleOnly)('swap result is recorded and read on the next launch', () => {
  const setup = () => {
    const root = mkdtempSync(join(tmpdir(), 'oc-swapstat-'));
    const dir = join(root, 'opencharacter-update-abc'); mkdirSync(dir);
    const target = join(root, 'Apps', 'ALTR Studio.app'); mkdirSync(target, { recursive: true }); writeFileSync(join(target, 'v'), 'old');
    const source = join(root, 'Mount', 'ALTR Studio.app');
    const bin = join(root, 'bin'); mkdirSync(bin);
    for (const name of ['open', 'hdiutil']) writeFileSync(join(bin, name), '#!/bin/bash\nexit 0\n', { mode: 0o755 });
    // ditto 는 macOS 에만 있다. 다른 OS(공개 리포 CI 의 리눅스)에서는 같은 복사를 cp -R 로 흉내 내 스왑 스크립트를 그대로 검사한다.
    if (process.platform !== 'darwin') writeFileSync(join(bin, 'ditto'), '#!/bin/bash\nexec cp -R "$1" "$2"\n', { mode: 0o755 });
    const p = { pid: 999_999_9, source, target, backup: join(dir, 'previous.app'), failed: join(dir, 'failed.app'), mountPoint: join(root, 'Mount'), status: join(dir, SWAP_STATUS_FILE) };
    const run = (extraBin?: Record<string, string>) => {
      for (const [name, body] of Object.entries(extraBin ?? {})) writeFileSync(join(bin, name), body, { mode: 0o755 });
      const path = join(root, 'swap.sh'); writeFileSync(path, swapScript(p));
      execFileSync('/bin/bash', [path], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
    };
    return { root, dir, p, run };
  };

  it('writes ok after a successful swap and reports nothing next time', async () => {
    const { root, p, run } = setup();
    mkdirSync(p.source, { recursive: true }); writeFileSync(join(p.source, 'v'), 'new');
    run();
    expect(readFileSync(p.status, 'utf8').trim()).toBe('ok');
    expect(readFileSync(join(p.target, 'v'), 'utf8')).toBe('new');
    await expect(readSwapFailures({ tmp: root })).resolves.toEqual([]);
  });

  it('writes copy_failed when ditto fails, and the next launch reports it exactly once', async () => {
    const { root, dir, p, run } = setup(); // source 가 없어 ditto 가 실패한다
    run();
    expect(readFileSync(join(p.target, 'v'), 'utf8')).toBe('old');
    await expect(readSwapFailures({ tmp: root })).resolves.toEqual([{ dir, status: 'copy_failed' }]);
    await expect(readSwapFailures({ tmp: root })).resolves.toEqual([]);
  });

  it('writes rename_failed and restores the old bundle when the final rename is refused', async () => {
    const { root, dir, p, run } = setup();
    mkdirSync(p.source, { recursive: true }); writeFileSync(join(p.source, 'v'), 'new');
    // 두 번째 mv(새 번들을 제자리로)만 거절하는 mv(macOS 앱 관리 권한 거부 흉내)
    run({ mv: `#!/bin/bash\ncase "$1" in *.updating) exit 1;; esac\nexec /bin/mv "$@"\n` });
    expect(readFileSync(join(p.target, 'v'), 'utf8')).toBe('old');
    await expect(readSwapFailures({ tmp: root })).resolves.toEqual([{ dir, status: 'rename_failed' }]);
  });

  it('skips folders without a status file (made by older versions or still swapping)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'oc-swapstat-'));
    mkdirSync(join(root, 'opencharacter-update-old'));
    await expect(readSwapFailures({ tmp: root })).resolves.toEqual([]);
    expect(existsSync(join(root, 'opencharacter-update-old'))).toBe(true);
  });
});
