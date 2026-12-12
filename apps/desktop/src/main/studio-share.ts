// 작품 단위 공유(core sync/work-share.ts)의 데스크톱 쪽. 서버가 /v1/account features 에 share 를 알릴 때만 켜진다.
// 소유자: 처음 초대할 때 작품 묶음(.ocpack, 내보내기와 같은 형식)을 올리고, 저장할 때마다 새 리비전을 올린다.
// 초대받은 사람: 코드로 수락하면 묶음을 받아 이 기기 보관함에 작품으로 들이고, 보기 역할은 읽기 전용으로 연다.
// 편집 역할의 저장도 같은 길로 올린다. 서버가 등급·가격·삭제와 리비전 충돌을 거절하면 기존 충돌 안내가 뜬다.
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  PATH_SEGMENT_ID, WORK_SHARE_FEATURE, WORK_SHARE_PATHS, WORK_SHARE_REVISION_HEADER, WorkShareAcceptResponseSchema, WorkShareDetailSchema,
  WorkShareListSchema, type StudioEditor, type StudioShareApi, type StudioSharePull, type StudioShareState, type WorkShareAccess, type WorkShareDetail,
  type WorkShareRole, type WorkShareSummary,
} from '@opencharacter/core/studio';
import { desktopMessages } from './locale/messages/desktopMessages.ts';

/** 서버 요청. path 는 '/v1/' 뒤(예: 'shares/accept'). 실패 응답은 서버 문구를 담은 오류로 던진다. */
export type ShareRequest = (path: string, init?: RequestInit) => Promise<Response>;

/** 이 기기 작품과 서버 공유 작품의 연결. workspaceId 는 팀 작품이면 그 워크스페이스(팀 작품 목록으로 받았거나 팀으로 옮긴 작품). */
export interface ShareLink { workId: string; access: WorkShareAccess; revision: number; workspaceId?: string }

export interface StudioShareOptions {
  home: string;
  request?: ShareRequest;
  bundle(packId: string): Promise<Uint8Array>;
  importOcpack(path: string): Promise<{ ok: true; pack: { id: string } } | { ok: false; issues: { message: string }[] }>;
  removePack(packId: string): Promise<void>;
  hasPack(packId: string): Promise<boolean>;
}

