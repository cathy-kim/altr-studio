import { t } from '../../i18n/index.ts';
import type { Character, Pack, PackAudioTrack, StudioEditor, StudioHostApi } from '@opencharacter/core/studio';

export const MOODS = { get calm() { return t('plugins-studio.default'); }, get smile() { return t('plugins-studio.smiling'); }, get sad() { return t('plugins-studio.sad'); }, get angry() { return t('plugins-studio.angryassetslots'); }, get shy() { return t('plugins-studio.shy'); }, get surprise() { return t('plugins-studio.surprised'); } } as const;
export type Mood = keyof typeof MOODS;

/** 이미지가 들어갈 수 있는 팩 안의 자리. */
export interface ImageSlot {
  kind: 'cover' | 'portrait' | 'expression' | 'scene';
  title: string;
  id?: string;
  mood?: Mood;
}

/** 음원이 들어갈 수 있는 자리. `sceneId` 가 null 이면 작품 전체다. */
export interface TrackSlot {
  title: string;
  sceneId: string | null;
}

/** 팩 하나에서 이미지를 넣을 수 있는 자리 전부: 표지, 인물마다 초상·표정, 장면마다 배경. */
export function imageSlots(pack: Pack): ImageSlot[] {
  const slots: ImageSlot[] = [{ kind: 'cover', get title() { return t('plugins-studio.packCover'); } }];
  for (const character of pack.characters) {
    slots.push({ kind: 'portrait', id: character.id, title: t('plugins-studio.portraitassetslots', { name: character.name }) });
    for (const mood of Object.keys(MOODS) as Mood[]) slots.push({ kind: 'expression', id: character.id, mood, title: `${character.name} ${MOODS[mood]}` });
  }
  for (const scene of pack.story?.scenes ?? []) slots.push({ kind: 'scene', id: scene.id, title: t('plugins-studio.backgroundassetslots', { title: scene.title }) });
  return slots;
}

export function trackSlots(pack: Pack, kind: PackAudioTrack['kind'] = 'bgm'): TrackSlot[] {
  const label = kind === 'bgm' ? 'BGM' : t('plugins-studio.ambientSound');
  return [{ title: t('plugins-studio.entireWorkassetslots', { label }), sceneId: null }, ...(pack.story?.scenes ?? []).map(scene => ({ title: `${scene.title} ${label}`, sceneId: scene.id }))];
}

/** 이 이미지 파일이 지금 팩의 어느 자리에 쓰이고 있는지. 팩 데이터에 적힌 것만 센다. */
export function imageUses(pack: Pack | undefined, file: string): string[] {
  if (!pack) return [];
  const uses: string[] = [];
  if (pack.manifest.cover === file) uses.push(t('plugins-studio.packCover'));
  for (const character of pack.characters) {
    if (character.portrait === file) uses.push(t('plugins-studio.portraitassetslots', { name: character.name }));
    if (character.expressions) for (const mood of Object.keys(MOODS) as Mood[]) if (character.expressions[mood] === file) uses.push(`${character.name} ${MOODS[mood]}`);
  }
  for (const scene of pack.story?.scenes ?? []) if (scene.background === file) uses.push(t('plugins-studio.backgroundassetslots', { title: scene.title }));
  return uses;
}

/** 음원이 연결된 장면. 장면이 없으면 작품 전체이고, 사라진 장면 id 는 그대로 보여 준다. */
export function trackUse(pack: Pack | undefined, track: Pick<PackAudioTrack, 'sceneId' | 'kind'>): string {
  const label = track.kind === 'bgm' ? 'BGM' : t('plugins-studio.ambientSound');
  if (!track.sceneId) return t('plugins-studio.entireWorkassetslots', { label });
  const scene = pack?.story?.scenes?.find(item => item.id === track.sceneId);
  return `${scene?.title ?? track.sceneId} ${label}`;
}

function expressionsOf(character: Character, fallback: string): NonNullable<Character['expressions']> {
  if (character.expressions) return character.expressions;
  const base = character.portrait ?? fallback;
  return { calm: base, smile: base, sad: base, angry: base, shy: base, surprise: base };
}

/** 팩 이미지를 슬롯에 넣는다. 저장 직전에 팩을 다시 읽어 그사이 바뀐 값 위에 덮어쓴다. */
export async function placeImage(editor: StudioEditor, engine: StudioHostApi, packId: string, file: string, slot: ImageSlot): Promise<void> {
  const current = await engine.getPack(packId);
  if (!current) throw new Error(t('plugins-studio.reopenThePack'));
  if (slot.kind === 'cover') {
    await editor.save(packId, { section: 'cover', previous: current.manifest.cover ?? '', value: file });
    return;
  }
  if (slot.kind === 'scene' && current.story?.scenes?.some(scene => scene.id === slot.id)) {
    await editor.save(packId, { section: 'story', previous: current.story, value: { ...current.story, scenes: current.story.scenes.map(scene => scene.id === slot.id ? { ...scene, background: file } : scene) } });
    return;
  }
  if ((slot.kind === 'portrait' || slot.kind === 'expression') && current.characters.some(character => character.id === slot.id)) {
    await editor.save(packId, { section: 'characters', previous: current.characters, value: current.characters.map(character => {
      if (character.id !== slot.id) return character;
      if (!slot.mood) return { ...character, portrait: file };
      return { ...character, expressions: { ...expressionsOf(character, file), [slot.mood]: file } };
    }) });
    return;
  }
  throw new Error(t('plugins-studio.selectACharacterOrSceneAgain'));
}
