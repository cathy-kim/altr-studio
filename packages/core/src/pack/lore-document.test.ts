import { parse } from 'yaml';
import { describe, expect, test } from 'vitest';
import { CharacterSchema, StorySchema, type Character } from '@brnd-corp/altr-pack';
import { DocumentRewriteError, rewriteCharactersDocument, rewriteLoreDocument, rewriteStoryDocument, rewriteYamlDocument, type DocumentRewriteReason } from './lore-document.ts';

/** fn 이 DocumentRewriteError(reason) 를 던지는지. 통째로 새로 쓴 글을 돌려주면 실패한다. */
function rejects(fn: () => string, reason: DocumentRewriteReason) {
  let thrown: unknown;
  try { fn(); } catch (e) { thrown = e; }
  expect(thrown).toBeInstanceOf(DocumentRewriteError);
  expect((thrown as DocumentRewriteError).reason).toBe(reason);
}

const SOURCE = `# 한양 배경 지식 — 직접 고친 파일
- id: hanyang # 도성
  keys: [한양, 도성]
  content: 한양은 도성 안팎으로 장이 선다.
# 책방은 서하의 집이기도 하다
- id: bookshop
  keys: [책방, 세책]
  content: "서하의 책방은 운종가 뒷골목에 있다."
`;
const HANYANG = { id: 'hanyang', keys: ['한양', '도성'], content: '한양은 도성 안팎으로 장이 선다.' };
const BOOKSHOP = { id: 'bookshop', keys: ['책방', '세책'], content: '서하의 책방은 운종가 뒷골목에 있다.' };

test('고친 항목만 바꾸고 주석·한 줄 목록·따옴표는 그대로 둔다', () => {
  const out = rewriteLoreDocument(SOURCE, [HANYANG, { ...BOOKSHOP, keys: ['책방', '세책', '운종가'] }])!;
  expect(out).toContain('# 한양 배경 지식 — 직접 고친 파일');
  expect(out).toContain('- id: hanyang # 도성');
  expect(out).toContain('# 책방은 서하의 집이기도 하다');
  expect(out).toContain('keys: [책방, 세책, 운종가]');
  expect(out).toContain('content: "서하의 책방은 운종가 뒷골목에 있다."');
  expect(parse(out)).toEqual([HANYANG, { ...BOOKSHOP, keys: ['책방', '세책', '운종가'] }]);
});

test('바뀐 것이 없으면 원문과 같다', () => {
  expect(rewriteLoreDocument(SOURCE, [HANYANG, BOOKSHOP])).toBe(SOURCE);
});

test('지운 항목은 빠지고 새 항목은 끝에 붙고, 파일 머리말은 맨 앞에 남는다', () => {
  const added = { id: 'rain', keys: ['비'], content: '비가 오면 책방은 일찍 닫는다.' };
  const out = rewriteLoreDocument(SOURCE, [BOOKSHOP, added])!;
  expect(out.startsWith('# 한양 배경 지식 — 직접 고친 파일')).toBe(true);
  expect(parse(out)).toEqual([BOOKSHOP, added]);
});

test('확장 칸을 지우면 그 칸만 빠진다', () => {
  const source = `- id: lamp\n  keys: [lamp]\n  content: The lamp never goes out.\n  extensions: { enabled: true }\n`;
  const out = rewriteLoreDocument(source, [{ id: 'lamp', keys: ['lamp'], content: 'The lamp never goes out.' }])!;
  expect(parse(out)).toEqual([{ id: 'lamp', keys: ['lamp'], content: 'The lamp never goes out.' }]);
});

test('항목을 모두 지워도 읽을 수 있는 빈 목록이 남는다', () => {
  expect(parse(rewriteLoreDocument(SOURCE, [])!)).toEqual([]);
});

test('항목 목록이 아니거나 id 가 겹치는 원문은 고치지 않는다', () => {
  expect(rewriteLoreDocument('id: x\n', [HANYANG])).toBeUndefined();
  expect(rewriteLoreDocument('- id: a\n  keys: [a]\n  content: a\n- id: a\n  keys: [b]\n  content: b\n', [HANYANG])).toBeUndefined();
  expect(rewriteLoreDocument('- [a\n', [HANYANG])).toBeUndefined();
});

