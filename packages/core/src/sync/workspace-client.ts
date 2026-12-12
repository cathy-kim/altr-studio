// 워크스페이스(팀) 앱 쪽 공용 도우미. 데스크톱 메인·렌더러·원격 화면이 같이 쓴다.
// studioEditNodes: Studio 저장 한 번이 바꾸는 노드 키('<section>:<id>'). 저장 전 잠금 확인과 화면의 "편집 중" 표시가 같은 키를 쓴다.
// pollStudioPresence: 작품을 연 동안 WORK_PRESENCE_INTERVAL_MS 마다 하트비트를 보낸다(창이 보일 때만). 멈출 때 잠금을 푼다.
import type { StudioEdit, StudioPresence, StudioPresenceFocus, StudioPresenceInput, StudioPresenceStop, StudioWorkspaceApi } from '../plugin/api.ts';
import { WORK_PRESENCE_INTERVAL_MS, WORK_PRESENCE_NODE, WORK_PRESENCE_NODE_MAX } from './work-presence.ts';

/** 창(IPC)이 부를 수 있는 워크스페이스 메서드. onPresence 는 렌더러가 presence 로 만든다. */
export const STUDIO_WORKSPACE_METHODS = [
  'enabled', 'list', 'create', 'get', 'rename', 'setLogo', 'invite', 'resendInvite', 'cancelInvite', 'members', 'setRole', 'removeMember',
  'leave', 'works', 'sync', 'addWork', 'removeWork', 'setWork', 'setVisibility', 'requests', 'createRequest', 'decide', 'activity',
  'accept', 'decline', 'presence', 'current', 'setCurrent',
] as const satisfies readonly Exclude<keyof StudioWorkspaceApi, 'onPresence'>[];
export type StudioWorkspaceMethod = typeof STUDIO_WORKSPACE_METHODS[number];
const workspaceMethods = new Set<string>(STUDIO_WORKSPACE_METHODS);
export const isStudioWorkspaceMethod = (name: unknown): name is StudioWorkspaceMethod => typeof name === 'string' && workspaceMethods.has(name);

/** 통째로 바뀌는 절의 노드 이름(id 는 'pack'). presence 노드 section 은 소문자만 받는다. */
const WHOLE_SECTION: Record<string, string> = { cover: 'cover', genres: 'genres', about: 'about', detailHtml: 'detail', rating: 'rating' };

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** 더해졌거나 바뀌었거나 빠진 항목 id. */
function changedIds(previous: readonly { id: string }[] | undefined, value: readonly { id: string }[] | undefined): string[] {
  const before = new Map((previous ?? []).map(item => [item.id, item]));
  const after = new Map((value ?? []).map(item => [item.id, item]));
  const ids = new Set<string>();
  for (const [id, item] of after) if (!before.has(id) || !same(before.get(id), item)) ids.add(id);
  for (const id of before.keys()) if (!after.has(id)) ids.add(id);
  return [...ids];
}

/** 노드 키로 쓸 수 있는지(서버 WorkPresenceRequestSchema 와 같은 규칙). */
export const isWorkPresenceNode = (key: string) => key.length <= WORK_PRESENCE_NODE_MAX && WORK_PRESENCE_NODE.test(key);

/**
 * 저장 한 번이 바꾸는 노드 키. 인물 character:<id>, 로어 lore:<id>, 이야기는 episode·scene·variable·item:<id> 와 그 밖의 이야기 값 story:main,
 * 통째로 바뀌는 절(표지·장르·소개·상세·등급)은 <절>:pack 이다. 바뀐 것이 없으면 빈 배열, 키 규칙에 맞지 않는 id 는 뺀다.
 */
export function studioEditNodes(edit: StudioEdit): string[] {
  const keys: string[] = [];
  const add = (section: string, ids: string[]) => { for (const id of ids) keys.push(section + ':' + id); };
  switch (edit.section) {
    case 'characters': add('character', changedIds(edit.previous, edit.value)); break;
    case 'lore': add('lore', changedIds(edit.previous, edit.value)); break;
    case 'story': {
      const { episodes: beforeEpisodes, scenes: beforeScenes, variables: beforeVariables, items: beforeItems, ...beforeRest } = edit.previous;
      const { episodes, scenes, variables, items, ...rest } = edit.value;
      add('episode', changedIds(beforeEpisodes, episodes));
      add('scene', changedIds(beforeScenes, scenes));
      add('variable', changedIds(beforeVariables, variables));
      add('item', changedIds(beforeItems, items));
      if (!same(beforeRest, rest)) keys.push('story:main');
      break;
    }
    default:
      if (!same(edit.previous, edit.value)) keys.push(WHOLE_SECTION[edit.section] + ':pack');
  }
  return [...new Set(keys)].filter(isWorkPresenceNode);
}

