// `.ocpack` 만들기. 읽기(readOcpack)는 @brnd-corp/altr-pack 에 있다.
import { EngineMessageError, engineMessages } from '../locale/messages/engineMessages.ts';
import { ArchiveError, compareCodeUnits, hashFiles, OCPACK_LIMITS, packJsonBytes, parsePackJson, type HashBytes, type PackManifest } from '@brnd-corp/altr-pack';
import { deterministicZip } from '../archive/zip.ts';

export { OCPACK_LIMITS, readOcpack, type OcpackRead } from '@brnd-corp/altr-pack';

/** `.ocpack` 에 넣는 파일. 숨김 파일·하위 폴더·그 밖의 형식은 뺀다. */
export const PACK_INCLUDE = /^(?:pack\.json|character\.yaml|images\.yaml|about\.md|detail\.html|about\/[^/.\\][^/\\]*\.md|story\/[^/.][^/]*\.ya?ml|lorebook\/[^/.][^/]*\.ya?ml|assets\/[^/.\\][^/\\]*\.(?:png|jpg|jpeg|webp|mp3|ogg|wav|m4a|mp4)|audio\/(?:index\.json|[a-zA-Z0-9_-]+\.(?:mp3|wav|ogg|m4a)))$/;

export interface PackInput {
  /** 팩 폴더 기준 상대 경로('/' 구분) → 바이트. */
  files: Record<string, Uint8Array>;
  /** 'sha256-<base64>' 를 돌려준다. */
  hash: HashBytes;
}

/**
 * 팩 폴더의 파일로 `.ocpack` 을 만든다. zip 안 pack.json 에 files 해시 목록을 채운다(원본은 건드리지 않음).
 * 항목은 경로순, 시각 1980-01-01, 압축 수준 9 로 고정한다.
 */
export async function buildOcpack(input: PackInput): Promise<{ zip: Uint8Array; included: string[]; excluded: string[]; manifest: PackManifest }> {
  const paths = Object.keys(input.files).sort(compareCodeUnits);
  const included = paths.filter((p) => PACK_INCLUDE.test(p));
  const excluded = paths.filter((p) => !PACK_INCLUDE.test(p));
  if (included.length > OCPACK_LIMITS.entries) throw new ArchiveError(engineMessages('tooManyPackEntriesMaximum', { entries: OCPACK_LIMITS.entries }));
  const parsed = parsePackJson(input.files['pack.json']);
  if (!parsed.ok) throw new Error(`pack.json: ${parsed.issues.map((i) => `${i.path || engineMessages('file')}: ${i.message}`).join('; ')}`);

  if (parsed.manifest.assetsFrom) throw new EngineMessageError('resolveSharedAssetsBeforePacking');
  const filesToHash: Record<string, Uint8Array> = {};
  for (const path of included) {
    const bytes = input.files[path];
    if (path !== 'pack.json' && bytes !== undefined) filesToHash[path] = bytes;
  }
  const files = await hashFiles(filesToHash, input.hash);
  const manifest: PackManifest = { ...parsed.manifest, files };

  const archive: Record<string, Uint8Array> = {};
  for (const path of included) {
    const bytes = path === 'pack.json' ? packJsonBytes(manifest) : input.files[path];
    if (bytes === undefined) continue;
    archive[path] = bytes;
  }
  const unpackedBytes = Object.values(archive).reduce((total, bytes) => total + bytes.byteLength, 0);
  if (unpackedBytes > OCPACK_LIMITS.bytes) throw new ArchiveError(engineMessages('packExceedsTheImportLimitOfBytes', { bytes: OCPACK_LIMITS.bytes }));
  return { zip: deterministicZip(archive), included, excluded, manifest };
}
