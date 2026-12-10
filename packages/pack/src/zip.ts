// zip 읽기·정규 JSON·서명 페이로드(팩·플러그인 공용). zip 을 만드는 쪽(deterministicZip)은 @opencharacter/core 에 있다.
import { Inflate } from 'fflate';
import { PackMessageError, packMessage, type PackMessageKey, type PackMessageParams } from './messages.ts';

export interface ArchiveLimits {
  entries: number;
  bytes: number;
}

export const ARCHIVE_LIMITS: ArchiveLimits = { entries: 2000, bytes: 100 * 1024 * 1024 };

export type HashBytes = (bytes: Uint8Array) => Promise<string>;

export async function hashFiles(files: Record<string, Uint8Array>, hash: HashBytes): Promise<Record<string, string>> {
  const result: Record<string, string> = Object.create(null);
  for (const path of Object.keys(files).sort(compareCodeUnits)) {
    const bytes = files[path];
    if (bytes !== undefined) result[path] = await hash(bytes);
  }
  return result;
}

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => (item === undefined ? 'null' : canonicalJson(item))).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => compareCodeUnits(a, b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  const text = JSON.stringify(value);
  if (text === undefined) throw new PackMessageError('cannotEncodeThisValueAsCanonicalJson', { value1: typeof value });
  return text;
}

export function signingPayload(manifest: object): Uint8Array {
  const rest = Object.fromEntries(Object.entries(manifest).filter(([key]) => key !== 'signature'));
  return new TextEncoder().encode(canonicalJson(rest));
}

/** zip 이 안전하지 않거나 깨졌을 때. message 는 번역된 문구, key 는 문구 키(경로 앞에 붙은 이유 등은 key 가 없다). */
export class ArchiveError extends Error {
  constructor(message: string, readonly key?: PackMessageKey) {
    super(message);
  }
}

function archiveError(key: PackMessageKey, params?: PackMessageParams): ArchiveError {
  return new ArchiveError(packMessage(key, params), key);
}

interface Entry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

export function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function u16(b: Uint8Array, at: number): number {
  if (at + 2 > b.length) throw archiveError('truncatedZipFile');
  return (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8);
}

function u32(b: Uint8Array, at: number): number {
  return u16(b, at) + u16(b, at + 2) * 0x10000;
}

export function unsafeName(name: string): string | undefined {
  if (name.includes('\\')) return packMessage('pathContainsABackslash');
  if (name.includes('\0')) return packMessage('pathContainsANulByte');
  if (name.startsWith('/') || /^[A-Za-z]:/.test(name)) return packMessage('absolutePath');
  const segments = name.split('/');
  if (segments.includes('..')) return packMessage('pathContains');
  if (segments.some((s) => s === '' || s === '.')) return packMessage('emptyPathSegment');
  return undefined;
}

