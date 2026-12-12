import { engineMessages } from '../locale/messages/engineMessages.ts';
import type { AssetInfo, Issue, Pack } from '@brnd-corp/altr-pack';

/** `openip new` 가 예시 값 앞에 붙이는 표식. 남아 있으면 경고한다. */
export const PLACEHOLDER_MARK = '✎';

const MB = 1024 * 1024;
export const MAX_ASSET_BYTES = 5 * MB;
export const MAX_PACK_BYTES = 50 * MB;
const COVER_RATIO = 3 / 4;
const COVER_TOLERANCE = 0.1;

const MIN_PERSONA = 200;
const MIN_SPEECH = 40;
const MIN_GREETING = 30;
const MIN_ADVANCE_WHEN = 20;

/**
 * persona 한 편에 허용하는 금지문 수. 묶음 팩 288개에서 잰 값은 중앙값 1, 90% 지점 2, 최대 6 이다.
 * 금지문을 늘어놓은 팩은 모델이 그 금지를 지문으로 되받아 써서("하지 않는다") 부정 행동 지문이 늘었다.
 */
export const MAX_PERSONA_PROHIBITIONS = 3;
const PROHIBITION = new RegExp([
  '절대|금지|않는다|않다|않음|안 된다|못한다|지 ?마라|지 ?말 것',
  'しない|決して|絶対に|禁止|てはいけない|てはならない',
  "\\b(?:never|do(?:es)? not|don['’]t|doesn['’]t|must not|won['’]t|will not|refuses? to)\\b",
].join('|'), 'iu');

/** 금지·부정 지시가 든 문장 수. 한 문장에 여러 번 나와도 1 로 센다. */
export function prohibitionCount(text: string): number {
  return text.split(/(?<=[.!?。！？])\s*|\n+/u).filter((sentence) => PROHIBITION.test(sentence)).length;
}

/** 글자 수(코드 포인트). 한글 한 자가 1 이다. */
function chars(text: string): number {
  return [...text.trim()].length;
}

function* strings(value: unknown, path: string[]): Generator<{ path: string; text: string }> {
  if (typeof value === 'string') {
    yield { path: path.join('.'), text: value };
  } else if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) yield* strings(item, [...path, String(index)]);
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, item] of Object.entries(value)) yield* strings(item, [...path, key]);
  }
}

function placeholderIssues(pack: Pack): Issue[] {
  const issues: Issue[] = [];
  const scan = (file: string, value: unknown, prefix: string[]): void => {
    for (const s of strings(value, prefix)) {
      if (s.text.includes(PLACEHOLDER_MARK)) issues.push({ file, path: s.path, message: engineMessages('replaceTheExampleValueWithYourOwnText', { PLACEHOLDER_MARK }) });
    }
  };
  scan('pack.json', pack.manifest, []);
  scan('character.yaml', pack.characters, ['characters']);
  for (const entry of pack.lore) scan('lorebook', entry, [entry.id]);
  if (pack.story) scan('story/episodes.yaml', pack.story, []);
  return issues;
}

function totalBytes(assets: AssetInfo[]): number {
  return assets.reduce((sum, a) => sum + a.bytes, 0);
}

function megabytes(bytes: number): string {
  return `${(bytes / MB).toFixed(1)}MB`;
}

