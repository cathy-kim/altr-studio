/**
 * segye.world/1 검사기의 입구. 객체나 JSON 글을 받아 판정하고, 통과하면 정규화한 사본을 돌려준다.
 * 판정(통과 여부·오류 경로·오류 코드)은 ALTR World 서버와 같아야 한다. parity.test.ts 가 고정 예제로 대조한다.
 *
 * 이 파일은 문서 읽기, 기본 칸(이름·인물·에피소드·행동·하늘·등급), 결과 조립을 맡는다.
 * 흐름 칸은 validate-flow.ts, 플레이어 칸은 validate-play.ts, 엔진 키 고정은 keys.ts 에 있다.
 * id 참조는 모든 목록을 읽고 나서 확인한다(Checker.defer).
 */
import { absent, type Checker, createChecker, intIn, isRecord, type Rec } from './checker.ts';
import { checkKeyLock } from './keys.ts';
import {
  ACT_KINDS, EPISODE_KINDS, SKY_AT_PATTERN, SKY_SEASON_RULES, SKY_SEASONS, SKY_TIMES, SKY_WEATHERS,
  TEMPERS, TIER_ADULT_AGE, WORLD_BASES, WORLD_FORMAT, WORLD_LANGS, WORLD_LIMITS, WORLD_MAX_BYTES, WORLD_TIERS,
} from './limits.ts';
import { describeError } from './messages.ts';
import { byteLength } from './normalize.ts';
import type { ValidateOptions, ValidateResult, World, WorldAct, WorldEpisode, WorldError, WorldNpc, WorldSky } from './types.ts';
import { checkCycles, readEpisodeFlow, readFlow, readNpcFlow, readWorldFlow } from './validate-flow.ts';
import { readEpisodeAsk, readWorldPlay } from './validate-play.ts';

const WORLD_KEYS = ['format', 'name', 'tagline', 'lang', 'lore', 'npcs', 'episodes', 'base', 'acts', 'sky', 'tier',
  'states', 'endings', 'direction', 'items', 'flow', 'roles', 'play', 'persona'] as const;
const NPC_KEYS = ['id', 'name', 'age', 'persona', 'speech', 'role', 'greeting', 'suggest', 'goal', 'leave',
  'requires', 'arc', 'stages', 'memories'] as const;
const EPISODE_KEYS = ['id', 'name', 'cast', 'premise', 'opening', 'kind', 'beats', 'goal', 'endings', 'requires', 'main', 'ask'] as const;

const npcLimits = WORLD_LIMITS.npcs;
const episodeLimits = WORLD_LIMITS.episodes;
const actLimits = WORLD_LIMITS.acts;

/** 문서 전체가 하나의 오류로 끝나는 경우. */
const wholeError = (code: string, want?: string): ValidateResult => ({
  ok: false,
  errors: [{ path: '', code, message: describeError(code, { hi: WORLD_MAX_BYTES, ...(want ? { want } : {}) }) }],
});

/** 입력을 객체로 꺼낸다. 크기는 글이면 받은 글 그대로, 객체면 JSON 으로 적은 글로 잰다. */
function readDocument(input: unknown): { doc: Rec } | { refused: ValidateResult } {
  let doc: unknown = input;
  if (typeof input === 'string') {
    if (byteLength(input) > WORLD_MAX_BYTES) return { refused: wholeError('too_large') };
    try { doc = JSON.parse(input); } catch { return { refused: wholeError('bad_json') }; }
  } else {
    let written: string | undefined;
    try { written = JSON.stringify(input); } catch { return { refused: wholeError('bad_json') }; }
    if (written === undefined) return { refused: wholeError('type', 'object') };
    if (byteLength(written) > WORLD_MAX_BYTES) return { refused: wholeError('too_large') };
  }
  return isRecord(doc) ? { doc } : { refused: wholeError('type', 'object') };
}