const api = (path: string) => path.replace(/^\/v1\//, '');
/** 작품 하나에 남기는 받기 전 백업 수. */
export const MAX_SHARE_BACKUPS = 5;

export function createStudioShare(options: StudioShareOptions): StudioShareApi & {
  /** 보기 역할로 받은 작품이면 그 사유. */ readOnly(packId: string): Promise<string | undefined>;
  /** 저장 뒤 공유 중인 작품이면 새 리비전을 올린다. */ afterSave(packId: string): Promise<void>;
  /** 이 기기 작품의 공유 연결(없으면 undefined). */ linkOf(packId: string): Promise<ShareLink | undefined>;
  /** 이 기기의 공유 연결 전부(작품 id 와 함께). */ links(): Promise<{ packId: string; link: ShareLink }[]>;
  /** 내 작품을 공유 작품으로 올린다(이미 올렸으면 그 연결). */ upload(packId: string): Promise<ShareLink>;
  /** 연결에 팀(워크스페이스)을 적거나 지운다. 연결이 없으면 아무것도 하지 않는다. */ tagWorkspace(packId: string, workspaceId: string | undefined): Promise<void>;
  /** 나가거나 내보내진 팀의 연결을 정리한다: 팀 표시를 지우고, 내가 소유자가 아닌 작품은 보기로 낮춘다(올리기가 계속 실패하지 않게). */
  forgetWorkspace(workspaceId: string): Promise<void>;
  /** 목록에서 본 공유 작품을 이 기기에 맞춘다: 없으면 받아 들이고, 서버가 앞서면 최신본을 받는다. */
  receive(work: WorkShareSummary, workspaceId?: string): Promise<'added' | 'updated' | 'current'>;
} {
  const dir = join(options.home, 'studio-shares');
  const linkPath = (packId: string) => {
    if (!PATH_SEGMENT_ID.test(packId)) throw new Error(desktopMessages('invalidPackId'));
    return join(dir, packId + '.json');
  };
  async function link(packId: string): Promise<ShareLink | undefined> {
    try { return JSON.parse(await readFile(linkPath(packId), 'utf8')) as ShareLink; }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; }
  }
  async function saveLink(packId: string, value: ShareLink | undefined) {
    const file = linkPath(packId);
    if (!value) { await rm(file, { force: true }); return; }
    await mkdir(dir, { recursive: true });
    const temp = file + '.' + process.pid + '.' + Date.now();
    await writeFile(temp, JSON.stringify(value), { mode: 0o600 });
    await rename(temp, file);
  }
  function request(path: string, init?: RequestInit) {
    if (!options.request) throw new Error(desktopMessages('setUpTheLocalMarketServerConnection'));
    return options.request(api(path), init);
  }
  const json = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
  async function enabled(): Promise<boolean> {
    if (!options.request) return false;
    try {
      const account = await (await request('/v1/account')).json() as { features?: unknown };
      return Array.isArray(account.features) && account.features.includes(WORK_SHARE_FEATURE);
    } catch { return false; }
  }
  /** 서버에서 지워졌거나(철회) 404 인 공유 연결은 잊는다. */
  async function detailOf(packId: string, current: ShareLink): Promise<WorkShareDetail | undefined> {
    try { return WorkShareDetailSchema.parse(await (await request(WORK_SHARE_PATHS.work(current.workId))).json()); }
    catch (error) {
      if ((error as { status?: number }).status === 404) { await saveLink(packId, current.access === 'owner' ? undefined : { ...current, access: 'view' }); return undefined; }
      throw error;
    }
  }
  const state = (detail: WorkShareDetail | undefined, current?: ShareLink): StudioShareState => ({
    enabled: true,
    ...(detail && { access: detail.work.access, workId: detail.work.workId, members: detail.members, latest: detail.work.revision }),
    ...(detail && current && { revision: current.revision }),
  });
  /** 소유자의 작품을 처음 공유 대상으로 올린다. 이미 올렸으면 그 연결을 쓴다. */
  async function ensureOwned(packId: string): Promise<ShareLink> {
    const current = await link(packId);
    if (current?.access === 'owner') return current;
    if (current) throw new Error(desktopMessages('onlyTheAuthorCanEditOrUploadThisWork'));
    const body = new Uint8Array(await options.bundle(packId));
    const created = WorkShareDetailSchema.parse(await (await request(WORK_SHARE_PATHS.list, { method: 'POST', body, headers: { 'content-type': 'application/octet-stream' } })).json());
    const next = { workId: created.work.workId, access: 'owner' as const, revision: created.work.revision };
    await saveLink(packId, next);
    return next;
  }
  async function owned(packId: string): Promise<ShareLink> {
    const current = await link(packId);
    if (current?.access !== 'owner') throw new Error(desktopMessages('onlyTheAuthorCanEditOrUploadThisWork'));
    return current;
  }
  const memberPath = (workId: string, kind: 'member' | 'invite', id: string) =>
    kind === 'invite' ? WORK_SHARE_PATHS.invite(workId, id) : WORK_SHARE_PATHS.member(workId, id);

  /** 서버 묶음과 그 리비전을 받는다. */
  async function download(workId: string) {
    const response = await request(WORK_SHARE_PATHS.bundle(workId));
    const revision = Number(response.headers.get(WORK_SHARE_REVISION_HEADER));
    return { revision, bytes: new Uint8Array(await response.arrayBuffer()) };
  }
  /** 받은 묶음으로 바꾸기 전에 이 기기 내용을 .ocpack 으로 남긴다(최근 MAX_SHARE_BACKUPS 개). 작품이 없으면 남길 것도 없다. */
  async function backup(packId: string): Promise<string | undefined> {
    if (!(await options.hasPack(packId))) return undefined;
    const folder = join(dir, 'backups');
    await mkdir(folder, { recursive: true });
    const file = join(folder, packId + '-' + new Date().toISOString().replace(/[:.]/g, '-') + '.ocpack');
    await writeFile(file, new Uint8Array(await options.bundle(packId)), { mode: 0o600 });
    const mine = (await readdir(folder)).filter(name => name.startsWith(packId + '-') && name.endsWith('.ocpack')).sort().reverse();
    for (const old of mine.slice(MAX_SHARE_BACKUPS)) await rm(join(folder, old), { force: true });
    return file;
  }
  /** 받은 묶음을 이 기기 작품으로 들인다. 있던 작품은 백업한 뒤 바꾼다. */
  async function install(packId: string, bytes: Uint8Array): Promise<string | undefined> {
    const temp = await mkdtemp(join(tmpdir(), 'oc-share-'));
    try {
      const file = join(temp, packId + '.ocpack');
      await writeFile(file, bytes, { mode: 0o600 });
      const saved = await backup(packId);
      if (saved) await options.removePack(packId);
      const imported = await options.importOcpack(file);
      if (!imported.ok) throw new Error(imported.issues.map(issue => issue.message).join(', '));
      return saved;
    } finally { await rm(temp, { recursive: true, force: true }); }
  }

  /**
   * 받은 작품의 최신 리비전을 이 기기 보관함에 들인다. 같은 id 의 내 작품(공유받은 사본이 아닌), 내가 소유자로 공유한 작품,
   * 다른 공유로 받은 같은 id 의 작품은 덮지 않는다.
   */
  async function open(workId: string): Promise<string> {
    const works = WorkShareListSchema.parse(await (await request(WORK_SHARE_PATHS.list)).json()).works;
    const work = works.find(item => item.workId === workId);
    if (!work || work.access === 'owner') throw new Error(desktopMessages('reopenTheWork'));
    const current = await link(work.packId);
    if (current ? current.access === 'owner' || current.workId !== workId : await options.hasPack(work.packId)) {
      throw new Error(desktopMessages('sharedWorkIdInUse'));
    }
    const { revision, bytes } = await download(workId);
    await install(work.packId, bytes);
    await saveLink(work.packId, { workId, access: work.access, revision });
    return work.packId;
  }

  /** 서버의 최신 리비전을 들인다. 이미 최신이면 아무것도 바꾸지 않는다. 역할은 서버 것을 따른다. */
  async function pull(packId: string): Promise<StudioSharePull> {
    const current = await link(packId);
    if (!current) throw new Error(desktopMessages('reopenTheWork'));
    const detail = await detailOf(packId, current);
    if (!detail) throw new Error(desktopMessages('reopenTheWork'));
    const { revision, bytes } = await download(current.workId);
    if (revision === current.revision) return { pulled: false, revision };
    const saved = await install(packId, bytes);
    await saveLink(packId, { ...current, access: detail.work.access, revision });
    return { pulled: true, revision, ...(saved && { backup: saved }) };
  }

  /**
   * 목록(공유·팀 작품)에서 본 작품을 이 기기에 맞춘다. 연결이 없고 같은 id 의 작품도 없으면 받아 들인다(added).
   * 같은 작품과 이어져 있으면 팀 표시를 맞추고, 받은 작품이고 서버 리비전이 앞서면 백업한 뒤 최신본을 받는다(updated).
   * 같은 id 의 다른 작품(내 작품·다른 공유)이 있으면 덮지 않고 sharedWorkIdInUse 로 거절한다.
   */
  async function receive(work: WorkShareSummary, workspaceId?: string): Promise<'added' | 'updated' | 'current'> {
    const current = await link(work.packId);
    if (current && current.workId === work.workId) {
      // 팀 표시와(받은 작품이면) 서버가 알려 준 역할을 맞춘다. 내가 소유자인 연결은 역할을 바꾸지 않는다.
      const access = current.access === 'owner' || work.access === 'owner' ? current.access : work.access;
      const tagged = workspaceId ?? current.workspaceId;
      if (tagged !== current.workspaceId || access !== current.access) {
        await saveLink(work.packId, { workId: current.workId, access, revision: current.revision, ...(tagged ? { workspaceId: tagged } : {}) });
      }
      if (current.access === 'owner' || work.revision <= current.revision) return 'current';
      return (await pull(work.packId)).pulled ? 'updated' : 'current';
    }
    if (current || await options.hasPack(work.packId)) throw new Error(desktopMessages('sharedWorkIdInUse'));
    const { revision, bytes } = await download(work.workId);
    await install(work.packId, bytes);
    await saveLink(work.packId, { workId: work.workId, access: work.access, revision, ...(workspaceId ? { workspaceId } : {}) });
    return 'added';
  }
  async function links(): Promise<{ packId: string; link: ShareLink }[]> {
    let names: string[];
    try { names = await readdir(dir); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []; throw error; }
    const found: { packId: string; link: ShareLink }[] = [];
    for (const name of names) {
      const packId = name.slice(0, -'.json'.length);
      if (!name.endsWith('.json') || !PATH_SEGMENT_ID.test(packId)) continue;
      const value = await link(packId);
      if (value) found.push({ packId, link: value });
    }
    return found;
  }

  return {
    linkOf: link,
    links,
    upload: ensureOwned,
    receive,
    async tagWorkspace(packId, workspaceId) {
      const current = await link(packId);
      if (!current || current.workspaceId === workspaceId) return;
      await saveLink(packId, { workId: current.workId, access: current.access, revision: current.revision, ...(workspaceId ? { workspaceId } : {}) });
    },
    async forgetWorkspace(workspaceId) {
      for (const { packId, link: current } of await links()) {
        if (current.workspaceId !== workspaceId) continue;
        await saveLink(packId, { workId: current.workId, access: current.access === 'owner' ? 'owner' : 'view', revision: current.revision });
      }
    },
    enabled,
    async state(packId) {
      if (!(await enabled())) return { enabled: false };
      const current = await link(packId);
      return state(current ? await detailOf(packId, current) : undefined, current);
    },
    async invite(packId, email, role) {
      const current = await ensureOwned(packId);
      return state(WorkShareDetailSchema.parse(await (await request(WORK_SHARE_PATHS.invites(current.workId), json({ email, role }))).json()));
    },
    async setRole(packId, kind, id, role: WorkShareRole) {
      const current = await owned(packId);
      return state(WorkShareDetailSchema.parse(await (await request(memberPath(current.workId, kind, id),
        { method: 'PATCH', body: JSON.stringify({ role }), headers: { 'content-type': 'application/json' } })).json()));
    },
    async revoke(packId, kind, id) {
      const current = await owned(packId);
      return state(WorkShareDetailSchema.parse(await (await request(memberPath(current.workId, kind, id), { method: 'DELETE' })).json()));
    },
    async incoming() {
      if (!(await enabled())) return [];
      return WorkShareListSchema.parse(await (await request(WORK_SHARE_PATHS.list)).json()).works.filter(work => work.access !== 'owner');
    },
    async accept(token) {
      const { work } = WorkShareAcceptResponseSchema.parse(await (await request(WORK_SHARE_PATHS.accept, json({ token: token.trim() }))).json());
      return open(work.workId);
    },
    open,
    pull,
    async readOnly(packId) {
      const current = await link(packId);
      return current?.access === 'view' ? desktopMessages('sharedWorkIsViewOnly') : undefined;
    },
    async afterSave(packId) {
      const current = await link(packId);
      if (!current || current.access === 'view') return;
      const body = new Uint8Array(await options.bundle(packId));
      const response = await request(WORK_SHARE_PATHS.bundle(current.workId),
        { method: 'PUT', body, headers: { 'content-type': 'application/octet-stream', [WORK_SHARE_REVISION_HEADER]: String(current.revision) } });
      const saved = await response.json() as { revision: number };
      await saveLink(packId, { ...current, revision: saved.revision });
    },
  };
}

/** 편집기에 공유 규칙을 씌운다: 보기 역할은 읽기 전용·저장 거절, 저장이 끝나면 공유 중인 작품의 새 리비전을 올린다. */
export function withWorkShare<E extends StudioEditor>(editor: E, share: ReturnType<typeof createStudioShare>): E {
  return {
    ...editor,
    async access(id: string) {
      const reason = await share.readOnly(id);
      if (reason) return { editable: false, reason };
      return editor.access ? editor.access(id) : { editable: true };
    },
    async save(id: string, edit: Parameters<StudioEditor['save']>[1]) {
      const reason = await share.readOnly(id);
      if (reason) throw new Error(reason);
      await editor.save(id, edit);
      await share.afterSave(id);
    },
    // World 게임 초안도 팩 안 파일이라 보기 역할이면 쓰지 않는다(화면은 이미 숨기지만 IPC 를 직접 부를 때를 막는다).
    ...(editor.saveWorldDraft ? {
      async saveWorldDraft(id: string, world: unknown) {
        const reason = await share.readOnly(id);
        if (reason) throw new Error(reason);
        return editor.saveWorldDraft!(id, world);
      },
    } : {}),
  };
}