test('스키마에 없는 작가 칸은 고친 항목에서도 고치지 않은 항목에서도 남는다', () => {
  const source = '- id: a\n  keys: [a]\n  content: 처음\n  priority: 5 # mine\n- id: b\n  keys: [b]\n  content: b\n  note: keep\n';
  const out = rewriteLoreDocument(source, [{ id: 'a', keys: ['a'], content: '고침' }, { id: 'b', keys: ['b'], content: 'b' }])!;
  expect(out).toContain('priority: 5 # mine');
  expect(out).toContain('note: keep');
  expect(out).toContain('content: 고침');
});

// character.yaml·story/episodes.yaml 저장: 바뀐 줄만 달라지고 주석·순서·블록 모양은 남는다.
const CAST = `# 한양 인물: 직접 고친 파일
characters:
  # 주인공
  - id: seoha
    name: 서하 # 책방 주인
    persona: |-
      운종가 뒷골목 세책방 주인.
      말수가 적다.
    speech: 짧게 끊어 말한다.
    greeting: "어서 오세요."
    traits:
      - id: calm
        name: 침착
        low: 흔들림
        high: 고요함
        value: 70
      - id: pride
        name: 자존심
        low: 숙임
        high: 버팀
        value: 40
    relations:
      ryun: 오래된 손님 # 단골
  # 조연
  - id: ryun
    name: 윤
    persona: 서하의 단골 손님.
    speech: 하오체.
    greeting: 또 왔소.
    tags: [단골, 선비]
`;

function lines(text: string): string[] { return text.split('\n'); }
/** 원문과 고친 글의 다른 줄(앞 줄 번호 기준). 줄 수가 같을 때만 쓴다. */
function changedLines(before: string, after: string): string[] {
  const a = lines(before), b = lines(after);
  expect(b.length).toBe(a.length);
  return b.filter((line, i) => line !== a[i]);
}
function readCast(text: string): Character[] {
  const raw = parse(text) as { characters?: unknown } | null;
  return CharacterSchema.array().parse(raw && typeof raw === 'object' && 'characters' in raw ? raw.characters : [raw]);
}

