import { randomUUID } from 'node:crypto';
import { mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PackManifestSchema, type StudioEdit } from '@opencharacter/core/studio';
import { desktopMessages } from './locale/messages/desktopMessages.ts';

/** 작품 하나에 남기는 원격 저장 스냅샷 수. */
export const MAX_STUDIO_SNAPSHOTS = 20;

type SectionValue<E> = E extends { section: infer S; value: infer V } ? { section: S; value: V } : never;
/** 원격 studioSave 직전의 절 값 하나. 버전 되돌리기는 이 value 를 같은 previous 검사로 다시 저장한다. */
export type StudioSnapshot = { id: string; at: string } & SectionValue<StudioEdit>;

const SECTIONS = new Set<string>(['characters', 'rating', 'genres', 'cover', 'story', 'lore', 'about', 'detailHtml']);

function isSnapshot(value: unknown): value is StudioSnapshot {
  if (typeof value !== 'object' || value === null) return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === 'string' && typeof item.at === 'string' && typeof item.section === 'string' && SECTIONS.has(item.section) && 'value' in item;
}

/**
 * 원격 기기에서 온 저장 직전 값을 작업 상태 폴더 <home>/studio-work/snapshots/<작품 id>.json 에 작품별 최근
 * MAX_STUDIO_SNAPSHOTS 개까지 남긴다. 팩 폴더·pack.json·서명 대상 파일은 건드리지 않는다. 같은 작품의 기록은 하나씩 쓴다.
 */
export function createStudioSnapshots(home: string, options: { now?: () => Date; max?: number } = {}) {
  const now = options.now ?? (() => new Date());
  const max = options.max ?? MAX_STUDIO_SNAPSHOTS;
  const queues = new Map<string, Promise<unknown>>();

  async function folder(create: boolean) {
    const dir = join(await realpath(home), 'studio-work', 'snapshots');
    if (create) await mkdir(dir, { recursive: true });
    const real = await realpath(dir).catch((error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') return dir; throw error; });
    if (real !== dir) throw new Error(desktopMessages('checkThePackFolder'));
    return dir;
  }
  const fileOf = (dir: string, packId: string) => join(dir, PackManifestSchema.shape.id.parse(packId) + '.json');

  async function read(packId: string): Promise<StudioSnapshot[]> {
    const file = fileOf(await folder(false), packId);
    let doc: unknown;
    try { doc = JSON.parse(await readFile(file, 'utf8')); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT' || error instanceof SyntaxError) return [];
      throw error;
    }
    // 깨진 파일·항목은 버리고 읽는다. 다음 기록이 덮어쓴다.
    return Array.isArray(doc) ? doc.filter(isSnapshot) : [];
  }

  async function save(packId: string, list: StudioSnapshot[]): Promise<void> {
    const file = fileOf(await folder(true), packId);
    const temp = file + '.' + randomUUID();
    try {
      await writeFile(temp, JSON.stringify(list), { flag: 'wx', mode: 0o600 });
      await rename(temp, file);
    } finally { await rm(temp, { force: true }); }
  }

  function serial<T>(packId: string, run: () => Promise<T>): Promise<T> {
    const previous = queues.get(packId) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(run);
    queues.set(packId, next);
    void next.catch(() => undefined).then(() => { if (queues.get(packId) === next) queues.delete(packId); });
    return next;
  }

  return {
    /** edit.previous 를 남기고 스냅샷 id 를 돌려준다. */
    async record(packId: string, edit: StudioEdit): Promise<string> {
      PackManifestSchema.shape.id.parse(packId);
      return serial(packId, async () => {
        const snapshot = { id: randomUUID(), at: now().toISOString(), section: edit.section, value: edit.previous } as StudioSnapshot;
        await save(packId, [snapshot, ...await read(packId)].slice(0, max));
        return snapshot.id;
      });
    },
    /** 저장이 실패해 남길 필요가 없어진 스냅샷을 지운다. */
    async discard(packId: string, id: string): Promise<void> {
      PackManifestSchema.shape.id.parse(packId);
      return serial(packId, async () => {
        const list = await read(packId);
        const kept = list.filter(item => item.id !== id);
        if (kept.length !== list.length) await save(packId, kept);
      });
    },
    /** 최근 것부터. */
    async list(packId: string): Promise<StudioSnapshot[]> {
      PackManifestSchema.shape.id.parse(packId);
      return serial(packId, () => read(packId));
    },
    async get(packId: string, id: string): Promise<StudioSnapshot | undefined> {
      return (await this.list(packId)).find(item => item.id === id);
    },
  };
}

export type StudioSnapshots = ReturnType<typeof createStudioSnapshots>;
