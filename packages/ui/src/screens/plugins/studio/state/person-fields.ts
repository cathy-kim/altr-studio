import type { Character } from '@opencharacter/core/studio';

/**
 * Studio 인물 문서의 가져오기 칸(팩 스키마의 선택 칸: 본성·욕망·상처·비밀·규칙·기타).
 * 화면은 칸마다 글 모양(form)으로 고치고, 저장할 때는 바뀐 칸만 인물에 다시 쓴다.
 * 고치지 않은 칸은 원래 값 그대로라 다시 열어도 바이트가 바뀌지 않는다.
 */
export const PROFILE_KEYS = ['nature', 'desire', 'wound', 'secret', 'rules', 'other'] as const;
export type ProfileKey = typeof PROFILE_KEYS[number];

/** 화면에 보이는 순서. */
export const PERSON_KEYS = ['role', 'age', 'home', 'intro', ...PROFILE_KEYS, 'traits', 'relations', 'castGreetings', 'leave', 'intimacy'] as const;
export type PersonKey = typeof PERSON_KEYS[number];

/** 한 줄 칸(역할·주 활동 장소). 스키마가 앞뒤 공백을 깎으므로 저장할 때도 깎는다. */
export const LINE_KEYS = ['role', 'home'] as const;
/** 글 블록 칸. 쓴 그대로 저장한다. */
export const TEXT_KEYS = ['intro', ...PROFILE_KEYS] as const;

export const TEMPERS = ['low', 'normal', 'high'] as const;
export const PACES = ['easy', 'normal', 'slow', 'hard'] as const;
export const REACTS = ['fierce', 'shy', 'soft', 'firm'] as const;
export const LEAVE_LISTS = ['hurt', 'say', 'cold', 'sorry'] as const;
export const LEAVE_TEXTS = ['makeup', 'cool'] as const;
export const INTIMACY_LISTS = ['likes', 'taboo'] as const;

export interface TraitRow { id: string; name: string; low: string; high: string; value: string }
/** 상대 인물 id 하나에 붙은 글 한 줄(관계·다른 인물에게 하는 인사·언어별 귀띔). */
/** fresh 는 화면에서 방금 더한 줄: id 를 고를 칸을 보인다. 저장 값에는 들어가지 않는다. */
export interface KeyedRow { key: string; text: string; fresh?: boolean }
export interface LeaveForm {
  temper: '' | typeof TEMPERS[number];
  hurt: string; say: string; cold: string; sorry: string;
  makeup: string; cool: string;
}
export interface IntimacyForm {
  pace: '' | typeof PACES[number];
  react: '' | typeof REACTS[number];
  likes: string; taboo: string;
  hint: KeyedRow[];
}

export interface PersonForm {
  role: string; age: string; home: string; intro: string;
  nature: string; desire: string; wound: string; secret: string; rules: string; other: string;
  traits: TraitRow[];
  relations: KeyedRow[];
  castGreetings: KeyedRow[];
  leave: LeaveForm;
  intimacy: IntimacyForm;
}

const lines = (list: readonly string[] | undefined) => (list ?? []).join('\n');
const fromLines = (text: string) => text.split('\n').map(line => line.trim()).filter(Boolean);
const rows = (record: Readonly<Record<string, string>> | undefined): KeyedRow[] => Object.entries(record ?? {}).map(([key, text]) => ({ key, text }));

/** 인물의 지금 값을 화면 모양으로. 없는 칸은 빈 글·빈 목록이다. */
export function toForm(character: Character): PersonForm {
  const p = character.profile ?? {};
  const leave = character.leave ?? {};
  const intimacy = character.intimacy ?? {};
  return {
    role: character.role ?? '', age: character.age === undefined ? '' : String(character.age), home: character.home ?? '', intro: character.intro ?? '',
    nature: p.nature ?? '', desire: p.desire ?? '', wound: p.wound ?? '', secret: p.secret ?? '', rules: p.rules ?? '', other: p.other ?? '',
    traits: (character.traits ?? []).map(trait => ({ id: trait.id, name: trait.name, low: trait.low, high: trait.high, value: String(trait.value) })),
    relations: rows(character.relations),
    castGreetings: rows(character.castGreetings),
    leave: {
      temper: leave.temper ?? '', hurt: lines(leave.hurt), say: lines(leave.say), cold: lines(leave.cold), sorry: lines(leave.sorry),
      makeup: leave.makeup ?? '', cool: leave.cool ?? '',
    },
    intimacy: { pace: intimacy.pace ?? '', react: intimacy.react ?? '', likes: lines(intimacy.likes), taboo: lines(intimacy.taboo), hint: rows(intimacy.hint) },
  };
}