/** 품질 경고. 형식 오류(loadPack)와 게시 규칙(publishIssues)은 따로 본다. */
export function lintPack(pack: Pack, assets: AssetInfo[]): Issue[] {
  const issues: Issue[] = [];
  const warn = (file: string, path: string, message: string): void => { issues.push({ file, path, message }); };
  const assetPaths = new Set(assets.map((asset) => asset.path));
  const checkImage = (file: string, field: string, path: string): void => {
    if (!assetPaths.has(path)) warn(file, field, engineMessages('imageMissingFromPack', { path }));
  };

  const audioPaths = new Set(assets.filter(a => a.format === 'audio').map(a => a.path));
  const checkAudio = (field: string, path: string): void => {
    if (!assetPaths.has(path)) warn('pack.json', field, engineMessages('audioMissingFromPack') + path);
    else if (!audioPaths.has(path)) warn('pack.json', field, engineMessages('checkTheAudioFormat') + path);
  };
  for (const [i, path] of (pack.manifest.media?.bgm ?? []).entries()) checkAudio('media.bgm.' + i, path);
  for (const [id, path] of Object.entries(pack.manifest.media?.voice ?? {})) {
    checkAudio('media.voice.' + id, path);
    if (!pack.characters.some(c => c.id === id)) warn('pack.json', 'media.voice.' + id, engineMessages('characterNotFoundInPack'));
  }

  for (const [i, c] of pack.characters.entries()) {
    const at = `characters.${i}`;
    for (const [mood, path] of Object.entries(c.expressions ?? {})) {
      checkImage('character.yaml', `${at}.expressions.${mood}`, path);
    }
    if (chars(c.persona) < MIN_PERSONA) warn('character.yaml', `${at}.persona`, engineMessages('personaIsTooShortCharactersUseAtLeastCharacters', { value1: chars(c.persona), MIN_PERSONA }));
    const prohibitions = prohibitionCount(c.persona);
    if (prohibitions > MAX_PERSONA_PROHIBITIONS) warn('character.yaml', `${at}.persona`, engineMessages('personaHasTooManyProhibitionsSentencesKeepAtMost', { value1: prohibitions, MAX_PERSONA_PROHIBITIONS }));
    if (chars(c.speech) < MIN_SPEECH) warn('character.yaml', `${at}.speech`, engineMessages('speechIsTooShortCharactersIncludeSampleLinesIn', { value1: chars(c.speech), MIN_SPEECH }));
    if (chars(c.greeting) < MIN_GREETING) warn('character.yaml', `${at}.greeting`, chars(c.greeting) === 0 ? engineMessages('greetingIsMissing') : engineMessages('greetingIsTooShortCharactersOpenTheSceneWith', { value1: chars(c.greeting), MIN_GREETING }));
    const seen = new Set([c.greeting.trim()]);
    const labels = new Set(c.greetingLabel !== undefined ? [c.greetingLabel.trim()] : []);
    const imageLabels = pack.images !== undefined ? new Set(pack.images.map(image => image.label.trim())) : undefined;
    const checkSlots = (field: string, text: string) => {
      if (!imageLabels) return;
      for (const [, label] of text.matchAll(/\{\{img::([^{}\r\n]*)\}\}/giu)) {
        if (!imageLabels.has(label!.trim())) warn('character.yaml', field, engineMessages('greetingImageLabelNotInImageBook', { value: label!.trim() }));
      }
    };
    checkSlots(`${at}.greeting`, c.greeting);
    for (const [j, g] of (c.alternateGreetings ?? []).entries()) {
      const field = `${at}.alternateGreetings.${j}.text`;
      if (chars(g.text) < MIN_GREETING) warn('character.yaml', field, engineMessages('greetingIsTooShortCharactersOpenTheSceneWith', { value1: chars(g.text), MIN_GREETING }));
      if (seen.has(g.text.trim())) warn('character.yaml', field, engineMessages('alternateGreetingRepeatsAnother'));
      seen.add(g.text.trim());
      if (g.label !== undefined) {
        if (labels.has(g.label.trim())) warn('character.yaml', `${at}.alternateGreetings.${j}.label`, engineMessages('greetingLabelRepeats'));
        labels.add(g.label.trim());
      }
      checkSlots(field, g.text);
    }
    if (c.examples.length === 0) warn('character.yaml', `${at}.examples`, engineMessages('addAtLeastThreeExampleConversations'));
    structuredFieldIssues(pack, i).forEach((issue) => issues.push(issue));
    if (c.evolution) evolutionIssues(pack, i).forEach((issue) => issues.push(issue));
    for (const [j, stage] of (c.evolution?.stages ?? []).entries()) {
      const field = `${at}.evolution.stages.${j}`;
      if (stage.outfit?.portrait !== undefined) checkImage('character.yaml', `${field}.outfit.portrait`, stage.outfit.portrait);
      for (const [mood, path] of Object.entries(stage.outfit?.expressions ?? {})) if (path !== undefined) checkImage('character.yaml', `${field}.outfit.expressions.${mood}`, path);
      if (stage.card?.image !== undefined) checkImage('character.yaml', `${field}.card.image`, stage.card.image);
      for (const [k, sticker] of (stage.stickers ?? []).entries()) checkImage('character.yaml', `${field}.stickers.${k}.image`, sticker.image);
    }
  }

  for (const [i, image] of (pack.images ?? []).entries()) checkImage('images.yaml', `${i}.file`, image.file);
  for (const [i, item] of (pack.story?.items ?? []).entries()) {
    if (item.image !== undefined) checkImage('story/episodes.yaml', `items.${i}.image`, item.image);
  }

  const owners = new Map<string, string>();
  for (const entry of pack.lore) {
    for (const key of entry.keys) {
      const k = key.trim();
      const owner = owners.get(k);
      if (owner !== undefined && owner !== entry.id) {
        warn('lorebook', `${entry.id}.keys`, engineMessages('keyIsAlsoUsedBy', { k, owner }));
      } else if (owner === undefined) {
        owners.set(k, entry.id);
      }
      if (chars(k) === 1) warn('lorebook', `${entry.id}.keys`, engineMessages('singleCharacterKeyWillMatchTooOften', { k }));
    }
  }

  const story = pack.story;
  if (story) {
    for (const [i, scene] of (story.scenes ?? []).entries()) {
      if (scene.background !== undefined) checkImage('story/episodes.yaml', `scenes.${i}.background`, scene.background);
    }
    if (story.episodes.length === 1) warn('story/episodes.yaml', 'episodes', engineMessages('addASecondEpisodeSoTheStoryCanProgress'));
    for (const [i, e] of story.episodes.entries()) {
      if (e.cg) {
        checkImage('story/episodes.yaml', `episodes.${i}.cg.image`, e.cg.image);
        if (e.cg.video !== undefined && !assets.some(a => a.path === e.cg?.video && a.format === 'video')) {
          warn('story/episodes.yaml', `episodes.${i}.cg.video`, engineMessages('videoMissingFromPack', { path: e.cg.video }));
        }
      }
      if (chars(e.advanceWhen) < MIN_ADVANCE_WHEN) warn('story/episodes.yaml', `episodes.${i}.advanceWhen`, engineMessages('advancewhenIsTooShortCharactersDescribeTheTransitionIn', { value1: chars(e.advanceWhen), MIN_ADVANCE_WHEN }));
    }
    for (const [i, v] of story.variables.entries()) {
      if (v.initial < v.min || v.initial > v.max) warn('story/episodes.yaml', `variables.${i}.initial`, engineMessages('initialValueIsOutsideTheRangeTo', { initial: v.initial, min: v.min, max: v.max }));
    }
  }

  for (const asset of assets) {
    if (asset.format === 'audio' || asset.format === 'video') continue;
    if (asset.format === 'other') warn(asset.path, '', engineMessages('usePngJpegOrWebpImages'));
    if (asset.bytes > MAX_ASSET_BYTES) warn(asset.path, '', engineMessages('imageIsTooLargeUseImagesUpTo5', { value1: megabytes(asset.bytes) }));
  }

  const cover = pack.manifest.cover === undefined ? undefined : assets.find((a) => a.path === pack.manifest.cover);
  if (cover?.width !== undefined && cover.height !== undefined && cover.height > 0) {
    const ratio = cover.width / cover.height;
    if (Math.abs(ratio - COVER_RATIO) / COVER_RATIO > COVER_TOLERANCE) warn('pack.json', 'cover', engineMessages('coverAspectRatioMustBe34', { width: cover.width, height: cover.height }));
  }

  const total = totalBytes(assets);
  if (total > MAX_PACK_BYTES) warn('pack.json', '', engineMessages('packSizeIsPacksOver50MbCannotBe', { value1: megabytes(total) }));

  issues.push(...placeholderIssues(pack));
  return issues;
}

