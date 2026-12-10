import { createHash, createPublicKey, verify } from 'node:crypto';
import { spawn as nodeSpawn, execFile } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { access, appendFile, constants, lstat, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

/**
 * 앱 업데이트. 공개 릴리스 저장소에서 플랫폼·아키텍처별 매니페스트(버전·파일·sha256)를 확인한다.
 * macOS arm64 는 latest-mac.json, x64 는 latest-mac-x64.json 을 읽고 dmg 해시를 확인한 뒤 번들을 교체하고 다시 연다.
 * Windows 는 latest-win-x64.json 또는 latest-win-arm64.json 을 읽고 알림과 다운로드 페이지 열기만 제공한다.
 * 그 밖의 플랫폼·아키텍처에서는 업데이트를 확인하지 않는다.
 * 저장소는 빌드 값(OC_RELEASES_REPO)으로 고정한다. 값이 없는 빌드는 업데이트를 확인하지 않는다.
 *
 * 출처 검증: 매니페스트(버전·파일·sha256·notes)는 오프라인 ed25519 키로 서명돼 `signature` 필드에 들어 있고,
 * 앱은 빌드에 박힌 공개키(OC_UPDATE_PUBLIC_KEY)로 검증한 뒤에만 받는다. 릴리스 저장소 쓰기 토큰이 털려도 개인키 없이는 통과하지 못한다.
 * 순서: 서명 검증 → dmg 다운로드·sha256 → 마운트 → 바꿔 끼우기 스크립트(quarantine 제거 포함) 생성. 앞 단계가 실패하면 뒤는 만들지도 않는다.
 */
/** 빌드 시 electron-vite define 으로 주입되는 업데이트 서명 공개키(ed25519 raw 32바이트, base64url). 비면 업데이트를 끈다. */
declare const __BUILD_UPDATE_PUBLIC_KEY__: string;

/** 업데이트 공개키. 주입이 없거나 비면 빈 문자열(= 업데이트 비활성, FAIL CLOSED). 개발 환경(미패키징)에서는 env 로 덮어쓸 수 있다. */
export function getUpdatePublicKey(isPackaged = true): string {
  if (!isPackaged && process.env.OC_UPDATE_PUBLIC_KEY) return process.env.OC_UPDATE_PUBLIC_KEY.trim();
  try {
    return typeof __BUILD_UPDATE_PUBLIC_KEY__ === 'string' ? __BUILD_UPDATE_PUBLIC_KEY__.trim() : '';
  } catch {
    return '';
  }
}

/** 서명 누락·불일치·형식 오류. 호출자가 사용자에게 보여 주고 업데이트를 멈춘다. */
export class UpdateSignatureError extends Error {
  constructor(message: string) { super(message); this.name = 'UpdateSignatureError'; }
}

/** 서명 대상 바이트. 업데이트 목록에 서명하는 릴리스 스크립트와 글자 하나까지 같아야 한다. */
export function manifestSigningPayload(m: { version: string; file: string; sha256: string; notes?: string }): Buffer {
  return Buffer.from(['opencharacter-update/v1', m.version, m.file, m.sha256, m.notes ?? ''].join('\n'), 'utf8');
}

/** 서명이 공개키로 검증되면 true. 키·서명 형식이 틀리면 false(던지지 않는다). */
export function verifyManifestSignature(m: { version: string; file: string; sha256: string; notes?: string }, signature: string, publicKey: string): boolean {
  try {
    const key = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: publicKey } });
    return verify(null, manifestSigningPayload(m), key, Buffer.from(signature, 'base64url'));
  } catch {
    return false;
  }
}
/** 패키지된 Electron 앱인지(개발 실행 `electron .` 은 process.defaultApp 이 true, 시험은 Electron 이 아니다). 패키지된 앱은 실행 환경 변수를 믿지 않는다. */
export function isPackagedElectron(): boolean {
  return typeof process.versions.electron === 'string' && Reflect.get(process, 'defaultApp') !== true;
}

/** 빌드 시 electron-vite define 으로 주입되는 업데이트 릴리스 저장소(GitHub owner/name, OC_RELEASES_REPO). */
declare const __BUILD_RELEASES_REPO__: string;

/**
 * 업데이트 매니페스트·설치 파일을 받는 GitHub 릴리스 저장소(owner/name). 빌드 값이 먼저이고(배포 앱은 실행 환경 변수가 없다),
 * 없으면 env(개발·시험, 패키지된 앱은 env 를 읽지 않는다). 둘 다 없거나 모양이 틀리면 빈 문자열이고, 그러면 업데이트를 확인하지 않는다.
 */
