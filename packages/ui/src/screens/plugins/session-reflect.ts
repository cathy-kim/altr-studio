import { t } from '../../i18n/index.ts';
import type { Pack, StudioEditor, StudioHostApi } from '@opencharacter/core/studio';

/**
 * '작품에 반영' / '작품에 넣기' 가 실제로 바꿀 수 있는 자리. 사용자가 고른 자리 하나만 바꾸고,
 * 저장은 Studio 편집기(editor.save)를 거친다 — 고르기 전에는 작품이 바뀌지 않는다.
 */
export interface ReflectTarget { label: string; value: string }

const getTextFields = () => [['persona', t('plugins-runs.characterProfile')], ['speech', t('plugins-runs.speechStyle')], ['greeting', t('plugins-runs.firstGreeting')]] as const;
type TextField = ReturnType<typeof getTextFields>[number][0];

export function docTargets(pack: Pack | undefined): ReflectTarget[] {
  if (!pack) return [];
  const many = pack.characters.length > 1;
  return pack.characters.flatMap(character => getTextFields().map(([field, label]) => ({
    label: `${label}${many ? ' · ' + character.name : ''}`, value: `${character.id}:${field}`,
  })));
}

export function imageTargets(pack: Pack | undefined): ReflectTarget[] {
  if (!pack) return [];
  const many = pack.characters.length > 1;
  return [
    ...pack.characters.map(character => ({ label: t('plugins-runs.mainPortrait', { value: many ? ' · ' + character.name : '' }), value: `portrait:${character.id}` })),
    ...(pack.story?.scenes ?? []).map(scene => ({ label: t('plugins-runs.sceneBackground', { title: scene.title }), value: `scene:${scene.id}` })),
    { label: t('plugins-runs.cover'), value: 'cover:' },
  ];
}

export async function reflectDoc(engine: StudioHostApi, editor: StudioEditor, projectId: string, target: string, text: string): Promise<string> {
  const [characterId, field] = target.split(':') as [string, TextField];
  const latest = await engine.getPack(projectId);
  if (!latest) throw new Error(t('plugins-runs.reopenTheWork'));
  const found = getTextFields().find(([name]) => name === field);
  if (!found || !latest.characters.some(character => character.id === characterId)) throw new Error(t('plugins-runs.chooseACharacterOrFieldAgain'));
  if (!text.trim()) throw new Error(t('plugins-runs.emptyTextCanTBeAppliedToThe'));
  await editor.save(projectId, { section: 'characters', previous: latest.characters,
    value: latest.characters.map(character => character.id === characterId ? { ...character, [field]: text.trim() } : character) });
  return found[1];
}

export async function reflectImage(engine: StudioHostApi, editor: StudioEditor, projectId: string, target: string, file: string): Promise<void> {
  const [kind, id = ''] = target.split(':') as [string, string | undefined];
  const latest = await engine.getPack(projectId);
  if (!latest) throw new Error(t('plugins-runs.reopenTheWork'));
  if (!(await editor.assets(projectId)).includes(file)) throw new Error(t('plugins-runs.checkTheSavedImage'));
  if (kind === 'cover') { await editor.save(projectId, { section: 'cover', previous: latest.manifest.cover ?? '', value: file }); return; }
  if (kind === 'scene' && latest.story?.scenes?.some(scene => scene.id === id)) {
    await editor.save(projectId, { section: 'story', previous: latest.story,
      value: { ...latest.story, scenes: latest.story.scenes.map(scene => scene.id === id ? { ...scene, background: file } : scene) } });
    return;
  }
  if (kind === 'portrait' && latest.characters.some(character => character.id === id)) {
    await editor.save(projectId, { section: 'characters', previous: latest.characters,
      value: latest.characters.map(character => character.id === id ? { ...character, portrait: file } : character) });
    return;
  }
  throw new Error(t('plugins-runs.chooseTheCharacterOrSceneAgain'));
}