describe('rewriteCharactersDocument', () => {
  const before = readCast(CAST);

  test('칸 하나를 고치면 그 줄만 달라지고 주석·순서·블록 모양이 남는다', () => {
    const next = before.map((c) => c.id === 'ryun' ? { ...c, greeting: '오늘도 왔소.' } : c);
    const out = rewriteCharactersDocument(CAST, before, next);
    expect(changedLines(CAST, out)).toEqual(['    greeting: 오늘도 왔소.']);
    expect(out).toContain('# 한양 인물: 직접 고친 파일');
    expect(out).toContain('    name: 서하 # 책방 주인');
    expect(out).toContain('    persona: |-');
    expect(readCast(out)).toEqual(next);
  });

  test('따옴표로 적은 칸은 고쳐도 따옴표가 남는다', () => {
    const next = before.map((c) => c.id === 'seoha' ? { ...c, greeting: '어서 오시게.' } : c);
    expect(changedLines(CAST, rewriteCharactersDocument(CAST, before, next))).toEqual(['    greeting: "어서 오시게."']);
  });

  test('바뀐 것이 없으면 원문과 같다', () => {
    expect(rewriteCharactersDocument(CAST, before, before)).toBe(CAST);
  });

  test('줄바꿈 이스케이프가 든 긴 큰따옴표 글은 다른 칸을 고쳐도 한 줄 그대로 남는다', () => {
    const quoted = `characters:
  - id: raon
    name: 라온
    persona: "첫째 줄 설명이 꽤 길게 이어진다. 여러 문장이 한 칸에 들어 있다.\\n둘째 줄도 길게 이어지는 설명이다. 접히면 안 된다."
    speech: 차분하게 말한다.
    greeting: 안녕.
`;
    const prev = readCast(quoted);
    const next = prev.map((c) => ({ ...c, greeting: '반가워.' }));
    const out = rewriteCharactersDocument(quoted, prev, next);
    expect(changedLines(quoted, out)).toEqual(['    greeting: 반가워.']);
    expect(readCast(out)).toEqual(next);
  });

  test('새 칸은 인물 표 끝에 블록 모양으로 더해진다', () => {
    const next = before.map((c) => c.id === 'ryun' ? { ...c, role: '단골 선비', anchors: ['성인이다.', '서하를 믿는다.'] } : c);
    const out = rewriteCharactersDocument(CAST, before, next);
    expect(out).toContain('    tags: [단골, 선비]\n    role: 단골 선비\n    anchors:\n      - 성인이다.\n      - 서하를 믿는다.\n');
    expect(out.startsWith(CAST)).toBe(true);
    expect(readCast(out)).toEqual(next);
  });

  test('칸을 지우면 그 줄만 빠진다', () => {
    const next = before.map((c) => { if (c.id !== 'ryun') return c; const { tags: _tags, ...rest } = c; return rest; });
    const out = rewriteCharactersDocument(CAST, before, next);
    expect(out).toBe(CAST.replace('    tags: [단골, 선비]\n', ''));
    expect(readCast(out)).toEqual(next);
  });

  test('특성(traits) 값 하나를 고치면 그 줄만, 특성을 지우면 그 항목만 바뀐다', () => {
    const tweak = before.map((c) => c.id === 'seoha' ? { ...c, traits: c.traits!.map((t) => t.id === 'pride' ? { ...t, value: 55 } : t) } : c);
    expect(changedLines(CAST, rewriteCharactersDocument(CAST, before, tweak))).toEqual(['        value: 55']);
    const drop = before.map((c) => c.id === 'seoha' ? { ...c, traits: c.traits!.filter((t) => t.id !== 'calm') } : c);
    const out = rewriteCharactersDocument(CAST, before, drop);
    expect(out).toBe(CAST.replace('      - id: calm\n        name: 침착\n        low: 흔들림\n        high: 고요함\n        value: 70\n', ''));
    expect(readCast(out)).toEqual(drop);
  });

  test('관계(relations) 한 줄을 고치면 그 줄만, 관계를 더하면 한 줄이 늘고 주석은 남는다', () => {
    const tweak = before.map((c) => c.id === 'seoha' ? { ...c, relations: { ryun: '믿는 손님' } } : c);
    expect(changedLines(CAST, rewriteCharactersDocument(CAST, before, tweak))).toEqual(['      ryun: 믿는 손님 # 단골']);
    const add = before.map((c) => c.id === 'seoha' ? { ...c, relations: { ryun: '오래된 손님', yeon: '옆집 아이' } } : c);
    const out = rewriteCharactersDocument(CAST, before, add);
    expect(out).toContain('      ryun: 오래된 손님 # 단골\n      yeon: 옆집 아이\n');
    expect(readCast(out)).toEqual(add);
  });

  test('한 줄 목록(tags)을 고쳐도 한 줄로 남는다', () => {
    const next = before.map((c) => c.id === 'ryun' ? { ...c, tags: ['단골', '선비', '시인'] } : c);
    expect(changedLines(CAST, rewriteCharactersDocument(CAST, before, next))).toEqual(['    tags: [단골, 선비, 시인]']);
  });

  test('한 줄 글에 줄바꿈이 들어오면 블록(|) 모양이 된다', () => {
    const next = before.map((c) => c.id === 'ryun' ? { ...c, persona: '서하의 단골 손님.\n시를 쓴다.' } : c);
    const out = rewriteCharactersDocument(CAST, before, next);
    expect(out).toContain('    persona: |-\n      서하의 단골 손님.\n      시를 쓴다.\n');
    expect(readCast(out)).toEqual(next);
  });

  test('인물을 더하면 끝에 블록으로 붙고, 지우면 그 인물만 빠지며 첫 인물이 지워져도 머리말이 남는다', () => {
    const added = { ...before[1]!, id: 'yeon', name: '연', tags: undefined } as Character;
    const add = [...before, added];
    const out = rewriteCharactersDocument(CAST, before, add);
    expect(out.startsWith(CAST)).toBe(true);
    expect(out).toContain('  - id: yeon\n    name: 연\n');
    expect(readCast(out)).toEqual(add);
    const drop = rewriteCharactersDocument(CAST, before, [before[1]!]);
    expect(drop.startsWith('# 한양 인물: 직접 고친 파일\ncharacters:\n')).toBe(true);
    expect(drop).toContain('# 조연');
    expect(readCast(drop)).toEqual([before[1]]);
  });

  test('인물 하나만 적힌 파일은 그 모양 그대로 고치고, 인물이 늘면 원래 인물을 첫 항목으로 둔 목록이 된다', () => {
    const single = '# 혼자인 팩\nid: solo\nname: 홀로 # 이름\npersona: 혼자 지낸다.\nspeech: 반말.\ngreeting: 안녕.\n';
    const one = readCast(single);
    const fixed = rewriteCharactersDocument(single, one, [{ ...one[0]!, greeting: '반가워.' }]);
    expect(fixed).toBe(single.replace('greeting: 안녕.', 'greeting: 반가워.'));
    const two = [one[0]!, { ...one[0]!, id: 'pair', name: '둘' }];
    const out = rewriteCharactersDocument(single, one, two);
    expect(out).toContain('name: 홀로 # 이름');
    expect(out).toContain('characters:');
    expect(readCast(out)).toEqual(two);
  });

  test('JSON 으로 저장돼 있던 파일과 빈 파일은 블록 YAML 로 새로 쓴다', () => {
    const json = JSON.stringify({ characters: before }, null, 2);
    const next = before.map((c) => c.id === 'ryun' ? { ...c, greeting: '오늘도 왔소.' } : c);
    for (const source of [json, '']) {
      const out = rewriteCharactersDocument(source, before, next);
      expect(out).toMatch(/^characters:\n {2}- id: seoha\n/);
      expect(out).not.toContain('{');
      expect(out).toContain('    persona: |-\n');
      expect(readCast(out)).toEqual(next);
    }
  });

  test('읽은 뒤 다른 곳에서 원문을 고쳤으면(경합) 통째로 새로 쓰지 않고 changed 로 거절한다', () => {
    const edited = CAST.replace('    greeting: 또 왔소.', '    greeting: 밖에서 고친 인사. # 다른 편집기');
    const next = before.map((c) => c.id === 'seoha' ? { ...c, speech: '느리게 말한다.' } : c);
    rejects(() => rewriteCharactersDocument(edited, before, next), 'changed');
    // 인물이 하나 더해진 원문도 경합이다.
    const added = CAST + '  - id: yeon\n    name: 연\n    persona: 옆집 아이.\n    speech: 반말.\n    greeting: 안녕.\n';
    rejects(() => rewriteCharactersDocument(added, before, next), 'changed');
  });

  test('깨진 원문(YAML 오류·스키마 불일치)은 unreadable 로 거절한다', () => {
    const next = before.map((c) => ({ ...c, greeting: '새 인사.' }));
    for (const broken of ['characters:\n  - id: [seoha\n', 'characters: []\n', 'characters:\n  - id: seoha\n']) {
      rejects(() => rewriteCharactersDocument(broken, before, next), 'unreadable');
    }
  });

  test('원문은 그대로여도 고쳐 쓸 수 없는 모양(별칭)이면 unpatchable 로 거절하고, 원문과 같은 값이면 그대로 둔다', () => {
    const aliased = CAST.replace('    speech: 짧게 끊어 말한다.', '    speech: &talk 짧게 끊어 말한다.').replace('    speech: 하오체.', '    speech: *talk');
    const prev = readCast(aliased);
    const next = prev.map((c) => c.id === 'seoha' ? { ...c, speech: '느리게 말한다.' } : c);
    rejects(() => rewriteCharactersDocument(aliased, prev, next), 'unpatchable');
    expect(rewriteCharactersDocument(aliased, prev, prev)).toBe(aliased);
  });

  test('스키마가 모르는 작가 칸은 남는다', () => {
    const source = CAST.replace('    greeting: 또 왔소.\n', '    greeting: 또 왔소.\n    memo: 직접 적은 칸 # 지우지 마\n');
    const next = before.map((c) => c.id === 'ryun' ? { ...c, greeting: '오늘도 왔소.' } : c);
    const out = rewriteCharactersDocument(source, before, next);
    expect(out).toContain('    memo: 직접 적은 칸 # 지우지 마');
    expect(changedLines(source, out)).toEqual(['    greeting: 오늘도 왔소.']);
  });
});

