// 워크스페이스(팀, core sync/workspace.ts)의 데스크톱 쪽. 서버가 /v1/account features 에 workspace 를 알릴 때만 켜진다.
// 팀 작품은 작품 단위 공유(studio-share.ts)와 같은 묶음 경로로 이 기기 보관함에 들이고(sync), 연결 파일에 workspaceId 를 적는다.
// 저장하면 studio-share 의 afterSave 가 같은 길로 새 리비전을 올린다. 내 작품을 팀으로 옮길 때는 먼저 공유 작품으로 올린 뒤 팀에 넣는다.
// 노드 잠금: 공유·팀 작품을 저장하기 직전에 그 저장이 바꾸는 노드('<section>:<id>', core studioEditNodes)를 하트비트로 잡는다.
// 남이 잡고 있으면(409 node_locked) 잡은 사람 이름을 담은 오류로 저장을 거절한다. 접속 표시가 꺼졌거나(404) 닿지 않으면 막지 않고,
// 서버 리비전 충돌(409 share_conflict)이 마지막 방어선으로 남는다.
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  WORK_PRESENCE_PEER_TTL_MS, WORK_SHARE_PATHS, WORKSPACE_FEATURE, WORKSPACE_PATHS, WorkEditRequestListSchema, WorkEditRequestSchema,
  WorkPresenceRequestSchema, WorkPresenceResponseSchema, WorkShareDetailSchema, WorkspaceAcceptResponseSchema, WorkspaceActivityListSchema,
  WorkspaceDetailSchema, WorkspaceInviteResponseSchema, WorkspaceListSchema, WorkspaceWorkListSchema, WorkspaceWorkSortSchema,
  WorkspaceWorkStatusSchema, PATH_SEGMENT_ID, studioEditNodes, studioLockCovers, STUDIO_LORE_NODE,
  type StudioEdit, type StudioEditor, type StudioPresence, type StudioPresenceInput, type StudioWorkspaceApi, type StudioWorkspaceSync,
  type StudioWorkspaceWorksQuery, type WorkPresenceResponse, type WorkspaceWork,
} from '@opencharacter/core/studio';
import { desktopMessages } from './locale/messages/desktopMessages.ts';
import type { createStudioShare, ShareRequest } from './studio-share.ts';

export interface StudioWorkspaceOptions {
  home: string;
  request?: ShareRequest;
  /** 작품 단위 공유(같은 home). 팀 작품의 받기·올리기·연결 파일은 이것을 쓴다. */
  share: ReturnType<typeof createStudioShare>;
  now?: () => number;
}

/** 마지막으로 고른 작업공간을 적는 파일(home 아래). */
export const STUDIO_WORKSPACE_CURRENT_FILE = 'studio-workspace-current.json';
const api = (path: string) => path.replace(/^\/v1\//, '');
const statusOf = (error: unknown) => (error as { status?: number } | null)?.status;
const json = (method: string, body?: unknown): RequestInit =>
  ({ method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) });

