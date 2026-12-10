import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { coverRefMimeType, hasDeclaredFsAccess, PATH_SEGMENT_ID, type PluginPermissions, type ReferenceMeta } from '@opencharacter/core/studio';
import { linkBytes, type LinkOptions } from './link.ts';
import { extractPages } from './extract.ts';

type Source = { path: string } | { url: string };
type Range = { pages?: [number, number]; maxChars: number };
export interface CoverImage { bytes: Uint8Array; mimeType: 'image/png' | 'image/jpeg' | 'image/webp' }
export interface ReferenceStore {
  import(src: Source, scope: string, perms: PluginPermissions): Promise<ReferenceMeta>;
  list(scope: string): Promise<ReferenceMeta[]>;
  read(id: string, o: Range): Promise<string>;
  readImage(id: string): Promise<CoverImage>;
}
interface Options extends LinkOptions { maxPages?: number; maxBytes?: number; timeoutMs?: number; workerUrl?: URL }
const digest = /^[a-f0-9]{64}$/;
const byteLimit = 5 * 1024 * 1024;
const maxReadChars = 32_000;
const kinds = new Map<string, ReferenceMeta['kind']>([
  ['pdf', 'pdf'], ['docx', 'docx'], ['txt', 'txt'], ['md', 'md'],
  ...['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'bmp'].map((ext): [string, 'image'] => [ext, 'image']),
]);

function hasCode(error: unknown, ...codes: string[]) {
  return error instanceof Error && 'code' in error && codes.includes(String(error.code));
}

async function exists(path: string) {
  return lstat(path).then(() => true, () => false);
}

async function directory(path: string, create = false) {
  if (create) {
    try { await mkdir(path, { mode: 0o700 }); }
    catch (error) { if (!hasCode(error, 'EEXIST')) throw error; }
  }
  if (!(await lstat(path)).isDirectory()) throw new Error(nodeMessages('referencePathIsNotADirectory'));
}

async function readBounded(path: string, max: number): Promise<Buffer> {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > max) throw new Error(nodeMessages('referenceFileTypeOrSizeIsUnsupported'));
    const bytes = Buffer.alloc(info.size + 1);
    let size = 0;
    while (size < bytes.length) {
      const { bytesRead } = await file.read(bytes, size, bytes.length - size);
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (size > info.size) throw new Error(nodeMessages('fileChangedWhileReading'));
    return bytes.subarray(0, size);
  } finally { await file.close(); }
}

