/**
 * ALTR World 게임(world.json, segye.world/1) 내보내기. 문서는 화면이 보낸 것, 없으면 팩의 world/world.json 초안,
 * 그것도 없으면 팩을 변환한 것을 쓴다. 어느 쪽이든 @brnd-corp/altr-world-format 검사를 다시 거치고, 등급(tier)을 고른 문서만
 * 바이트로 낸다. 검사기는 형식 패키지가 정본이라 여기서는 부르기만 한다.
 *
 * 공개판에 들어가는 파일이다: World 창·계정 연결(main/world-*)·Story 엔진을 가져오지 않는다(studio-world-boundary.test.ts).
 */
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, open, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { WORLD_MAX_BYTES, storyPackToWorld, validateWorld, withEngineKeys, type StoryPackInput, type WorldError } from '@brnd-corp/altr-world-format';
import type { Pack, StudioExport, StudioWorldDraft, StudioWorldDraftSave } from '@opencharacter/core/studio';

/** 등급을 고르지 않은 문서의 오류 코드. 편집기(game-model TIER_REQUIRED)와 같은 값이다. */
export const TIER_REQUIRED = 'tier_required';
/** 팩 폴더 안 초안 자리(에이전트가 쓴 world.json). */
export const WORLD_DRAFT_PATH = join('world', 'world.json');
/** 초안 파일을 읽는 상한. 검사기의 32KB 는 정규화한 문서 기준이라 들여쓰기 몫을 넉넉히 두되 큰 파일은 읽지 않는다. */
export const WORLD_DRAFT_MAX_BYTES = WORLD_MAX_BYTES * 4;

/**
 * 내보낼 수 없는 문서. code 가 tier_required 면 등급만 고르면 되고, invalid 면 errors 의 칸을 고쳐야 한다.
 * 문구는 언어와 상관없는 코드만 담고 끝에 ' [world_tier_required]'·' [world_invalid]' 를 붙인다. IPC 를 지나면 오류 종류가
 * 사라지므로 화면은 이 꼬리(errorCode)로 번역 문구를 고른다.
 */