export function createStudioWorkspace(options: StudioWorkspaceOptions): StudioWorkspaceApi & {
  /** 저장 직전 잠금 확인. 남이 잡은 노드를 바꾸는 저장이면 잡은 사람 이름을 담은 오류를 던진다. */
  checkSave(packId: string, edit: StudioEdit): Promise<void>;
  /** 이 기기가 잡은 노드 잠금을 모두 푼다(창 닫기·앱 종료). 실패는 넘긴다(잠금은 10분 뒤 서버가 푼다). */
  releaseAll(): Promise<void>;
  /** 로그인·로그아웃으로 계정이 바뀌었다: 앞 계정으로 알아 둔 내 접속자 id 와 잡은 노드(저장 전 빠른 통과에 쓰는 값)를 잊는다. */
  accountChanged(): void;
} {
  const { share } = options;
  const now = options.now ?? (() => Date.now());
  const currentFile = join(options.home, STUDIO_WORKSPACE_CURRENT_FILE);
  /** 작품(workId)마다 이 기기가 editing=true 로 마지막에 잡은 노드와 그 시각. */
  const held = new Map<string, { node: string; at: number }>();

  function request(path: string, init?: RequestInit) {
    if (!options.request) throw new Error(desktopMessages('setUpTheLocalMarketServerConnection'));
    return options.request(api(path), init);
  }
  const read = async (path: string, init?: RequestInit): Promise<unknown> => (await request(path, init)).json();
  /**
   * 창·원격에서 온 인자를 서버에 보내기 전에 거른다. 경로에 들어가는 id 는 글자·숫자·_·- 만(. 과 .. 같은 경로 조각을 막는다),
   * 작품 id 는 팩 id 규칙, 초대 토큰은 본문에만 실리므로 길이만 본다.
   */
  const invalid = () => new Error(desktopMessages('unknownPluginRequest'));
  function segment(value: unknown, max = 128): string {
    if (typeof value !== 'string' || value.length > max || !/^[\w-]+$/.test(value)) throw invalid();
    return value;
  }
  function packIdOf(value: unknown): string {
    if (typeof value !== 'string' || !PATH_SEGMENT_ID.test(value)) throw invalid();
    return value;
  }
  function tokenOf(value: unknown): string {
    if (typeof value !== 'string' || value.trim().length === 0 || value.length > 256) throw invalid();
    return value.trim();
  }

  async function enabled(): Promise<boolean> {
    if (!options.request) return false;
    try {
      const account = await read('/v1/account') as { features?: unknown };
      return Array.isArray(account.features) && account.features.includes(WORKSPACE_FEATURE);
    } catch { return false; }
  }
  const list = async () => WorkspaceListSchema.parse(await read(WORKSPACE_PATHS.list)).workspaces;
  const get = async (id: string) => WorkspaceDetailSchema.parse(await read(WORKSPACE_PATHS.workspace(segment(id))));
  const update = async (id: string, body: { name?: string; logoUrl?: string | null }) =>
    WorkspaceDetailSchema.parse(await read(WORKSPACE_PATHS.workspace(segment(id)), json('PATCH', body)));

  async function works(id: string, query: StudioWorkspaceWorksQuery = {}): Promise<WorkspaceWork[]> {
    const params = new URLSearchParams();
    if (query.assignee !== undefined) params.set('assignee', segment(query.assignee, 64));
    if (query.status !== undefined) params.set('status', WorkspaceWorkStatusSchema.parse(query.status));
    if (query.sort !== undefined) params.set('sort', WorkspaceWorkSortSchema.parse(query.sort));
    const search = params.toString();
    return WorkspaceWorkListSchema.parse(await read(WORKSPACE_PATHS.works(segment(id)) + (search ? '?' + search : ''))).works;
  }

  async function readCurrent(): Promise<string | null> {
    try {
      const value = JSON.parse(await readFile(currentFile, 'utf8')) as { id?: unknown };
      return typeof value.id === 'string' && value.id ? value.id : null;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT' || error instanceof SyntaxError) return null;
      throw error;
    }
  }
  async function setCurrent(id: string | null): Promise<void> {
    if (id === null) { await rm(currentFile, { force: true }); return; }
    const value = segment(id, 64);
    await mkdir(options.home, { recursive: true });
    const temp = currentFile + '.' + process.pid + '.' + Date.now();
    await writeFile(temp, JSON.stringify({ id: value }), { mode: 0o600 });
    await rename(temp, currentFile);
  }
  /** 마지막 작업공간. 목록에 없으면(나갔거나 내보내짐) 개인으로 되돌린다. 목록을 못 읽으면(오프라인·꺼짐) 적어 둔 값을 그대로 쓴다. */
  async function current(): Promise<string | null> {
    const id = await readCurrent();
    if (!id) return null;
    let mine: { id: string }[];
    try { mine = await list(); } catch { return id; }
    if (mine.some(workspace => workspace.id === id)) return id;
    // 그 사이 나갔거나 내보내졌다: 그 팀 작품의 연결도 정리한다(올리기가 계속 실패하지 않게).
    await share.forgetWorkspace(id);
    await setCurrent(null);
    return null;
  }

  async function addWork(id: string, packId: string, visibility?: 'members' | 'workspace'): Promise<WorkspaceWork[]> {
    const workspaceId = segment(id);
    const owned = await share.upload(packIdOf(packId));
    const moved = WorkspaceWorkListSchema.parse(await read(WORKSPACE_PATHS.works(workspaceId),
      json('POST', { workId: owned.workId, ...(visibility ? { visibility } : {}) }))).works;
    await share.tagWorkspace(packId, workspaceId);
    return moved;
  }

  /** 팀 작품 목록대로 이 기기 보관함을 맞춘다. 팀에서 빠진 작품은 연결의 팀 표시만 지운다(이 기기 내용은 그대로 둔다). */
  async function sync(id: string): Promise<StudioWorkspaceSync> {
    const workspaceId = segment(id);
    const team = await works(workspaceId);
    const result: StudioWorkspaceSync = { added: [], updated: [], skipped: [] };
    for (const work of team) {
      try {
        const done = await share.receive(work, workspaceId);
        if (done === 'added') result.added.push(work.packId);
        if (done === 'updated') result.updated.push(work.packId);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        result.skipped.push(message === desktopMessages('sharedWorkIdInUse')
          ? { workId: work.workId, packId: work.packId, reason: 'id_in_use' }
          : { workId: work.workId, packId: work.packId, reason: 'failed', message });
      }
    }
    const inTeam = new Set(team.map(work => work.workId));
    for (const { packId, link } of await share.links()) {
      if (link.workspaceId === workspaceId && !inTeam.has(link.workId)) await share.tagWorkspace(packId, undefined);
    }
    return result;
  }

  /**
   * 작품(workId)마다 진행 중인 하트비트. 같은 작품의 하트비트는 보낸 차례대로 닿게 줄을 세우고(늦게 닿은 잡기가 앞선 풀기를 덮지 않게),
   * releaseAll 은 이 줄이 빌 때까지 기다린 뒤 푼다.
   */
  const queue = new Map<string, Promise<unknown>>();
  /**
   * 창을 닫는 중(releaseAll 뒤 CLOSING_MS 동안). 그 사이 렌더러(presence IPC)에서 늦게 오는 하트비트는 잠금을 다시 잡지 않는다(editing=false 로 보낸다).
   * 영구 플래그가 아니라 시간으로 두는 것은, 맥에서 앱은 남긴 채 창만 닫았다가 다시 연 경우 CLOSING_MS 가 지나면 다시 잡게 하려는 것이다
   * (그 사이 다시 연 창은 다음 하트비트까지 보기만으로 보인다).
   */
  let closingUntil = 0;
  /** 작품(workId)마다 서버가 본 내 접속자 id(잡기에 성공한 응답에서 안다). releaseAll 이 held 를 비워도 남긴다. */
  const myIds = new Map<string, string>();
  function inOrder<T>(workId: string, run: () => Promise<T>): Promise<T> {
    const next = (queue.get(workId) ?? Promise.resolve()).then(run);
    const settled = next.then(() => undefined, () => undefined);
    queue.set(workId, settled);
    void settled.then(() => { if (queue.get(workId) === settled) queue.delete(workId); });
    return next;
  }

  /** 하트비트 한 번. editing=true 로 잡으면 그 노드를 기억하고, 아니면 잡은 노드를 잊는다(서버도 같이 푼다). */
  function beat(workId: string, input: StudioPresenceInput): Promise<WorkPresenceResponse> {
    const body = WorkPresenceRequestSchema.parse(input);
    return inOrder(workId, async () => {
      const value = WorkPresenceResponseSchema.parse(await read(WORK_SHARE_PATHS.presence(workId), json('POST', body)));
      if (body.editing && body.node) {
        held.set(workId, { node: body.node, at: now() });
        // 잡기에 성공한 응답에서 그 노드의 잠금 주인이 나다. 창을 닫은 뒤(held 를 비운 뒤)에도 내 잠금을 알아보려고 남겨 둔다.
        const by = value.locks.find(lock => lock.node === body.node)?.by;
        if (by) myIds.set(workId, by);
      }
      else held.delete(workId);
      return value;
    });
  }
  const nameOf = (presence: WorkPresenceResponse, by: string) => presence.peers.find(peer => peer.id === by)?.name ?? desktopMessages('anotherTeamMember');

  /** 렌더러(IPC)가 보내는 하트비트. 창을 닫는 중이면 잡지 않고 읽기만 한다. */
  function rendererPresence(packId: string, input: StudioPresenceInput): Promise<StudioPresence | null> {
    if (now() < closingUntil && input.editing) return presence(packId, { ...(input.since !== undefined ? { since: input.since } : {}), editing: false });
    return presence(packId, input);
  }

  async function presence(packId: string, input: StudioPresenceInput): Promise<StudioPresence | null> {
    const current = await share.linkOf(packIdOf(packId));
    if (!current) return null;
    try {
      return { ...(await beat(current.workId, input)), workId: current.workId };
    } catch (error) {
      // 404: 서버가 접속 표시를 끈 상태이거나 이 작품을 더 볼 수 없다.
      if (statusOf(error) === 404) return null;
      if (statusOf(error) !== 409 || !input.editing || !input.node) throw error;
    }
    // 남이 잡은 노드다. 내 잠금은 그대로 둔 채(잡고 있던 노드를 다시 보낸다) 다시 읽어 잡은 사람을 찾는다.
    const mine = held.get(current.workId);
    let again: WorkPresenceResponse | undefined;
    try { again = await beat(current.workId, mine ? { node: mine.node, editing: true } : { editing: false }); } catch { again = undefined; }
    const by = again?.locks.find(lock => lock.node === input.node)?.by;
    return {
      ...(again ?? { peers: [], locks: [], revision: current.revision, events: [] }), workId: current.workId,
      locked: { node: input.node, by: by ?? '', name: again && by ? nameOf(again, by) : desktopMessages('anotherTeamMember') },
    };
  }

  async function checkSave(packId: string, edit: StudioEdit): Promise<void> {
    const nodes = studioEditNodes(edit);
    if (nodes.length === 0) return;
    const current = await share.linkOf(packId);
    if (!current || current.access === 'view') return;
    if (now() < closingUntil) {
      // 창을 닫는 중의 저장: 잠금을 새로 잡으면 해제 뒤에 남으므로 잡지 않고 읽기만 해서, 바꾸는 노드를 남이 잡고 있으면 거절한다.
      let seen: WorkPresenceResponse;
      try {
        seen = await beat(current.workId, { editing: false });
      } catch (error) {
        // 닫는 중이라 다시 시도할 틈이 없다. 오프라인·속도 제한처럼 확인할 수 없으면 저장을 막지 않는다(서버 리비전 충돌이 마지막 방어선이다).
        console.debug('[workspace] 닫는 중 저장의 잠금 확인을 건너뛴다', statusOf(error) ?? error);
        return;
      }
      // 해제가 늦거나 실패해 남은 내 잠금(releaseAll 전에 알던 내 id)은 남의 것으로 보지 않는다.
      // 서버의 접속자 id 는 계정 단위라 같은 계정의 다른 기기 잠금도 내 것으로 본다(의도: 같은 계정끼리는 서버 리비전 충돌이 막는다).
      // 서버는 lore:all 과 lore:<id> 가 겹치는지 모르므로 겹침은 여기서 studioLockCovers 로만 가린다.
      const myId = myIds.get(current.workId);
      const other = seen.locks.find(lock => lock.by !== myId && nodes.some(node => studioLockCovers(lock.node, node)));
      if (other) throw new Error(desktopMessages('studioNodeLocked', { name: nameOf(seen, other.by) }));
      return;
    }
    const mine = held.get(current.workId);
    // 방금 잡은 노드(세계관 노드면 로어 항목 전부)만 바꾸는 저장은 그 잠금으로 충분하다(내 잠금은 남이 가져가지 못한다). 하트비트 상한을 아낀다.
    // 세계관 노드 잠금(lore:all)은 서버가 남의 로어 항목 잠금(lore:<id>)과 겹치는지 모르고 내주므로 빠른 통과를 하지 않고 아래에서 다시 확인한다.
    if (mine && mine.node !== STUDIO_LORE_NODE && nodes.every(node => studioLockCovers(mine.node, node)) && now() - mine.at < WORK_PRESENCE_PEER_TTL_MS) return;
    const first = mine && nodes.some(node => studioLockCovers(mine.node, node)) ? mine.node : nodes[0]!;
    let result: StudioPresence | null;
    try {
      result = await presence(packId, { node: first, editing: true });
    } catch {
      // 오프라인·속도 제한처럼 잠금을 확인할 수 없으면 저장을 막지 않는다(서버 리비전 충돌이 마지막 방어선이다).
      return;
    }
    if (!result) return;
    if (result.locked) throw new Error(desktopMessages('studioNodeLocked', { name: result.locked.name }));
    const me = result.locks.find(lock => lock.node === first)?.by;
    const other = result.locks.find(lock => lock.node !== first && nodes.some(node => studioLockCovers(lock.node, node)) && lock.by !== me);
    if (other) throw new Error(desktopMessages('studioNodeLocked', { name: nameOf(result, other.by) }));
  }

  return {
    enabled,
    list,
    async create(input) {
      const created = WorkspaceDetailSchema.parse(await read(WORKSPACE_PATHS.list,
        json('POST', { name: input.name, ...(input.logoUrl ? { logoUrl: input.logoUrl } : {}) })));
      const id = created.workspace.id;
      // 만들자마자 지금 작업공간으로 정한다. 뒤의 초대가 실패해도 다시 만들지 않고 이 워크스페이스에서 이어 하게 한다.
      await setCurrent(id);
      const skipped = input.invites && input.invites.emails.length > 0
        ? WorkspaceInviteResponseSchema.parse(await read(WORKSPACE_PATHS.invites(id), json('POST', input.invites))).skipped
        : [];
      let moved: WorkspaceWork[] = [];
      const failed: { packId: string; message: string }[] = [];
      for (const packId of input.packIds ?? []) {
        try { moved = await addWork(id, packId); }
        catch (error) { failed.push({ packId, message: error instanceof Error ? error.message : String(error) }); }
      }
      return { workspace: created.workspace, skipped, works: moved, failed };
    },
    get,
    rename: (id, name) => update(id, { name }),
    setLogo: (id, logoUrl) => update(id, { logoUrl }),
    async invite(id, emails, role) {
      return WorkspaceInviteResponseSchema.parse(await read(WORKSPACE_PATHS.invites(segment(id)), json('POST', { emails, role })));
    },
    async resendInvite(id, inviteId, role) {
      return WorkspaceDetailSchema.parse(await read(WORKSPACE_PATHS.invite(segment(id), segment(inviteId)), json('PATCH', role ? { role } : {})));
    },
    async cancelInvite(id, inviteId) {
      return WorkspaceDetailSchema.parse(await read(WORKSPACE_PATHS.invite(segment(id), segment(inviteId)), { method: 'DELETE' }));
    },
    members: async id => (await get(id)).members,
    async setRole(id, accountId, role) {
      return WorkspaceDetailSchema.parse(await read(WORKSPACE_PATHS.member(segment(id), segment(accountId)), json('PATCH', { role })));
    },
    async removeMember(id, accountId) {
      const value = await read(WORKSPACE_PATHS.member(segment(id), segment(accountId)), { method: 'DELETE' }) as { workspace?: unknown };
      if (value.workspace !== undefined) return WorkspaceDetailSchema.parse(value);
      // 나 자신을 내보내 더 볼 수 없다: 나간 것과 같이 정리한다.
      await share.forgetWorkspace(id);
      if (await readCurrent() === id) await setCurrent(null);
      return null;
    },
    async leave(id) {
      await read(WORKSPACE_PATHS.leave(segment(id)), json('POST'));
      await share.forgetWorkspace(id);
      if (await readCurrent() === id) await setCurrent(null);
    },
    works,
    sync,
    addWork,
    async removeWork(id, workId) {
      const left = WorkspaceWorkListSchema.parse(await read(WORKSPACE_PATHS.work(segment(id), segment(workId)), { method: 'DELETE' })).works;
      for (const { packId, link } of await share.links()) if (link.workId === workId) await share.tagWorkspace(packId, undefined);
      return left;
    },
    async setWork(id, workId, change) {
      return WorkspaceWorkListSchema.parse(await read(WORKSPACE_PATHS.work(segment(id), segment(workId)), json('PATCH', change))).works;
    },
    async setVisibility(workId, visibility) {
      return WorkShareDetailSchema.parse(await read(WORK_SHARE_PATHS.work(segment(workId)), json('PATCH', { visibility })));
    },
    requests: async id => WorkEditRequestListSchema.parse(await read(WORKSPACE_PATHS.requests(segment(id)))).requests,
    async createRequest(id, workId, kind) {
      return WorkEditRequestSchema.parse(await read(WORKSPACE_PATHS.requests(segment(id)), json('POST', { workId, kind })));
    },
    async decide(id, requestId, decision, grant) {
      return WorkEditRequestSchema.parse(await read(WORKSPACE_PATHS.decide(segment(id), segment(requestId)),
        json('POST', { decision, ...(grant ? { grant } : {}) })));
    },
    activity: async id => WorkspaceActivityListSchema.parse(await read(WORKSPACE_PATHS.activity(segment(id)))).activity,
    async accept(token) {
      const { workspace } = WorkspaceAcceptResponseSchema.parse(await read(WORKSPACE_PATHS.accept, json('POST', { token: tokenOf(token) })));
      await setCurrent(workspace.id);
      return workspace;
    },
    async decline(token) {
      await read(WORKSPACE_PATHS.decline, json('POST', { token: tokenOf(token) }));
    },
    presence: rendererPresence,
    current,
    setCurrent,
    checkSave,
    accountChanged() { myIds.clear(); held.clear(); },
    async releaseAll() {
      closingUntil = now() + CLOSING_MS;
      // 진행 중인 하트비트가 끝난 뒤 푼다. 먼저 풀면 늦게 닿은 잡기(editing=true)가 잠금을 최대 10분 남긴다.
      await Promise.all([...queue.values()]);
      const works = [...held.keys()];
      held.clear();
      await Promise.all(works.map(workId => inOrder(workId, () => read(WORK_SHARE_PATHS.presence(workId), json('POST', { editing: false }))).catch(() => undefined)));
    },
  };
}

