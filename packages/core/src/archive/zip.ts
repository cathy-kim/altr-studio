// zip 만들기(항목 순서·시각·압축 수준 고정). 읽기·정규 JSON·서명 페이로드는 @brnd-corp/altr-pack 에 있고, core 는 여기서 문구를 끼워 다시 내보낸다.
import '../pack/sdk-messages.ts';
import { zipSync, type Zippable } from 'fflate';
import { compareCodeUnits } from '@brnd-corp/altr-pack';

export { ARCHIVE_LIMITS, ArchiveError, canonicalJson, compareCodeUnits, hashFiles, readZip, signingPayload, unsafeName, type ArchiveLimits, type HashBytes } from '@brnd-corp/altr-pack';

export function deterministicZip(files: Record<string, Uint8Array>): Uint8Array {
  const fixedMtime = new Date(1980, 0, 1, 0, 0, 0);
  const zippable: Zippable = {};
  for (const path of Object.keys(files).sort(compareCodeUnits)) {
    const bytes = files[path];
    if (bytes === undefined) continue;
    zippable[path] = [bytes, { level: 9, mtime: fixedMtime }];
  }
  return zipSync(zippable);
}
