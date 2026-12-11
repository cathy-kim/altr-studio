/**
 * 플레이어 칸 판정. 플레이어가 누구로 들어와 무엇을 고르고 무엇을 밝히는지 정하는 칸들이다:
 * 작가가 만든 플레이어 전용 역할(roles), 시작 역할과 고를 수 있는 목록(play),
 * 플레이 중에 채우는 자기소개 항목(persona), 에피소드 첫머리에 그 항목을 묻는 양식(episodes[].ask).
 */
import { absent, type Checker, type Rec } from './checker.ts';
import { ENGINE_KEY_LIKE, PERSONA_KINDS, PERSONA_VISIBILITY, PLAY_LIMITS, TAG_BREAKERS, WORLD_LIMITS } from './limits.ts';
import type { World, WorldEpisode, WorldPersona, WorldPlay, WorldRole } from './types.ts';

const roleLimits = PLAY_LIMITS.roles;
const personaLimits = PLAY_LIMITS.persona;
const present = (o: Rec, key: string): boolean => !absent(o[key]);

/** 에피소드 첫머리에 물을 자기소개 항목 id 목록. 같은 항목을 두 번 묻지 않는다. */
export function readEpisodeAsk(c: Checker, src: Rec, at: string, episode: WorldEpisode): void {
  if (!present(src, 'ask')) return;
  const sent = src.ask as unknown[];
  episode.ask = c.array(src, 'ask', `${at}.ask`, false, 0, personaLimits.max).map((entry, j) => {
    const id = c.ref(entry, `${at}.ask[${j}]`, item => c.personas.has(item));
    if (id && sent.indexOf(entry) !== j) c.fail(`${at}.ask[${j}]`, 'duplicate', { name: id });
    return id;
  });
}

function readRoles(c: Checker, doc: Rec): WorldRole[] {
  const roles: WorldRole[] = [];
  c.array(doc, 'roles', 'roles', false, 0, roleLimits.max).forEach((entry, i) => {
    const at = `roles[${i}]`;
    const src = c.shape(entry, at, ['id', 'name', 'persona', 'speech', 'intro']);
    if (!src) return;
    const id = c.ownId(src, `${at}.id`);
    // 역할과 인물은 한 이름 칸을 나눠 쓴다. 'n3'·'e1' 처럼 생긴 id 는 엔진 키와 섞여 받지 않는다.
    if (id && (c.npcIds.has(id) || c.roles.has(id))) c.fail(`${at}.id`, 'duplicate', { name: id });
    if (id) c.roles.add(id);
    if (id && ENGINE_KEY_LIKE.test(id)) c.fail(`${at}.id`, 'bad_id', { note: '역할 id 가 n·e 뒤에 숫자만 오는 꼴이면 엔진 키와 헷갈립니다' });
    const role: WorldRole = {
      id,
      name: c.text(src, 'name', `${at}.name`, true, roleLimits.name),
      persona: c.text(src, 'persona', `${at}.persona`, true, roleLimits.persona),
    };
    if (present(src, 'speech')) role.speech = c.text(src, 'speech', `${at}.speech`, false, roleLimits.speech);
    if (present(src, 'intro')) role.intro = c.text(src, 'intro', `${at}.intro`, false, roleLimits.intro);
    roles.push(role);
  });
  return roles;
}

function readPlay(c: Checker, doc: Rec): WorldPlay | null {
  if (!present(doc, 'play')) return null;
  const src = c.shape(doc.play, 'play', ['start', 'pick']);
  if (!src) return null;
  const selectable = (id: string): boolean => c.npcIds.has(id) || c.roles.has(id);
  const play: WorldPlay = {};
  if (present(src, 'start')) play.start = c.ref(src.start, 'play.start', selectable);
  if (present(src, 'pick')) {
    const sent = src.pick as unknown[];
    const most = WORLD_LIMITS.npcs.max + roleLimits.max;
    play.pick = c.array(src, 'pick', 'play.pick', false, 1, most).map((entry, j) => {
      const id = c.ref(entry, `play.pick[${j}]`, selectable);
      if (id && sent.indexOf(entry) !== j) c.fail(`play.pick[${j}]`, 'duplicate', { name: id });
      return id;
    });
  }
  if (play.start && play.pick && !play.pick.includes(play.start)) c.fail('play.start', 'bad_start');
  return play;
}

function readPersona(c: Checker, doc: Rec): WorldPersona[] {
  const fields: WorldPersona[] = [];
  c.array(doc, 'persona', 'persona', false, 0, personaLimits.max).forEach((entry, i) => {
    const at = `persona[${i}]`;
    const src = c.shape(entry, at, ['id', 'label', 'kind', 'values', 'visibility', 'npcs', 'ask', 'required']);
    if (!src) return;
    const id = c.ownId(src, `${at}.id`);
    if (id && c.personas.has(id)) c.fail(`${at}.id`, 'duplicate', { name: id });
    if (id) c.personas.add(id);
    const field = { id, label: c.text(src, 'label', `${at}.label`, true, personaLimits.label) } as WorldPersona;
    if (present(src, 'kind')) field.kind = c.pick(src, 'kind', `${at}.kind`, PERSONA_KINDS) as WorldPersona['kind'];
    else c.fail(`${at}.kind`, 'required');
    if (field.kind === 'enum') {
      const choices = c.array(src, 'values', `${at}.values`, true, personaLimits.valuesMin, personaLimits.valuesMax).map((v, j) => {
        const word = c.textOf(v, `${at}.values[${j}]`, true, personaLimits.value);
        if (TAG_BREAKERS.test(word)) c.fail(`${at}.values[${j}]`, 'bad_value', { note: '고를 값 안에 : [ ] 글자는 들어갈 수 없습니다' });
        return word;
      });
      field.values = choices;
      if (new Set(choices).size !== choices.length) c.fail(`${at}.values`, 'duplicate', { name: 'values' });
    } else if (present(src, 'values')) c.fail(`${at}.values`, 'bad_values', { note: '고를 값 목록은 kind 가 enum 인 항목에만 둡니다' });
    if (present(src, 'visibility')) field.visibility = c.pick(src, 'visibility', `${at}.visibility`, PERSONA_VISIBILITY) as WorldPersona['visibility'];
    else c.fail(`${at}.visibility`, 'required');
    if (field.visibility === 'npcs') {
      field.npcs = c.array(src, 'npcs', `${at}.npcs`, true, 1, WORLD_LIMITS.npcs.max).map((n, j) => c.ref(n, `${at}.npcs[${j}]`, who => c.npcIds.has(who)));
    } else if (present(src, 'npcs')) c.fail(`${at}.npcs`, 'bad_npcs', { note: '알려 줄 인물 목록은 visibility 가 npcs 일 때만 둡니다' });
    if (present(src, 'ask')) field.ask = c.text(src, 'ask', `${at}.ask`, false, personaLimits.ask);
    c.flag(src, 'required', `${at}.required`, field);
    fields.push(field);
  });
  return fields;
}

type PlayTop = Partial<Pick<World, 'roles' | 'play' | 'persona'>>;

/** 세계 쪽 플레이어 칸. 문서에 있던 칸만 결과에 싣는다. */
export function readWorldPlay(c: Checker, doc: Rec): PlayTop {
  const out: PlayTop = {};
  if (present(doc, 'roles')) out.roles = readRoles(c, doc);
  const play = readPlay(c, doc);
  if (play) out.play = play;
  if (present(doc, 'persona')) out.persona = readPersona(c, doc);
  return out;
}