/** 창을 닫은 뒤 늦게 온 하트비트가 잠금을 다시 잡지 못하게 막는 시간(앱 종료 대기 RELEASE_ON_QUIT_MS 보다 길게). */
const CLOSING_MS = 3_000;
/** 앱 종료를 잠금 해제에 기다려 주는 최대 시간. */
export const RELEASE_ON_QUIT_MS = 1_500;
interface QuitApp {
  on(event: 'before-quit', listener: (event: { preventDefault(): void }) => void): unknown;
  quit(): void;
}

/**
 * 창을 닫거나 앱을 끝낼 때 잡은 노드 잠금을 푼다. 돌려준 함수는 창 close 에서 바로 부르고(요청 통로가 닫히기 전에 보낸다),
 * before-quit 은 해제가 끝나거나 ms 가 지날 때까지 종료를 한 번 미룬 뒤 다시 끝낸다.
 */
export function releaseLocksOnQuit(app: QuitApp, release: () => Promise<void>, ms = RELEASE_ON_QUIT_MS): () => Promise<void> {
  let running: Promise<void> | undefined;
  let done = false;
  let quitting = false;
  const start = () => running ??= new Promise<void>(resolve => {
    const timer = setTimeout(resolve, ms);
    void release().catch(() => undefined).finally(() => { clearTimeout(timer); resolve(); });
  }).then(() => { done = true; });
  app.on('before-quit', event => {
    if (done) return;
    event.preventDefault();
    if (quitting) return;
    quitting = true;
    void start().then(() => app.quit());
  });
  return start;
}

/** 편집기에 저장 전 노드 잠금 확인을 씌운다. 남이 잡은 노드를 바꾸는 저장은 편집기에 닿지 않는다. */
export function withWorkLocks<E extends StudioEditor>(editor: E, workspace: Pick<ReturnType<typeof createStudioWorkspace>, 'checkSave'>): E {
  return {
    ...editor,
    async save(id: string, edit: Parameters<StudioEditor['save']>[1]) {
      await workspace.checkSave(id, edit);
      await editor.save(id, edit);
    },
  };
}