/** 칸이 비었는지(접힌 '추가' 줄로 보낼지). 공백만 있는 글·빈 줄만 있는 목록도 빈 것이다. */
export function isEmptyField(form: PersonForm, key: PersonKey): boolean {
  switch (key) {
    case 'traits': return form.traits.length === 0;
    case 'relations': case 'castGreetings': return form[key].length === 0;
    case 'leave': {
      const l = form.leave;
      return !l.temper && [...LEAVE_LISTS, ...LEAVE_TEXTS].every(k => !l[k].trim());
    }
    case 'intimacy': {
      const i = form.intimacy;
      return !i.pace && !i.react && !i.likes.trim() && !i.taboo.trim() && i.hint.length === 0;
    }
    default: return !form[key].trim();
  }
}

/** 칸 하나를 비운 화면 모양(칸 지우기). */
export function clearField(form: PersonForm, key: PersonKey): PersonForm {
  return { ...form, [key]: (toForm({ id: 'x', name: 'x', persona: 'x', speech: 'x', greeting: 'x', examples: [] }))[key] };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** 화면 값이 처음 값과 다른 칸들. */
export function changedKeys(base: PersonForm, form: PersonForm): PersonKey[] {
  return PERSON_KEYS.filter(key => !same(base[key], form[key]));
}

const record = (list: readonly KeyedRow[]) => {
  const kept = list.map(row => ({ key: row.key.trim(), text: row.text })).filter(row => row.key || row.text.trim());
  return kept.length ? Object.fromEntries(kept.map(row => [row.key, row.text])) : undefined;
};

function leaveOf(form: LeaveForm): Character['leave'] {
  const out: NonNullable<Character['leave']> = {};
  if (form.temper) out.temper = form.temper;
  for (const k of LEAVE_LISTS) { const list = fromLines(form[k]); if (list.length) out[k] = list; }
  for (const k of LEAVE_TEXTS) if (form[k].trim()) out[k] = form[k];
  return Object.keys(out).length ? out : undefined;
}

function intimacyOf(form: IntimacyForm): Character['intimacy'] {
  const out: NonNullable<Character['intimacy']> = {};
  if (form.pace) out.pace = form.pace;
  for (const k of INTIMACY_LISTS) { const list = fromLines(form[k]); if (list.length) out[k] = list; }
  if (form.react) out.react = form.react;
  const hint = record(form.hint);
  if (hint) out.hint = hint;
  return Object.keys(out).length ? out : undefined;
}

/** 칸 하나의 저장 값. 비었으면 undefined(그 칸을 인물에서 뺀다). 숫자가 아닌 나이·값은 NaN 으로 남겨 검사에 걸리게 한다. */
function valueOf(form: PersonForm, key: Exclude<PersonKey, ProfileKey>): unknown {
  switch (key) {
    case 'role': case 'home': return form[key].trim() || undefined;
    case 'intro': return form.intro.trim() ? form.intro : undefined;
    case 'age': return form.age.trim() ? Number(form.age.trim()) : undefined;
    case 'traits': return form.traits.length ? form.traits.map(row => ({ id: row.id, name: row.name, low: row.low, high: row.high, value: row.value.trim() ? Number(row.value.trim()) : Number.NaN })) : undefined;
    case 'relations': case 'castGreetings': return record(form[key]);
    case 'leave': return leaveOf(form.leave);
    case 'intimacy': return intimacyOf(form.intimacy);
  }
}

/**
 * 바뀐 칸만 인물에 다시 쓴다. 비운 칸은 키째 뺀다(빈 글·빈 객체를 남기지 않는다).
 * profile 은 하위 칸 하나라도 바뀌면 여섯 칸을 화면 값으로 다시 짓고, 다 비면 profile 칸째 뺀다.
 */
export function applyForm(character: Character, base: PersonForm, form: PersonForm): Character {
  const changed = changedKeys(base, form);
  if (!changed.length) return character;
  const out: Record<string, unknown> = { ...character };
  const set = (key: string, value: unknown) => { if (value === undefined) delete out[key]; else out[key] = value; };
  for (const key of changed) {
    if ((PROFILE_KEYS as readonly string[]).includes(key)) continue;
    set(key, valueOf(form, key as Exclude<PersonKey, ProfileKey>));
  }
  if (changed.some(key => (PROFILE_KEYS as readonly string[]).includes(key))) {
    const profile: Record<string, string> = { ...character.profile };
    for (const k of PROFILE_KEYS) { if (form[k].trim()) profile[k] = form[k]; else delete profile[k]; }
    set('profile', Object.keys(profile).length ? profile : undefined);
  }
  return out as unknown as Character;
}

/** 인물 id 모양(@brnd-corp/altr-pack PATH_SEGMENT_ID 와 같다). 렌더러에 zod 를 들이지 않으려 스키마 모듈 대신 여기 둔다. */
const CHARACTER_ID = /^[a-z0-9][a-z0-9-]{0,62}$/;
const filled = (value: unknown) => typeof value === 'string' && value.length > 0;
const allFilled = (list: readonly unknown[] | undefined) => (list ?? []).every(filled);

/**
 * 새 칸이 CharacterSchema 규칙을 어긴 첫 칸. 다 맞으면 undefined.
 * 화면(렌더러)은 zod 를 묶지 않으므로 같은 규칙을 직접 본다. 스키마와 어긋나지 않는지는 테스트가 대조한다.
 */
export function personIssue(character: Character): PersonKey | undefined {
  const c = character;
  const line = (value: string | undefined) => value === undefined || (value.trim().length >= 1 && value.trim().length <= 80);
  if (!line(c.role)) return 'role';
  if (c.age !== undefined && !(Number.isInteger(c.age) && c.age >= 18 && c.age <= 120)) return 'age';
  if (!line(c.home)) return 'home';
  if (c.intro !== undefined && !filled(c.intro)) return 'intro';
  for (const k of PROFILE_KEYS) if (c.profile?.[k] !== undefined && !filled(c.profile[k])) return k;
  if (c.traits && (c.traits.length > 8 || c.traits.some(trait => !filled(trait.id) || !filled(trait.name) || !(trait.value >= 0 && trait.value <= 100)))) return 'traits';
  for (const key of ['relations', 'castGreetings'] as const) {
    const entries = Object.entries(c[key] ?? {});
    if (entries.some(([id, text]) => !CHARACTER_ID.test(id) || !filled(text) || (key === 'relations' && text.length > 200))) return key;
  }
  const leave = c.leave;
  if (leave && (!LEAVE_LISTS.every(k => allFilled(leave[k])) || !LEAVE_TEXTS.every(k => leave[k] === undefined || filled(leave[k])))) return 'leave';
  const intimacy = c.intimacy;
  if (intimacy && (!INTIMACY_LISTS.every(k => allFilled(intimacy[k])) || Object.entries(intimacy.hint ?? {}).some(([lang, text]) => !filled(lang) || !filled(text)))) return 'intimacy';
  return undefined;
}

/** 검사 오류 경로가 가리키는 칸. 이 칸들 밖이면 undefined. */
export function fieldOfIssue(path: readonly PropertyKey[]): PersonKey | undefined {
  const [head, sub] = path;
  if (head === 'profile' && typeof sub === 'string' && (PROFILE_KEYS as readonly string[]).includes(sub)) return sub as ProfileKey;
  return (PERSON_KEYS as readonly PropertyKey[]).includes(head as PropertyKey) ? head as PersonKey : undefined;
}

/** 칸 제목의 메시지 키. */
export function personLabelKey(key: PersonKey): string {
  return 'plugins-studio.v5Person' + key.charAt(0).toUpperCase() + key.slice(1);
}

/** 이 인물에 새 칸이 하나라도 있는지(스토리 작품 문서 탭에 인물 문서를 보일지). */
export function hasPersonFields(character: Character): boolean {
  const form = toForm(character);
  return PERSON_KEYS.some(key => !isEmptyField(form, key));
}
