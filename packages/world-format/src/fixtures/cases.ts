/**
 * 고정 예제 묶음. 각 예제는 입력·(있으면) 저장돼 있던 세계·기대 판정을 갖는다.
 * errors 가 null 이면 통과, 아니면 '칸 경로 오류 코드' 목록(순서 무관)이다.
 * 같은 묶음을 단위 시험(validate*.test.ts·keys.test.ts)과 서버 대조 시험(parity.test.ts)이 함께 쓴다.
 */
import type { World } from '../types.ts';
import { baseWorld, edit, episode, flowWorld, fullBaseWorld, keyedWorld, loose, npc, playWorld } from './worlds.ts';

export type CaseGroup = 'base' | 'game' | 'flow' | 'play' | 'keys';

export interface WorldCase {
  readonly name: string;
  readonly group: CaseGroup;
  readonly input: unknown;
  readonly prev?: unknown;
  readonly errors: readonly string[] | null;
}

const make = (group: CaseGroup) => (name: string, input: unknown, errors: readonly string[] | null, prev?: unknown): WorldCase =>
  prev === undefined ? { name, group, input, errors } : { name, group, input, errors, prev };

const base = make('base');
const game = make('game');
const flow = make('flow');
const play = make('play');
const keys = make('keys');

const npcs = (count: number) => Array.from({ length: count }, (_, i) => npc(`p${i}`, `인물${i}`));
const huge = (w: World): World => edit(w, x => { x.lore = '가'.repeat(11_000); });

