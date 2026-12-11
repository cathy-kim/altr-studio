/**
 * 칸 읽기 도구(Checker). 검사 한 번마다 새로 만들어 오류·id 목록·미뤄 둔 참조 확인을 담는다.
 * validate.ts·validate-flow.ts·validate-play.ts·keys.ts 가 이것으로 칸을 읽는다.
 */
import { ID_PATTERN, MAX_ERRORS } from './limits.ts';
import { describeError, type ErrorDetail } from './messages.ts';
import { codePoints, CONTROL_CHARS, hasUrl, isWellFormedText, normalizeText } from './normalize.ts';
import type { WorldEpisode, WorldError, WorldState } from './types.ts';

export type Rec = Record<string, unknown>;

/** 배열이 아닌 객체인지. */
export function isRecord(value: unknown): value is Rec {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** lo~hi 안의 정수인지. 끝값이 숫자가 아니어도 JS 비교를 그대로 따른다(서버와 같은 판정). */
export function intIn(value: unknown, lo: unknown, hi: unknown): value is number {
  if (!Number.isInteger(value)) return false;
  const n = value as number;
  return n >= (lo as number) && n <= (hi as number);
}

/** 값이 없음(undefined·null)인지. */
export const absent = (value: unknown): value is undefined | null => value === undefined || value === null;

export interface Checker {
  readonly errors: WorldError[];
  /** 다른 칸이 가리킬 수 있는 id 들. 목록을 읽으면서 채운다. */
  readonly npcIds: Set<string>;
  readonly episodes: Map<string, WorldEpisode>;
  readonly states: Map<string, WorldState>;
  readonly worldEndings: Set<string>;
  readonly items: Set<string>;
  readonly personas: Set<string>;
  readonly roles: Set<string>;
  /** 오류 하나를 남긴다(상한을 넘으면 버린다). 설명 문장은 messages.ts 가 짓는다. */
  fail(path: string, code: string, detail?: ErrorDetail): void;
  /** allowed 에 없는 키를 unknown_field 로 남긴다. allowed 가 null 이면 어떤 키든 받는다. */
  noExtra(o: Rec, allowed: readonly string[] | null, at: string): void;
  /** 객체면 모르는 키를 본 뒤 돌려주고, 아니면 type 오류와 함께 null. */
  shape(value: unknown, path: string, allowed: readonly string[] | null): Rec | null;
  /** 글 칸 하나를 읽어 정규화한 값을 돌려준다. 못 쓰는 값이면 ''. */
  text(o: Rec, key: string, path: string, required: boolean, max?: number): string;
  /** 목록 원소처럼 키 없이 받은 글 하나를 읽는다. */
  textOf(value: unknown, path: string, required: boolean, max?: number): string;
  /** 목록 칸을 읽는다. 개수가 범위 밖이면 count 를 남기고 max 개까지만 돌려준다. */
  array(o: Rec, key: string, path: string, required: boolean, min: number, max: number): unknown[];
  /** 허용 값 하나를 고르는 칸. 벗어나면 bad_<key>. 읽은 글은 그대로 돌려준다. */
  pick(o: Rec, key: string, path: string, allowed: readonly string[]): string;
  /** 자기 id 칸(o.id). */
  ownId(o: Rec, path: string): string;
  /** 다른 개체를 가리키는 id 의 형식만 본다. */
  refId(value: unknown, path: string): string;
  /** 다른 개체를 가리키는 id. 형식을 보고, 그 대상이 있는지는 다 읽은 뒤 exists 로 본다. */
  ref(value: unknown, path: string, exists: (id: string) => boolean): string;
  /** 참·거짓 칸. 값이 있으면 target[key] 로 옮긴다. */
  flag(o: Rec, key: string, path: string, target: object): void;
  /** 다 읽은 뒤 할 확인을 줄 세운다. */
  defer(check: () => void): void;
  runDeferred(): void;
}

export function createChecker(): Checker {
  const errors: WorldError[] = [];
  const pending: (() => void)[] = [];
  const fail = (path: string, code: string, detail: ErrorDetail = {}): void => {
    if (errors.length >= MAX_ERRORS) return;
    errors.push({ path, code, message: describeError(code, detail) });
  };
  const textOf = (value: unknown, path: string, required: boolean, max?: number): string => {
    if (absent(value)) {
      if (required) fail(path, 'required');
      return '';
    }
    if (typeof value !== 'string') { fail(path, 'type', { want: 'string' }); return ''; }
    if (!isWellFormedText(value)) { fail(path, 'bad_text', { want: 'surrogate' }); return ''; }
    const clean = normalizeText(value);
    if (CONTROL_CHARS.test(clean)) { fail(path, 'bad_text', { want: 'control' }); return ''; }
    if (required && clean.length === 0) { fail(path, 'required'); return ''; }
    const size = codePoints(clean);
    if (max !== undefined && size > max) fail(path, 'too_long', { hi: max, actual: size });
    if (hasUrl(clean)) fail(path, 'url');
    return clean;
  };
  const refId = (value: unknown, path: string): string => {
    if (typeof value === 'string' && ID_PATTERN.test(value)) return value;
    fail(path, 'bad_id');
    return '';
  };
  const noExtra = (o: Rec, allowed: readonly string[] | null, at: string): void => {
    if (!allowed) return;
    for (const key of Object.keys(o)) {
      if (!allowed.includes(key)) fail(at === '' ? key : `${at}.${key}`, 'unknown_field', { name: key });
    }
  };
  return {
    errors,
    npcIds: new Set(),
    episodes: new Map(),
    states: new Map(),
    worldEndings: new Set(),
    items: new Set(),
    personas: new Set(),
    roles: new Set(),
    fail,
    noExtra,
    shape(value, path, allowed) {
      if (!isRecord(value)) { fail(path, 'type', { want: 'object' }); return null; }
      noExtra(value, allowed, path);
      return value;
    },
    text: (o, key, path, required, max) => textOf(o[key], path, required, max),
    textOf,
    array(o, key, path, required, min, max) {
      const value = o[key];
      if (absent(value)) {
        if (required) fail(path, 'required');
        return [];
      }
      if (!Array.isArray(value)) { fail(path, 'type', { want: 'array' }); return []; }
      if (value.length < min || value.length > max) fail(path, 'count', { lo: min, hi: max, actual: value.length });
      return value.slice(0, max);
    },
    pick(o, key, path, allowed) {
      const chosen = textOf(o[key], path, false);
      if (!absent(o[key]) && !allowed.includes(chosen)) fail(path, `bad_${key}`, { allowed });
      return chosen;
    },
    ownId(o, path) {
      if (absent(o.id)) { fail(path, 'required'); return ''; }
      return refId(o.id, path);
    },
    refId,
    ref(value, path, exists) {
      const id = refId(value, path);
      if (id !== '') pending.push(() => { if (!exists(id)) fail(path, 'bad_ref', { name: id }); });
      return id;
    },
    flag(o, key, path, target) {
      const value = o[key];
      if (absent(value)) return;
      if (typeof value === 'boolean') (target as Rec)[key] = value;
      else fail(path, 'type', { want: 'boolean' });
    },
    defer: check => { pending.push(check); },
    runDeferred() {
      // 확인 도중 줄에 더해진 것까지 돈다.
      for (let i = 0; i < pending.length; i += 1) pending[i]!();
    },
  };
}
