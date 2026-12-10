import { desktopMessages } from './locale/messages/desktopMessages.ts';
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PATH_SEGMENT_ID, type PluginApi } from '@opencharacter/core/studio';
import { createRefreshLock } from '@opencharacter/node/studio';

export function projectTools(home: string): NonNullable<PluginApi['projectTools']> {
  const dir = join(home, 'plugins', 'projects');
  const lock = createRefreshLock(home);
  const commandValid = (value: unknown): value is string => typeof value === 'string' && /^\/\S{1,180}$/u.test(value);
  function fileFor(id: string) {
    if (typeof id !== 'string' || !PATH_SEGMENT_ID.test(id)) throw new Error(desktopMessages('checkTheProjectId'));
    return join(dir, id + '.json');
  }
  async function read(file: string): Promise<string[] | undefined> {
    try {
      const data: unknown = JSON.parse(await readFile(file, {encoding:'utf8', flag:constants.O_RDONLY | constants.O_NOFOLLOW}));
      if (!Array.isArray(data) || !data.every(commandValid)) throw new Error(desktopMessages('checkProjectToolSettings'));
      return data;
    } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw e; }
  }
  async function save(file: string, values: string[]) {
    await mkdir(dir, {recursive:true, mode:0o700});
    const tmp = join(dir, randomUUID() + '.tmp');
    try {
      await writeFile(tmp, JSON.stringify(values), {flag:'wx',mode:0o600});
      await rename(tmp, file);
    } finally { await rm(tmp,{force:true}); }
    return values;
  }
  return {
    async disabled(id, legacy) {
      const file = fileFor(id);
      const stored = await read(file);
      if (stored || !legacy?.length) return stored ?? [];
      if (!Array.isArray(legacy) || !legacy.every(commandValid)) throw new Error(desktopMessages('checkExistingProjectToolSettings'));
      return lock.withLock('project-tools-' + id, async () => await read(file) ?? await save(file, [...new Set(legacy)]));
    },
    async setEnabled(id, command, enabled) {
      const file = fileFor(id);
      if (!commandValid(command) || typeof enabled !== 'boolean') throw new Error(desktopMessages('checkProjectToolSettings'));
      return lock.withLock('project-tools-' + id, async () => {
        const list = new Set(await read(file));
        if (enabled) list.delete(command); else list.add(command);
        return save(file, [...list]);
      });
    },
  };
}
