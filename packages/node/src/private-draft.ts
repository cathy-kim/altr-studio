import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { constants } from 'node:fs';
import { open, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Pack, PackManifest } from '@opencharacter/core/studio';

export const PACK_ORIGIN_FILE = '.oc-pack-origin';
const webnovelId = /^webnovel-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function creationRecord(dir: string) {
  const { dev, ino } = await stat(dir, { bigint: true });
  return `webnovel:${dev}:${ino}`;
}

export async function recordPackOrigin(dir: string, origin: 'webnovel' | 'imported') {
  const value = origin === 'webnovel' ? await creationRecord(dir) : 'imported';
  await writeFile(join(dir, PACK_ORIGIN_FILE), value, { flag: 'wx', mode: 0o600 });
}

export async function privateDraftOrigin(dir: string, manifest: PackManifest): Promise<Pack['privateDraft']> {
  if (manifest.license !== 'private' || manifest.files || manifest.signature) return;
  let file;
  try {
    file = await open(join(dir, PACK_ORIGIN_FILE), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const info = await file.stat();
    if (info.isFile() && info.size <= 128 && await file.readFile('utf8') === await creationRecord(dir)) return 'created';
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    if (manifest.creator === 'Studio' && manifest.kind === 'story' && manifest.tags.includes(nodeMessages('draft')) && webnovelId.test(manifest.id)) {
      return 'unverified';
    }
  } finally {
    await file?.close();
  }
}