function readLeave(c: Checker, value: unknown, at: string): WorldNpc['leave'] {
  const limits = npcLimits.leave;
  if (!isRecord(value)) { c.fail(at, 'type', { want: 'object' }); return undefined; }
  c.noExtra(value, ['temper', 'hurt', 'block'], at);
  const leave: NonNullable<WorldNpc['leave']> = {};
  if (!absent(value.temper)) leave.temper = c.pick(value, 'temper', `${at}.temper`, TEMPERS) as typeof leave.temper;
  if (!absent(value.hurt)) {
    leave.hurt = c.array(value, 'hurt', `${at}.hurt`, false, 0, limits.hurtMax).map((word, j) => {
      if (typeof word === 'string') return c.textOf(word, `${at}.hurt[${j}]`, true, limits.hurt);
      c.fail(`${at}.hurt[${j}]`, 'type', { want: 'string' });
      return '';
    });
  }
  if (!absent(value.block)) {
    if (intIn(value.block, limits.blockMin, limits.blockMax)) leave.block = value.block;
    else c.fail(`${at}.block`, 'bad_block', { lo: limits.blockMin, hi: limits.blockMax });
  }
  return leave;
}

function readNpc(c: Checker, src: Rec, at: string, tier: string): WorldNpc {
  c.noExtra(src, NPC_KEYS, at);
  const id = c.ownId(src, `${at}.id`);
  if (id && c.npcIds.has(id)) c.fail(`${at}.id`, 'duplicate', { name: id });
  if (id) c.npcIds.add(id);

  let age: number | null = null;
  if (absent(src.age)) c.fail(`${at}.age`, 'required');
  else if (intIn(src.age, npcLimits.ageMin, npcLimits.ageMax)) age = src.age;
  else c.fail(`${at}.age`, 'bad_age', { lo: npcLimits.ageMin, hi: npcLimits.ageMax });
  const adultOnly = tier !== '' && tier !== 'teen';
  if (age !== null && adultOnly && age < TIER_ADULT_AGE) c.fail(`${at}.age`, 'tier_age', { lo: TIER_ADULT_AGE });

  const npc = {
    id,
    name: c.text(src, 'name', `${at}.name`, true, npcLimits.name),
    age,
    persona: c.text(src, 'persona', `${at}.persona`, true, npcLimits.persona),
    speech: c.text(src, 'speech', `${at}.speech`, false, npcLimits.speech),
  } as WorldNpc;
  if ('role' in src) npc.role = c.text(src, 'role', `${at}.role`, false, npcLimits.role);
  if ('greeting' in src) npc.greeting = c.text(src, 'greeting', `${at}.greeting`, false, npcLimits.greeting);
  if ('suggest' in src) {
    npc.suggest = c.array(src, 'suggest', `${at}.suggest`, false, 0, npcLimits.suggestMax).map((line, j) => {
      if (typeof line === 'string') return c.textOf(line, `${at}.suggest[${j}]`, false, npcLimits.suggest);
      c.fail(`${at}.suggest[${j}]`, 'type', { want: 'string' });
      return '';
    });
  }
  if (!absent(src.goal)) {
    if (isRecord(src.goal)) {
      c.noExtra(src.goal, ['t', 'at'], `${at}.goal`);
      const t = c.text(src.goal, 't', `${at}.goal.t`, true, npcLimits.goal);
      if (!intIn(src.goal.at, npcLimits.goalAtMin, npcLimits.goalAtMax)) c.fail(`${at}.goal.at`, 'bad_at', { lo: npcLimits.goalAtMin, hi: npcLimits.goalAtMax });
      npc.goal = { t, at: src.goal.at as number };
    } else c.fail(`${at}.goal`, 'type', { want: 'object' });
  }
  if (!absent(src.leave)) npc.leave = readLeave(c, src.leave, `${at}.leave`);
  readNpcFlow(c, src, at, npc);
  return npc;
}