/**
 * 진화 조건 경고. 선언되지 않은 변수·플래그, 축 범위 밖이라 영원히 넘을 수 없는 조건을 찾는다.
 * 변수는 그 인물의 축, 상태 변수, 그 인물이 from 인 관계 변수 중 하나여야 한다.
 */
/**
 * ALTR 가져오기 칸의 id 참조. 오류가 아니라 경고다: 단독 인물 팩으로 떼어 내도 열려야 하므로.
 * relations·castGreetings 의 키는 같은 팩의 인물 id, intimacy.likes·taboo 는 story.acts[].id 를 가리킨다.
 */
export function structuredFieldIssues(pack: Pack, index: number): Issue[] {
  const c = pack.characters[index];
  if (!c) return [];
  const at = `characters.${index}`;
  const issues: Issue[] = [];
  const characterIds = new Set(pack.characters.map((other) => other.id));
  for (const field of ['relations', 'castGreetings'] as const) {
    for (const id of Object.keys(c[field] ?? {})) {
      if (!characterIds.has(id)) issues.push({ file: 'character.yaml', path: `${at}.${field}.${id}`, message: engineMessages('characterIdNotInPack', { id }) });
    }
  }
  const actIds = new Set((pack.story?.acts ?? []).map((act) => act.id));
  for (const field of ['likes', 'taboo'] as const) {
    for (const [j, id] of (c.intimacy?.[field] ?? []).entries()) {
      if (!actIds.has(id)) issues.push({ file: 'character.yaml', path: `${at}.intimacy.${field}.${j}`, message: engineMessages('actIdNotInStory', { id }) });
    }
  }
  return issues;
}

