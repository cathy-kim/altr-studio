// 팀 화면 테스트용 가짜 워크스페이스 API(메모리). 호출 확인은 테스트가 vi.spyOn 으로 한다.
import type { StudioWorkspaceApi, WorkspaceActivity, WorkspaceDetail, WorkspaceMember, WorkspaceSummary, WorkspaceWork } from '@opencharacter/core/studio';

export const TEAM: WorkspaceSummary = { id: 'ws1', name: 'BRND 작가팀', logoUrl: null, role: 'admin', members: 3, createdAt: 1, updatedAt: 1 };
export const MEMBERS: WorkspaceMember[] = [
  { kind: 'member', id: 'me', name: '민아', role: 'admin', addedAt: 1 },
  { kind: 'member', id: 'u1', name: '지은', role: 'edit', addedAt: 1 },
  { kind: 'invite', id: 'i1', name: 'minho@example.com', role: 'view', expiresAt: 4 * 86_400_000 },
];
export const NOW = 10 * 86_400_000;
export const teamWork = (workId: string, title: string, updatedAt: number, extra: Partial<WorkspaceWork> = {}): WorkspaceWork => ({
  workId, packId: 'p-' + workId, title, access: 'edit', revision: 1, owner: 'o', updatedAt,
  visibility: 'workspace', manage: true, link: false, status: 'draft', assignee: null, ...extra,
});
export const WORKS: WorkspaceWork[] = [
  teamWork('a', '나비', NOW - 60_000, { status: 'review', assignee: { id: 'u1', name: '지은' }, access: 'owner' }),
  teamWork('b', '가람', NOW - 3_600_000, { status: 'published', link: true }),
  teamWork('c', '다솜', NOW - 120_000),
];

export function fakeWorkspaceApi(options: { on?: boolean; team?: WorkspaceSummary; works?: WorkspaceWork[]; members?: WorkspaceMember[]; activity?: WorkspaceActivity[] } = {}) {
  const team = options.team ?? TEAM;
  const detail = (): WorkspaceDetail => ({ workspace: team, members: options.members ?? MEMBERS });
  let current: string | null = team.id;
  const api = {
    enabled: async () => options.on ?? true,
    list: async () => [team],
    current: async () => current,
    setCurrent: async (id: string | null) => { current = id; },
    create: async () => ({ workspace: team, skipped: [], works: [], failed: [] }),
    get: async () => detail(),
    rename: async () => detail(),
    setLogo: async () => detail(),
    invite: async () => ({ ...detail(), skipped: [] }),
    resendInvite: async () => detail(),
    cancelInvite: async () => detail(),
    members: async () => detail().members,
    setRole: async () => detail(),
    removeMember: async () => detail(),
    leave: async () => undefined,
    works: async () => options.works ?? WORKS,
    sync: async () => ({ added: [], updated: [], skipped: [] }),
    addWork: async () => options.works ?? WORKS,
    removeWork: async () => options.works ?? WORKS,
    setWork: async () => options.works ?? WORKS,
    setVisibility: async () => { throw new Error('not in test'); },
    requests: async () => [],
    createRequest: async () => { throw new Error('not in test'); },
    decide: async () => { throw new Error('not in test'); },
    activity: async () => options.activity ?? [],
    accept: async () => { throw new Error('not in test'); },
    decline: async () => { throw new Error('not in test'); },
    presence: async () => null,
  };
  return api satisfies StudioWorkspaceApi;
}
