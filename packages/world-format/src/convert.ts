/**
 * Studio story 팩 → segye.world/1 world.json 변환기.
 * 인물·로어·회차·갈림 엔딩·변수·사용자 관계·아이템을 세계 칸으로 옮긴다. 팩에 있던 칸이 결과에서 사라지면
 * (자리가 없어서, 다른 칸에 가려서, 글을 정리하면서) 반드시 보고서 한 줄로 남기고, 팩에 없어 채운 값도 적는다.
 * 결과는 언제나 validateWorld 를 거친다(통과 여부는 validation 에 있다).
 *
 * 이 폴더 밖을 가져오지 않으려고 팩 모양을 구조로 적었다. @brnd-corp/altr-pack 이 읽어 낸 팩(manifest·characters·lore·story)과 맞는다.
 */
import { FLOW_LIMITS, ID_PATTERN, NEAREST, WORLD_LIMITS, WORLD_MAX_BYTES } from './limits.ts';
import { byteLength, codePoints, hasUrl, normalizeText } from './normalize.ts';
import type { ValidateResult, World, WorldEnding, WorldEpisode, WorldItem, WorldLang, WorldNpc, WorldState, WorldTier } from './types.ts';
import { validateWorld } from './validate.ts';

type Extra = Readonly<Record<string, unknown>>;

export interface PackCharacterInput extends Extra {
  id: string;
  name: string;
  persona: string;
  speech?: string;
  greeting?: string;
  greetingLabel?: string;
  alternateGreetings?: unknown[];
  examples?: unknown[];
  portrait?: string;
  expressions?: unknown;
  scenario?: string;
  anchors?: string[];
  arcs?: unknown[];
  selfie?: unknown;
  evolution?: unknown;
  tags?: string[];
}

export interface PackEpisodeInput extends Extra {
  id: string;
  title: string;
  goal: string;
  advanceWhen: string;
  sceneId?: string;
  body?: string;
  hook?: string;
  choice?: string;
  cg?: unknown;
}

export interface PackSceneInput extends Extra {
  id: string;
  title?: string;
  header?: string;
  cast?: string[];
  next?: string[];
  background?: string;
  placeId?: string;
  artStyle?: string;
  weather?: string;
  mood?: string;
  soundCue?: string;
  enterWhen?: string;
}

export interface PackNumberInput extends Extra { id: string; label: string; initial: number; min: number; max: number }
export interface PackRelationInput extends PackNumberInput { from: string; to: string; maxStep?: number }
export interface PackItemInput extends Extra { id: string; name: string; description?: string; effect?: string; image?: string }
export interface PackLoreInput extends Extra { id: string; keys: string[]; content: string; extensions?: unknown }

export interface StoryPackInput {
  manifest: Extra & { name: string; tagline?: string; language?: string; rating?: string };
  characters: PackCharacterInput[];
  lore?: PackLoreInput[];
  story?: Extra & {
    opening?: string;
    variables?: PackNumberInput[];
    relations?: PackRelationInput[];
    scenes?: PackSceneInput[];
    episodes: PackEpisodeInput[];
    items?: PackItemInput[];
    factions?: unknown[];
    places?: unknown[];
    timeline?: unknown[];
    bonds?: unknown[];
    flags?: string[];
  };
}

export interface ConvertOptions {
  /** 팩 언어가 ko·en·ja 밖일 때 쓸 세계 언어. 기본 en. */
  readonly lang?: WorldLang;
  /** 이용 등급. 없으면 팩 rating 19 → adult, 나머지 → teen. */
  readonly tier?: WorldTier;
  /** 팩에는 나이 칸이 없어 모든 인물에 채우는 나이. 기본 20(성인). */
  readonly defaultAge?: number;
}

/** 보고서 한 줄. path 는 world 쪽 칸 경로, source 는 팩 쪽 경로. */
export interface ConvertNote { readonly path: string; readonly source: string; readonly reason: string }
export interface ConvertTruncation extends ConvertNote { readonly from: number; readonly to: number }