export const BASE_CASES: WorldCase[] = [
  base('정상: 최소', baseWorld(), null),
  base('정상: 기본 칸 최대', fullBaseWorld(), null),
  base('정상: 선택 칸 없이 필수만', { format: 'segye.world/1', name: '안개', lang: 'en', npcs: [{ id: 'mia', name: 'Mia', age: 25, persona: 'A lighthouse keeper.' }] }, null),
  base('정상: 문자열로 받기', JSON.stringify(baseWorld()), null),
  base('정상: CRLF·NFC·앞뒤 공백 정규화', edit(baseWorld(), w => { w.name = '  비 오는 책방\r\n'; w.npcs[0]!.persona = 'é 첫 줄\r\n둘째 줄 '; }), null),
  base('정상: 산문 속 data: 는 URL 이 아님', edit(baseWorld(), w => { w.lore = 'data: 이번 주 기록은 비어 있다.'; }), null),
  base('이름 41자', edit(baseWorld(), w => { w.name = '가'.repeat(41); }), ['name too_long']),
  base('persona 1501자', edit(baseWorld(), w => { w.npcs[0]!.persona = '나'.repeat(1501); }), ['npcs[0].persona too_long']),
  base('speech 401자', edit(baseWorld(), w => { w.npcs[0]!.speech = '다'.repeat(401); }), ['npcs[0].speech too_long']),
  base('lore 4001자', edit(baseWorld(), w => { w.lore = '라'.repeat(4001); }), ['lore too_long']),
  base('URL: http', edit(baseWorld(), w => { w.lore = '자료는 http://example.com 에 있다'; }), ['lore url']),
  base('URL: https', edit(baseWorld(), w => { w.npcs[0]!.persona = '홈페이지 https://example.org/me 를 운영한다'; }), ['npcs[0].persona url']),
  base('URL: data:', edit(baseWorld(), w => { w.npcs[0]!.greeting = 'data:image/png;base64,AAAA'; }), ['npcs[0].greeting url']),
  base('URL: 전각', edit(baseWorld(), w => { w.tagline = 'ｈｔｔｐｓ：／／ｅｘａｍｐｌｅ．ｃｏｍ'; }), ['tagline url']),
  base('미성년 age 17', edit(baseWorld(), w => { w.npcs[0]!.age = 17; }), ['npcs[0].age bad_age']),
  base('age 121', edit(baseWorld(), w => { w.npcs[1]!.age = 121; }), ['npcs[1].age bad_age']),
  base('age 정수 아님', edit(baseWorld(), w => { w.npcs[0]!.age = 20.5; }), ['npcs[0].age bad_age']),
  base('age 없음', edit(baseWorld(), w => { delete loose(w.npcs[0]).age; }), ['npcs[0].age required']),
  base('모르는 필드: 최상위', edit(baseWorld(), w => { loose(w).hp = 3; }), ['hp unknown_field']),
  base('모르는 필드: 인물', edit(baseWorld(), w => { loose(w.npcs[0]).image = 'seoha.webp'; }), ['npcs[0].image unknown_field']),
  base('모르는 필드: 에피소드', edit(baseWorld(), w => { loose(w.episodes[0]).scene = 'hall'; }), ['episodes[0].scene unknown_field']),
  base('32KB 초과: 객체', huge(baseWorld()), [' too_large']),
  base('32KB 초과: 문자열', JSON.stringify(huge(baseWorld())), [' too_large']),
  base('JSON 아님', '{"format":', [' bad_json']),
  base('객체 아님: 배열', [baseWorld()], [' type']),
  base('객체 아님: null', null, [' type']),
  base('제어 문자', edit(baseWorld(), w => { w.name = '비\u0007책방'; }), ['name bad_text']),
  base('짝 없는 서로게이트', edit(baseWorld(), w => { w.name = '비\ud800'; }), ['name bad_text']),
  base('공백만: 이름', edit(baseWorld(), w => { w.name = '   '; }), ['name required']),
  base('공백만: persona', edit(baseWorld(), w => { w.npcs[0]!.persona = ' \n '; }), ['npcs[0].persona required']),
  base('이름 문자열 아님', edit(baseWorld(), w => { loose(w).name = 5; }), ['name type']),
  base('format 없음', edit(baseWorld(), w => { delete loose(w).format; }), ['format required']),
  base('format 다름', edit(baseWorld(), w => { loose(w).format = 'segye.world/2'; }), ['format bad_format']),
  base('lang 없음', edit(baseWorld(), w => { delete loose(w).lang; }), ['lang required']),
  base('lang 모름', edit(baseWorld(), w => { loose(w).lang = 'fr'; }), ['lang bad_lang']),
  base('base 모름', edit(baseWorld(), w => { loose(w).base = 'mars'; }), ['base bad_base']),
  base('bad_id', edit(baseWorld(), w => { w.npcs[1]!.id = 'Dojin'; }), ['npcs[1].id bad_id']),
  base('bad_id: 한 글자', edit(baseWorld(), w => { w.npcs[1]!.id = 'd'; }), ['npcs[1].id bad_id']),
  base('bad_cast', edit(baseWorld(), w => { w.episodes[0]!.cast = ['nobody']; }), ['episodes[0].cast[0] bad_cast']),
  base('duplicate: 인물 id', edit(baseWorld(), w => { w.npcs[1]!.id = 'seoha'; }), ['npcs[1].id duplicate']),
  base('duplicate: 에피소드 id', edit(baseWorld(), w => { w.episodes.push(episode('rain', ['dojin'])); }), ['episodes[1].id duplicate']),
  base('duplicate: cast', edit(baseWorld(), w => { w.episodes[0]!.cast = ['seoha', 'seoha']; }), ['episodes[0].cast[1] duplicate']),
  base('npcs 7명', edit(baseWorld(), w => { w.npcs = npcs(7); w.episodes = []; }), ['npcs count']),
  base('npcs 0명', edit(baseWorld(), w => { w.npcs = []; w.episodes = []; }), ['npcs count']),
  base('episodes 9개', edit(baseWorld(), w => { w.episodes = Array.from({ length: 9 }, (_, i) => episode(`ep${i}`, ['seoha'])); }), ['episodes count']),
  base('opening 없음', edit(baseWorld(), w => { delete loose(w.episodes[0]).opening; }), ['episodes[0].opening required']),
  base('kind 모름', edit(baseWorld(), w => { loose(w.episodes[0]).kind = '모험'; }), ['episodes[0].kind bad_kind']),
  base('suggest 4개', edit(baseWorld(), w => { w.npcs[0]!.suggest = ['가', '나', '다', '라']; }), ['npcs[0].suggest count']),
  base('인물 goal.at 19', edit(baseWorld(), w => { w.npcs[0]!.goal = { t: '친해진다', at: 19 }; }), ['npcs[0].goal.at bad_at']),
  base('에피소드 goal turns 4·steps 1개', edit(baseWorld(), w => { w.episodes[0]!.goal = { t: '책을 빌린다', steps: ['묻는다'], turns: 4 }; }),
    ['episodes[0].goal.turns bad_turns', 'episodes[0].goal.steps count']),
];

