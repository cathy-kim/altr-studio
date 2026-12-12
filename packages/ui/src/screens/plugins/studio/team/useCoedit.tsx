import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { STUDIO_LORE_NODE, type StudioPresence, type StudioPresenceFocus, type StudioWorkspaceApi, type WorkspaceActivity as Activity } from '@opencharacter/core/studio';
import { errorCode } from '../../../../labels.ts';
import type { FlowNode } from '../state/flow-graph.ts';
import type { Participant } from '../top/StudioTop.tsx';
import { lockedBy, myId, nodeMarks, peerName, presenceKey, type NodeMark } from './coedit-model.ts';
import type { TeamWork } from './useTeamWork.ts';

export interface CoeditOptions {
  readonly api: StudioWorkspaceApi | undefined;
  readonly team: TeamWork | null;
  readonly packId: string;
  readonly nodes: readonly FlowNode[];
  /** 지금 고른 흐름 노드. 고칠 수 있으면(editable) 그 노드를 잡는다(편집 중). */
  readonly selected: FlowNode | undefined;
  readonly editable: boolean;
  /**
   * 세계관 노드(lore:all)는 고르기만으로 잡지 않는다: 팀 전체의 세계관 저장을 막기 때문이다. 폼에 포커스가 있거나 고친 내용이 있을 때만 true.
   */
  readonly loreEditing?: boolean;
}

/** 다른 사람이 저장했다는 알림 한 건. node 는 그 사람이 잡고 있던 흐름 노드 id. */
export interface SavedBy { readonly name: string; readonly node?: string; readonly revision?: number; readonly at: number }

export interface Coedit {
  /** 팀 작품이고 접속 표시를 받을 수 있는지. false 면 아무것도 그리지 않는다(플래그 꺼짐·개인 작품). */
  readonly on: boolean;
  readonly people?: readonly Participant[];
  readonly marks: ReadonlyMap<string, NodeMark>;
  /** 고른 노드를 남이 잡고 있으면 그 사람 이름. */
  readonly lockedName?: string;
  /** 남이 흐름의 세계관 노드(lore:all)를 잡고 있으면 그 사람(이름을 모르면 빈 문자열). 세계관 탭은 막지 않고 안내만 한다. */
  readonly loreLockedBy?: string;
  /** 끝나면 알림을 걸어 둔 노드가 풀렸을 때: 그 노드와 잡았던 사람. */
  readonly released?: { readonly node: string; readonly name: string };
  readonly saved?: SavedBy;
  readonly activity: readonly Activity[];
  /** 끝나면 알림: 지금 고른 노드가 풀리면 released 로 알린다. */
  watch(): void;
  dismissReleased(): void;
  dismissSaved(): void;
  loadActivity(): void;
  /** 보기만 멤버의 편집 권한 요청. */
  requestEdit(): Promise<void>;
  /** 편집 멤버(작품 소유자 아님)가 이 작품에 보낸 마켓 올리기 요청이 대기 중인지. 관리자는 남의 요청과 구분하지 못해 보낸 뒤에만 true. */
  readonly publishPending: boolean;
  /** 편집 멤버의 마켓 올리기 요청(작품 소유자가 결정). */
  requestPublish(): Promise<void>;
}

/**
 * 같이 고치기(접속 표시·편집 중·보기만·저장 알림·활동): 팀 작품을 연 동안 접속 표시 하트비트를 보내고(api.onPresence, core pollStudioPresence),
 * 접속자 얼굴·노드 위 표시·남이 잡은 노드·풀림·다른 사람 저장을 화면 값으로 바꾼다.
 */