export interface ConvertReport {
  /** 팩 구조를 흐름 칸으로 옮긴 것(선행 조건 사슬·세계 엔딩·상태). */
  readonly moved: ConvertNote[];
  /** 글자 수 상한이나 32KB 때문에 자른 칸. 같은 칸은 한 줄(처음 길이 → 마지막 길이)이다. */
  readonly truncated: ConvertTruncation[];
  /** 결과에 남지 않은 팩 칸과 글 조각(자리가 없음·다른 칸에 가림·정리하며 지움). */
  readonly dropped: ConvertNote[];
  /** 팩에 없어 기본값이나 추정으로 채운 칸. */
  readonly filled: ConvertNote[];
}

export interface ConvertResult {
  readonly world: World;
  readonly report: ConvertReport;
  readonly validation: ValidateResult;
}

const URL_RUNS = [/h\s*t\s*t\s*p\s*s?\s*:\s*\/\s*\/\S*/gi, /\bdata\s*:\s*(?:[a-z0-9.+-]+\/[a-z0-9.+-]+|,|;base64)\S*/gi];
const INVISIBLE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const HALF_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
const IMAGE_MARK = /\{\{img::[^}]*\}\}/g;

/** 세계 쪽에 자리가 없는 팩 묶음 칸(story 아래). */
const STORY_SPARE = ['factions', 'places', 'timeline', 'bonds', 'flags'];
/** manifest 가운데 내용(작품 소개)에 해당하는 칸. 버전·가격·서명 같은 배포 칸은 보고하지 않는다. */
const MANIFEST_CONTENT = ['tags', 'cover', 'about', 'detailHtml', 'media', 'creator'];

const hasContent = (value: unknown): boolean => {
  if (value === undefined || value === null || value === '') return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value).length > 0;
  return true;
};

const stripUrls = (text: string): string => URL_RUNS.reduce((out, re) => out.replace(re, ''), text);

/** 세계 id 꼴(영문 소문자로 시작하는 2~24자)로 바꾸고, 이미 쓴 id 와 겹치면 _2·_3 을 붙인다. */
function toWorldId(raw: string, taken: Set<string>, lead: string): string {
  let id = raw.toLowerCase().replaceAll('-', '_').replace(/[^a-z0-9_]/g, '');
  if (!/^[a-z]/.test(id)) id = lead + id;
  if (id.length < 2) id += '_';
  id = id.slice(0, 24);
  let candidate = id;
  for (let n = 2; taken.has(candidate) || candidate === NEAREST || !ID_PATTERN.test(candidate); n += 1) {
    const tail = `_${n}`;
    candidate = id.slice(0, 24 - tail.length) + tail;
  }
  taken.add(candidate);
  return candidate;
}

type MutableTruncation = { -readonly [K in keyof ConvertTruncation]: ConvertTruncation[K] };

class Notes implements ConvertReport {
  readonly moved: ConvertNote[] = [];
  readonly truncated: MutableTruncation[] = [];
  readonly dropped: ConvertNote[] = [];
  readonly filled: ConvertNote[] = [];

  drop(path: string, source: string, reason: string): void { this.dropped.push({ path, source, reason }); }
  fill(path: string, source: string, reason: string): void { this.filled.push({ path, source, reason }); }
  move(path: string, source: string, reason: string): void { this.moved.push({ path, source, reason }); }

  /** 같은 칸·같은 까닭으로 또 줄이면 앞줄의 to 만 고친다. */
  cut(path: string, source: string, reason: string, from: number, to: number): void {
    const same = this.truncated.find(t => t.path === path && t.reason === reason);
    if (same) same.to = to;
    else this.truncated.push({ path, source, reason, from, to });
  }

