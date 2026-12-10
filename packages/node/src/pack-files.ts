import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { createHash } from 'node:crypto';
import { lstat, readdir, readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { assetInfo, PACK_INCLUDE, resolveSharedAssets, type AssetInfo, type Issue, type PackInput } from '@opencharacter/core/studio';

/** 'sha256-<base64>'. */
export async function sha256Tag(bytes: Uint8Array): Promise<string> {
  return `sha256-${createHash('sha256').update(bytes).digest('base64')}`;
}

function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR');
}

/**
 * 팩 폴더를 `.ocpack` 입력과 그림 목록으로 읽는다. 경로는 폴더 기준 상대 경로('/' 구분)다.
 * - 링크는 따라가지 않고 outside(오류)에 넣는다. 팩 밖 파일을 끌어올 수 있다.
 * - 숨김 폴더(.git 등)는 들어가지 않는다.
 * - `.ocpack` 에 넣지 않는 파일(README.md 등)은 이름만 알면 되므로 내용을 읽지 않고 빈 바이트로 둔다.
 */
export async function readPackFolder(dir: string): Promise<{ input: PackInput; assets: AssetInfo[]; outside: Issue[] }> {
  const files: Record<string, Uint8Array> = {};
  const assets: AssetInfo[] = [];
  const outside: Issue[] = [];

  const walk = async (abs: string, rel: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(abs, { withFileTypes: true });
    } catch (error) {
      if (isMissing(error)) return;
      throw error;
    }
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = rel === '' ? entry.name : `${rel}/${entry.name}`;
      const full = join(abs, entry.name);
      const info = await lstat(full);
      if (info.isSymbolicLink()) {
        outside.push({ file: path, path: '', message: nodeMessages('replaceTheLinkedFileWithARegularFileLinks') });
        continue;
      }
      if (info.isDirectory()) {
        if (!entry.name.startsWith('.')) await walk(full, path);
        continue;
      }
      if (!info.isFile()) continue;
      const included = PACK_INCLUDE.test(path);
      const bytes = included ? new Uint8Array(await readFile(full)) : new Uint8Array();
      files[path] = bytes;
      if (path.startsWith('assets/') && !entry.name.startsWith('.')) {
        assets.push({ path, bytes: info.size, ...(included ? assetInfo(path, bytes) : { format: 'other' }) });
      }
    }
  };

  await walk(dir, '');
  try {
    for (const path of await resolveSharedAssets(dir, files, { readFile, readdir, realpath })) {
      const bytes = files[path]!;
      assets.push({ path, bytes: bytes.length, ...assetInfo(path, bytes) });
    }
  } catch (error) {
    outside.push({ file: 'pack.json', path: 'assetsFrom', message: String(error) });
  }
  return { input: { files, hash: sha256Tag }, assets, outside };
}
