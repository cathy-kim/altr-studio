import { canonicalJson, CharacterSchema, LoreEntrySchema, StorySchema, type Character, type LoreEntry, type Story } from '@opencharacter/core/studio';
import { t } from '../../../i18n/index.ts';

/**
 * 저장 전 값 정리와 검사. 화면은 빈 칸을 그대로 두고(입력을 잃지 않는다), 저장할 값만 정리한다.
 * 선택 칸(회차 원고·훅·상황 등)이 비면 빼고, 필수 칸이 비면 저장을 미루고 어디가 비었는지 알려 준다.
 */
const OPTIONAL_EPISODE = ['body', 'hook'] as const;
const OPTIONAL_SCENE = ['artStyle', 'weather', 'mood', 'header', 'enterWhen', 'soundCue'] as const;

export function cleanStory(story: Story): Story {
  return {
    ...story,
    episodes: story.episodes.map(episode => {
      const out = { ...episode };
      for (const key of OPTIONAL_EPISODE) if (!out[key]?.trim()) delete out[key];
      return out;
    }),
    ...(story.scenes && { scenes: story.scenes.map(scene => {
      const out = { ...scene };
      for (const key of OPTIONAL_SCENE) if (out[key] !== undefined && !out[key]?.trim()) delete out[key];
      return out;
    }) }),
  };
}

export function cleanCharacters(characters: Character[]): Character[] {
  return characters.map(character => {
    const out = { ...character };
    if (out.scenario !== undefined && !out.scenario.trim()) delete out.scenario;
    return out;
  });
}

/** 키와 내용이 다 찬 새 항목만 저장한다. 원래 있던 항목은 비워도 남겨 검사에 걸리게 한다(조용히 지워지지 않게). */
export function cleanLore(lore: LoreEntry[], baseline: LoreEntry[]): LoreEntry[] {
  const known = new Set(baseline.map(entry => entry.id));
  return lore.map(entry => ({ ...entry, keys: entry.keys.map(key => key.trim()).filter(Boolean) }))
    .filter(entry => known.has(entry.id) || (entry.keys.length > 0 && entry.content.trim()));
}

export function isIncompleteLore(entry: LoreEntry): boolean {
  return !entry.keys.some(key => key.trim()) || !entry.content.trim();
}

export function same(a: unknown, b: unknown): boolean {
  return canonicalJson(a) === canonicalJson(b);
}

const CHARACTER_FIELDS: Record<string, string> = { name: 'characterName', persona: 'persona', speech: 'speechStyle', greeting: 'openingScene' };
const EPISODE_FIELDS: Record<string, string> = { title: 'nbFieldTitle', goal: 'nbFieldGoal', advanceWhen: 'nbFieldAdvance' };
const fieldName = (fields: Record<string, string>, field: unknown) => fields[String(field)] ? t('plugins-editor.' + fields[String(field)]) : String(field);

function label(path: PropertyKey[], characters: Character[], story?: Story): string {
  const [head, index, field] = path;
  if (typeof index !== 'number') return t('plugins-editor.nbBlank');
  const n = index + 1;
  if (head === 'characters' || head === undefined) return `${characters[index]?.name || t('plugins-editor.nbCharacterFallback')} · ${fieldName(CHARACTER_FIELDS, field)}`;
  if (head === 'episodes') return t('plugins-editor.nbEpisodeField', { n, field: fieldName(EPISODE_FIELDS, field) });
  if (head === 'scenes') return t('plugins-editor.nbSceneName', { title: `'${story?.scenes?.[index]?.title || n}'` });
  if (head === 'timeline') return t('plugins-editor.nbTimelineEvent', { n });
  if (head === 'factions') return t('plugins-editor.nbFactionName', { n });
  if (head === 'places') return t('plugins-editor.nbPlaceName', { n });
  if (head === 'bonds') return t('plugins-editor.nbBondName', { n });
  if (head === 'variables') return t('plugins-editor.nbVariableName', { n });
  if (head === 'lore') return t('plugins-editor.nbLoreN', { n });
  return t('plugins-editor.nbBlank');
}

/** 저장할 수 없는 이유 한 줄. 저장할 수 있으면 undefined. */
export function invalidReason(input: { characters?: Character[]; story?: Story | undefined; lore?: LoreEntry[] }, loreNumber: (index: number) => number = index => index + 1): string | undefined {
  const empty: string[] = [];
  if (input.characters) {
    const result = CharacterSchema.array().min(1).safeParse(input.characters);
    if (!result.success) for (const issue of result.error.issues) empty.push(label(['characters', ...issue.path], input.characters));
  }
  if (input.story) {
    const result = StorySchema.safeParse(input.story);
    if (!result.success) for (const issue of result.error.issues) empty.push(label(issue.path, [], input.story));
  }
  if (input.lore) {
    const result = LoreEntrySchema.array().safeParse(input.lore);
    // 번호는 화면 목록 기준(정리하며 뺀 빈 새 항목을 건너뛰지 않는다).
    if (!result.success) for (const issue of result.error.issues) empty.push(t('plugins-editor.nbLoreN', { n: loreNumber(Number(issue.path[0] ?? 0)) }));
  }
  const unique = [...new Set(empty)];
  if (!unique.length) return undefined;
  const fields = unique.slice(0, 3).join(', ') + (unique.length > 3 ? t('plugins-editor.nbMore', { count: unique.length - 3 }) : '');
  return t('plugins-editor.nbEmptyHold', { fields });
}