export const GAME_CASES: WorldCase[] = [
  game('acts kind 중복', edit(fullBaseWorld(), w => { w.acts![1]!.kind = 'kiss'; }), ['acts[1].kind duplicate']),
  game('acts kind 모름', edit(fullBaseWorld(), w => { loose(w.acts![0]).kind = 'bite'; }), ['acts[0].kind bad_kind']),
  game('acts 6개', edit(fullBaseWorld(), w => { w.acts!.push({ kind: 'kiss', label: '또', desc: '한 번 더' }); }), ['acts count']),
  game('acts label 13자', edit(fullBaseWorld(), w => { w.acts![0]!.label = '가'.repeat(13); }), ['acts[0].label too_long']),
  game('sky dayMinutes 범위', edit(fullBaseWorld(), w => { w.sky!.dayMinutes = 5; }), ['sky.dayMinutes bad_dayMinutes']),
  game('sky seasonTurns 범위', edit(fullBaseWorld(), w => { w.sky!.seasonTurns = 501; }), ['sky.seasonTurns bad_seasonTurns']),
  game('sky at 24:00', edit(fullBaseWorld(), w => { w.sky!.at = '24:00'; }), ['sky.at bad_at']),
  game('sky weather 모름', edit(fullBaseWorld(), w => { loose(w.sky).weather = 'snow'; }), ['sky.weather bad_weather']),
  game('leave temper 모름', edit(fullBaseWorld(), w => { loose(w.npcs[0]!.leave).temper = 'hot'; }), ['npcs[0].leave.temper bad_temper']),
  game('leave block 29', edit(fullBaseWorld(), w => { w.npcs[0]!.leave!.block = 29; }), ['npcs[0].leave.block bad_block']),
  game('leave block 1441', edit(fullBaseWorld(), w => { w.npcs[0]!.leave!.block = 1441; }), ['npcs[0].leave.block bad_block']),
  game('leave hurt 9개', edit(fullBaseWorld(), w => { w.npcs[0]!.leave!.hurt = Array.from({ length: 9 }, (_, i) => `상처${i}`); }), ['npcs[0].leave.hurt count']),
  game('tier general 인데 age 18', edit(baseWorld(), w => { w.tier = 'general'; w.npcs[0]!.age = 18; }), ['npcs[0].age tier_age']),
  game('tier adult 인데 age 18', edit(baseWorld(), w => { w.tier = 'adult'; w.npcs[1]!.age = 18; }), ['npcs[1].age tier_age']),
  game('정상: tier adult·age 19', edit(baseWorld(), w => { w.tier = 'adult'; w.npcs[0]!.age = 19; }), null),
  game('정상: tier teen·age 18', edit(baseWorld(), w => { w.tier = 'teen'; w.npcs[0]!.age = 18; }), null),
  game('tier 모름', edit(baseWorld(), w => { loose(w).tier = 'kids'; }), ['tier bad_tier']),
];

const endings5 = ['stay', 'go_out', 'wait', 'read', 'sleep'].map(id => ({ id, name: `결말 ${id}`, t: '' }));

