import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { randomBytes } from 'node:crypto';
import { access, cp, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  loadPack, MARKET_LANGUAGE, PACK_INCLUDE, PackManifestSchema, readOcpack, readPackAbout, readPackDetailHtml,
  type Issue, type Market, type Pack, type PackManifest, type PackSummary, type Rating,
} from '@opencharacter/core/studio';
import { nodePackFs } from './files.ts';
import { createPackIndex, stampedRead } from './pack-index.ts';
import { readPackFolder, sha256Tag } from './pack-files.ts';
import { PACK_ORIGIN_FILE, privateDraftOrigin, recordPackOrigin } from './private-draft.ts';

/**
 * 본 앱 서재가 끼우는 확장(시장 정책·캐릭터 카드 변환은 비공개 core 다). Studio 단독 빌드는 끼우지 않는다:
 * 시장으로 거르지 않고, 캐릭터 카드는 가져오지 않는다(팩 폴더·.ocpack 만).
 */
export interface PackLibraryPorts {
  /** 팩이 이 시장의 서재에 보이는지. 없으면 시장으로 거르지 않는다. */
  matchesMarket?(manifest: PackManifest, market: Market): boolean;
  /** 캐릭터 카드(PNG·JSON)를 팩으로 바꾼다. 없으면 카드 가져오기를 거절한다. */
  characterCard?(input: { fileName: string; bytes: Uint8Array; rating: Rating }):
    { ok: true; result: { pack: Pack; files: Record<string, Uint8Array> } } | { ok: false; issues: Issue[] };
}

export interface PackLibrary {
  list(): Promise<PackSummary[]>;
  get(packId: string): Promise<Pack | undefined>;
  /** 검사한 뒤 packs/<id>/ 로 복사한다. 같은 id 는 덮어쓴다(같은 팩의 새 버전). 심볼릭 링크는 복사하지 않는다. */
  importFolder(dir: string, market?: Market): Promise<{ ok: true; pack: PackSummary } | { ok: false; issues: Issue[] }>;
  /** 카드는 이름에서 id 를 만든다. 이미 있는 id 면 덮어쓰지 않고 `-2`, `-3`… 을 붙인다. */
  importCard(file: string, rating: Rating, market?: Market): Promise<{ ok: true; pack: PackSummary } | { ok: false; issues: Issue[] }>;
  /** `.ocpack` 을 검사(한도·경로·해시)한 뒤 임시 폴더에 풀어 importFolder 와 같은 길로 넣는다. 서명은 지운다. */
  importOcpack(file: string, market?: Market): Promise<{ ok: true; pack: PackSummary } | { ok: false; issues: Issue[] }>;
  remove(packId: string): Promise<void>;
  /**
   * 이 보관함 밖에서 팩 폴더를 고친 뒤 부른다(Studio 편집·번들 갱신). 그 팩(없으면 전부)의 목록 캐시를 지우고 onChange 를 부른다.
   * 부르지 않아도 다음 list 가 파일 변경을 알아채지만, 화면에 바로 알리려면 부른다.
   */
  invalidate(packId?: string): void;
  /** 팩 목록이 바뀌면(가져오기·삭제·invalidate) 부른다. 끊는 함수를 돌려준다. */
  onChange(listener: (packId?: string) => void): () => void;
}