export function releasesRepo(env: Record<string, string | undefined> = isPackagedElectron() ? {} : process.env): string {
  let built = '';
  try {
    built = typeof __BUILD_RELEASES_REPO__ === 'string' ? __BUILD_RELEASES_REPO__.trim() : '';
  } catch {
    built = '';
  }
  const repo = built || (env.OC_RELEASES_REPO ?? '').trim();
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo) ? repo : '';
}
export const RELEASES_REPO = releasesRepo();
export const LATEST_MANIFEST_URL = RELEASES_REPO ? `https://github.com/${RELEASES_REPO}/releases/latest/download/latest-mac.json` : '';
export const DOWNLOAD_PAGE_URL = RELEASES_REPO ? `https://github.com/${RELEASES_REPO}/releases/latest` : '';
export const CHECK_DELAY_MS = 15_000;
export const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
export const UPDATE_DIR_PREFIX = 'opencharacter-update-';
/** 업데이트 임시 폴더(받은 dmg·옛 번들)를 이만큼 두었다가 치운다 — 그동안은 옛 번들로 되돌릴 수 있다. */
export const UPDATE_KEEP_MS = 3 * 24 * 60 * 60 * 1000;

export interface UpdateManifest { version: string; file: string; sha256: string; notes?: string; signature?: string }
/** notes 는 서명 대상이라 원문 그대로 둔다(화면에 보일 때만 자른다). installable: 앱이 스스로 바꿔 끼울 수 있는지(macOS 만). */
export interface AvailableUpdate extends UpdateManifest { url: string; signature: string; installable: boolean }
export type UpdateTarget = { platform: NodeJS.Platform | string; arch: string };

/**
 * 업데이트를 받을 대상. Apple 실리콘 Mac 에서 Intel 판을 Rosetta 로 돌리고 있으면
 * (macOS 가 Intel 앱 지원 종료를 알리는 경우) 다음 업데이트를 arm64 판으로 받아 갈아탄다.
 * Windows 는 arm64 설치본이 없으므로 그대로 둔다.
 */
export function updateTarget(platform: NodeJS.Platform | string, arch: string, translated: boolean): UpdateTarget {
  if (platform === 'darwin' && arch === 'x64' && translated) return { platform, arch: 'arm64' };
  return { platform, arch };
}

export function manifestUrl(target: UpdateTarget): string | null {
  if (!RELEASES_REPO) return null;
  if (target.platform === 'darwin') {
    if (target.arch === 'arm64') return LATEST_MANIFEST_URL;
    if (target.arch === 'x64') return `${DOWNLOAD_PAGE_URL}/download/latest-mac-x64.json`;
  }
  if (target.platform === 'win32' && (target.arch === 'x64' || target.arch === 'arm64')) {
    return `${DOWNLOAD_PAGE_URL}/download/latest-win-${target.arch}.json`;
  }
  return null;
}

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

/** a 가 b 보다 새 버전이면 양수. 형식이 아니면 null — 모르는 형식으로 업데이트하지 않는다. */
export function compareVersions(a: string, b: string): number | null {
  const x = SEMVER.exec(a), y = SEMVER.exec(b);
  if (!x || !y) return null;
  for (let i = 1; i <= 3; i++) {
    const d = Number(x[i]) - Number(y[i]);
    if (d !== 0) return d;
  }
  return 0;
}

export function parseManifest(value: unknown, ext: 'dmg' | 'exe' = 'dmg'): UpdateManifest | null {
  if (typeof value !== 'object' || value === null) return null;
  const m = value as Record<string, unknown>;
  if (typeof m.version !== 'string' || !SEMVER.test(m.version)) return null;
  if (typeof m.file !== 'string' || !new RegExp(`^[\\w.-]+\\.${ext}$`).test(m.file)) return null;
  if (typeof m.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(m.sha256)) return null;
  return {
    version: m.version, file: m.file, sha256: m.sha256,
    ...(typeof m.notes === 'string' ? { notes: m.notes } : {}),
    ...(typeof m.signature === 'string' ? { signature: m.signature } : {}),
  };
}

function assertSigned(manifest: UpdateManifest, publicKey: string): string {
  if (!manifest.signature) throw new UpdateSignatureError('update manifest is not signed');
  if (!verifyManifestSignature(manifest, manifest.signature, publicKey)) throw new UpdateSignatureError('update manifest signature is invalid');
  return manifest.signature;
}