export const FLOW_CASES: WorldCase[] = [
  flow('정상: 흐름 칸 전부', flowWorld(), null),
  flow('episodes[].endings 5개', edit(flowWorld(), w => { w.episodes[0]!.endings = endings5; }), ['episodes[0].endings count']),
  flow('결말 id 중복', edit(flowWorld(), w => { w.episodes[0]!.endings![1]!.id = 'stay'; }), ['episodes[0].endings[1].id duplicate']),
  flow('requires 순환', edit(flowWorld(), w => { w.episodes[0]!.requires = { all: [{ ep: 'again' }] }; }), ['episodes cycle']),
  flow('requires 자기 자신', edit(baseWorld(), w => { w.episodes[0]!.requires = { all: [{ ep: 'rain' }] }; }), ['episodes cycle']),
  flow('requires 없는 에피소드', edit(flowWorld(), w => { w.episodes[1]!.requires!.all![0]!.ep = 'nowhere'; }), ['episodes[1].requires.all[0].ep bad_ref']),
  flow('requires 없는 결말', edit(flowWorld(), w => { w.episodes[1]!.requires!.all![0]!.ends = ['vanish']; }), ['episodes[1].requires.all[0].ends[0] bad_ref']),
  flow('requires 없는 상태', edit(flowWorld(), w => { w.episodes[1]!.requires!.state![0]!.id = 'ghost'; }), ['episodes[1].requires.state[0].id bad_ref']),
  flow('requires 없는 아이템', edit(flowWorld(), w => { w.episodes[1]!.requires!.item = ['map']; }), ['episodes[1].requires.item[0] bad_ref']),
  flow('requires 인물 상태에 npc 없음', edit(flowWorld(), w => { delete w.episodes[1]!.requires!.state![0]!.npc; }), ['episodes[1].requires.state[0].npc required']),
  flow('requires enum 상태에 크기 비교', edit(flowWorld(), w => { w.episodes[1]!.requires!.state = [{ id: 'mood', op: 'gte', value: '맑음' }]; }),
    ['episodes[1].requires.state[0].op bad_op']),
  flow('requires 연산자 모름', edit(flowWorld(), w => { loose(w.episodes[1]!.requires!.state![0]).op = 'gt'; }), ['episodes[1].requires.state[0].op bad_op']),
  flow('states player 6개', edit(baseWorld(), w => {
    w.states = Array.from({ length: 6 }, (_, i) => ({ id: `stat${i}`, name: `값${i}`, target: 'player' as const, kind: 'number' as const, init: 0 }));
  }), ['states count_player']),
  flow('states npc 4개', edit(baseWorld(), w => {
    w.states = Array.from({ length: 4 }, (_, i) => ({ id: `bond${i}`, name: `정${i}`, target: 'npc' as const, kind: 'number' as const, init: 0 }));
  }), ['states count_npc']),
  flow('enum values 1개', edit(baseWorld(), w => { w.states = [{ id: 'mood', name: '기분', target: 'player', kind: 'enum', values: ['맑음'], init: '맑음' }]; }),
    ['states[0].values count']),
  flow('숫자 상태 init 범위 밖', edit(flowWorld(), w => { w.states![0]!.init = 101; }), ['states[0].init bad_value']),
  flow('숫자 상태 min ≥ max', edit(baseWorld(), w => { w.states = [{ id: 'coin', name: '엽전', target: 'player', kind: 'number', min: 5, max: 5, init: 5 }]; }),
    ['states[0].min bad_range']),
  flow('enum 상태에 min', edit(flowWorld(), w => { w.states![1]!.min = 0; }), ['states[1].min bad_range']),
  flow('상태 init 없음', edit(flowWorld(), w => { delete loose(w.states![2]).init; }), ['states[2].init required']),
  flow('세계 endings 1개', edit(flowWorld(), w => { w.endings = [w.endings![0]!]; }), ['endings count', 'items[1].uses[0].ending bad_ref']),
  flow('세계 endings 5개', edit(flowWorld(), w => {
    w.endings = ['together', 'alone', 'east', 'west', 'north'].map(id => ({ id, name: id, t: '', when: { all: [{ ep: 'rain' }] }, scene: '' }));
  }), ['endings count']),
  flow('세계 엔딩 id nearest', edit(flowWorld(), w => { w.endings![1]!.id = 'nearest'; }), ['endings[1].id duplicate', 'items[1].uses[0].ending bad_ref']),
  flow('세계 엔딩 when 없음', edit(flowWorld(), w => { delete loose(w.endings![1]).when; }), ['endings[1].when required']),
  flow('direction pace 2', edit(flowWorld(), w => { w.direction!.pace = 2; }), ['direction.pace bad_pace']),
  flow('direction target 없는 엔딩', edit(flowWorld(), w => { w.direction!.target = 'void'; }), ['direction.target bad_ref']),
  flow('정상: direction target nearest', edit(flowWorld(), w => { w.direction!.target = 'nearest'; }), null),
  flow('items 13개', edit(baseWorld(), w => {
    w.items = Array.from({ length: 13 }, (_, i) => ({ id: `item${i}`, name: `물건${i}`, t: '', sources: [], uses: [] }));
  }), ['items count']),
  flow('item source episode 에 ep 없음', edit(flowWorld(), w => { w.items![0]!.sources[1] = { kind: 'episode' }; }), ['items[0].sources[1].ep required']),
  flow('item source gift 에 ep', edit(flowWorld(), w => { w.items![0]!.sources[3] = { kind: 'gift', npc: 'seoha', ep: 'rain' }; }), ['items[0].sources[3].ep unknown_field']),
  flow('item source 종류 모름', edit(flowWorld(), w => { w.items![0]!.sources[0] = { kind: 'shop' }; }), ['items[0].sources[0].kind bad_kind']),
  flow('item use key 에 ep·npc 둘 다', edit(flowWorld(), w => { w.items![0]!.uses[2] = { kind: 'key', ep: 'again', npc: 'seoha' }; }), ['items[0].uses[2] bad_key']),
  flow('item use like n 0', edit(flowWorld(), w => { w.items![0]!.uses[0]!.n = 0; }), ['items[0].uses[0].n bad_n']),
  flow('item use state 가 enum 상태', edit(flowWorld(), w => { w.items![0]!.uses[3] = { kind: 'state', state: 'mood', add: 1 }; }), ['items[0].uses[3].add bad_value']),
  flow('item rarity 4·icon 이모지', edit(flowWorld(), w => { w.items![0]!.rarity = 4; w.items![0]!.icon = '☂'; }), ['items[0].rarity bad_rarity', 'items[0].icon bad_icon']),
  flow('정상: item source kind 가 배열(키로 바꿔 읽힘)', edit(flowWorld(), w => { loose(w.items![0]!.sources[0]).kind = ['start']; }), null),
  flow('item use kind 가 배열이면 key 로 보지 않음', edit(flowWorld(), w => { loose(w.items![0]!.uses[2]).kind = ['key']; }), ['items[0].uses[2].npc required']),
  flow('arc 5개', edit(flowWorld(), w => { w.npcs[1]!.arc = Array.from({ length: 5 }, () => ({ ending: 'together', t: '남는다' })); }), ['npcs[1].arc count']),
  flow('arc 없는 세계 엔딩', edit(flowWorld(), w => { w.npcs[1]!.arc![0]!.ending = 'void'; }), ['npcs[1].arc[0].ending bad_ref']),
  flow('stages 4개', edit(flowWorld(), w => {
    w.npcs[1]!.stages = [10, 20, 30, 40].map(at => ({ state: 'trust', at, name: `단계${at}`, speech: '말투' }));
  }), ['npcs[1].stages count']),
  flow('stages 순서 거꾸로', edit(flowWorld(), w => { w.npcs[1]!.stages![1]!.at = 5; }), ['npcs[1].stages[1].at bad_order']),
  flow('stages 플레이어 상태', edit(flowWorld(), w => { w.npcs[1]!.stages = [{ state: 'mood', at: 1, name: '단계', speech: '말투' }]; }), ['npcs[1].stages[0].state bad_state']),
  flow('memories 7개', edit(flowWorld(), w => { w.npcs[1]!.memories = Array.from({ length: 7 }, (_, i) => ({ id: `mem${i}`, t: '기억' })); }), ['npcs[1].memories count']),
  flow('effects add·set 둘 다', edit(flowWorld(), w => { w.episodes[0]!.endings![0]!.effects = [{ state: 'trust', npc: 'seoha', add: 1, set: 2 }]; }),
    ['episodes[0].endings[0].effects[0] bad_effect']),
  flow('effects enum 상태에 add', edit(flowWorld(), w => { w.episodes[0]!.endings![0]!.effects = [{ state: 'mood', add: 1 }]; }),
    ['episodes[0].endings[0].effects[0].add bad_value']),
  flow('effects 플레이어 상태에 npc', edit(flowWorld(), w => { w.episodes[0]!.endings![0]!.effects = [{ state: 'mood', npc: 'seoha', set: '맑음' }]; }),
    ['episodes[0].endings[0].effects[0].npc bad_ref']),
  flow('flow.pos 좌표 범위', edit(flowWorld(), w => { w.flow!.pos!.start = [10_001, 0]; }), ['flow.pos.start bad_pos']),
  flow('flow.pos 키 형식', edit(flowWorld(), w => { w.flow!.pos!.Start = [0, 0]; }), ['flow.pos.Start bad_pos_key']),
  flow('flow.pos 65개', edit(flowWorld(), w => {
    w.flow!.pos = Object.fromEntries(Array.from({ length: 65 }, (_, i): [string, [number, number]] => [`npc:p${i}`, [i, i]]));
  }), ['flow.pos count']),
  flow('flow.keys ep 65개', edit(flowWorld(), w => {
    w.flow!.keys!.ep = Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`ep${i}`, `e${i}`]));
  }), ['flow.keys.ep count']),
  flow('flow.strict 참거짓 아님', edit(flowWorld(), w => { loose(w.flow).strict = 'yes'; }), ['flow.strict type']),
];