export function openReferenceStore(home: string, scope: string, granted: PluginPermissions, options: Options = {}): ReferenceStore {
  if (!PATH_SEGMENT_ID.test(scope)) throw new Error(nodeMessages('invalidReferenceScope'));
  const maxBytes = options.maxBytes ?? byteLimit;
  const maxPages = options.maxPages ?? 200;
  const timeoutMs = options.timeoutMs ?? 30_000;
  for (const [value, cap] of [[maxBytes, byteLimit], [maxPages, 200], [timeoutMs, 30_000]] as const) {
    if (!Number.isSafeInteger(value) || value < 1 || value > cap) throw new Error(nodeMessages('invalidReferenceLimit'));
  }
  const root = join(home, 'refs');
  const dir = join(root, scope);

  function authorize(selected: string, access: 'read' | 'write', perms = granted) {
    if (selected !== scope || !hasDeclaredFsAccess(perms, access, `refs/${scope}`)) throw new Error(nodeMessages('referenceAccessDenied'));
  }

  async function scopeDirectory(create = false) {
    if (create) await mkdir(home, { recursive: true, mode: 0o700 });
    await directory(root, create);
    await directory(dir, create);
  }

  async function metaFor(id: string): Promise<ReferenceMeta> {
    const record = join(dir, id);
    await directory(record);
    const meta: ReferenceMeta = JSON.parse((await readBounded(join(record, 'meta.json'), 256 * 1024)).toString());
    if (meta.id !== id || meta.scope !== scope) throw new Error(nodeMessages('referenceMetadataMismatch'));
    if (meta.sourceUrl) meta.sourceUrl = new URL(meta.sourceUrl).origin;
    return meta;
  }

  async function storedImage(meta: ReferenceMeta): Promise<CoverImage> {
    const ext = extname(meta.title).slice(1).toLowerCase();
    if (meta.kind !== 'image' || kinds.get(ext) !== 'image') throw new Error(nodeMessages('selectAnImageAsAStyleReference'));
    const bytes = await readBounded(join(dir, meta.id, 'original.' + ext), maxBytes);
    if (createHash('sha256').update(bytes).digest('hex') !== meta.id) throw new Error(nodeMessages('referenceImageHasChanged'));
    const mimeType = coverRefMimeType(bytes);
    if (!mimeType) throw new Error(nodeMessages('useAPngJpegOrWebpStyleReference'));
    return { bytes, mimeType };
  }

  return {
    async import(src, selected, perms) {
      authorize(selected, 'write');
      authorize(selected, 'write', perms);
      const deadline = performance.now() + timeoutMs;
      const signal = AbortSignal.timeout(timeoutMs);
      const title = 'url' in src ? new URL(src.url).hostname : basename(src.path);
      const ext = 'url' in src ? 'html' : extname(title).slice(1).toLowerCase();
      const kind = 'url' in src ? 'link' : kinds.get(ext);
      if (!kind) throw new Error(nodeMessages('unsupportedReference'));
      let bytes: Buffer;
      if ('url' in src) {
        if (src.url.length > 8192) throw new Error(nodeMessages('linkIsTooLong'));
        bytes = await Promise.race([
          linkBytes(src.url, perms, maxBytes, signal, options, granted),
          new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })),
        ]);
      } else bytes = await readBounded(src.path, maxBytes);
      signal.throwIfAborted();
      const id = createHash('sha256').update(bytes).digest('hex');
      let pages: string[];
      switch (kind) {
        case 'pdf':
        case 'docx':
        case 'link': pages = await extractPages({ kind, bytes, maxPages, maxBytes }, signal, options.workerUrl); break;
        case 'image': pages = [nodeMessages('imageReference')]; break;
        default: pages = [bytes.toString('utf8')];
      }
      const meta: ReferenceMeta = { id, scope, title, kind, bytes: bytes.length, importedAt: Date.now(),
        ...(kind === 'image' && { coverEligible: !!coverRefMimeType(bytes) }),
        ...(kind === 'pdf' && { pages: pages.map((s, i) => ({ n: i + 1, chars: s.length, imageOnly: !s })) }),
        ...('url' in src && { sourceUrl: new URL(src.url).origin }),
      };
      signal.throwIfAborted();
      await scopeDirectory(true);
      const stage = await mkdtemp(join(dir, '.import-'));
      try {
        const mode = { mode: 0o600, flag: 'wx' };
        await writeFile(join(stage, 'original.' + ext), bytes, mode);
        await writeFile(join(stage, 'pages.json'), JSON.stringify(pages), mode);
        await writeFile(join(stage, 'meta.json'), JSON.stringify(meta), mode);
        if (performance.now() >= deadline) throw new Error(nodeMessages('referenceProcessingTimedOut'));
        signal.throwIfAborted();
        try { await rename(stage, join(dir, id)); }
        catch (error) {
          // 이미 있는 폴더 위로 옮기면 POSIX 는 EEXIST·ENOTEMPTY, Windows 는 EPERM 을 낸다. EPERM 은 대상이 실제로 있을 때만 같은 경우로 본다.
          if (!hasCode(error, 'EEXIST', 'ENOTEMPTY') && !(hasCode(error, 'EPERM') && await exists(join(dir, id)))) throw error;
          const existing = await metaFor(id);
          if (existing.kind !== kind) throw new Error(nodeMessages('referencesWithTheSameShaHaveConflictingFormats'));
          return { ...existing, ...(kind === 'image' && { coverEligible: meta.coverEligible }) };
        }
        return meta;
      } finally { await rm(stage, { recursive: true, force: true }); }
    },
    async list(selected) {
      authorize(selected, 'read');
      try { await scopeDirectory(); }
      catch (error) { if (hasCode(error, 'ENOENT')) return []; throw error; }
      const result: ReferenceMeta[] = [];
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        if (!entry.isDirectory() || !digest.test(entry.name)) continue;
        const meta = await metaFor(entry.name);
        if (meta.kind === 'image' && meta.coverEligible === undefined) {
          meta.coverEligible = await storedImage(meta).then(() => true, () => false);
        }
        result.push(meta);
      }
      return result.sort((a, b) => a.id.localeCompare(b.id));
    },
    async readImage(id) {
      authorize(scope, 'read');
      if (!digest.test(id)) throw new Error(nodeMessages('invalidReferenceImageId'));
      await scopeDirectory();
      return storedImage(await metaFor(id));
    },
    async read(id, o) {
      authorize(scope, 'read');
      if (!digest.test(id) || !Number.isSafeInteger(o.maxChars) || o.maxChars < 0) throw new Error(nodeMessages('invalidReferenceReadRequest'));
      await scopeDirectory();
      const meta = await metaFor(id);
      const count = meta.pages?.length ?? 1;
      const range = o.pages ?? [1, count];
      if (!Array.isArray(range) || range.length !== 2 || !range.every(Number.isSafeInteger) ||
        range[0] < 1 || range[1] < range[0] || range[1] > count) throw new Error(nodeMessages('invalidReferencePageRange'));
      const pages: string[] = JSON.parse((await readBounded(join(dir, id, 'pages.json'), byteLimit * 6 + 2048)).toString());
      return pages.slice(range[0] - 1, range[1]).map(s => !s && meta.kind === 'pdf' ? nodeMessages('imageOnlyPage') : s)
        .join('\n').slice(0, Math.min(o.maxChars, maxReadChars)).replace(/[\uD800-\uDBFF]$/u, '');
    },
  };
}