export function useCoedit({ api, team, packId, nodes, selected, editable, loreEditing = false }: CoeditOptions): Coedit {
  const on = Boolean(api?.onPresence && team);
  const [presence, setPresence] = useState<StudioPresence | null>(null);
  const [me, setMe] = useState<string>();
  const [watching, setWatching] = useState<{ node: string; key: string; name: string } | null>(null);
  const [released, setReleased] = useState<{ node: string; name: string }>();
  const [saved, setSaved] = useState<SavedBy>();
  const [activity, setActivity] = useState<readonly Activity[]>([]);
  const focusKey = selected ? presenceKey(selected) : undefined;
  const focusRef = useRef<StudioPresenceFocus>({ editing: false });
  const holding = editable && (focusKey !== STUDIO_LORE_NODE || loreEditing);
  focusRef.current = focusKey ? { node: focusKey, editing: holding } : { editing: false };
  const sentRef = useRef<StudioPresenceFocus>({ editing: false });
  const meRef = useRef<string | undefined>(undefined);
  meRef.current = me;
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const pokeRef = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    if (!on || !api?.onPresence) return undefined;
    setPresence(null);
    // 첫 응답의 알림은 연 시점 이전 것이라 저장 알림으로 띄우지 않는다.
    let first = true;
    const stop = api.onPresence(packId, () => { sentRef.current = focusRef.current; return focusRef.current; }, next => {
      setPresence(next);
      const opening = first;
      first = false;
      const id = myId(next, sentRef.current, meRef.current);
      if (id !== meRef.current) setMe(id);
      const others = next.events.filter(event => event.kind === 'saved' && event.by !== id);
      const last = others.at(-1);
      if (last && !opening) {
        const node = nodesRef.current.find(item => presenceKey(item) === last.node);
        setSaved({ name: peerName(next, last.by), at: last.at,
          ...(node ? { node: node.id } : {}), ...(last.revision !== undefined ? { revision: last.revision } : {}) });
      }
    });
    pokeRef.current = stop.poke;
    return () => { pokeRef.current = undefined; stop(); };
  }, [api, on, packId]);
  // 고른 노드나 편집 가능 여부가 바뀌면 다음 틱(5초)을 기다리지 않고 바로 알려 잠금을 곧바로 잡거나 푼다.
  const focusEditing = Boolean(focusKey) && holding;
  const firstFocus = useRef(true);
  useEffect(() => {
    if (firstFocus.current) { firstFocus.current = false; return; }
    pokeRef.current?.();
  }, [focusKey, focusEditing]);
  // 끝나면 알림: 걸어 둔 노드의 잠금이 사라지면 한 번 알린다.
  useEffect(() => {
    if (!watching || !presence) return;
    if (presence.locked?.node === watching.key || presence.locks.some(lock => lock.node === watching.key && lock.by !== me)) return;
    setReleased({ node: watching.node, name: watching.name });
    setWatching(null);
  }, [presence, watching, me]);
  const lockedName = lockedBy(selected, presence, me);
  const loreLock = presence?.locks.find(lock => lock.node === STUDIO_LORE_NODE && lock.by !== me);
  const loreLockedBy = loreLock && presence ? peerName(presence, loreLock.by) : undefined;
  const marks = useMemo(() => nodeMarks(nodes, presence, me, focusKey), [nodes, presence, me, focusKey]);
  const people = useMemo(() => presence?.peers.length ? presence.peers.map(peer => ({ id: peer.id, name: peer.name })) : undefined, [presence]);
  const workspaceId = team?.workspace.id;
  const workId = team?.work.workId;
  const [publishPending, setPublishPending] = useState(false);
  const canAskPublish = on && team?.work.access === 'edit';
  // 관리자가 아니면 GET requests 는 내가 보낸 것과 내 작품에 온 것만 준다: 이 작품의 대기 중 올리기 요청은 내 것이다.
  const ownOnly = team?.workspace.role !== 'admin';
  useEffect(() => {
    setPublishPending(false);
    if (!canAskPublish || !ownOnly || !api || !workspaceId) return undefined;
    let live = true;
    void api.requests(workspaceId).then(list => {
      if (live && list.some(item => item.workId === workId && item.kind === 'publish' && item.status === 'pending')) setPublishPending(true);
    }, () => undefined);
    return () => { live = false; };
  }, [api, canAskPublish, ownOnly, workspaceId, workId]);
  // 이미 대기 중인 같은 요청(409 workspace_request_pending)은 보낸 것과 같다.
  const ask = async (kind: 'edit' | 'publish') => {
    if (!api || !workspaceId || !workId) return;
    try { await api.createRequest(workspaceId, workId, kind); } catch (failure) {
      if (errorCode(failure) !== 'workspace_request_pending') throw failure;
    }
  };
  const loadActivity = useCallback(() => {
    if (!api || !workspaceId) return;
    void api.activity(workspaceId).then(list => setActivity(list.filter(item => item.workId === workId)), () => undefined);
  }, [api, workspaceId, workId]);
  return {
    on, marks, activity,
    ...(released ? { released } : {}), ...(saved ? { saved } : {}),
    ...(people ? { people } : {}), ...(lockedName ? { lockedName } : {}),
    ...(loreLockedBy !== undefined ? { loreLockedBy } : {}),
    watch: () => { if (selected && focusKey && lockedName) setWatching({ node: selected.id, key: focusKey, name: lockedName }); },
    dismissReleased: () => setReleased(undefined),
    dismissSaved: () => setSaved(undefined),
    loadActivity,
    requestEdit: () => ask('edit'),
    publishPending,
    requestPublish: () => ask('publish').then(() => setPublishPending(true)),
  };
}
