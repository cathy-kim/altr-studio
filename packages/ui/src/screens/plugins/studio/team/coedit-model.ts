// 같이 고치기의 순수 계산: 흐름 노드 ↔ 접속 표시 노드 키, 접속자·편집 중 표시, 남이 잡은 노드.
import { STUDIO_LORE_NODE, type StudioPresence } from '@opencharacter/core/studio';
import { t } from '../../../../i18n/index.ts';
import type { FlowNode } from '../state/flow-graph.ts';

/** 흐름 노드의 접속 표시 키(core studioEditNodes 와 같은 '<section>:<id>'). 인물에 딸린 노드는 그 인물 키를 쓴다. 키가 없는 노드는 undefined. */
export function presenceKey(node: Pick<FlowNode, 'ref'>): string | undefined {
  const ref = node.ref;
  switch (ref.type) {
    case 'character': case 'greeting': case 'expressions': return 'character:' + ref.id;
    case 'arc': return 'character:' + ref.characterId;
    case 'episode': return 'episode:' + ref.id;
    case 'variable': return 'variable:' + ref.id;
    // 세계관 노드는 로어 항목 전부를 한 키로 잡는다(데스크톱 저장 확인이 lore:<id> 를 이 잠금으로 막는다).
    case 'lore': return STUDIO_LORE_NODE;
    default: return undefined;
  }
}

/** 노드 위 다른 사람 표시: 편집 중이면 이름과 "편집 중", 보고만 있으면 커서와 이름. */
export interface NodeMark { readonly name: string; readonly editing: boolean }

/**
 * 흐름 노드 id → 다른 사람 표시. 잠금(locks)을 잡은 사람은 편집 중, 그 밖의 접속자는 보고 있는 노드에 커서로 둔다.
 * me 는 내 계정 id(내 잠금이 성공한 응답에서 알게 된다). 아직 모르면 내가 보고 있는 노드(focus)의 접속자는 나로 보고 뺀다.
 */
export function nodeMarks(nodes: readonly FlowNode[], presence: StudioPresence | null, me?: string, focus?: string): Map<string, NodeMark> {
  const marks = new Map<string, NodeMark>();
  if (!presence) return marks;
  const nameOf = (id: string) => peerName(presence, id);
  const byKey = new Map<string, NodeMark>();
  for (const peer of presence.peers) {
    if (!peer.node || peer.id === me || (!me && peer.node === focus) || byKey.has(peer.node)) continue;
    byKey.set(peer.node, { name: peer.name, editing: false });
  }
  for (const lock of presence.locks) if (lock.by !== me) byKey.set(lock.node, { name: nameOf(lock.by), editing: true });
  for (const node of nodes) {
    const key = presenceKey(node);
    const mark = key ? byKey.get(key) : undefined;
    if (mark) marks.set(node.id, mark);
  }
  return marks;
}

/** 이 노드를 남이 잡고 있으면 그 사람 이름. 내 하트비트가 409(locked)로 돌아왔거나, 남의 잠금이 그 노드에 있을 때다. */
export function lockedBy(node: Pick<FlowNode, 'ref'> | null | undefined, presence: StudioPresence | null, me?: string): string | undefined {
  const key = node ? presenceKey(node) : undefined;
  if (!key || !presence) return undefined;
  if (presence.locked?.node === key) return presence.locked.name;
  const lock = presence.locks.find(item => item.node === key && item.by !== me);
  if (!lock || !me) return undefined;
  return peerName(presence, lock.by);
}

/** 접속자 이름. 접속자 목록에 없으면(잠금만 남은 사람 등) 서버 id 대신 "다른 팀원" 으로 보인다. */
export function peerName(presence: StudioPresence, id: string): string {
  return presence.peers.find(peer => peer.id === id)?.name ?? t('studio-team.anotherMember');
}

/**
 * 내 계정 id: 내가 잡으려던 노드(editing)가 409 없이 돌아오면 그 잠금의 by 가 나다. 알 수 없으면 앞서 안 값을 그대로 쓴다.
 */
export function myId(presence: StudioPresence, sent: { node?: string; editing: boolean }, known?: string): string | undefined {
  if (!sent.editing || !sent.node || presence.locked) return known;
  return presence.locks.find(lock => lock.node === sent.node)?.by ?? known;
}

/** 흐름 노드 id 를 노드 키로 찾는다(저장 알림의 "바뀐 곳 보기"). */
export function nodeOfKey(nodes: readonly FlowNode[], key: string | undefined): FlowNode | undefined {
  return key ? nodes.find(node => presenceKey(node) === key) : undefined;
}
