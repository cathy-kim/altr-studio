import type { StudioPresence } from '@opencharacter/core/studio';
import { setLocale } from '@opencharacter/core/locale';
import { beforeEach, expect, test } from 'vitest';
import type { FlowNode } from '../state/flow-graph.ts';
import { lockedBy, myId, nodeMarks, nodeOfKey, peerName, presenceKey } from './coedit-model.ts';

const nodes: FlowNode[] = [
  { id: 'cast:a', kind: 'cast', title: 'A', ref: { type: 'character', id: 'a' } },
  { id: 'ep:1', kind: 'episode', title: '1화', ref: { type: 'episode', id: 'e1' } },
  { id: 'stage:x', kind: 'stage', title: '단계', ref: { type: 'arc', id: 'x', characterId: 'a' } },
  { id: 'lore', kind: 'lore', title: '기억', ref: { type: 'lore' } },
];
const presence = (extra: Partial<StudioPresence> = {}): StudioPresence => ({ peers: [], locks: [], revision: 1, events: [], workId: 'w', ...extra });

test('흐름 노드의 접속 표시 키: 인물에 딸린 노드는 그 인물, 세계관 노드는 lore:all', () => {
  expect(nodes.map(presenceKey)).toEqual(['character:a', 'episode:e1', 'character:a', 'lore:all']);
  expect(nodeOfKey(nodes, 'episode:e1')?.id).toBe('ep:1');
});

test('내 id 는 409 없이 돌아온 내 잡기 응답에서 알고, 남의 잠금·접속자만 노드 위에 표시한다', () => {
  const answer = presence({ locks: [{ node: 'episode:e1', by: 'me', expiresAt: 1 }, { node: 'character:a', by: 'u1', expiresAt: 1 }],
    peers: [{ id: 'me', name: '나', role: 'edit', node: 'episode:e1', editing: true, color: 0 }, { id: 'u1', name: '지은', role: 'edit', node: 'character:a', editing: true, color: 1 }] });
  const me = myId(answer, { node: 'episode:e1', editing: true });
  expect(me).toBe('me');
  expect(myId({ ...answer, locked: { node: 'episode:e1', by: 'u1', name: '지은' } }, { node: 'episode:e1', editing: true }, 'old')).toBe('old');
  expect([...nodeMarks(nodes, answer, me, 'episode:e1')]).toEqual([['cast:a', { name: '지은', editing: true }], ['stage:x', { name: '지은', editing: true }]]);
  expect(lockedBy(nodes[0], answer, me)).toBe('지은');
  expect(lockedBy(nodes[1], answer, me)).toBeUndefined();
  expect(lockedBy(nodes[1], { ...answer, locked: { node: 'episode:e1', by: 'u1', name: '지은' } }, me)).toBe('지은');
});

beforeEach(() => { setLocale('ko'); });

test('접속자 목록에 없는 사람의 잠금은 서버 id 대신 "다른 팀원" 으로 보인다', () => {
  const answer = presence({ locks: [{ node: 'episode:e1', by: 'me', expiresAt: 1 }, { node: 'character:a', by: 'ghost-id', expiresAt: 1 }],
    peers: [{ id: 'me', name: '나', role: 'edit', node: 'episode:e1', editing: true, color: 0 }] });
  expect(lockedBy(nodes[0], answer, 'me')).toBe('다른 팀원');
  expect(nodeMarks(nodes, answer, 'me', 'episode:e1').get('cast:a')).toEqual({ name: '다른 팀원', editing: true });
  expect(peerName(answer, 'ghost-id')).toBe('다른 팀원');
});