let warnedNoKey = false;

/**
 * 새 버전이 있으면 받을 주소와 함께 돌려준다. 네트워크·형식 오류는 null(조용히 다음 확인을 기다린다).
 * 매니페스트는 플랫폼·아키텍처별 파일이다(manifestUrl). 세 변형 모두 같은 키로 서명한다.
 * 공개키가 비어 있으면 업데이트를 끈다(경고 한 번, null). 새 버전이 있는데 서명이 없거나 틀리면 UpdateSignatureError 를 던진다.
 */
export async function checkForUpdate(currentVersion: string, fetchImpl: typeof fetch = fetch,
  target: UpdateTarget = { platform: 'darwin', arch: 'arm64' }, publicKey: string = getUpdatePublicKey()): Promise<AvailableUpdate | null> {
  const url = manifestUrl(target);
  if (url === null) return null;
  if (!publicKey) {
    if (!warnedNoKey) { warnedNoKey = true; console.warn('[update] OC_UPDATE_PUBLIC_KEY 가 없는 빌드라 자동 업데이트를 끈다'); }
    return null;
  }
  let manifest: UpdateManifest | null;
  try {
    const response = await fetchImpl(url, { headers: { accept: 'application/json' } });
    if (!response.ok) return null;
    manifest = parseManifest(await response.json(), target.platform === 'win32' ? 'exe' : 'dmg');
  } catch {
    return null;
  }
  if (!manifest) return null;
  const order = compareVersions(manifest.version, currentVersion);
  if (order === null || order <= 0) return null;
  const signature = assertSigned(manifest, publicKey);
  return { ...manifest, signature, installable: target.platform === 'darwin', url: `https://github.com/${RELEASES_REPO}/releases/download/v${manifest.version}/${manifest.file}` };
}

/** 실행 파일 경로(…/X.app/Contents/MacOS/X)에서 .app 번들 경로. 번들 밖에서 돌면 null. */
export function appBundlePath(exePath: string): string | null {
  const bundle = dirname(dirname(dirname(exePath)));
  return bundle.endsWith('.app') && dirname(exePath).endsWith('/Contents/MacOS') ? bundle : null;
}

/**
 * 앱이 끝난 뒤 번들을 바꿔 끼우는 스크립트. 새 번들은 옆 자리(<target>.updating)에 먼저 다 복사하고,
 * 복사가 끝난 뒤에만 이름 바꾸기 두 번으로 바꿔 끼운다 — 같은 볼륨의 rename 이라 반쯤 바뀐 번들이 남지 않는다.
 * 옛 번들은 지우지 않고 임시 폴더로 옮기고, 복사에 실패한 조각도 임시 폴더로 치운다. 앱이 2분 안에 끝나지 않으면 바꾸지 않는다.
 */
export function swapScript(input: { pid: number; source: string; target: string; backup: string; mountPoint: string; failed: string; status?: string }): string {
  const q = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;
  const staging = q(input.target + '.updating');
  // 결과를 상태 파일에 남긴다. 앱이 꺼진 뒤라 실패해도 알릴 길이 없으니, 다음 실행이 읽어 알린다(readSwapFailures).
  const report = (value: string) => input.status ? ` echo ${value} > ${q(input.status)};` : '';
  return [
    '#!/bin/bash',
    'for _ in $(seq 1 240); do kill -0 ' + input.pid + ' 2>/dev/null || break; sleep 0.5; done',
    `if kill -0 ${input.pid} 2>/dev/null; then${report('app_still_running')} hdiutil detach -quiet ${q(input.mountPoint)} 2>/dev/null; exit 1; fi`,
    `[ -e ${staging} ] && mv ${staging} ${q(input.failed + '-stale')}`,
    `if ditto ${q(input.source)} ${staging}; then`,
    `  xattr -dr com.apple.quarantine ${staging} 2>/dev/null`,
    `  if mv ${q(input.target)} ${q(input.backup)}; then`,
    `    if mv ${staging} ${q(input.target)}; then${report('ok') || ' :;'} else mv ${q(input.backup)} ${q(input.target)};${report('rename_failed')} fi`,
    `  else${report('rename_failed') || ' :;'}`,
    '  fi',
    'else',
    `  [ -e ${staging} ] && mv ${staging} ${q(input.failed)};${report('copy_failed')}`,
    'fi',
    `hdiutil detach -quiet ${q(input.mountPoint)} 2>/dev/null`,
    `open ${q(input.target)}`,
    '',
  ].join('\n');
}

