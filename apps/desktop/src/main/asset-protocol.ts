import { openAsBlob, realpathSync, statSync } from 'node:fs';
import { extname, isAbsolute, join, relative, sep } from 'node:path';

export const ASSET_SCHEME = 'oc-asset';
const PACK_ID = /^[a-z0-9][a-z0-9-]{0,62}$/;
const MEDIA_TYPES: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
};

/** 팩에서 표시·재생할 수 있는 파일의 MIME. */
export function assetType(path: string): string | undefined {
  return MEDIA_TYPES[extname(path).toLowerCase()];
}

export async function audioResponse(path: string, type: string, range: string | null): Promise<Response> {
  const file = await openAsBlob(path, { type });
  const headers = new Headers({ 'Accept-Ranges': 'bytes', 'Content-Type': type });
  if (!range) {
    headers.set('Content-Length', String(file.size));
    return new Response(file, { headers });
  }
  const parts = /^bytes=(\d*)-(\d*)$/.exec(range);
  const start = parts?.[1] ? Number(parts[1]) : Math.max(0, file.size - Number(parts?.[2]));
  const end = parts?.[1] && parts[2] ? Math.min(Number(parts[2]), file.size - 1) : file.size - 1;
  if (!parts || (!parts[1] && !parts[2]) || start > end || start >= file.size) {
    headers.set('Content-Range', 'bytes */' + file.size);
    return new Response(null, { status: 416, headers });
  }
  headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + file.size);
  headers.set('Content-Length', String(end - start + 1));
  return new Response(file.slice(start, end + 1), { status: 206, headers });
}

function decodeSegment(raw: string): string | null {
  let segment: string;
  try {
    segment = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (segment === '' || segment === '.' || segment === '..') return null;
  if (segment.includes('/') || segment.includes('\\') || segment.includes('\0')) return null;
  return segment;
}

function inside(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

/**
 * oc-asset://pack/<packId>/<상대 경로> 를 <home>/packs/<packId>/<경로> 로 바꾼다.
 * 링크를 따라간 실제 경로가 그 팩 안의 미디어 파일일 때만 돌려준다.
 */
export function resolveAsset(home: string, url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== `${ASSET_SCHEME}:` || parsed.hostname !== 'pack' || parsed.search !== '' || parsed.hash !== '') return null;
  const raw = parsed.pathname.split('/').slice(1);
  const segments = raw.map(decodeSegment);
  const [packId, ...rest] = segments;
  if (packId === undefined || packId === null || !PACK_ID.test(packId) || rest.length === 0) return null;
  const parts: string[] = [];
  for (const segment of rest) {
    if (segment === null) return null;
    parts.push(segment);
  }
  const target = join(home, 'packs', packId, ...parts);
  if (assetType(target) === undefined) return null;
  try {
    const packRoot = realpathSync(join(home, 'packs', packId));
    if (packRoot !== join(realpathSync(join(home, 'packs')), packId)) return null;
    const real = realpathSync(target);
    if (!inside(packRoot, real) || assetType(real) === undefined || !statSync(real).isFile()) return null;
    return real;
  } catch {
    return null;
  }
}

/** <home>/packs 안의 절대 경로를 렌더러가 쓸 oc-asset 주소로 바꾼다. 밖이면 undefined. */
export function assetUrl(home: string, path: string): string | undefined {
  const packs = join(home, 'packs');
  if (!inside(packs, path)) return undefined;
  const segments = relative(packs, path).split(sep);
  if (segments.length < 2) return undefined;
  return `${ASSET_SCHEME}://pack/${segments.map(encodeURIComponent).join('/')}`;
}