function centralDirectory(zip: Uint8Array, limits: ArchiveLimits): Entry[] {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i -= 1) {
    if (u32(zip, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw archiveError('notAZipFile');
  const count = u16(zip, eocd + 10);
  const cdOffset = u32(zip, eocd + 16);
  if (count === 0xffff || cdOffset === 0xffffffff) throw archiveError('zip64IsUnsupported');
  if (count > limits.entries) throw archiveError('tooManyEntriesMaximum', { count, entries: limits.entries });

  const decoder = new TextDecoder('utf-8', { fatal: true });
  const entries: Entry[] = [];
  const destinations = new Map<string, 'file' | 'directory'>();
  let declared = 0;
  let at = cdOffset;
  for (let n = 0; n < count; n += 1) {
    if (u32(zip, at) !== 0x02014b50) throw archiveError('corruptCentralDirectory');
    const madeBy = zip[at + 5] ?? 0;
    const flags = u16(zip, at + 8);
    const method = u16(zip, at + 10);
    const compressedSize = u32(zip, at + 20);
    const size = u32(zip, at + 24);
    const nameLength = u16(zip, at + 28);
    const extraLength = u16(zip, at + 30);
    const commentLength = u16(zip, at + 32);
    const external = u32(zip, at + 38);
    const localOffset = u32(zip, at + 42);
    if (at + 46 + nameLength > zip.length) throw archiveError('truncatedZipFile');
    let name: string;
    try {
      name = decoder.decode(zip.subarray(at + 46, at + 46 + nameLength));
    } catch {
      throw archiveError('pathIsNotValidUtf8');
    }
    at += 46 + nameLength + extraLength + commentLength;

    const directory = name.endsWith('/');
    const bare = directory ? name.slice(0, -1) : name;
    const unsafe = unsafeName(bare);
    if (unsafe) throw new ArchiveError(`${unsafe}: ${name}`);
    const mode = Math.floor(external / 0x10000) & 0o170000;
    if (madeBy === 3 && mode === 0o120000) throw archiveError('linksAreNotAllowed', { name });
    if ((flags & 1) !== 0) throw archiveError('encryptedEntriesAreNotSupported', { name });
    const key = bare.normalize('NFC').toLowerCase().normalize('NFC') + '/';
    const previous = destinations.get(key);
    if (previous === 'file' || (previous && !directory)) throw archiveError('duplicateEntry', { name });
    destinations.set(key, directory ? 'directory' : 'file');
    if (directory) continue;
    if (method !== 0 && method !== 8) throw archiveError('unsupportedCompressionMethod', { method, name });
    declared += size;
    if (declared > limits.bytes) throw archiveError('unpackedSizeExceedsBytes', { bytes: limits.bytes });
    entries.push({ name, method, compressedSize, size, localOffset });
  }
  let previousFile: string | undefined;
  for (const path of [...destinations.keys()].sort(compareCodeUnits)) {
    if (previousFile && path.startsWith(previousFile)) throw archiveError('aFileAndFolderShareTheName', { previousFile });
    previousFile = destinations.get(path) === 'file' ? path : undefined;
  }
  return entries;
}

function extract(zip: Uint8Array, entry: Entry, budget: { left: number }): Uint8Array {
  const at = entry.localOffset;
  if (u32(zip, at) !== 0x04034b50) throw archiveError('corruptEntryHeader', { name: entry.name });
  const start = at + 30 + u16(zip, at + 26) + u16(zip, at + 28);
  const end = start + entry.compressedSize;
  if (end > zip.length) throw archiveError('truncatedZipEntry', { name: entry.name });
  const data = zip.subarray(start, end);
  if (entry.method === 0) {
    if (data.length !== entry.size) throw archiveError('sizeMismatch', { name: entry.name });
    budget.left -= data.length;
    if (budget.left < 0) throw archiveError('unpackedFilesAreTooLarge');
    return new Uint8Array(data);
  }
  const out = new Uint8Array(entry.size);
  let written = 0;
  const inflater = new Inflate((chunk) => {
    if (written + chunk.length > entry.size) throw archiveError('entryExceedsItsDeclaredSize', { name: entry.name });
    budget.left -= chunk.length;
    if (budget.left < 0) throw archiveError('unpackedFilesAreTooLarge');
    out.set(chunk, written);
    written += chunk.length;
  });
  const step = 64 * 1024;
  for (let i = 0; i < data.length; i += step) inflater.push(data.subarray(i, i + step), i + step >= data.length);
  if (data.length === 0) inflater.push(new Uint8Array(), true);
  if (written !== entry.size) throw archiveError('sizeMismatch', { name: entry.name });
  return out;
}

export function readZip(zip: Uint8Array, limits: ArchiveLimits = ARCHIVE_LIMITS): Record<string, Uint8Array> {
  const entries = centralDirectory(zip, limits);
  const budget = { left: limits.bytes };
  const files: Record<string, Uint8Array> = Object.create(null);
  for (const entry of entries) files[entry.name] = extract(zip, entry, budget);
  return files;
}
