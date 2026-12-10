import { desktopMessages } from './locale/messages/desktopMessages.ts';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PackManifestSchema, StudioLayoutSchema, type StudioLayout } from '@opencharacter/core/studio';

/**
 * 작업 상태: 흐름 노드 좌표·캔버스 타일 위치·탭 배치. 팩 폴더 밖 <home>/studio-work/<작품 id>.json 에 둔다.
 * pack.json·서명 대상 파일에는 넣지 않으므로 고쳐도 팩 서명이 깨지지 않는다.
 */
export function createStudioLayout(home: string) {
  async function folder(create: boolean) {
    const dir = join(await realpath(home), 'studio-work');
    if (create) await mkdir(dir, { recursive: true });
    const real = await realpath(dir).catch((error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') return dir; throw error; });
    if (real !== dir) throw new Error(desktopMessages('checkThePackFolder'));
    return dir;
  }
  const fileOf = (dir: string, id: string) => join(dir, PackManifestSchema.shape.id.parse(id) + '.json');
  return {
    async get(id: string): Promise<StudioLayout | null> {
      const file = fileOf(await folder(false), id);
      let text: string;
      try { text = await readFile(file, 'utf8'); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; }
      let doc: unknown;
      try { doc = JSON.parse(text); } catch { return null; }
      // 깨진 파일은 처음 배치로 연다. 다음 저장이 덮어쓴다.
      const parsed = StudioLayoutSchema.safeParse(doc);
      return parsed.success ? parsed.data : null;
    },
    async set(id: string, layout: StudioLayout): Promise<void> {
      PackManifestSchema.shape.id.parse(id);
      const value = StudioLayoutSchema.parse(layout);
      const file = fileOf(await folder(true), id);
      const temp = file + '.' + randomUUID();
      try {
        await writeFile(temp, JSON.stringify(value), { flag: 'wx', mode: 0o600 });
        await rename(temp, file);
      } finally { await rm(temp, { force: true }); }
    },
  };
}
