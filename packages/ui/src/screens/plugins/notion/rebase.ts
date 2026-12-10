import { same as sameJson } from './validate.ts';

/** 빈 칸(undefined)끼리도 비교한다. */
function same(a: unknown, b: unknown): boolean {
  return a === b || (a !== undefined && b !== undefined && sameJson(a, b));
}

const CONFLICT = Symbol('conflict');
type Result = unknown | typeof CONFLICT;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function idList(value: unknown): value is { id: string }[] {
  return Array.isArray(value) && value.every(item => record(item) && typeof item.id === 'string');
}

function merge(base: unknown, local: unknown, incoming: unknown): Result {
  if (same(local, base)) return incoming;
  if (same(incoming, base) || same(local, incoming)) return local;
  if (idList(base) && idList(local) && idList(incoming)) {
    const before = new Map(base.map(item => [item.id, item]));
    const mine = new Map(local.map(item => [item.id, item]));
    const out: unknown[] = [];
    for (const item of incoming) {
      const old = before.get(item.id), own = mine.get(item.id);
      if (!old) { if (own && !same(own, item)) return CONFLICT; out.push(item); continue; }
      if (!own) { if (!same(item, old)) return CONFLICT; continue; } // 내가 지운 항목: 그사이 바뀌지 않았으면 지운다
      const value = merge(old, own, item);
      if (value === CONFLICT) return CONFLICT;
      out.push(value);
    }
    // 내가 새로 넣은 항목(쓰는 중인 반쪽 항목 포함)은 내 순서대로 뒤에 둔다.
    const placed = new Set(incoming.map(item => item.id));
    for (const item of local) if (!before.has(item.id) && !placed.has(item.id)) out.push(item);
    // 그사이 지워진 항목을 내가 고쳤으면 충돌.
    for (const item of base) if (!placed.has(item.id) && mine.has(item.id) && !same(mine.get(item.id), item)) return CONFLICT;
    // 순서: 내가 옮겼으면(↑/↓) 내 순서를 따르고, 양쪽이 다 옮겼으면 충돌. 그사이 새로 생긴 항목은 뒤에 둔다.
    const order = (list: { id: string }[], keep: Set<string>) => list.map(item => item.id).filter(id => keep.has(id)).join('\0');
    const shared = new Set(base.map(item => item.id).filter(id => mine.has(id) && placed.has(id)));
    if (order(local, shared) !== order(base, shared)) {
      if (order(incoming, shared) !== order(base, shared)) return CONFLICT;
      const rank = new Map(local.map((item, index) => [item.id, index]));
      return out.map((item, index) => ({ item, index }))
        .sort((a, b) => (rank.get((a.item as { id: string }).id) ?? local.length + a.index) - (rank.get((b.item as { id: string }).id) ?? local.length + b.index))
        .map(({ item }) => item);
    }
    return out;
  }
  if (record(base) && record(local) && record(incoming)) {
    const out: Record<string, unknown> = {};
    for (const key of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(incoming)])) {
      const value = merge(base[key], local[key], incoming[key]);
      if (value === CONFLICT) return CONFLICT;
      if (value !== undefined) out[key] = value;
    }
    return out;
  }
  return CONFLICT;
}

/**
 * 3-way 병합: base 에서 local 로 고친 것을 incoming(그사이 저장된 값) 위에 다시 얹는다.
 * id 가 있는 목록은 항목별로, 객체는 칸별로 맞춘다. 같은 칸을 양쪽이 다르게 고쳤으면 undefined(충돌).
 */
export function rebase<T>(base: T, local: T, incoming: T): T | undefined {
  const value = merge(base, local, incoming);
  return value === CONFLICT ? undefined : value as T;
}
