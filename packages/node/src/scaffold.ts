import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { randomBytes } from 'node:crypto';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PackManifestSchema, PLACEHOLDER_MARK as M, type Rating } from '@opencharacter/core/studio';

export interface ScaffoldOptions {
  kind: 'character' | 'story';
  name: string;
  id?: string;
  creator?: string;
  rating?: Rating;
}

function validId(id: string): boolean {
  return PackManifestSchema.shape.id.safeParse(id).success;
}

/** 이름에서 id 를 만든다. 영문·숫자가 없으면(한글 이름 등) undefined. */
function slug(name: string): string | undefined {
  const s = name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63).replace(/-+$/, '');
  return validId(s) ? s : undefined;
}

function randomId(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return `pack-${[...randomBytes(6)].map((b) => alphabet[b % alphabet.length]).join('')}`;
}

async function isEmptyOrMissing(dir: string): Promise<boolean> {
  try {
    return (await readdir(dir)).length === 0;
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') return true;
    throw error;
  }
}

/** YAML 큰따옴표 문자열. JSON 문자열은 그대로 YAML 이다. */
function q(text: string): string {
  return JSON.stringify(text);
}

function characterYaml(id: string, name: string): string {
  return [
    nodeMessages('oneCharacterForMultipleCharactersUseAListUnder'),
    nodeMessages('idLowercaseLettersDigitsAndHyphensUsedAsThe'),
    `id: ${id}`,
    nodeMessages('nameDisplayNameInChat'),
    `name: ${q(name)}`,
    nodeMessages('personaShowDesiresFearsAndHabitsThroughActionsAt'),
    `persona: ${q(nodeMessages('describeWhatTheCharacterWantsAndFearsAndHow', { M }))}`,
    nodeMessages('speechShowHowTheCharacterSpeaksThroughExamplesAt'),
    `speech: ${q(nodeMessages('giveAnExampleLineSuchAsSoWhatBrings', { M }))}`,
    nodeMessages('scenarioWhereTheConversationStartsAndWhoTheUser'),
    `scenario: ${q(nodeMessages('describeWhereAndWhenTheSceneTakesPlaceAnd', { M }))}`,
    nodeMessages('greetingOpenWithNarrationAndDialogueAtLeast30'),
    `greeting: ${q(nodeMessages('setTheSceneOpeningLine', { M }))}`,
    nodeMessages('examplesAddAtLeastThreeExchangesThatShowVoice'),
    'examples:',
    `  - user: ${q(nodeMessages('somethingTheUserMightSay', { M }))}`,
    `    character: ${q(nodeMessages('anInCharacterReply', { M }))}`,
    '',
  ].join('\n');
}

const storyYaml = () => [
  nodeMessages('relationshipVariablesChangeDuringChatKeepInitialBetweenMin'),
  'variables:',
  `  - id: trust`,
  `    label: ${q(nodeMessages('trust'))}`,
  '    initial: 0',
  '    min: 0',
  '    max: 100',
  nodeMessages('episodesSetAGoalAndASpecificAdvancewhenCondition'),
  'episodes:',
  '  - id: meet',
  `    title: ${q(nodeMessages('firstMeeting', { M }))}`,
  `    goal: ${q(nodeMessages('whatNeedsToHappenInThisScene', { M }))}`,
  `    advanceWhen: ${q(nodeMessages('whatTheUserDoesToAdvanceToTheNext', { M }))}`,
  '  - id: next',
  `    title: ${q(nodeMessages('nextScene', { M }))}`,
  `    goal: ${q(nodeMessages('whatNeedsToHappenInThisScene', { M }))}`,
  `    advanceWhen: ${q(nodeMessages('howTheStoryEnds', { M }))}`,
  '',
].join('\n');

const worldYaml = () => [
  nodeMessages('loreWhenAKeyAppearsInChatTheModel'),
  '- id: place',
  `  keys: [${q(nodeMessages('place', { M }))}]`,
  `  content: ${q(nodeMessages('whatTheModelShouldKnowAboutThisPlaceOr', { M }))}`,
  '',
].join('\n');

const readme = () => nodeMessages('createAPackReplaceEachExampleMarkedWithYour', { M });

/**
 * 바로 검사를 통과하는 팩 뼈대를 만든다(예시 값 경고는 남는다). 폴더가 비어 있지 않으면 거절한다.
 * warnings 는 제작자가 알아야 할 것(바꿀 id, 게시 불가 등급, 제작자 이름 없음).
 */
export async function scaffoldPack(dir: string, o: ScaffoldOptions): Promise<{ id: string; warnings: string[] }> {
  const warnings: string[] = [];
  if (o.id !== undefined && !validId(o.id)) throw new Error(nodeMessages('invalidIdUse263LowercaseLettersDigitsOr', { id: o.id }));
  if (o.name.trim() === '') throw new Error(nodeMessages('nameIsRequired'));
  if (!(await isEmptyOrMissing(dir))) throw new Error(nodeMessages('folderIsNotEmpty', { dir }));

  let id = o.id ?? slug(o.name);
  if (id === undefined) {
    id = randomId();
    warnings.push(nodeMessages('couldNotCreateAnIdFromTheNameAssigned', { id }));
  }
  const rating = o.rating ?? 'all';
  if (rating === '19') warnings.push(nodeMessages('adultPacksCanBeCreatedButCannotBePublished'));
  const creator = o.creator?.trim() || 'unknown';
  if (creator === 'unknown') warnings.push(nodeMessages('creatorIsUnknownSetCreatorInPackJsonOr'));

  const manifest = {
    id, version: '0.1.0', name: o.name.trim(), kind: o.kind, creator, rating,
    price: 0, currency: 'KRW', license: 'CC-BY-4.0',
    recommendedProviders: rating === '19' ? ['grok'] : ['chatgpt', 'grok', 'claude'],
    tagline: nodeMessages('oneLineDescription', { M }), tags: [],
  };

  await mkdir(join(dir, 'assets'), { recursive: true });
  await mkdir(join(dir, 'lorebook'), { recursive: true });
  await writeFile(join(dir, 'pack.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  await writeFile(join(dir, 'character.yaml'), characterYaml(id, o.name.trim()));
  await writeFile(join(dir, 'lorebook', 'world.yaml'), worldYaml());
  if (o.kind === 'story') {
    await mkdir(join(dir, 'story'), { recursive: true });
    await writeFile(join(dir, 'story', 'episodes.yaml'), storyYaml());
  }
  await writeFile(join(dir, 'README.md'), readme());
  return { id, warnings };
}