export const PLAY_CASES: WorldCase[] = [
  play('정상: 플레이어 칸 전부', playWorld(), null),
  play('roles id 가 npc id 와 겹침', edit(playWorld(), w => { w.roles![0]!.id = 'seoha'; delete w.play; }), ['roles[0].id duplicate']),
  play('roles id 가 엔진 키 꼴', edit(playWorld(), w => { w.roles![0]!.id = 'n1'; delete w.play; }), ['roles[0].id bad_id']),
  play('roles 5개', edit(playWorld(), w => {
    for (let i = 1; i <= 4; i += 1) w.roles!.push({ id: `role${i}`, name: `역할${i}`, persona: '나그네' });
  }), ['roles count']),
  play('play.start 가 pick 밖', edit(playWorld(), w => { w.play!.pick = ['seoha']; }), ['play.start bad_start']),
  play('play.start 없는 id', edit(playWorld(), w => { w.play = { start: 'ghost' }; }), ['play.start bad_ref']),
  play('play.pick 중복', edit(playWorld(), w => { w.play = { pick: ['seoha', 'seoha'] }; }), ['play.pick[1] duplicate']),
  play('persona enum values 7개', edit(playWorld(), w => { w.persona![1]!.values = ['가', '나', '다', '라', '마', '바', '사']; }), ['persona[1].values count']),
  play('persona enum values 1개', edit(playWorld(), w => { w.persona![1]!.values = ['선비']; }), ['persona[1].values count']),
  play('persona text 에 values', edit(playWorld(), w => { w.persona![0]!.values = ['가', '나']; }), ['persona[0].values bad_values']),
  play('visibility npcs 인데 npcs 없음', edit(playWorld(), w => { delete w.persona![1]!.npcs; }), ['persona[1].npcs required']),
  play('visibility all 인데 npcs', edit(playWorld(), w => { w.persona![0]!.npcs = ['seoha']; }), ['persona[0].npcs bad_npcs']),
  play('visibility 모름', edit(playWorld(), w => { loose(w.persona![0]).visibility = 'some'; }), ['persona[0].visibility bad_visibility']),
  play('persona 7개', edit(playWorld(), w => {
    for (let i = 0; i < 5; i += 1) w.persona!.push({ id: `extra${i}`, label: `항목${i}`, kind: 'text', visibility: 'none' });
  }), ['persona count']),
  play('episodes[].ask 가 없는 persona', edit(playWorld(), w => { w.episodes[0]!.ask = ['age']; }), ['episodes[0].ask[0] bad_ref']),
  play('episodes[].ask 중복', edit(playWorld(), w => { w.episodes[0]!.ask = ['nick', 'nick']; }), ['episodes[0].ask[1] duplicate']),
];

