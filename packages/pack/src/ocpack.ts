// `.ocpack` 읽기: 한도·경로 검사 → files 해시 대조 → signature 제거. 만드는 쪽(buildOcpack)은 @opencharacter/core 에 있다.
import { issueMessage, packMessage } from './messages.ts';
import { ARCHIVE_LIMITS, ArchiveError, readZip, type HashBytes } from './zip.ts';
import { PackManifestSchema, type PackManifest } from './schema.ts';

/** 팩 검사 결과 한 줄. file 은 팩 안 파일, path 는 그 안의 칸('.' 구분), message 는 번역된 문구다. */
export interface Issue {
  file: string;
  path: string;
  message: string;
}

export type OcpackRead = { ok: true; files: Record<string, Uint8Array>; manifest: PackManifest } | { ok: false; issues: Issue[] };

export const OCPACK_LIMITS = ARCHIVE_LIMITS;

const enc = new TextEncoder();

/** pack.json 바이트를 스키마로 읽는다. 원본에 없던 market·language 는 기본값을 채우지 않고 뺀다. */
export function parsePackJson(bytes: Uint8Array | undefined): { ok: true; manifest: PackManifest } | { ok: false; issues: Issue[] } {
  if (bytes === undefined) return { ok: false, issues: [{ file: 'pack.json', path: '', message: packMessage('fileNotFound') }] };
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch (error) {
    return { ok: false, issues: [{ file: 'pack.json', path: '', message: packMessage('unreadableFormat', { value1: error instanceof Error ? error.message : String(error) }) }] };
  }
  const parsed = PackManifestSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, issues: parsed.error.issues.map((i) => ({ file: 'pack.json', path: i.path.join('.'), message: issueMessage(i) })) };
  const manifest: PackManifest = parsed.data;
  if (raw && typeof raw === 'object') {
    if (!('market' in raw)) delete manifest.market;
    if (!('language' in raw)) delete manifest.language;
  }
  return { ok: true, manifest };
}

/** zip 안에 넣을 pack.json 바이트(들여쓰기 2칸, 끝 줄바꿈). */
export function packJsonBytes(manifest: PackManifest): Uint8Array {
  return enc.encode(`${JSON.stringify(manifest, null, 2)}\n`);
}

/**
 * `.ocpack` 을 푼다. 한도·경로 검사 → files 해시 대조 → signature 제거(이 단계에는 검증 키가 없다).
 * 결과의 pack.json 바이트도 signature 를 뺀 manifest 로 다시 쓴다.
 * 서명 검증은 풀기 전에 verifyManifestSignature 로 따로 한다.
 */
export async function readOcpack(zip: Uint8Array, hash: HashBytes, limits: { entries: number; bytes: number } = OCPACK_LIMITS): Promise<OcpackRead> {
  const fail = (message: string, file = '.ocpack'): OcpackRead => ({ ok: false, issues: [{ file, path: '', message }] });
  let files: Record<string, Uint8Array>;
  try {
    files = readZip(zip, limits);
  } catch (error) {
    if (error instanceof ArchiveError) return fail(error.message);
    return fail(packMessage('couldNotUnzipFile', { value1: error instanceof Error ? error.message : String(error) }));
  }

  const parsed = parsePackJson(files['pack.json']);
  if (!parsed.ok) return parsed;
  if (parsed.manifest.assetsFrom) return fail(packMessage('archiveMustContainSharedAssets'), 'pack.json');
  const { signature: _signature, ...manifest } = parsed.manifest;

  if (manifest.files !== undefined) {
    const issues: Issue[] = [];
    for (const [path, bytes] of Object.entries(files)) {
      if (path === 'pack.json') continue;
      const expected = manifest.files[path];
      if (expected === undefined) issues.push({ file: path, path: '', message: packMessage('fileIsMissingFromThePackJsonFilesList') });
      else if (await hash(bytes) !== expected) issues.push({ file: path, path: '', message: packMessage('hashMismatch') });
    }
    for (const path of Object.keys(manifest.files)) {
      if (files[path] === undefined) issues.push({ file: path, path: '', message: packMessage('fileIsListedInFilesButMissingFromThe') });
    }
    if (issues.length > 0) return { ok: false, issues };
  }

  files['pack.json'] = packJsonBytes(manifest);
  return { ok: true, files, manifest: { market: 'KR', language: 'ko', ...manifest } };
}