export interface InstallPorts {
  fetch: typeof fetch;
  tmp?: string;
  exePath: string;
  pid: number;
  run?: (file: string, args: string[]) => Promise<string>;
  spawnDetached?: (script: string) => void;
  /** 매니페스트 서명 공개키. 생략하면 빌드에 박힌 키. */
  publicKey?: string;
  /** 번들이 든 폴더에 쓸 수 있는지(테스트용). 생략하면 access(W_OK). */
  canWrite?: (dir: string) => Promise<void>;
}

// codesign -dv 는 stderr 로 답하므로 둘 다 돌려준다.
const run = async (file: string, args: string[]) => { const { stdout, stderr } = await promisify(execFile)(file, args); return stdout + stderr; };

/** 번들의 서명 상태. 서명이 없으면 'unsigned', codesign 이 읽지 못하면 'unreadable', 아니면 팀 ID. */
export async function signingTeam(appPath: string, exec: (file: string, args: string[]) => Promise<string>): Promise<string> {
  let out: string;
  try {
    out = await exec('codesign', ['-dv', '--verbose=2', appPath]);
  } catch (cause) {
    // 서명 없는 번들은 codesign 이 실패로 끝나며 'not signed at all' 을 남긴다
    const text = cause instanceof Error ? `${cause.message}\n${String((cause as { stderr?: unknown }).stderr ?? '')}` : String(cause);
    return /not signed at all/.test(text) ? 'unsigned' : 'unreadable';
  }
  if (/not signed at all/.test(out)) return 'unsigned';
  const team = /^TeamIdentifier=(\w+)$/m.exec(out)?.[1];
  return team && team !== 'not' ? team : 'unsigned';
}

/**
 * 받은 앱의 서명을 확인한다. 지금 앱이 서명돼 있으면 새 앱도 같은 팀으로 서명돼 있어야 하고 서명이 온전해야 한다
 * — 릴리스 저장소의 매니페스트·dmg 가 바뀌어도 다른 서명의 앱으로는 바꿔 끼우지 않는다. 지금 앱의 서명을 읽지 못하면
 * (번들이 깨졌거나 바뀜) 바꾸지 않는다. 서명 전 앱(0.6.5 이하)은 서명된 앱으로 넘어갈 수 있다 — 그 앱들에는 이 확인이 없다.
 */
export async function verifyReplacement(current: string, next: string, exec: (file: string, args: string[]) => Promise<string>): Promise<void> {
  const [have, want] = await Promise.all([signingTeam(current, exec), signingTeam(next, exec)]);
  if (have === 'unreadable') throw new Error('current signature unreadable');
  if (have !== 'unsigned' && want !== have) throw new Error(`signature mismatch: ${want}`);
  if (want === 'unreadable') throw new Error('signature invalid');
  if (want !== 'unsigned') {
    await exec('codesign', ['--verify', '--deep', '--strict', next]).catch(() => { throw new Error('signature invalid'); });
    // 공증·Gatekeeper 평가까지 통과해야 한다 — quarantine 제거는 이 확인 뒤(교체 스크립트)에서만 일어난다.
    await exec('spctl', ['-a', '-t', 'exec', next]).catch(() => { throw new Error('gatekeeper rejected'); });
  }
}

/**
 * 앱이 스스로 바꿔 끼울 수 있는 자리에서 돌고 있는지. 업데이트를 받기 전에 본다.
 * dmg: 디스크 이미지를 연 채 그 안에서 실행(/Volumes, 읽기 전용). translocated: 격리 표시가 남은 앱을 macOS 가 읽기 전용 임시 자리로 옮겨 실행.
 * unwritable: 번들이 든 폴더에 쓸 권한이 없다(관리자 아닌 계정의 /Applications 등). 세 경우 모두 교체가 불가능해 받기 전에 멈춘다.
 */
export type InstallLocation = 'ok' | 'dmg' | 'translocated' | 'unwritable' | 'no-bundle';

export async function installLocation(exePath: string, canWrite: (dir: string) => Promise<void> = dir => access(dir, constants.W_OK)): Promise<InstallLocation> {
  const bundle = appBundlePath(exePath);
  if (!bundle) return 'no-bundle';
  // /Volumes 아래라도 쓸 수 있는 외장 디스크 설치는 그대로 업데이트한다. 읽기 전용(올린 dmg)만 dmg 로 본다.
  if (bundle.startsWith('/Volumes/')) return canWrite(dirname(bundle)).then(() => 'ok' as const, () => 'dmg' as const);
  if (bundle.includes('/AppTranslocation/')) return 'translocated';
  try {
    await canWrite(dirname(bundle));
    return 'ok';
  } catch {
    return 'unwritable';
  }
}