  /** used 에 없는데 내용이 있는 칸을 하나씩 버린 칸으로 적는다. */
  unused(src: Extra, used: readonly string[], source: string, path: string, reason: string): void {
    for (const [key, value] of Object.entries(src)) {
      if (!used.includes(key) && hasContent(value)) this.drop(path, `${source}.${key}`, reason);
    }
  }

  /**
   * 글 하나를 세계 칸에 맞춘다: 짝 없는 서로게이트·보이지 않는 글자·주소를 지우고(지우면 보고)
   * 정규화한 뒤 max 자까지 자른다(자르면 보고).
   */
  text(raw: string | undefined, path: string, source: string, max: number): string {
    if (raw === undefined || raw === null) return '';
    const original = String(raw);
    const visible = original.replace(HALF_SURROGATE, '').replace(INVISIBLE, '');
    if (visible !== original) this.drop(path, source, '보이지 않는 글자·깨진 유니코드를 지웠습니다');
    let s = normalizeText(visible);
    if (hasUrl(s)) {
      s = stripUrls(s);
      if (hasUrl(s)) s = stripUrls(s.normalize('NFKC'));
      s = normalizeText(s.replace(/[ \t]{2,}/g, ' '));
      this.drop(path, source, '글 속의 웹·data 주소를 지웠습니다');
    }
    const length = codePoints(s);
    if (length > max) {
      s = [...s].slice(0, max).join('').trim();
      this.cut(path, source, `${max}자 상한`, length, codePoints(s));
    }
    return s;
  }
}

/** 인사말에서 그림 표식({{img::…}})과 장면 구분선(---)을 걷어 낸다. */
function plainGreeting(text: string): { text: string; stripped: boolean } {
  const out = text.replace(IMAGE_MARK, '').split('\n').filter(line => line.trim() !== '---').join('\n').replace(/\n{3,}/g, '\n\n');
  return { text: out, stripped: out !== text };
}

const clampInt = (value: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Math.round(value)));

