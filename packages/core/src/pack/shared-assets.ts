import { EngineMessageError } from '../locale/messages/engineMessages.ts';
import { PACK_INCLUDE } from './ocpack.ts';
import { PackManifestSchema } from '@brnd-corp/altr-pack';

interface SourceFs {
  realpath(path: string): Promise<string>;
  readFile(path: string): Promise<Uint8Array>;
  readdir(path: string, options: { withFileTypes: true }): Promise<{ name: string; isFile(): boolean }[]>;
}

export async function resolveSharedAssets(dir: string, files: Record<string, Uint8Array>, fs: SourceFs) {
  let raw: unknown;
  try { raw = JSON.parse(new TextDecoder().decode(files['pack.json'])); } catch { return []; }
  const parsed = PackManifestSchema.safeParse(raw);
  if (!parsed.success || !parsed.data.assetsFrom) return [];
  const { assetsFrom, ...manifest } = parsed.data;
  const canonical = async (path: string) => (await fs.realpath(path)).replaceAll('\\', '/');
  const folder = await canonical(dir);
  const kind = manifest.kind === 'character' ? 'characters/' : '';
  const suffix = '/markets/' + manifest.market.toLowerCase() + '/' + kind + manifest.id;
  let source: string;
  if (manifest.market !== 'KR' && folder.endsWith(suffix)) {
    source = folder.slice(0, -suffix.length) + '/altr/' + kind + assetsFrom;
  } else if (manifest.market !== 'KR' && manifest.id === manifest.market.toLowerCase() + '-' + assetsFrom && folder.endsWith('/examples/' + manifest.id)) {
    source = folder.slice(0, -manifest.id.length) + assetsFrom;
  } else {
    throw new EngineMessageError('invalidSharedAssetFolder');
  }
  const assets = source + '/assets', ownerPath = source + '/pack.json';
  if (await canonical(assets) !== assets || await canonical(ownerPath) !== ownerPath) throw new EngineMessageError('sharedAssetLink');
  const owner = PackManifestSchema.parse(JSON.parse(new TextDecoder().decode(await fs.readFile(ownerPath))));
  if (owner.id !== assetsFrom || owner.kind !== manifest.kind || owner.market !== 'KR' || owner.language !== 'ko' || owner.assetsFrom) throw new EngineMessageError('sharedAssetSourceMismatch');
  const added: string[] = [];
  for (const item of await fs.readdir(assets, { withFileTypes: true })) {
    const path = 'assets/' + item.name;
    if (!PACK_INCLUDE.test(path)) continue;
    if (!item.isFile()) throw new EngineMessageError('sharedAssetMustBeFile', { path });
    if (Object.hasOwn(files, path)) continue;
    files[path] = await fs.readFile(source + '/' + path);
    added.push(path);
  }
  files['pack.json'] = new TextEncoder().encode(JSON.stringify(manifest));
  return added;
}