/** 업데이트가 멈춘 단계. 대화상자 문구와 update.log 가 이 값으로 원인을 가른다. */
export type UpdateStage = 'location' | 'download' | 'checksum' | 'mount' | 'verify' | 'prepare';

/** 단계가 붙은 업데이트 실패. message 는 원래 오류 문구 그대로 둔다(기록·지원 문의에 원문이 남도록). */
export class UpdateStageError extends Error {
  constructor(readonly stage: UpdateStage, cause: unknown, readonly location?: InstallLocation) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = 'UpdateStageError';
  }
}

const atStage = async <T>(stage: UpdateStage, step: () => Promise<T>): Promise<T> => {
  try {
    return await step();
  } catch (cause) {
    throw cause instanceof UpdateStageError || cause instanceof UpdateSignatureError ? cause : new UpdateStageError(stage, cause);
  }
};

export interface UpdateLogEntry { event: string; from?: string; to?: string; stage?: UpdateStage; location?: InstallLocation; message?: string }

/** <userData>/logs/update.log 에 한 줄 JSON 을 덧붙인다. 1MB 를 넘으면 update.log.1 로 돌린다. 기록 실패는 업데이트를 막지 않는다. */
export async function appendUpdateLog(userData: string, entry: UpdateLogEntry, now: () => string = () => new Date().toISOString()): Promise<void> {
  try {
    const dir = join(userData, 'logs');
    const file = join(dir, 'update.log');
    await mkdir(dir, { recursive: true });
    if (((await stat(file).catch(() => null))?.size ?? 0) > 1024 * 1024) await rename(file, file + '.1').catch(() => {});
    await appendFile(file, JSON.stringify({ ts: now(), ...entry }) + '\n', 'utf8');
  } catch {
    // 기록은 진단용이다
  }
}

/** dmg 를 받아 해시를 확인하고 올려 둔 뒤, 앱이 끝나면 바꿔 끼울 스크립트를 띄운다. 이 함수가 끝나면 호출자가 앱을 끝낸다. */
export async function prepareUpdate(update: AvailableUpdate, ports: InstallPorts): Promise<void> {
  // 호출자가 검증했더라도 받기 전에 한 번 더 확인한다 — 서명 없이는 다운로드·마운트·스크립트 생성까지 가지 않는다.
  const publicKey = ports.publicKey ?? getUpdatePublicKey();
  if (!publicKey) throw new UpdateSignatureError('update public key is not configured');
  assertSigned(update, publicKey);
  const target = appBundlePath(ports.exePath);
  if (!target) throw new Error('app bundle not found');
  // 바꿔 끼울 수 없는 위치(dmg 안·격리 임시 자리·쓰기 불가 폴더)면 받기 전에 멈춘다
  const location = await installLocation(ports.exePath, ports.canWrite);
  if (location !== 'ok') throw new UpdateStageError('location', new Error(`cannot replace the app here (${location}): ${target}`), location);
  const response = await atStage('download', async () => {
    const res = await ports.fetch(update.url);
    if (!res.ok || !res.body) throw new Error(`download failed: ${res.status}`);
    return res;
  });
  const dir = await mkdtemp(join(ports.tmp ?? tmpdir(), UPDATE_DIR_PREFIX));
  const dmg = join(dir, update.file);
  // 수백 MB 라 메모리에 통째로 올리지 않고, 받으면서 해시를 센다. 해시가 맞기 전에는 올리지 않는다.
  const hash = createHash('sha256');
  const tap = new Transform({ transform(chunk: Buffer, _encoding, done) { hash.update(chunk); done(null, chunk); } });
  try {
    await atStage('download', () => pipeline(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream), tap, createWriteStream(dmg)));
    if (hash.digest('hex') !== update.sha256) throw new UpdateStageError('checksum', new Error('checksum mismatch'));
  } catch (cause) {
    await rm(dir, { recursive: true, force: true }); // 받다 끊긴 조각·해시가 틀린 dmg 는 바로 치운다
    throw cause;
  }
  const exec = ports.run ?? run;
  // 올릴 자리를 직접 정한다 — hdiutil 이 알려 주는 경로는 /var 대신 /private/var 로 와서 비교가 어긋난다(0.6.0→0.6.1 실측).
  const mountPoint = join(dir, 'mount');
  // 올린 뒤 실패하면 어느 단계든 내리고 치운다. 내리지 못했으면 마운트 안으로 지우러 들어가지 않는다(다음 실행의 정리가 맡는다).
  const release = async (cause: unknown): Promise<never> => {
    await exec('hdiutil', ['detach', '-quiet', mountPoint]).catch(() => '');
    // 치우기 실패가 원래 실패(단계)를 가리지 않게 한다
    if ((await readdir(mountPoint).catch(() => [] as string[])).length === 0) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    throw cause;
  };
  const app = await atStage('mount', async () => {
    await exec('hdiutil', ['attach', '-nobrowse', '-readonly', '-mountpoint', mountPoint, dmg]);
    const found = (await readdir(mountPoint)).find(name => name.endsWith('.app'));
    if (!found) throw new Error('app not found in dmg');
    return found;
  }).catch(release);
  await atStage('verify', () => verifyReplacement(target, join(mountPoint, app), exec)).catch(release);
  const script = swapScript({ pid: ports.pid, source: join(mountPoint, app), target, backup: join(dir, `previous-${Date.now()}.app`), failed: join(dir, 'failed.app'), mountPoint, status: join(dir, SWAP_STATUS_FILE) });
  const scriptPath = join(dir, 'swap.sh');
  await atStage('prepare', async () => {
    await writeFile(scriptPath, script, { mode: 0o700 });
    (ports.spawnDetached ?? (path => nodeSpawn('/bin/bash', [path], { detached: true, stdio: 'ignore' }).unref()))(scriptPath);
  }).catch(release);
}