/** 팩을 세계 문서로 옮긴다. 결과는 validateWorld 를 거친 정규화 world 와 보고서다. */
export function storyPackToWorld(pack: StoryPackInput, options: ConvertOptions = {}): ConvertResult {
  const notes = new Notes();
  const story = pack.story;
  const manifest = pack.manifest;

  // 문서 머리: 등급·언어·이름·소개·로어
  let tier: WorldTier;
  if (options.tier) tier = options.tier;
  else {
    tier = manifest.rating === '19' ? 'adult' : 'teen';
    notes.fill('tier', 'manifest.rating', `팩 등급 ${String(manifest.rating ?? '없음')} 을(를) 이용 등급 ${tier} 로 옮겼습니다(공개 전 작가 확인)`);
  }
  let lang: WorldLang;
  const packLang = manifest.language;
  if (packLang === 'ko' || packLang === 'en' || packLang === 'ja') lang = packLang;
  else if (packLang === undefined) {
    lang = 'ko';
    notes.fill('lang', 'manifest.language', '팩에 언어가 없어 팩 기본값 ko 로 두었습니다');
  } else {
    lang = options.lang ?? 'en';
    notes.fill('lang', 'manifest.language', `세계 언어는 ko·en·ja 만 되어 ${packLang} 대신 ${lang} 로 두었습니다`);
  }
  let name = notes.text(manifest.name, 'name', 'manifest.name', WORLD_LIMITS.name);
  if (!name) {
    name = 'world';
    notes.fill('name', 'manifest.name', '이름이 비어 world 로 두었습니다');
  }
  const tagline = notes.text(manifest.tagline, 'tagline', 'manifest.tagline', WORLD_LIMITS.tagline);
  for (const key of MANIFEST_CONTENT) {
    if (hasContent(manifest[key])) notes.drop('', `manifest.${key}`, '세계 문서에는 표지·태그·소개 파일 같은 작품 정보 칸이 없습니다');
  }
  const loreEntries = pack.lore ?? [];
  loreEntries.forEach((entry, i) => notes.unused(entry, ['id', 'keys', 'content'], `lore[${i}]`, 'lore', '로어 항목의 부가 칸은 세계 문서에 자리가 없습니다'));
  const lore = notes.text(loreEntries.map(entry => `${entry.keys.join(', ')}\n${entry.content}`).join('\n\n'), 'lore', 'lore', WORLD_LIMITS.lore);

  // 인물(6명까지). 팩에는 나이가 없어 성인 기본값을 채운다.
  const youngest = tier === 'teen' ? WORLD_LIMITS.npcs.ageMin : 19;
  const age = Math.max(youngest, Math.min(WORLD_LIMITS.npcs.ageMax, Math.round(options.defaultAge ?? 20)));
  const npcIdOf = new Map<string, string>();
  const npcTaken = new Set<string>();
  const npcs: WorldNpc[] = [];
  pack.characters.forEach((ch, i) => {
    const source = `characters[${i}]`;
    if (npcs.length >= WORLD_LIMITS.npcs.max) {
      notes.drop('npcs', source, `인물은 ${WORLD_LIMITS.npcs.max}명까지 옮깁니다`);
      return;
    }
    const at = `npcs[${npcs.length}]`;
    const id = toWorldId(ch.id, npcTaken, 'npc');
    npcIdOf.set(ch.id, id);
    let npcName = notes.text(ch.name, `${at}.name`, `${source}.name`, WORLD_LIMITS.npcs.name);
    if (!npcName) {
      npcName = id;
      notes.fill(`${at}.name`, `${source}.name`, `이름이 비어 id(${id})로 두었습니다`);
    }
    let persona = notes.text(ch.persona, `${at}.persona`, `${source}.persona`, WORLD_LIMITS.npcs.persona);
    if (!persona) {
      persona = npcName;
      notes.fill(`${at}.persona`, `${source}.persona`, '성격 글이 비어 이름으로 두었습니다');
    }
    const npc: WorldNpc = { id, name: npcName, age, persona, speech: notes.text(ch.speech, `${at}.speech`, `${source}.speech`, WORLD_LIMITS.npcs.speech) };
    notes.fill(`${at}.age`, source, `팩에 나이 칸이 없어 ${age}세로 채웠습니다(작가 확인 필요)`);
    if (ch.greeting !== undefined) {
      const plain = plainGreeting(ch.greeting);
      if (plain.stripped) notes.drop(`${at}.greeting`, `${source}.greeting`, '그림 표식({{img::…}})과 장면 구분선(---)을 걷어 냈습니다');
      const greeting = notes.text(plain.text, `${at}.greeting`, `${source}.greeting`, WORLD_LIMITS.npcs.greeting);
      if (greeting) npc.greeting = greeting;
    }
    notes.unused(ch, ['id', 'name', 'persona', 'speech', 'greeting'], source, at, '인물의 이 칸은 세계 문서에 자리가 없습니다');
    npcs.push(npc);
  });
  const everyone = npcs.map(n => n.id);

  // 회차: 갈림 장면(다음이 둘 이상)이 가리키는 회차는 엔딩 후보, 나머지는 본편.
  const scenes = story?.scenes ?? [];
  scenes.forEach((scene, i) => notes.unused(scene, ['id', 'cast', 'next'], `story.scenes[${i}]`, 'episodes', '장면의 이 칸은 세계 문서에 자리가 없습니다(출연진·다음 장면만 씁니다)'));
  const branchTargets = new Set(scenes.filter(scene => (scene.next?.length ?? 0) >= 2).flatMap(scene => scene.next ?? []));
  const numbered = (story?.episodes ?? []).map((ep, index) => ({ ep, index }));
  let endingRows = numbered.filter(({ ep }) => ep.sceneId !== undefined && branchTargets.has(ep.sceneId));
  if (endingRows.length < FLOW_LIMITS.worldEndings.min) endingRows = [];
  const mainRows = numbered.filter(row => !endingRows.includes(row));
  const castFor = (sceneId: string | undefined): string[] => {
    const scene = scenes.find(s => s.id === sceneId);
    const mapped = (scene?.cast ?? []).map(id => npcIdOf.get(id)).filter((id): id is string => id !== undefined);
    const unique = [...new Set(mapped)];
    return unique.length > 0 ? unique : everyone;
  };

  const episodeTaken = new Set<string>();
  const episodes: WorldEpisode[] = [];
  for (const { ep, index } of mainRows) {
    const source = `story.episodes[${index}]`;
    if (episodes.length >= WORLD_LIMITS.episodes.max) {
      notes.drop('episodes', source, `에피소드는 ${WORLD_LIMITS.episodes.max}개까지 옮깁니다`);
      continue;
    }
    const at = `episodes[${episodes.length}]`;
    const id = toWorldId(ep.id, episodeTaken, 'ep');
    const first = episodes.length === 0;
    // 첫 회차의 여는 글은 story.opening 이고, 회차 본문(body)은 그 뒤에 잇는다. 둘 다 없으면 회차 목표를 쓴다.
    const openingParts = [first ? story?.opening : undefined, ep.body].filter((part): part is string => Boolean(part));
    const openingSource = openingParts.length > 0 ? (first && story?.opening ? 'story.opening' : `${source}.body`) : `${source}.goal`;
    let opening = notes.text(openingParts.length > 0 ? openingParts.join('\n\n') : ep.goal, `${at}.opening`, openingSource, WORLD_LIMITS.episodes.opening);
    let title = notes.text(ep.title, `${at}.name`, `${source}.title`, WORLD_LIMITS.episodes.name);
    if (!title) {
      title = id;
      notes.fill(`${at}.name`, `${source}.title`, `제목이 비어 id(${id})로 두었습니다`);
    }
    if (!opening) {
      opening = title;
      notes.fill(`${at}.opening`, source, '여는 글이 비어 제목으로 두었습니다');
    }
    const episode: WorldEpisode = {
      id, name: title, cast: castFor(ep.sceneId),
      premise: notes.text(ep.goal, `${at}.premise`, `${source}.goal`, WORLD_LIMITS.episodes.premise),
      opening,
    };
    const beats = notes.text([ep.advanceWhen, ep.hook].filter(Boolean).join('\n'), `${at}.beats`, `${source}.advanceWhen`, WORLD_LIMITS.episodes.beats);
    if (beats) episode.beats = beats;
    if (ep.choice) notes.drop(at, `${source}.choice`, '회차로 들어오는 선택지 대사는 세계 문서에 자리가 없습니다');
    notes.unused(ep, ['id', 'title', 'goal', 'advanceWhen', 'sceneId', 'body', 'hook', 'choice'], source, at, '회차의 이 칸은 세계 문서에 자리가 없습니다');
    const previous = episodes[episodes.length - 1];
    if (previous) {
      episode.requires = { all: [{ ep: previous.id }] };
      notes.move(`${at}.requires`, source, `회차 순서를 잠금 조건(${previous.id} 를 마친 뒤)으로 옮겼습니다`);
    }
    episodes.push(episode);
  }

  const world: World = { format: 'segye.world/1', name, tagline, lang, lore, npcs, episodes, tier };

  // 세계 엔딩(2~4개): 마지막 본편 회차를 마치면 닿는다.
  if (endingRows.length > 0) {
    const last = episodes[episodes.length - 1];
    const endingTaken = new Set<string>();
    const endings: WorldEnding[] = [];
    for (const { ep, index } of endingRows) {
      const source = `story.episodes[${index}]`;
      if (endings.length >= FLOW_LIMITS.worldEndings.max) {
        notes.drop('endings', source, `세계 엔딩은 ${FLOW_LIMITS.worldEndings.max}개까지 옮깁니다`);
        continue;
      }
      const at = `endings[${endings.length}]`;
      const id = toWorldId(ep.id, endingTaken, 'end');
      // 한 줄 요약(t)은 선택지 대사를 먼저, 없으면 회차 목표. 엔딩 장면(scene)은 본문, 없으면 끝 장면, 없으면 목표.
      const summaryKey = ep.choice ? 'choice' : 'goal';
      const sceneKey = ep.body ? 'body' : ep.hook ? 'hook' : 'goal';
      let title = notes.text(ep.title, `${at}.name`, `${source}.title`, FLOW_LIMITS.worldEndings.name);
      if (!title) {
        title = id;
        notes.fill(`${at}.name`, `${source}.title`, `제목이 비어 id(${id})로 두었습니다`);
      }
      endings.push({
        id, name: title,
        t: notes.text(ep[summaryKey], `${at}.t`, `${source}.${summaryKey}`, FLOW_LIMITS.worldEndings.t),
        when: last ? { all: [{ ep: last.id }] } : {},
        scene: notes.text(ep[sceneKey], `${at}.scene`, `${source}.${sceneKey}`, FLOW_LIMITS.worldEndings.scene),
      });
      notes.move(at, source, '갈림 장면 뒤 회차를 세계 엔딩으로 옮겼습니다');
      const used = ['id', 'title', 'sceneId', summaryKey, sceneKey];
      notes.unused(ep, used, source, at, '세계 엔딩은 이름·한 줄 요약·장면 글만 받아 이 칸을 쓰지 못했습니다');
    }
    world.endings = endings;
  }

  // 상태: 팩 변수 → 주인공 숫자 상태(5개까지), 사용자에 대한 관계 → 인물 숫자 상태(3개까지).
  const limits = FLOW_LIMITS.states;
  const stateTaken = new Set<string>();
  const states: WorldState[] = [];
  const addNumberState = (row: PackNumberInput, target: WorldState['target'], source: string): void => {
    const at = `states[${states.length}]`;
    const min = clampInt(row.min, -limits.range, limits.range);
    const max = clampInt(row.max, -limits.range, limits.range);
    if (min >= max) { notes.drop('states', source, '범위(min < max)가 맞지 않아 옮기지 못했습니다'); return; }
    const init = clampInt(row.initial, min, max);
    if (init !== row.initial) notes.fill(`${at}.init`, `${source}.initial`, `정수·범위에 맞춰 ${init} 로 두었습니다`);
    if (min !== row.min || max !== row.max) notes.fill(`${at}.min`, source, `정수·±${limits.range} 범위에 맞춰 ${min}~${max} 로 두었습니다`);
    const id = toWorldId(row.id, stateTaken, 'state');
    states.push({ id, name: notes.text(row.label, `${at}.name`, `${source}.label`, limits.name) || id, target, kind: 'number', min, max, init });
    notes.move(at, source, target === 'player' ? '팩 변수를 주인공 숫자 상태로 옮겼습니다' : '사용자에 대한 관계를 인물 숫자 상태로 옮겼습니다');
  };
  (story?.variables ?? []).forEach((row, i) => {
    const source = `story.variables[${i}]`;
    notes.unused(row, ['id', 'label', 'initial', 'min', 'max'], source, 'states', '변수의 이 칸은 상태에 자리가 없습니다');
    if (states.length >= limits.player) { notes.drop('states', source, `주인공 상태는 ${limits.player}개까지 옮깁니다`); return; }
    addNumberState(row, 'player', source);
  });
  const firstRelation = new Map<string, PackRelationInput>();
  (story?.relations ?? []).forEach((row, i) => {
    const source = `story.relations[${i}]`;
    if (row.to !== 'user') { notes.drop('states', source, '인물끼리의 관계는 세계 문서에 자리가 없습니다'); return; }
    notes.unused(row, ['id', 'label', 'initial', 'min', 'max', 'from', 'to'], source, 'states', '관계의 이 칸(턴당 변화 상한 등)은 상태에 자리가 없습니다');
    const earlier = firstRelation.get(row.id);
    if (earlier) {
      if (earlier.initial !== row.initial || earlier.min !== row.min || earlier.max !== row.max) {
        notes.drop('states', source, '같은 관계의 인물별 처음 값·범위는 첫 관계의 값 하나로 합쳤습니다');
      }
      return;
    }
    if (states.filter(s => s.target === 'npc').length >= limits.npc) { notes.drop('states', source, `인물 상태는 ${limits.npc}개까지 옮깁니다`); return; }
    firstRelation.set(row.id, row);
    addNumberState(row, 'npc', source);
  });
  if (states.length > 0) world.states = states;

  // 아이템(12개까지). 얻는 곳·쓰임은 팩에 구조가 없어 비워 둔다.
  const itemLimits = FLOW_LIMITS.items;
  const itemTaken = new Set<string>();
  const items: WorldItem[] = [];
  (story?.items ?? []).forEach((row, i) => {
    const source = `story.items[${i}]`;
    if (items.length >= itemLimits.max) { notes.drop('items', source, `아이템은 ${itemLimits.max}개까지 옮깁니다`); return; }
    const at = `items[${items.length}]`;
    const id = toWorldId(row.id, itemTaken, 'item');
    items.push({
      id,
      name: notes.text(row.name, `${at}.name`, `${source}.name`, itemLimits.name) || id,
      t: notes.text(row.description, `${at}.t`, `${source}.description`, itemLimits.t),
      sources: [], uses: [],
    });
    notes.unused(row, ['id', 'name', 'description'], source, at, '아이템의 이 칸(그림·효과 글)은 세계 문서에 자리가 없습니다. 효과는 uses 로 다시 적습니다');
  });
  if (items.length > 0) world.items = items;

  if (story) {
    for (const key of STORY_SPARE) if (hasContent(story[key])) notes.drop('', `story.${key}`, '세계 문서에는 이 묶음(세력·장소·연표·관계 라벨·플래그)의 자리가 없습니다');
  }

  fitSize(world, notes);
  const validation = validateWorld(world);
  return { world: validation.ok ? validation.world : world, report: notes, validation };
}