describe('rewriteStoryDocument', () => {
  const STORY = `# 이야기
variables: []
episodes:
  # 첫 회
  - id: ep1
    title: 첫날
    goal: 책방에 들른다.
    advanceWhen: 책을 빌린다.
  - id: ep2
    title: 둘째 날
    goal: "비가 온다."
    advanceWhen: 비가 그친다.
`;
  const before = StorySchema.parse(parse(STORY));

  test('회차 칸 하나를 고치면 그 줄만 달라지고 주석이 남는다', () => {
    const next = { ...before, episodes: before.episodes.map((e) => e.id === 'ep2' ? { ...e, title: '비 오는 날' } : e) };
    const out = rewriteStoryDocument(STORY, before, next);
    expect(changedLines(STORY, out)).toEqual(['    title: 비 오는 날']);
    expect(out).toContain('  # 첫 회');
    expect(StorySchema.parse(parse(out))).toEqual(next);
  });

  test('목록을 들여 쓰지 않은 원문(`key:` 아래 바로 `- `)은 그 모양 그대로 고친다', () => {
    const flat = 'variables:\n- id: affinity\n  label: 호감\n  initial: 0\n  min: 0\n  max: 100\nepisodes:\n- id: ep1\n  title: 첫날\n  goal: 책방에 들른다.\n  advanceWhen: 책을 빌린다.\n';
    const story = StorySchema.parse(parse(flat));
    const next = { ...story, episodes: story.episodes.map((e) => ({ ...e, title: '비 오는 첫날' })) };
    expect(rewriteStoryDocument(flat, story, next)).toBe(flat.replace('title: 첫날', 'title: 비 오는 첫날'));
  });
});