/** 교체 스크립트가 결과를 쓰는 파일 이름(업데이트 임시 폴더 안). */
export const SWAP_STATUS_FILE = 'update-status';

/**
 * 켤 때 부른다. 지난 교체가 실패했으면(ok 가 아닌 결과) 그 결과를 돌려주고, 같은 결과를 두 번 알리지 않게 표시해 둔다.
 * 읽지 못한 폴더는 건너뛴다(다음 실행에서 다시 본다).
 */
export async function readSwapFailures(ports: { tmp?: string } = {}): Promise<{ dir: string; status: string }[]> {
  const root = ports.tmp ?? tmpdir();
  const failures: { dir: string; status: string }[] = [];
  for (const name of await readdir(root).catch(() => [] as string[])) {
    if (!name.startsWith(UPDATE_DIR_PREFIX)) continue;
    const dir = join(root, name);
    const file = join(dir, SWAP_STATUS_FILE);
    try {
      const info = await lstat(dir);
      if (info.isSymbolicLink() || !info.isDirectory()) continue;
      const status = (await readFile(file, 'utf8')).trim();
      await rename(file, file + '.seen');
      if (status !== 'ok') failures.push({ dir, status: status || 'unknown' });
    } catch {
      // 상태 파일이 없으면(옛 버전이 만든 폴더·아직 도는 교체) 건너뛴다
    }
  }
  return failures;
}

/** 켤 때 부른다. 오래된 업데이트 임시 폴더만 치운다(이 앱이 만든 이름만, 올라가 있으면 먼저 내린다). 실패는 조용히 넘긴다. */
export async function cleanupOldUpdates(ports: { tmp?: string; now?: number; run?: (file: string, args: string[]) => Promise<string> } = {}): Promise<string[]> {
  const root = ports.tmp ?? tmpdir();
  const now = ports.now ?? Date.now();
  const exec = ports.run ?? run;
  const removed: string[] = [];
  for (const name of await readdir(root).catch(() => [] as string[])) {
    if (!name.startsWith(UPDATE_DIR_PREFIX)) continue;
    const dir = join(root, name);
    try {
      const info = await lstat(dir); // 링크는 따라가지 않고 건너뛴다
      if (info.isSymbolicLink() || !info.isDirectory() || now - info.mtimeMs < UPDATE_KEEP_MS) continue;
      const mount = join(dir, 'mount');
      await exec('hdiutil', ['detach', '-quiet', mount]).catch(() => '');
      // 내리지 못한 디스크가 남아 있으면 그 안으로 지우러 들어가지 않는다
      if ((await readdir(mount).catch(() => [] as string[])).length > 0) continue;
      await rm(dir, { recursive: true, force: true });
      removed.push(dir);
    } catch {
      // 다음 실행에서 다시 본다
    }
  }
  return removed;
}