export const KEY_CASES: WorldCase[] = [
  keys('정상: prev 없는 첫 저장', keyedWorld(), null),
  keys('정상: prev 와 같은 키', keyedWorld(), null, keyedWorld()),
  keys('정상: prev 에 키 없음', keyedWorld(), null, baseWorld()),
  keys('정상: 지운 에피소드의 키를 표에 남김', edit(keyedWorld(), w => { w.episodes.pop(); }), null, keyedWorld()),
  keys('정상: 새 에피소드에 새 키', edit(keyedWorld(), w => { w.episodes.push(episode('mist', ['seoha'])); w.flow!.keys!.ep!.mist = 'e2'; }), null, keyedWorld()),
  keys('저장된 키 변경', edit(keyedWorld(), w => { w.flow!.keys!.ep!.rain = 'e5'; }), ['flow.keys.ep.rain key_changed'], keyedWorld()),
  keys('저장된 키 삭제', edit(keyedWorld(), w => { delete w.flow!.keys!.npc!.dojin; }), ['flow.keys.npc.dojin key_changed'], keyedWorld()),
  keys('지운 에피소드 키 재사용: 행을 바꿔 씀', edit(keyedWorld(), w => {
    w.episodes[1] = episode('mist', ['dojin']);
    w.flow!.keys!.ep = { rain: 'e0', mist: 'e1' };
  }), ['flow.keys.ep.fog key_changed'], keyedWorld()),
  keys('지운 에피소드 키 재사용: 같은 키 둘', edit(keyedWorld(), w => {
    w.episodes[1] = episode('mist', ['dojin']);
    w.flow!.keys!.ep!.mist = 'e1';
  }), ['flow.keys.ep duplicate_key'], keyedWorld()),
  keys('흐름 표 통째 삭제', edit(keyedWorld(), w => { delete w.flow; }), ['flow.keys.ep.rain key_changed', 'flow.keys.ep.fog key_changed',
    'flow.keys.npc.seoha key_changed', 'flow.keys.npc.dojin key_changed'], keyedWorld()),
  keys('엔진 키 형식', edit(keyedWorld(), w => { w.flow!.keys!.ep!.rain = 'x0'; }), ['flow.keys.ep.rain bad_key']),
  keys('인물 표에 에피소드 키', edit(keyedWorld(), w => { w.flow!.keys!.npc!.seoha = 'e0'; }), ['flow.keys.npc.seoha bad_key']),
  keys('키 표의 id 형식', edit(keyedWorld(), w => { w.flow!.keys!.ep!.Rain = 'e3'; }), ['flow.keys.ep.Rain bad_id']),
];

export const ALL_CASES: WorldCase[] = [...BASE_CASES, ...GAME_CASES, ...FLOW_CASES, ...PLAY_CASES, ...KEY_CASES];