describe('rewriteStoryDocument 거절', () => {
  const STORY = 'variables: []\nepisodes:\n  - id: ep1\n    title: &t 첫날 # 별칭\n    goal: 책방에 들른다.\n    advanceWhen: 책을 빌린다.\n  - id: ep2\n    title: *t\n    goal: 비가 온다.\n    advanceWhen: 비가 그친다.\n';
  const before = StorySchema.parse(parse(STORY));
  const retitle = (title: string) => ({ ...before, episodes: before.episodes.map((e) => e.id === 'ep2' ? { ...e, goal: title } : e) });

  test('경합(원문이 previous 와 다름)·깨진 원문·고쳐 쓸 수 없는 모양을 이유별로 거절한다', () => {
    rejects(() => rewriteStoryDocument(STORY.replace('비가 온다.', '눈이 온다.'), before, retitle('바람이 분다.')), 'changed');
    rejects(() => rewriteStoryDocument('episodes: [\n', before, retitle('바람이 분다.')), 'unreadable');
    rejects(() => rewriteStoryDocument(STORY, before, { ...before, episodes: before.episodes.map((e) => e.id === 'ep1' ? { ...e, title: '비 오는 날' } : e) }), 'unpatchable');
  });

  test('별칭을 건드리지 않는 칸은 그대로 고쳐 쓰고 주석이 남는다', () => {
    const out = rewriteStoryDocument(STORY, before, retitle('바람이 분다.'));
    expect(out).toBe(STORY.replace('비가 온다.', '바람이 분다.'));
  });

  test('빈 원문(새 파일)은 블록 YAML 로 새로 쓴다', () => {
    expect(StorySchema.parse(parse(rewriteStoryDocument('', before, before)))).toEqual(before);
  });
});

describe('rewriteYamlDocument', () => {
  test('읽을 수 없는 원문은 undefined', () => {
    expect(rewriteYamlDocument('a: [1\n', { a: [1] }, { a: [2] })).toBeUndefined();
  });

  test('id 없는 목록에서 항목을 더하거나 빼도 나머지 항목의 주석이 남는다', () => {
    const source = 'examples:\n  - user: 안녕 # 첫 인사\n    character: 어서 와\n  - user: 잘 가\n    character: 또 봐\n';
    const previous = parse(source) as { examples: unknown[] };
    const next = { examples: [...previous.examples, { user: '비 와', character: '들어와' }] };
    const out = rewriteYamlDocument(source, previous, next)!;
    expect(out.startsWith(source)).toBe(true);
    expect(parse(out)).toEqual(next);
    const drop = rewriteYamlDocument(source, previous, { examples: [previous.examples[0]] })!;
    expect(drop).toBe('examples:\n  - user: 안녕 # 첫 인사\n    character: 어서 와\n');
  });
});