function readEpisode(c: Checker, src: Rec, at: string, seen: Set<string>): WorldEpisode {
  c.noExtra(src, EPISODE_KEYS, at);
  const id = c.ownId(src, `${at}.id`);
  if (id && seen.has(id)) c.fail(`${at}.id`, 'duplicate', { name: id });
  if (id) seen.add(id);

  const cast: string[] = [];
  c.array(src, 'cast', `${at}.cast`, true, 1, npcLimits.max).forEach((member, j) => {
    const where = `${at}.cast[${j}]`;
    if (typeof member !== 'string' || !c.npcIds.has(member)) c.fail(where, 'bad_cast', { name: String(member) });
    else if (cast.includes(member)) c.fail(where, 'duplicate', { name: member });
    else cast.push(member);
  });

  const episode: WorldEpisode = {
    id,
    name: c.text(src, 'name', `${at}.name`, true, episodeLimits.name),
    cast,
    premise: c.text(src, 'premise', `${at}.premise`, false, episodeLimits.premise),
    opening: c.text(src, 'opening', `${at}.opening`, true, episodeLimits.opening),
  };
  if ('kind' in src) episode.kind = c.pick(src, 'kind', `${at}.kind`, EPISODE_KINDS) as WorldEpisode['kind'];
  if ('beats' in src) episode.beats = c.text(src, 'beats', `${at}.beats`, false, episodeLimits.beats);
  if (!absent(src.goal)) {
    if (isRecord(src.goal)) {
      c.noExtra(src.goal, ['t', 'turns', 'steps'], `${at}.goal`);
      const t = c.text(src.goal, 't', `${at}.goal.t`, true, episodeLimits.goal);
      if (!intIn(src.goal.turns, episodeLimits.turnsMin, episodeLimits.turnsMax)) {
        c.fail(`${at}.goal.turns`, 'bad_turns', { lo: episodeLimits.turnsMin, hi: episodeLimits.turnsMax });
      }
      const steps = c.array(src.goal, 'steps', `${at}.goal.steps`, false, episodeLimits.stepsMin, episodeLimits.stepsMax)
        .map((step, j) => c.textOf(step, `${at}.goal.steps[${j}]`, true, episodeLimits.step));
      episode.goal = steps.length > 0 ? { t, steps, turns: src.goal.turns as number } : { t, turns: src.goal.turns as number };
    } else c.fail(`${at}.goal`, 'type', { want: 'object' });
  }
  readEpisodeFlow(c, src, at, episode);
  readEpisodeAsk(c, src, at, episode);
  if (id) c.episodes.set(id, episode);
  return episode;
}

function readActs(c: Checker, doc: Rec): WorldAct[] {
  const acts: WorldAct[] = [];
  const kinds = new Set<string>();
  c.array(doc, 'acts', 'acts', false, actLimits.min, actLimits.max).forEach((entry, i) => {
    const at = `acts[${i}]`;
    if (!isRecord(entry)) { c.fail(at, 'type', { want: 'object' }); return; }
    c.noExtra(entry, ['kind', 'label', 'desc'], at);
    let kind = '';
    if (absent(entry.kind)) c.fail(`${at}.kind`, 'required');
    else kind = c.pick(entry, 'kind', `${at}.kind`, ACT_KINDS);
    if (kind && kinds.has(kind)) c.fail(`${at}.kind`, 'duplicate', { name: kind });
    if (kind) kinds.add(kind);
    acts.push({
      kind: kind as WorldAct['kind'],
      label: c.text(entry, 'label', `${at}.label`, true, actLimits.label),
      desc: c.text(entry, 'desc', `${at}.desc`, true, actLimits.desc),
    });
  });
  return acts;
}

