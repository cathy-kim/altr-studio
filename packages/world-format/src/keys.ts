/**
 * 엔진 키. World 엔진은 에피소드를 e0·e1…, 인물을 n0·n1… 같은 짧은 키로 부르고, 플레이 기록·진행 저장이 이 키에 묶인다.
 * 그래서 문서를 고쳐 다시 저장해도 이미 나눠 준 키는 움직이면 안 된다. 에피소드를 지운 뒤에도 그 번호를 비워 두어
 * 새 에피소드가 옛 기록을 이어받지 않게 한다.
 */
import { type Checker, isRecord, type Rec } from './checker.ts';
import type { World, WorldFlow } from './types.ts';

type KeyKind = 'ep' | 'npc';
const KINDS: readonly KeyKind[] = ['ep', 'npc'];
const PREFIX: Record<KeyKind, string> = { ep: 'e', npc: 'n' };

/** 문서(또는 저장본)에서 flow.keys 표를 꺼낸다. 모양이 맞지 않는 표는 없는 것으로 본다. */
function keyTables(doc: unknown): Partial<Record<KeyKind, Rec>> {
  const flow = isRecord(doc) ? doc.flow : undefined;
  const keys = isRecord(flow) ? flow.keys : undefined;
  const tables: Partial<Record<KeyKind, Rec>> = {};
  if (!isRecord(keys)) return tables;
  for (const kind of KINDS) {
    const table = keys[kind];
    if (isRecord(table)) tables[kind] = table;
  }
  return tables;
}

/** 저장본(prev)이 가진 키마다 새 표(flow)에 같은 값이 그대로 있는지 본다. 없거나 다르면 key_changed. */
export function checkKeyLock(c: Checker, prev: unknown, flow: WorldFlow | null): void {
  const saved = keyTables(prev);
  for (const kind of KINDS) {
    for (const [id, key] of Object.entries(saved[kind] ?? {})) {
      const now = flow?.keys?.[kind]?.[id];
      if (now !== key) c.fail(`flow.keys.${kind}.${id}`, 'key_changed', { name: String(key) });
    }
  }
}

/**
 * 저장할 엔진 키 표. 저장본의 표 위에 문서가 보낸 표를 얹고, 둘 어디에도 없는 에피소드·인물에는
 * 지금까지 쓴 번호 가운데 제일 큰 것 다음부터 차례로 번호를 준다(비어 있으면 0 부터).
 */
export function assignEngineKeys(world: Pick<World, 'episodes' | 'npcs' | 'flow'>, prev?: unknown): Record<KeyKind, Record<string, string>> {
  const saved = keyTables(prev);
  const sent = keyTables(world);
  const members: Record<KeyKind, readonly { id: string }[]> = { ep: world.episodes, npc: world.npcs };
  const result = {} as Record<KeyKind, Record<string, string>>;
  for (const kind of KINDS) {
    const table: Rec = { ...saved[kind], ...sent[kind] };
    const numbers = Object.values(table).map(key => Number(String(key).slice(1)));
    let next = Math.max(-1, ...numbers) + 1;
    for (const { id } of members[kind]) {
      if (Object.hasOwn(table, id)) continue;
      table[id] = `${PREFIX[kind]}${next}`;
      next += 1;
    }
    result[kind] = table as Record<string, string>;
  }
  return result;
}

const FLOW_TOP_KEYS = ['states', 'endings', 'direction', 'items', 'flow'];
const EPISODE_FLOW_KEYS = ['endings', 'requires', 'main'];
const NPC_FLOW_KEYS = ['requires', 'arc'];
const has = (o: unknown, key: string): boolean => isRecord(o) && o[key] !== undefined && o[key] !== null;

/** 흐름 칸을 하나라도 쓰는 문서인지. 이런 문서와 이미 키 표가 저장된 문서만 엔진 키 표를 싣는다. */
export function usesFlow(doc: Rec): boolean {
  if (FLOW_TOP_KEYS.some(key => has(doc, key))) return true;
  const list = (key: string): unknown[] => Array.isArray(doc[key]) ? doc[key] as unknown[] : [];
  return list('episodes').some(ep => EPISODE_FLOW_KEYS.some(key => has(ep, key)))
    || list('npcs').some(npc => NPC_FLOW_KEYS.some(key => has(npc, key)));
}

/**
 * 저장 직전 문서에 엔진 키 표를 채운다. 흐름 칸이 없고 저장된 표도 없는 문서는 그대로 돌려준다(그런 세계는 엔진이 순서대로 키를 붙인다).
 * flow·flow.keys 가 객체가 아니면 손대지 않고 돌려줘 validateWorld 가 그 모양을 거절하게 한다.
 */
export function withEngineKeys<T>(doc: T, prev?: unknown): T {
  if (!isRecord(doc)) return doc;
  const saved = keyTables(prev);
  const prevKeys = isRecord(prev) && isRecord(prev.flow) ? prev.flow.keys : undefined;
  if (!isRecord(prevKeys) && !usesFlow(doc)) return doc;
  const flow = doc.flow;
  if ((flow !== undefined && flow !== null && !isRecord(flow)) || (isRecord(flow) && flow.keys !== undefined && flow.keys !== null && !isRecord(flow.keys))) return doc;
  const baseFlow: Rec = isRecord(flow) ? flow : {};
  const sent = keyTables(doc);
  const merged: Rec = {};
  for (const kind of KINDS) merged[kind] = { ...saved[kind], ...sent[kind] };
  const view = { ...doc, flow: { ...baseFlow, keys: merged } } as unknown as Pick<World, 'episodes' | 'npcs' | 'flow'>;
  const lists = { episodes: Array.isArray(doc.episodes) ? doc.episodes : [], npcs: Array.isArray(doc.npcs) ? doc.npcs : [] };
  return { ...doc, flow: { ...baseFlow, keys: assignEngineKeys({ ...view, ...lists } as Pick<World, 'episodes' | 'npcs' | 'flow'>) } } as T;
}