export interface StudioPresencePollOptions {
  presence(packId: string, input: StudioPresenceInput): Promise<StudioPresence | null>;
  packId: string;
  /** 하트비트마다 읽는 지금 노드와 고치는 중인지. */
  focus(): StudioPresenceFocus;
  listener(presence: StudioPresence): void;
  /** 창이 보이는지. false 면 그 틱은 보내지 않는다(기본: 늘 보인다). */
  visible?(): boolean;
  /** 창이 다시 보이면 부를 함수를 건다. 푸는 함수를 돌려준다. 다시 보이면 기다리지 않고 바로 보낸다. */
  onVisible?(callback: () => void): () => void;
  intervalMs?: number;
  setInterval?(fn: () => void, ms: number): unknown;
  clearInterval?(handle: unknown): void;
}

/**
 * 흐름의 세계관(로어) 노드는 로어 항목 여럿을 한 노드로 보여서 접속 표시 키 하나로 잡는다. 이 잠금은 모든 lore:<id> 저장을 덮는다.
 */
export const STUDIO_LORE_NODE = 'lore:all';
/** 잠금 키 lock 이 노드 키 node 를 덮는지: 같은 키이거나, 세계관 노드 잠금(lore:all)이 로어 항목(lore:<id>)을 덮는다. */
export function studioLockCovers(lock: string, node: string): boolean {
  return lock === node || (lock === STUDIO_LORE_NODE && node.startsWith('lore:'));
}

/**
 * 작품(packId)마다 아직 끝나지 않은 잠금 해제. 같은 작품을 닫자마자 다시 열면 새 하트비트가 이것을 기다린 뒤 보낸다
 * (먼저 닿은 잡기를 늦게 닿은 해제가 풀어 잠깐 풀렸다 다시 잡히지 않게).
 */
const releasing = new Map<string, Promise<void>>();
/**
 * 앞 해제를 기다리는 최대 시간. 해제가 멈춰도(통신 끊김) 다시 연 작품의 하트비트가 영영 막히지 않게 한다.
 * 이 시간이 지난 뒤 늦게 닿은 해제는 새로 잡은 잠금을 풀 수 있지만, 다음 하트비트(WORK_PRESENCE_INTERVAL_MS 안)가 다시 잡는다.
 */
export const PRESENCE_RELEASE_WAIT_MS = 3_000;

/**
 * 작품을 연 동안 하트비트를 보낸다. 앞 요청이 끝나기 전에는 다음 틱을 건너뛰고, 받은 알림의 마지막 시각을 since 로 이어 보낸다.
 * 실패한 하트비트는 조용히 넘기고 다음 틱에 다시 보낸다(서버 리비전 충돌이 저장의 마지막 방어선이다). 멈추는 함수를 돌려준다.
 */
export function pollStudioPresence(options: StudioPresencePollOptions): StudioPresenceStop {
  const visible = options.visible ?? (() => true);
  const start = options.setInterval ?? ((fn: () => void, ms: number) => globalThis.setInterval(fn, ms));
  const clear = options.clearInterval ?? ((handle: unknown) => globalThis.clearInterval(handle as Parameters<typeof globalThis.clearInterval>[0]));
  let stopped = false;
  /** 진행 중인 하트비트. 멈출 때 잠금 해제는 이것이 끝난 뒤에 보낸다(늦게 닿은 editing=true 가 해제를 덮어 잠금이 10분 남지 않게). */
  let pending: Promise<void> | undefined;
  let since: number | undefined;
  let last: StudioPresenceFocus | undefined;
  // 앞서 닫은 같은 작품의 해제가 끝날 때까지 첫 하트비트를 미룬다.
  let waiting = releasing.has(options.packId);
  /** 진행 중에 poke 가 오면 그 요청이 끝난 뒤 한 번 더 보낸다. */
  let again = false;
  const tick = () => {
    if (stopped || waiting || pending || !visible()) return;
    const focus = options.focus();
    last = focus;
    const sent: Promise<void> = options.presence(options.packId, { ...focus, ...(since !== undefined ? { since } : {}) }).then(result => {
      if (!result || stopped) return;
      for (const event of result.events) since = Math.max(since ?? 0, event.at);
      options.listener(result);
    }, () => undefined).finally(() => {
      if (pending === sent) pending = undefined;
      if (again) { again = false; tick(); }
    });
    pending = sent;
  };
  const handle = start(tick, options.intervalMs ?? WORK_PRESENCE_INTERVAL_MS);
  const offVisible = options.onVisible?.(tick);
  if (waiting) {
    const capped = new Promise<void>(resolve => { globalThis.setTimeout(resolve, PRESENCE_RELEASE_WAIT_MS); });
    void Promise.race([releasing.get(options.packId)!, capped]).then(() => { waiting = false; tick(); });
  }
  else tick();
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clear(handle);
    offVisible?.();
    if (!last?.editing) return;
    const release = () => options.presence(options.packId, { editing: false }).then(() => undefined, () => undefined);
    const done: Promise<void> = (pending ? pending.then(release) : release()).finally(() => {
      if (releasing.get(options.packId) === done) releasing.delete(options.packId);
    });
    releasing.set(options.packId, done);
  };
  // 진행 중이면 그 요청이 끝난 뒤 한 번 더 보낸다(주기 틱은 진행 중이면 그냥 건너뛴다).
  const poke = () => { if (pending) again = true; else tick(); };
  return Object.assign(stop, { poke });
}
