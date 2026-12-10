/**
 * 대화로 고칠 때 도우미에게 맡기는 정도(자율 정도)와, 적용한 제안을 되돌리는 규칙.
 * 자율 정도는 작품마다 기억한다. 저장소를 읽거나 쓸 수 없으면 지금 동작(바꾸기 전 확인)으로 둔다.
 */
export type Autonomy = 'ask' | 'confirm' | 'auto';
export const AUTONOMY_LEVELS: readonly Autonomy[] = ['ask', 'confirm', 'auto'];
const key = (projectId: string) => `studio.autonomy.${projectId}`;

export function readAutonomy(projectId: string): Autonomy {
  try {
    const value = globalThis.localStorage?.getItem(key(projectId));
    return AUTONOMY_LEVELS.includes(value as Autonomy) ? value as Autonomy : 'confirm';
  } catch { return 'confirm'; }
}

export function writeAutonomy(projectId: string, value: Autonomy): void {
  try { globalThis.localStorage?.setItem(key(projectId), value); } catch { /* 기억하지 못해도 이번 화면에서는 고른 값을 쓴다 */ }
}

/**
 * 적용한 제안을 되돌릴 값. 적용 직후 값(after)과 지금 값(now)이 같은 항목만 적용 전 값(before)으로 돌리고,
 * 그사이 손으로 고친 항목은 남긴다(사용자가 쓴 초안을 말없이 덮지 않는다).
 */
export function undoFields<T extends object>(now: T, before: Partial<T>, after: Partial<T>): { restore: Partial<T>; kept: (keyof T)[] } {
  const restore: Partial<T> = {}, kept: (keyof T)[] = [];
  for (const field of Object.keys(after) as (keyof T)[]) {
    if (now[field] === after[field]) restore[field] = before[field] as T[keyof T];
    else kept.push(field);
  }
  return { restore, kept };
}

/** 이 화면을 연 동안 넣은 제안 한 건. source 는 제안이 기준으로 삼은 인물 값(같은 제안에서 이어 넣으면 합친다). */
export interface AppliedEntry<T extends object> { id: number; at: number; fields: (keyof T)[]; before: Partial<T>; after: Partial<T>; source: unknown }
export const HISTORY_LIMIT = 20;

/** 기록에 한 건을 더한다. 같은 제안이면 마지막 건에 합치고, 넘치면 가장 오래된 건을 버린다. */
export function pushEntry<T extends object>(list: AppliedEntry<T>[], entry: AppliedEntry<T>): AppliedEntry<T>[] {
  const last = list.at(-1);
  if (last && last.id === entry.id && last.source === entry.source) {
    const merged = { ...last, at: entry.at, fields: [...new Set([...last.fields, ...entry.fields])], before: { ...entry.before, ...last.before }, after: { ...last.after, ...entry.after } };
    return [...list.slice(0, -1), merged];
  }
  return [...list, entry].slice(-HISTORY_LIMIT);
}

/**
 * 기록의 뒤쪽 건들을 최신부터 차례로 되돌린 값. 각 건마다 적용 직후 값과 같은 칸만 되돌리고
 * 손으로 고친 칸은 남긴다.
 */
export function rollback<T extends object>(now: T, entries: AppliedEntry<T>[]): { restore: Partial<T>; kept: (keyof T)[] } {
  let current: T = { ...now };
  const restore: Partial<T> = {};
  for (const entry of [...entries].reverse()) {
    const step = undoFields(current, entry.before, entry.after);
    current = { ...current, ...step.restore };
    Object.assign(restore, step.restore);
  }
  // 손으로 고친 칸 = 다 되돌린 뒤에도 가장 오래된 건의 적용 전 값과 다른 칸.
  const target: Partial<T> = {};
  for (const entry of entries) for (const field of Object.keys(entry.after) as (keyof T)[]) if (!(field in target)) target[field] = entry.before[field] as T[keyof T];
  const kept = (Object.keys(target) as (keyof T)[]).filter(field => current[field] !== target[field]);
  return { restore, kept };
}