function validId(id: string): boolean {
  return PackManifestSchema.shape.id.safeParse(id).success;
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/** 실제 경로(링크를 따라간 뒤)가 root 안인지. */
function within(root: string, full: string): boolean {
  const rel = relative(root, full);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

/**
 * 팩 안을 가리키는 상대 경로만 절대 경로로 바꾼다. `..` 이나 절대 경로, 없는 파일,
 * 그리고 링크를 따라가면 팩 밖으로 나가는 파일은 무시한다.
 */
async function insidePack(root: string, path: string | undefined, touch?: (full: string) => Promise<void>): Promise<string | undefined> {
  if (path === undefined || path === '' || isAbsolute(path) || path.split(/[\\/]/).includes('..')) return undefined;
  const full = resolve(root, path);
  if (!within(root, full)) return undefined;
  await touch?.(full);
  try {
    return within(await realpath(root), await realpath(full)) ? full : undefined;
  } catch {
    return undefined;
  }
}

/** 이미 쓰인 id 면 `-2`, `-3`… 을 붙여 비어 있는 id 를 찾는다. id 길이 한도(63자)를 넘지 않게 앞을 자른다. */
async function freeId(base: string, taken: (id: string) => Promise<boolean>): Promise<string> {
  if (!(await taken(base))) return base;
  for (let n = 2; ; n += 1) {
    const suffix = `-${n}`;
    const id = `${base.slice(0, 63 - suffix.length).replace(/-+$/, '')}${suffix}`;
    if (validId(id) && !(await taken(id))) return id;
  }
}

/** touch: 그림 파일이 있는지 보기 직전에 그 경로로 부른다(PackIndex 가 그 폴더를 지켜본다). */
async function summarize(root: string, pack: Pack, touch?: (full: string) => Promise<void>): Promise<PackSummary> {
  const { manifest } = pack;
  const coverPath = await insidePack(root, manifest.cover, touch);
  const characters = await Promise.all(pack.characters.map(async (c) => {
    const portraitPath = await insidePack(root, c.portrait, touch);
    return { id: c.id, name: c.name, ...(portraitPath ? { portraitPath } : {}) };
  }));
  const images: Array<{ label: string; path: string }> = [];
  for (const image of pack.images ?? []) {
    const path = await insidePack(root, image.file, touch);
    if (path) images.push({ label: image.label, path });
  }
  return {
    id: manifest.id,
    name: manifest.name,
    kind: manifest.kind,
    ...(manifest.format !== undefined ? { format: manifest.format } : {}),
    market: manifest.market ?? 'KR',
    language: manifest.language ?? 'ko',
    rating: manifest.rating,
    ...(manifest.tagline !== undefined ? { tagline: manifest.tagline } : {}),
    tags: manifest.tags,
    ...(coverPath ? { coverPath } : {}),
    characters,
    ...(images.length > 0 ? { images } : {}),
    // 검증할 공개키가 없는 이 단계에서는 모든 팩이 로컬이다(가져올 때 서명을 지운다).
    local: true,
  };
}

/** 팩 보관함. 가져온 팩은 <home>/packs/<id>/ 에 복사본으로 둔다. */
export function openPackLibrary(home: string, ports: PackLibraryPorts = {}): PackLibrary {
  const packsDir = join(home, 'packs');
  const fs = nodePackFs();
  const dirOf = (id: string): string => join(packsDir, id);
  // 목록은 바뀐 팩만 다시 읽는다. 이 보관함이 쓰면 바로 잊고, 다른 프로세스·편집기가 쓴 것은 파일 상태로 알아챈다.
  const index = createPackIndex(async (name) => {
    const read = stampedRead(fs, dirOf(name));
    const result = await loadPack(read.fs, dirOf(name));
    return { summary: result.ok ? await summarize(dirOf(name), result.pack, read.touch) : null, stamps: read.stamps };
  });
  const listeners = new Set<(packId?: string) => void>();
  const changed = (packId?: string): void => {
    index.forget(packId);
    for (const listener of [...listeners]) {
      try {
        listener(packId);
      } catch {
        // 듣는 쪽의 오류가 가져오기·삭제를 깨뜨리지 않게 한다
      }
    }
  };

  /** 임시 폴더에 다 쓴 뒤 바꿔치기해서, 덮어쓰는 도중에 반쯤 쓰인 팩이 남지 않게 한다. */
  const install = async (id: string, fill: (dir: string) => Promise<void>): Promise<void> => {
    await mkdir(packsDir, { recursive: true });
    const temp = join(packsDir, `.tmp-${id}-${randomBytes(4).toString('hex')}`);
    try {
      await fill(temp);
      try {
        await rm(dirOf(id), { recursive: true, force: true });
        await rename(temp, dirOf(id));
      } finally {
        // 바꿔치기가 중간에 실패해도(옛 폴더만 지워짐) 목록이 바뀌었을 수 있다.
        changed(id);
      }
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  };

  const loaded = async (id: string): Promise<{ ok: true; pack: PackSummary } | { ok: false; issues: Issue[] }> => {
    const result = await loadPack(fs, dirOf(id));
    if (!result.ok) return result;
    return { ok: true, pack: await summarize(dirOf(id), result.pack) };
  };

  const importFolder = async (dir: string, market?: Market): Promise<{ ok: true; pack: PackSummary } | { ok: false; issues: Issue[] }> => {
    const source = resolve(dir);
    const result = await loadPack(fs, source);
    if (!result.ok) return result;
    if (market && ports.matchesMarket && !ports.matchesMarket(result.pack.manifest, market)) return { ok: false, issues: [{ file: 'pack.json', path: 'market', message: nodeMessages('packFromAnotherMarket') }] };
    const id = result.pack.manifest.id;
    const target = dirOf(id);
    if (source === target || source.startsWith(`${target}${sep}`)) return loaded(id);
    const shared = result.pack.manifest.assetsFrom ? await readPackFolder(source) : undefined;
    if (shared?.outside.length) return { ok: false, issues: shared.outside };
    await install(id, async (temp) => {
      // 팩 안의 링크는 팩 밖 파일을 가리킬 수 있다. 따라가지도 복사하지도 않는다(넘겨받은 폴더 자체는 예외).
      await cp(source, temp, { recursive: true, filter: async from => from === source ||
        (relative(source, from).toLowerCase() !== PACK_ORIGIN_FILE && !(await lstat(from)).isSymbolicLink()) });
      if (shared) {
        await mkdir(join(temp, 'assets'), { recursive: true });
        for (const [path, data] of Object.entries(shared.input.files)) {
          if (path === 'pack.json' || (path.startsWith('assets/') && PACK_INCLUDE.test(path))) await writeFile(join(temp, path), data);
        }
      }
      if (result.pack.manifest.license === 'private') await recordPackOrigin(temp, 'imported');
    });
    return loaded(id);
  };

  return {
    async list() {
      let names: string[];
      try {
        names = (await readdir(packsDir, { withFileTypes: true })).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name);
      } catch {
        return [];
      }
      return index.summaries(names.sort());
    },
    async get(packId) {
      if (!validId(packId)) return undefined;
      const result = await loadPack(fs, dirOf(packId));
      if (!result.ok) return;
      const origin = await privateDraftOrigin(dirOf(packId), result.pack.manifest);
      const aboutText = await readPackAbout(fs, dirOf(packId), result.pack.manifest);
      const detailHtml = await readPackDetailHtml(fs, dirOf(packId), result.pack.manifest);
      return { ...result.pack, ...(origin ? { privateDraft: origin } : {}), ...(aboutText !== null ? { aboutText } : {}), ...(detailHtml !== null ? { detailHtml } : {}) };
    },
    importFolder,
    async importOcpack(file, market) {
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await readFile(file));
      } catch {
        return { ok: false, issues: [{ file: basename(file), path: '', message: nodeMessages('couldNotReadTheFile') }] };
      }
      const read = await readOcpack(bytes, sha256Tag);
      if (!read.ok) return read;
      const temp = await mkdtemp(join(tmpdir(), 'occ-ocpack-'));
      try {
        for (const [path, data] of Object.entries(read.files)) {
          // readOcpack 이 경로를 검사했다. 한 번 더 폴더 안인지 본다.
          const target = resolve(temp, path);
          if (!within(temp, target)) return { ok: false, issues: [{ file: path, path: '', message: nodeMessages('pathPointsOutsideThePack') }] };
          await mkdir(dirname(target), { recursive: true });
          try {
            await writeFile(target, data, { flag: 'wx' });
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
            return { ok: false, issues: [{ file: path, path: '', message: nodeMessages('packPathIsAlreadyInUse') }] };
          }
        }
        return await importFolder(temp, market);
      } finally {
        await rm(temp, { recursive: true, force: true });
      }
    },
    async importCard(file, rating, market) {
      if (!ports.characterCard) return { ok: false, issues: [{ file: basename(file), path: '', message: nodeMessages('characterCardImportUnavailable') }] };
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await readFile(file));
      } catch {
        return { ok: false, issues: [{ file: basename(file), path: '', message: nodeMessages('couldNotReadTheFile') }] };
      }
      const result = ports.characterCard({ fileName: basename(file), bytes, rating });
      if (!result.ok) return result;
      const { pack, files } = result.result;
      if (market) {
        Object.assign(pack.manifest, { market, language: MARKET_LANGUAGE[market] });
        if (ports.matchesMarket && !ports.matchesMarket(pack.manifest, market)) return { ok: false, issues: [{ file: basename(file), path: 'rating', message: nodeMessages('ratingUnavailableInMarket') }] };
      }
      // 이름이 같은 다른 카드가 이미 있으면 그 팩(과 그 대화·기억)을 덮어쓰지 않는다.
      const id = await freeId(pack.manifest.id, (candidate) => exists(dirOf(candidate)));
      // character.yaml 과 로어북은 JSON 으로 쓴다. JSON 은 그대로 YAML 이다.
      await install(id, async (temp) => {
        await mkdir(temp, { recursive: true });
        await writeFile(join(temp, 'pack.json'), `${JSON.stringify({ ...pack.manifest, id }, null, 2)}\n`);
        const character = pack.characters[0];
        await writeFile(join(temp, 'character.yaml'), `${JSON.stringify(character, null, 2)}\n`);
        if (pack.lore.length > 0) {
          await mkdir(join(temp, 'lorebook'), { recursive: true });
          await writeFile(join(temp, 'lorebook', 'card.yaml'), `${JSON.stringify(pack.lore, null, 2)}\n`);
        }
        for (const [path, data] of Object.entries(files)) {
          const target = join(temp, path);
          await mkdir(dirname(target), { recursive: true });
          await writeFile(target, data);
        }
      });
      return loaded(id);
    },
    async remove(packId) {
      if (!validId(packId)) throw new Error(nodeMessages('invalidPackId', { packId }));
      try {
        await rm(dirOf(packId), { recursive: true, force: true });
      } finally {
        changed(packId);
      }
    },
    invalidate: changed,
    onChange(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
