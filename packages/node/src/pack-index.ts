import { stat } from 'node:fs/promises';
import { dirname, isAbsolute, relative } from 'node:path';
import type { PackFs, PackSummary } from '@opencharacter/core/studio';

/**
 * 파일·폴더 하나의 상태. 없거나 읽을 수 없으면 null.
 * ino 는 바꿔치기(임시 파일을 rename)를, size·mtime 은 제자리 쓰기를 알아챈다. 폴더의 mtime 은 안의 항목이 생기거나 지워지면 바뀐다.
 * ctime 은 mtime 을 되돌리는 복사(cp -p 같은)도 알아챈다. 속성만 바뀌어도 바뀌지만 그때는 한 번 더 읽을 뿐이다.
 * 한계: 시각 단위가 1~2초인 파일시스템(HFS+·FAT·일부 네트워크 드라이브)에서는 같은 초 안에 같은 크기로 제자리 고친 것을 놓칠 수 있다.
 * 이 프로세스가 쓴 것은 invalidate 로 바로 맞고, 밖에서 쓴 것은 그 팩의 다음 변경 때 맞는다.
 */
async function stampOf(path: string): Promise<string | null> {
  try {
    const s = await stat(path);
    return `${s.ino}:${s.size}:${s.mtimeMs}:${s.ctimeMs}`;
  } catch {
    return null;
  }
}

function inside(root: string, path: string): boolean {
  if (path === root) return true;
  const rel = relative(root, path);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

export interface StampedRead {
  /** loadPack 에 넘기는 읽기 길. 읽기 직전에 그 파일과 폴더의 상태를 적는다. */
  fs: PackFs;
  /** summarize 가 그림 파일이 있는지 보기 직전에 부른다. 그 파일의 폴더 상태를 적는다. */
  touch(full: string): Promise<void>;
  /** 경로 → 상태. 읽기 전에 적었으므로 읽는 도중에 바뀐 파일은 다음 확인에서 다르게 나온다. */
  stamps: ReadonlyMap<string, string>;
}

/**
 * 팩 하나를 읽으며 무엇을 읽었는지 적는다. 있는 파일은 그 파일을, 없는 파일은 가장 가까운 있는 폴더(팩 폴더까지)를 적는다.
 * 없던 파일이 생기면 그 폴더의 mtime 이 바뀌어 알아챈다. 그림은 있는지만 보므로 그 폴더만 적는다.
 * 팩 밖을 가리키는 링크의 대상이 지워지는 것은 알아채지 못한다(그 링크가 바뀌면 폴더 mtime 으로 알아챈다).
 */
export function stampedRead(base: PackFs, root: string): StampedRead {
  const stamps = new Map<string, string>();
  const folder = async (dir: string): Promise<void> => {
    for (let d = dir; inside(root, d); d = dirname(d)) {
      if (stamps.has(d)) return;
      const s = await stampOf(d);
      if (s !== null) {
        stamps.set(d, s);
        return;
      }
      if (d === root) return;
    }
  };
  const file = async (path: string): Promise<void> => {
    await folder(dirname(path));
    const s = await stampOf(path);
    if (s !== null) stamps.set(path, s);
  };
  return {
    stamps,
    fs: {
      async readText(path) {
        await file(path);
        return base.readText(path);
      },
      async list(dir) {
        await folder(dir);
        return base.list(dir);
      },
    },
    touch: (full) => folder(dirname(full)),
  };
}

export interface PackEntry {
  /** 읽지 못한(검사를 통과하지 못한) 팩은 null. 이것도 기억해 바뀌기 전까지 다시 검사하지 않는다. */
  summary: PackSummary | null;
  stamps: ReadonlyMap<string, string>;
}

/**
 * 한 번에 읽는(파싱·검증하는) 팩 수의 상한. 첫 목록은 모든 팩을 읽는데, 한꺼번에 읽으면 그 사이 만든 객체가 겹쳐
 * 메인 힙이 크게 자라고(번들 팩 89개에서 heapTotal 48MB → 89MB) V8 이 그 영역을 RSS 로 계속 들고 있다.
 * 바뀌었는지 보는 stat 확인은 가벼워서 상한 없이 한꺼번에 한다(두 번째 목록이 빠른 이유).
 */
export const PACK_READ_CONCURRENCY = 8;

/** 동시에 도는 작업을 max 개로 묶는다. 자리가 나면 기다리던 작업이 들어간다. */
function limiter(max: number): <T>(task: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async (task) => {
    while (active >= max) await new Promise<void>((resolve) => waiting.push(resolve));
    active += 1;
    try {
      return await task();
    } finally {
      active -= 1;
      waiting.shift()?.();
    }
  };
}

export interface PackIndex {
  /** 팩 폴더 이름 순서대로 요약을 돌려준다. 적어 둔 상태가 하나라도 다른 팩만 read 로 다시 읽는다. 돌려주는 값은 복사본이다. */
  summaries(names: readonly string[]): Promise<PackSummary[]>;
  /** 그 팩(없으면 전부)을 잊는다. 이때 읽는 중이던 결과는 적지 않는다. */
  forget(name?: string): void;
}

/** 팩 요약을 메모리에 둔다. 파싱·검증은 바뀐 팩만 하고, 바뀌었는지는 적어 둔 파일·폴더의 stat(ino·size·mtime·ctime)으로 본다. */
export function createPackIndex(read: (name: string) => Promise<PackEntry>, { concurrency = PACK_READ_CONCURRENCY }: { concurrency?: number } = {}): PackIndex {
  const entries = new Map<string, PackEntry>();
  let generation = 0;
  // 이 색인의 모든 목록(겹쳐 부른 것까지)이 상한 하나를 나눠 쓴다.
  const limit = limiter(Math.max(1, concurrency));
  // 읽는 중인 팩. 겹쳐 부른 목록(창이 사이드바·서재를 같이 읽을 때)이 같은 팩을 두 번 읽지 않게 결과를 같이 쓴다.
  // 그 사이 forget 이 불렸으면(세대가 다르면) 새로 읽는다.
  const reading = new Map<string, { generation: number; entry: Promise<PackEntry> }>();
  const readOnce = async (name: string): Promise<PackEntry> => {
    const current = reading.get(name);
    if (current && current.generation === generation) return current.entry;
    const job = { generation, entry: limit(() => read(name)) };
    reading.set(name, job);
    try {
      return await job.entry;
    } finally {
      if (reading.get(name) === job) reading.delete(name);
    }
  };
  const fresh = async (entry: PackEntry): Promise<boolean> =>
    (await Promise.all([...entry.stamps].map(async ([path, stamp]) => (await stampOf(path)) === stamp))).every(Boolean);
  return {
    async summaries(names) {
      const listed = new Set(names);
      for (const name of entries.keys()) if (!listed.has(name)) entries.delete(name);
      const started = generation;
      const summaries = await Promise.all(names.map(async (name) => {
        const cached = entries.get(name);
        if (cached && (await fresh(cached))) return cached.summary;
        const entry = await readOnce(name);
        // 읽는 사이에 forget 이 불렸으면(가져오기·편집) 이 결과는 낡았을 수 있다. 이번에는 돌려주되 적지 않는다.
        if (generation === started) entries.set(name, entry);
        return entry.summary;
      }));
      // 부르는 쪽이 고쳐도 기억한 요약이 바뀌지 않게 복사해 준다.
      return summaries.filter((summary): summary is PackSummary => summary !== null).map((summary) => structuredClone(summary));
    },
    forget(name) {
      generation += 1;
      if (name === undefined) entries.clear();
      else entries.delete(name);
    },
  };
}
