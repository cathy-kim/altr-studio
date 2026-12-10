import { desktopMessages } from './locale/messages/desktopMessages.ts';
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { AudioIndexSchema, AudioKindSchema, AudioPlacementSchema, PackManifestSchema,
  type AudioEntry, type PackAudioApi, type PackAudioTrack } from '@opencharacter/core/studio';
import { createRefreshLock } from '@opencharacter/node/studio';
import { assetUrl, resolveAsset } from './asset-protocol.ts';
import { dropLocalSignature } from './pack-signature.ts';

const maxAudioBytes = 32 * 1024 * 1024;

async function boundedFile(path: string, maxBytes: number) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > maxBytes) throw new Error(desktopMessages('checkTheFileFormatAndSize'));
    return await file.readFile();
  } finally { await file.close(); }
}

function audioHeader(bytes: Buffer, ext: string) {
  const tag = bytes.toString('latin1', 0, 12);
  switch (ext) {
    case '.wav': return tag.startsWith('RIFF') && tag.endsWith('WAVE');
    case '.ogg': return tag.startsWith('OggS');
    case '.mp3': return tag.startsWith('ID3') || (bytes[0] === 255 && ((bytes[1] ?? 0) & 224) === 224);
    case '.m4a': return tag.slice(4, 8) === 'ftyp';
    default: return false;
  }
}

export function packAudio(home: string, pick: () => Promise<string | null>,
  sceneIds: (packId: string) => Promise<string[]>): PackAudioApi {
  const lock = createRefreshLock(home);
  async function directory(packId: string) {
    PackManifestSchema.shape.id.parse(packId);
    const root = join(home, 'packs', packId);
    if (await realpath(root) !== join(await realpath(home), 'packs', packId) || !(await lstat(join(root, 'pack.json'))).isFile()) throw new Error(desktopMessages('packNotFound'));
    const dir = join(root, 'audio');
    try {
      if (!(await lstat(dir)).isDirectory()) throw new Error(desktopMessages('invalidPackAudioFolder'));
    } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
    return dir;
  }
  async function entries(dir: string) {
    try { return AudioIndexSchema.parse(JSON.parse((await boundedFile(join(dir, 'index.json'), 512 * 1024)).toString())); }
    catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []; throw e; }
  }
  async function save(dir: string, rows: AudioEntry[]) {
    const checked = AudioIndexSchema.parse(rows);
    // 서명을 먼저 지운다. 인덱스를 바꾼 뒤 서명 제거가 실패하면 호출자가 음원 파일을 지워
    // 인덱스가 없는 파일을 가리키게 된다. 서명만 먼저 빠지는 것은 안전하다(묶을 때 다시 서명한다).
    const root = dirname(dir);
    await lock.withLock('studio-' + basename(root), () => dropLocalSignature(root));
    const temp = join(dir, '.' + randomUUID());
    try {
      await writeFile(temp, JSON.stringify(checked), { flag: 'wx', mode: 0o600 });
      await rename(temp, join(dir, 'index.json'));
    } finally { await rm(temp, { force: true }); }
  }
  function tracks(dir: string, rows: AudioEntry[]): PackAudioTrack[] {
    return rows.map(({ file, ...row }) => {
      const url = assetUrl(home, join(dir, file));
      if (!url || !resolveAsset(home, url)) throw new Error(desktopMessages('audioFileMissingFromPack'));
      return { ...row, url };
    });
  }
  async function list(packId: string) {
    const dir = await directory(packId);
    return tracks(dir, await entries(dir));
  }
  return {
    list,
    async saveGenerated(packId, title, data, placement) {
      const checked = AudioPlacementSchema.parse(placement);
      const mime = typeof data === 'string' ? data.slice(0, data.indexOf(',')) : '';
      const ext = ['data:audio/mpeg;base64','data:audio/mp3;base64'].includes(mime) ? '.mp3' :
        ['data:audio/wav;base64','data:audio/x-wav;base64'].includes(mime) ? '.wav' : '';
      if (!ext || data.length > Math.ceil(maxAudioBytes / 3) * 4 + 64 || !title.trim()) throw new Error(desktopMessages('checkTheFormatAndSizeOfTheGeneratedAudio'));
      const bytes = Buffer.from(data.slice(mime.length + 1), 'base64');
      if (bytes.length > maxAudioBytes || !audioHeader(bytes,ext)) throw new Error(desktopMessages('couldNotReadTheGeneratedAudio'));
      const id = 'generated-' + createHash('sha256').update(bytes).digest('hex').slice(0,40);
      await directory(packId);
      return lock.withLock('audio-' + packId, async () => {
        const dir = await directory(packId);
        if (checked.sceneId !== null && !(await sceneIds(packId)).includes(checked.sceneId)) throw new Error(desktopMessages('sceneNotFound'));
        await mkdir(dir, {recursive:true});
        const rows = await entries(dir);
        const exists = rows.some(row=>row.id === id);
        const file = id + ext;
        const row = {...checked,id,file,title:title.trim().slice(0,256),kind:'bgm' as const};
        const next = exists ? rows.map(old => old.id === id ? row : old) : [...rows,row];
        const path = join(dir,file);
        if (!exists) await writeFile(path,bytes,{flag:'wx',mode:0o600});
        try { const result = tracks(dir,next); await save(dir,next); return result; }
        catch (e) { if (!exists) await rm(path,{force:true}); throw e; }
      });
    },
    async readBytes(packId, trackId) {
      const dir = await directory(packId);
      const entry = (await entries(dir)).find(track => track.id === trackId);
      const url = entry && assetUrl(home, join(dir, entry.file));
      const path = url && resolveAsset(home, url);
      if (!path) throw new Error(desktopMessages('registeredAudioNotFoundInPack'));
      const bytes = await boundedFile(path, maxAudioBytes);
      return Uint8Array.from(bytes).buffer;
    },
    async upload(packId, kind) {
      AudioKindSchema.parse(kind);
      await directory(packId);
      const source = await pick();
      if (!source) return list(packId);
      const ext = extname(source).toLowerCase();
      const bytes = await boundedFile(source, maxAudioBytes);
      if (!audioHeader(bytes, ext)) throw new Error(desktopMessages('chooseAnMp3WavOggOrM4aFile'));
      return lock.withLock('audio-' + packId, async () => {
        const dir = await directory(packId);
        await mkdir(dir, { recursive: true });
        const rows = await entries(dir);
        const id = randomUUID();
        const file = id + ext;
        const next = [...rows, { id, file, kind, title: basename(source, extname(source)), sceneId: null, loop: true }];
        const path = join(dir, file);
        await writeFile(path, bytes, { flag: 'wx', mode: 0o600 });
        try { const result = tracks(dir, next); await save(dir, next); return result; }
        catch (e) { await rm(path, { force: true }); throw e; }
      });
    },
    async update(packId, id, input) {
      const placement = AudioPlacementSchema.parse(input);
      await directory(packId);
      return lock.withLock('audio-' + packId, async () => {
        const dir = await directory(packId);
        const rows = await entries(dir);
        if (!rows.some(row => row.id === id)) throw new Error(desktopMessages('audioFileNotFound'));
        if (placement.sceneId !== null && !(await sceneIds(packId)).includes(placement.sceneId)) throw new Error(desktopMessages('sceneNotFound'));
        const next = rows.map(row => row.id === id ? { ...row, ...placement } : row);
        const result = tracks(dir, next);
        await save(dir, next);
        return result;
      });
    },
  };
}