function readSky(c: Checker, value: unknown): WorldSky | null {
  if (!isRecord(value)) { c.fail('sky', 'type', { want: 'object' }); return null; }
  c.noExtra(value, ['time', 'dayMinutes', 'at', 'season', 'seasonAt', 'seasonTurns', 'weather'], 'sky');
  const sky: Rec = {};
  const enums: [string, readonly string[]][] = [['time', SKY_TIMES], ['season', SKY_SEASON_RULES], ['seasonAt', SKY_SEASONS], ['weather', SKY_WEATHERS]];
  for (const [key, allowed] of enums) if (!absent(value[key])) sky[key] = c.pick(value, key, `sky.${key}`, allowed);
  if (!absent(value.at)) {
    const clock = c.text(value, 'at', 'sky.at', false, WORLD_LIMITS.sky.at);
    if (SKY_AT_PATTERN.test(clock)) sky.at = clock;
    else c.fail('sky.at', 'bad_at', { note: '시각은 00:00 부터 23:59 사이의 HH:MM 으로 적습니다' });
  }
  for (const key of ['dayMinutes', 'seasonTurns'] as const) {
    if (absent(value[key])) continue;
    const [lo, hi] = WORLD_LIMITS.sky[key];
    if (intIn(value[key], lo, hi)) sky[key] = value[key];
    else c.fail(`sky.${key}`, `bad_${key}`, { lo, hi });
  }
  return sky as WorldSky;
}

/** 세계 문서를 검사한다. 통과하면 정규화한 새 world(입력은 그대로 둔다)와 그 JSON 바이트 수를 돌려준다. */
export function validateWorld(input: unknown, options: ValidateOptions = {}): ValidateResult {
  const read = readDocument(input);
  if ('refused' in read) return read.refused;
  const src = read.doc;
  const c = createChecker();

  c.noExtra(src, WORLD_KEYS, '');
  if (src.format !== WORLD_FORMAT) c.fail('format', src.format === undefined ? 'required' : 'bad_format', { name: WORLD_FORMAT });
  const name = c.text(src, 'name', 'name', true, WORLD_LIMITS.name);
  const tagline = c.text(src, 'tagline', 'tagline', false, WORLD_LIMITS.tagline);
  let lang = '';
  if (absent(src.lang)) c.fail('lang', 'required');
  else if ((WORLD_LANGS as readonly unknown[]).includes(src.lang)) lang = src.lang as string;
  else c.fail('lang', 'bad_lang', { allowed: WORLD_LANGS });
  const lore = c.text(src, 'lore', 'lore', false, WORLD_LIMITS.lore);
  const base = c.pick(src, 'base', 'base', WORLD_BASES);
  let tier = '';
  if (!absent(src.tier)) {
    if ((WORLD_TIERS as readonly unknown[]).includes(src.tier)) tier = src.tier as string;
    else c.fail('tier', 'bad_tier', { allowed: WORLD_TIERS });
  }

  const npcs: WorldNpc[] = [];
  c.array(src, 'npcs', 'npcs', true, npcLimits.min, npcLimits.max).forEach((entry, i) => {
    if (isRecord(entry)) npcs.push(readNpc(c, entry, `npcs[${i}]`, tier));
    else c.fail(`npcs[${i}]`, 'type', { want: 'object' });
  });

  const episodes: WorldEpisode[] = [];
  const episodeIds = new Set<string>();
  c.array(src, 'episodes', 'episodes', false, episodeLimits.min, episodeLimits.max).forEach((entry, i) => {
    if (isRecord(entry)) episodes.push(readEpisode(c, entry, `episodes[${i}]`, episodeIds));
    else c.fail(`episodes[${i}]`, 'type', { want: 'object' });
  });

  const acts = absent(src.acts) ? null : readActs(c, src);
  const sky = absent(src.sky) ? null : readSky(c, src.sky);
  const flowParts = readWorldFlow(c, src);
  const playParts = readWorldPlay(c, src);
  const flow = readFlow(c, src);
  checkKeyLock(c, isRecord(options) ? options.prev : undefined, flow);

  c.runDeferred();
  checkCycles(c);
  if (c.errors.length > 0) return { ok: false, errors: c.errors as WorldError[] };

  const world: World = { format: WORLD_FORMAT, name, tagline, lang: lang as World['lang'], lore, npcs, episodes };
  if ('base' in src && !absent(src.base)) world.base = base as World['base'];
  if (acts) world.acts = acts;
  if (sky) world.sky = sky;
  if (tier) world.tier = tier as World['tier'];
  Object.assign(world, flowParts);
  if (flow) world.flow = flow;
  Object.assign(world, playParts);
  return { ok: true, world, bytes: byteLength(JSON.stringify(world)) };
}
