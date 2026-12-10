import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getLocale, hasDeclaredFsAccess, t, WebnovelDraftSchema, type PluginPermissions } from '@opencharacter/core/studio';
import { recordPackOrigin } from '../private-draft.ts';

export async function saveWebnovelDraft(home: string, content: string, signal: AbortSignal,
  authorize: () => Promise<PluginPermissions>, locale = getLocale()): Promise<string> {
  if (content.length > 64_000) throw new Error(nodeMessages('webNovelDraftIsTooLongRequestFewerEpisodes'));
  const document = content.trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/u, '$1');
  let raw: unknown;
  try { raw = JSON.parse(document); }
  catch { throw new Error(nodeMessages('invalidWebNovelDraftJson')); }
  const parsed = WebnovelDraftSchema.safeParse(raw);
  if (!parsed.success) throw new Error(nodeMessages('checkTheDraftEpisodeCharacterAndLoreFormats'));
  const draft = parsed.data;
  const id = 'webnovel-' + randomUUID();
  async function checkAccess() {
    const granted = await authorize();
    signal.throwIfAborted();
    if (!hasDeclaredFsAccess(granted, 'write', 'pack/' + id)) throw new Error(nodeMessages('draftPackWritePermissionIsRequired'));
  }
  await checkAccess();
  const library = join(await realpath(home), 'packs');
  await mkdir(library, { recursive: true, mode: 0o700 });
  if (!(await lstat(library)).isDirectory()) throw new Error(nodeMessages('invalidPackLibraryPath'));
  const temp = await mkdtemp(join(library, '.webnovel-'));
  const save = (name: string, value: unknown) => writeFile(join(temp, name),
    JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  try {
    await mkdir(join(temp, 'story'));
    await mkdir(join(temp, 'lorebook'));
    await save('pack.json', { id, name: draft.title, version: '0.1.0', kind: 'story',
      creator: 'Studio', price: 0, license: 'private', rating: 'all', tags: [t('builtin.draft', {}, locale)] });
    await save('character.yaml', draft.character);
    await save('story/episodes.yaml', { variables: [], episodes: draft.episodes });
    await save('lorebook/world.yaml', draft.lorebook);
    await recordPackOrigin(temp, 'webnovel');
    await checkAccess();
    await rename(temp, join(library, id));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
  return t('builtin.draftSaved', { id }, locale) + '\n\n' + draft.episodes.map(episode => episode.body).join('\n\n');
}