function evolutionIssues(pack: Pack, index: number): Issue[] {
  const character = pack.characters[index];
  const evolution = character?.evolution;
  if (!character || !evolution) return [];
  const issues: Issue[] = [];
  const axes = new Map(evolution.axes.map((a) => [a.id, a]));
  const declared = new Set([
    ...axes.keys(),
    ...(pack.story?.variables ?? []).map((v) => v.id),
    ...(pack.story?.relations ?? []).filter((r) => r.from === character.id).map((r) => r.id),
  ]);
  const flags = new Set(pack.story?.flags ?? []);
  for (const [j, stage] of evolution.stages.entries()) {
    const at = `characters.${index}.evolution.stages.${j}.when`;
    for (const [k, cond] of (stage.when?.all ?? []).entries()) {
      if (!declared.has(cond.var)) {
        issues.push({ file: 'character.yaml', path: `${at}.all.${k}.var`, message: engineMessages('evolutionVarNotDeclared', { name: cond.var }) });
        continue;
      }
      const axis = axes.get(cond.var);
      if (axis && ((cond.min !== undefined && cond.min > axis.max) || (cond.max !== undefined && cond.max < axis.min))) {
        issues.push({ file: 'character.yaml', path: `${at}.all.${k}`, message: engineMessages('evolutionConditionUnreachable', { name: cond.var, min: axis.min, max: axis.max }) });
      }
    }
    for (const [k, flag] of (stage.when?.flags ?? []).entries()) {
      if (!flags.has(flag)) issues.push({ file: 'character.yaml', path: `${at}.flags.${k}`, message: engineMessages('evolutionFlagNotDeclared', { name: flag }) });
    }
  }
  return issues;
}

/**
 * 팩 갱신 경고: 앞 판에 있던 진화 단계 id 가 새 판에서 없어졌는가. 그 단계에 있던 대화는 가장 가까운 앞 단계로 내려가고
 * 그 단계의 카드는 더 받을 수 없게 된다. 앞 판(게시본)을 가진 쪽(게시·갱신 흐름)이 부른다.
 */
export function evolutionUpdateIssues(previous: Pack, next: Pack): Issue[] {
  const issues: Issue[] = [];
  for (const before of previous.characters) {
    const now = new Set((next.characters.find((c) => c.id === before.id)?.evolution?.stages ?? []).map((s) => s.id));
    for (const stage of before.evolution?.stages ?? []) {
      if (!now.has(stage.id)) issues.push({ file: 'character.yaml', path: `${before.id}.evolution.stages`, message: engineMessages('evolutionStageRemoved', { name: stage.id }) });
    }
  }
  return issues;
}

/** 게시 규칙 위반(오류). 클라이언트가 먼저 보고 서버가 다시 본다. */
export function publishIssues(pack: Pack, assets: AssetInfo[]): Issue[] {
  const { manifest } = pack;
  const issues: Issue[] = [];
  const fail = (path: string, message: string): void => { issues.push({ file: 'pack.json', path, message }); };
  if (manifest.rating === '19') fail('rating', engineMessages('theV1MarketplaceAcceptsOnlyAllAgesAnd15'));
  const { price, currency = 'KRW' } = manifest;
  if (currency === 'KRW') {
    if (price !== 0 && (price < 1000 || price > 100_000 || price % 100 !== 0)) fail('price', engineMessages('use0ForFreeOrKrw1000100'));
  } else if (!Number.isSafeInteger(price) || price < 0 || price > 99_999_999) fail('price', engineMessages('enterPriceInMinorUnits'));
  if (manifest.license.trim() === '') fail('license', engineMessages('licenseIsRequired'));
  if (manifest.creator.trim() === '' || manifest.creator.trim() === 'unknown') fail('creator', engineMessages('enterTheAuthorSNameInCreator'));
  if (manifest.cover === undefined) fail('cover', engineMessages('aCoverIsRequiredForPublication'));
  else if (!assets.some((a) => a.path === manifest.cover)) fail('cover', engineMessages('coverMissingFromPack', { cover: manifest.cover }));
  if (manifest.signature !== undefined) fail('signature', engineMessages('removeSignatureTheServerSignsPublishedPacks'));
  if (totalBytes(assets) > MAX_PACK_BYTES) fail('', engineMessages('packExceeds50Mb'));
  return issues;
}

/** 팩 안 상대 경로로 안전한지. `..`·절대 경로·드라이브 문자·역슬래시는 팩 밖을 가리킬 수 있다. */
function leavesPack(path: string): boolean {
  return path.includes('\\') || path.startsWith('/') || /^[A-Za-z]:/.test(path) || path.split('/').includes('..');
}

/** 팩 밖을 가리키는 표지·초상 경로(오류). */
export function pathIssues(pack: Pack): Issue[] {
  const issues: Issue[] = [];
  const message = engineMessages('pathPointsOutsideThePackUseARelativePath');
  if (pack.manifest.cover !== undefined && leavesPack(pack.manifest.cover)) issues.push({ file: 'pack.json', path: 'cover', message });
  for (const [i, c] of pack.characters.entries()) {
    if (c.portrait !== undefined && leavesPack(c.portrait)) issues.push({ file: 'character.yaml', path: `characters.${i}.portrait`, message });
  }
  for (const [i, image] of (pack.images ?? []).entries()) {
    if (leavesPack(image.file)) issues.push({ file: 'images.yaml', path: `${i}.file`, message });
  }
  return issues;
}
