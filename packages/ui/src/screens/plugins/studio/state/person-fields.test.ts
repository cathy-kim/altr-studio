import { CharacterSchema, type Character } from '@opencharacter/core/studio';
import { describe, expect, test } from 'vitest';
import { applyForm, changedKeys, type PersonForm, type PersonKey, clearField, fieldOfIssue, hasPersonFields, isEmptyField, PERSON_KEYS, personIssue, toForm } from './person-fields.ts';

const plain: Character = { id: 'taeju', name: '태주', persona: '곶의 등대지기.', speech: '짧은 반말.', greeting: '*등불을 든다* 올라와.', examples: [] };
const full: Character = {
  ...plain,
  role: '곶의 등대지기', age: 20, home: '바위 곶', intro: '"불은 내가 지킨다."\n\n밤마다 계단을 오르는 남자.',
  profile: { nature: '말수가 적고 무뚝뚝하다.', desire: '배 한 척도 길을 잃지 않는 것.', wound: '폭풍 치던 밤 불을 늦게 켰다는 것.', other: '세빈 · 돌려줘야 할 배의 이름.' },
  traits: [{ id: 'hold', name: '고집', low: '물러선다', high: '끝까지 버틴다', value: 92 }],
  relations: { sora: '등불을 같이 지키는 사람.', sebin: '돌려줘야 할 배의 이름.' },
  castGreetings: { yuna: '유나, 창 닫아.' },
  leave: { temper: 'high', hurt: ['겁쟁이', '떠돌이'], say: ['…한 번 더 말해.'], makeup: '말없이 등불을 하나 더 켠다.' },
  intimacy: { pace: 'slow', likes: ['walk'], react: 'firm', hint: { ko: '바닷가를 같이 걸으면 말이 조금 길어진다.', en: 'Walk the shore with him.' } },
};