export class WorldExportError extends Error {
  constructor(readonly code: typeof TIER_REQUIRED | 'invalid', readonly errors: readonly WorldError[]) {
    const detail = errors.slice(0, 3).map(error => error.path ? `${error.path}: ${error.code}` : error.code).join(', ') || code;
    super(`${detail} [world_${code}]`);
    this.name = 'WorldExportError';
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 문서를 검사해 world.json 바이트를 만든다. prev 는 지난번 저장한 문서로, 엔진 키 표를 이어받는다.
 * 바이트는 검사기가 정규화한 문서의 JSON 이라 길이가 검사기가 잰 바이트 수와 같다(32KB 상한을 그대로 지킨다).
 */
export function worldJsonBytes(doc: unknown, prev?: unknown): Uint8Array {
  const result = validateWorld(withEngineKeys(doc, prev), prev === undefined ? {} : { prev });
  if (!result.ok) throw new WorldExportError('invalid', result.errors);
  // 형식 검사기는 등급이 없으면 teen 으로 본다. 내보내기는 작가가 고른 등급만 받는다.
  if (!isRecord(doc) || doc.tier === undefined) throw new WorldExportError(TIER_REQUIRED, [{ path: 'tier', code: TIER_REQUIRED, message: '' }]);
  return new TextEncoder().encode(JSON.stringify(result.world));
}

/** 팩의 초안을 읽는다. 없으면 undefined, 상한보다 크면 too_large, JSON 이 아니면 bad_json 으로 거절한다. */
async function readDraft(dir: string): Promise<unknown> {
  let raw: string;
  let file;
  try {
    file = await open(join(dir, WORLD_DRAFT_PATH), 'r');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  try {
    // 크기를 먼저 보고, 그 사이 파일이 커져도 상한 + 1 바이트까지만 읽는다.
    if ((await file.stat()).size > WORLD_DRAFT_MAX_BYTES) throw new WorldExportError('invalid', [{ path: '', code: 'too_large', message: '' }]);
    const buffer = Buffer.alloc(WORLD_DRAFT_MAX_BYTES + 1);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
    if (bytesRead > WORLD_DRAFT_MAX_BYTES) throw new WorldExportError('invalid', [{ path: '', code: 'too_large', message: '' }]);
    raw = buffer.subarray(0, bytesRead).toString('utf8');
  } finally {
    await file.close();
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new WorldExportError('invalid', [{ path: '', code: 'bad_json', message: '' }]);
  }
}

/** 팩을 변환한다. 변환기가 팩 등급으로 채운 tier 는 작가가 고른 것이 아니라 지운다. */
async function converted(readPack: () => Promise<Pack>): Promise<unknown> {
  const { world } = storyPackToWorld(await readPack() as unknown as StoryPackInput);
  const { tier: _filled, ...rest } = world;
  return rest;
}

/**
 * dir 은 작품 권한과 경로 검사를 마친 팩 폴더다(studio-export 가 넘긴다). world 는 화면이 고친 문서이고 없을 수 있다.
 * 초안이 있으면 화면 문서의 엔진 키를 그 초안에서 이어받는다. readPack 은 초안도 없을 때만 부른다:
 * 팩 읽기(node 패키지)는 studio-export 가 넘겨 이 파일이 공개판 밖 모듈로 이어지지 않게 한다(studio-world-boundary).
 */
export async function exportWorld(dir: string, id: string, world: unknown, readPack: () => Promise<Pack>): Promise<StudioExport> {
  // 화면 문서가 있으면 초안은 엔진 키를 잇는 데만 쓴다. 그때 깨진 초안은 내보내기를 막지 않는다.
  const draft = await readDraft(dir).catch((error: unknown) => {
    if (world !== undefined && error instanceof WorldExportError) return undefined;
    throw error;
  });
  const doc = world !== undefined ? world : draft !== undefined ? draft : await converted(readPack);
  const bytes = worldJsonBytes(doc, world !== undefined ? draft : undefined);
  return { format: 'world', name: id + '.world.json', bytes };
}

/** 팩의 World 게임 초안을 읽는다. 없으면 world 가 없고, 상한보다 크거나 JSON 이 아니면 WorldExportError 로 던진다. */
export async function loadWorldDraft(dir: string): Promise<StudioWorldDraft> {
  const world = await readDraft(dir);
  return world === undefined ? {} : { world };
}

/**
 * 편집기 문서를 팩의 world/world.json 초안으로 저장한다. 에이전트 도구 write_world 와 같은 규칙이다:
 * 저장본을 prev 로 엔진 키를 잇고, 검사를 통과한 문서만 임시 파일을 거쳐 바꿔 넣는다. 등급을 고르지 않은 문서도 저장하되
 * 등급을 채워 넣지 않는다(내보내기·올리기는 여전히 등급을 요구한다). 읽을 수 없는 저장본은 엔진 키를 잃지 않게 덮어쓰지 않는다.
 */
export async function saveWorldDraft(dir: string, world: unknown): Promise<StudioWorldDraftSave> {
  let prev: unknown;
  try {
    prev = await readDraft(dir);
  } catch (error) {
    if (error instanceof WorldExportError) return { ok: false, errors: error.errors.map(({ path, code, message }) => ({ path, code, message })) };
    throw error;
  }
  const result = validateWorld(withEngineKeys(world, prev), prev === undefined ? {} : { prev });
  if (!result.ok) return { ok: false, errors: result.errors.map(({ path, code, message }) => ({ path, code, message })) };
  const folder = join(dir, 'world');
  const info = await lstat(folder).catch((error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') return undefined; throw error; });
  // world 폴더나 초안이 링크·다른 종류면 쓰지 않는다(write_world 와 같다). 화면이 칸 오류처럼 보이게 오류로 돌려준다.
  const linked = [{ path: 'world/world.json', code: 'bad_draft_path', message: '' }];
  if (info && !info.isDirectory()) return { ok: false, errors: linked };
  const target = info && await lstat(join(dir, WORLD_DRAFT_PATH)).catch((error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') return undefined; throw error; });
  if (target && !target.isFile()) return { ok: false, errors: linked };
  if (!info) await mkdir(folder, { mode: 0o700 });
  // 들여쓴 글이 32KB 를 넘으면 한 줄로 쓴다(write_world 와 같다).
  const indented = JSON.stringify(result.world, null, 2) + '\n';
  const pretty = new TextEncoder().encode(indented).length <= WORLD_MAX_BYTES ? indented : JSON.stringify(result.world);
  const temp = join(folder, '.world-' + randomUUID() + '.json');
  try {
    await writeFile(temp, pretty, { flag: 'wx', mode: 0o600 });
    await rename(temp, join(dir, WORLD_DRAFT_PATH));
  } finally {
    await rm(temp, { force: true });
  }
  return { ok: true, world: result.world };
}