/** 32KB 를 넘으면 가장 긴 글 칸을 4분의 3 길이로 줄이기를 맞을 때까지 되풀이한다. */
function fitSize(world: World, notes: Notes): void {
  const slots = (): { path: string; get: () => string; set: (s: string) => void }[] => [
    { path: 'lore', get: () => world.lore, set: s => { world.lore = s; } },
    ...world.npcs.flatMap((n, i) => [
      { path: `npcs[${i}].persona`, get: () => n.persona, set: (s: string) => { n.persona = s; } },
      { path: `npcs[${i}].speech`, get: () => n.speech, set: (s: string) => { n.speech = s; } },
      { path: `npcs[${i}].greeting`, get: () => n.greeting ?? '', set: (s: string) => { n.greeting = s; } },
    ]),
    ...world.episodes.flatMap((e, i) => [
      { path: `episodes[${i}].premise`, get: () => e.premise, set: (s: string) => { e.premise = s; } },
      { path: `episodes[${i}].opening`, get: () => e.opening, set: (s: string) => { e.opening = s; } },
      { path: `episodes[${i}].beats`, get: () => e.beats ?? '', set: (s: string) => { e.beats = s; } },
    ]),
    ...(world.endings ?? []).map((e, i) => ({ path: `endings[${i}].scene`, get: () => e.scene, set: (s: string) => { e.scene = s; } })),
  ];
  while (byteLength(JSON.stringify(world)) > WORLD_MAX_BYTES) {
    const longest = slots().reduce((a, b) => (codePoints(b.get()) > codePoints(a.get()) ? b : a));
    const length = codePoints(longest.get());
    if (length < 8) break;
    longest.set([...longest.get()].slice(0, Math.floor(length * 0.75)).join('').trim() || '…');
    notes.cut(longest.path, longest.path, '32KB 에 맞추려고 줄였습니다', length, codePoints(longest.get()));
  }
}