describe('인물 새 칸 화면 모양', () => {
  test('옛 인물은 모든 칸이 비어 접힌 추가 줄로 간다', () => {
    const form = toForm(plain);
    expect(PERSON_KEYS.filter(key => !isEmptyField(form, key))).toEqual([]);
    expect(hasPersonFields(plain)).toBe(false);
    expect(hasPersonFields(full)).toBe(true);
  });

  test('고치지 않으면 인물이 그대로다(같은 객체)', () => {
    const base = toForm(full);
    expect(applyForm(full, base, toForm(full))).toBe(full);
  });

  test('바뀐 칸만 다시 쓰고 나머지 키·순서는 그대로다', () => {
    const base = toForm(full);
    const next = applyForm(full, base, { ...base, role: '  등대의 주인  ' });
    expect(next.role).toBe('등대의 주인');
    expect(Object.keys(next)).toEqual(Object.keys(full));
    expect({ ...next, role: full.role }).toEqual(full);
  });

  test('글 블록 칸은 쓴 그대로(문단·앞뒤 공백) 저장한다', () => {
    const base = toForm(plain);
    const text = '첫 문단\n둘째 줄\n\n  다음 문단 ';
    const next = applyForm(plain, base, { ...base, intro: text, secret: text });
    expect(next.intro).toBe(text);
    expect(next.profile).toEqual({ secret: text });
    expect(CharacterSchema.safeParse(next).success).toBe(true);
  });

  test('칸을 비우면 키째 빠지고 profile 이 다 비면 profile 도 빠진다', () => {
    const base = toForm(full);
    let form = base;
    for (const key of PERSON_KEYS) form = clearField(form, key);
    const next = applyForm(full, base, form);
    expect(next).toEqual(plain);
  });

  test('나이·성향 축·관계·민감한 말·친밀도를 스키마 모양으로 쓴다', () => {
    const base = toForm(plain);
    const next = applyForm(plain, base, {
      ...base,
      age: '31',
      traits: [{ id: 'pride', name: '자존심', low: '굽힌다', high: '꺾이지 않는다', value: '80' }],
      relations: [{ key: 'sora', text: '소라.' }, { key: '', text: '' }],
      castGreetings: [{ key: 'jio', text: '지오 씨.' }],
      leave: { temper: 'normal', hurt: '겁쟁이\n\n 떠돌이 ', say: '', cold: '', sorry: '미안해', makeup: '', cool: '하루가 지나면 잊는다.' },
      intimacy: { pace: 'hard', react: 'shy', likes: 'walk', taboo: 'lie\nsteal', hint: [{ key: 'ja', text: '岬を歩く。' }] },
    });
    expect(next).toMatchObject({
      age: 31,
      traits: [{ id: 'pride', name: '자존심', low: '굽힌다', high: '꺾이지 않는다', value: 80 }],
      relations: { sora: '소라.' },
      castGreetings: { jio: '지오 씨.' },
      leave: { temper: 'normal', hurt: ['겁쟁이', '떠돌이'], sorry: ['미안해'], cool: '하루가 지나면 잊는다.' },
      intimacy: { pace: 'hard', likes: ['walk'], taboo: ['lie', 'steal'], react: 'shy', hint: { ja: '岬を歩く。' } },
    });
    expect(next.leave).not.toHaveProperty('say');
    expect(CharacterSchema.safeParse(next).success).toBe(true);
  });

  test('숫자가 아닌 나이·범위 밖 값은 검사에 걸리고 걸린 칸을 알려 준다', () => {
    const base = toForm(plain);
    const cases: [PersonForm, PersonKey][] = [
      [{ ...base, age: '열아홉' }, 'age'],
      [{ ...base, age: '12' }, 'age'],
      [{ ...base, traits: [{ id: 'a', name: '축', low: '', high: '', value: '140' }] }, 'traits'],
      [{ ...base, relations: [{ key: 'Not An Id', text: '글' }] }, 'relations'],
    ];
    for (const [form, field] of cases) {
      const next = applyForm(plain, base, form);
      const result = CharacterSchema.safeParse(next);
      expect(result.success).toBe(false);
      expect(result.error && fieldOfIssue(result.error.issues[0]!.path)).toBe(field);
      // 화면이 쓰는 직접 검사도 같은 칸을 짚는다.
      expect(personIssue(next)).toBe(field);
    }
    expect(fieldOfIssue(['profile', 'secret'])).toBe('secret');
    expect(fieldOfIssue(['persona'])).toBeUndefined();
  });

  test('바뀐 칸 목록', () => {
    const base = toForm(full);
    expect(changedKeys(base, { ...base, wound: '', leave: { ...base.leave, temper: 'low' } })).toEqual(['wound', 'leave']);
  });

  test('직접 검사는 CharacterSchema 와 같은 판정을 한다(통과·실패 표본)', () => {
    const base = toForm(plain);
    const samples: Character[] = [
      plain, full,
      { ...plain, role: '   ' }, { ...plain, role: 'x'.repeat(81) }, { ...plain, home: '' }, { ...plain, age: 18.5 }, { ...plain, age: 121 },
      { ...plain, intro: '' }, { ...plain, profile: { rules: '' } },
      { ...plain, traits: Array.from({ length: 9 }, (_, i) => ({ id: 't' + i, name: 'n', low: '', high: '', value: 1 })) },
      { ...plain, traits: [{ id: '', name: 'n', low: '', high: '', value: 1 }] }, { ...plain, traits: [{ id: 'a', name: 'n', low: '', high: '', value: Number.NaN }] },
      { ...plain, relations: { sora: 'x'.repeat(201) } }, { ...plain, relations: { '-bad': '글' } }, { ...plain, castGreetings: { yuna: '' } },
      { ...plain, leave: { hurt: [''] } }, { ...plain, leave: { cool: '' } }, { ...plain, intimacy: { taboo: [''] } }, { ...plain, intimacy: { hint: { ko: '' } } },
      applyForm(plain, base, { ...base, leave: { ...base.leave, temper: 'high', hurt: '겁쟁이' }, intimacy: { ...base.intimacy, pace: 'easy', hint: [{ key: 'en', text: 'Walk.' }] } }),
    ];
    for (const sample of samples) expect(personIssue(sample) === undefined, JSON.stringify(sample).slice(0, 120)).toBe(CharacterSchema.safeParse(sample).success);
  });
});
