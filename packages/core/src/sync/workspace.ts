// 워크스페이스(팀) 계약. 팀 멤버는 관리자(admin)·편집(edit)·보기(view) 역할로
// 팀 작품을 함께 연다. 팀 작품은 기존 작품 단위 공유(work-share.ts, /v1/shares)의 작품 행에 팀(workspace_id)과 공개 범위(visibility)를 더한 것이다.
// 공개 범위 members 는 소유자·팀 관리자·명시 구성원만, workspace 는 팀 전체가 팀 역할대로 연다.
// 편집 역할(팀 관리자 포함, 작품 소유자가 아닌 사람)의 저장은 workShareEditDenial 금지 목록을 그대로 따른다. 등급·가격·게시는 소유자만 한다.
// 서버가 OC_WORKSPACES=on 일 때만 켜진다(처리방침 개정 게시 뒤). 꺼져 있으면 /v1/workspaces 전부 404 이고 features 에 'workspace' 가 없다.
import { z } from 'zod';
import { WorkShareSummarySchema } from './work-share.ts';
import { WORK_PRESENCE_NODE, WORK_PRESENCE_NODE_MAX } from './work-presence.ts';
export { WORK_PRESENCE_INTERVAL_MS, WORK_PRESENCE_NODE, WORK_PRESENCE_NODE_MAX } from './work-presence.ts';

export const WORKSPACE_PATH = '/v1/workspaces';
/** /v1/account 의 features 에 이 이름이 있을 때만 앱이 워크스페이스 화면을 켠다. */
export const WORKSPACE_FEATURE = 'workspace';
/** 워크스페이스 하나의 멤버와 대기 중 초대의 합. */
export const WORKSPACE_MEMBERS_MAX = 50;
/** 계정 하나가 속할 수 있는 워크스페이스 수(만든 것과 들어간 것을 합친다). */
export const WORKSPACE_ACCOUNT_MAX = 20;
/** 초대 메일의 링크가 쓸 수 있는 기간. */
export const WORKSPACE_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** 팀 활동 기록 보관 기간. 지나면 서버가 지운다. */
export const WORKSPACE_ACTIVITY_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
/** 워크스페이스 이름 최대 길이(글자). */
export const WORKSPACE_NAME_MAX = 80;
/** 초대 한 번에 넣을 수 있는 이메일 수. */
export const WORKSPACE_INVITE_EMAILS_MAX = 20;
/** 활동 목록 한 번에 돌려주는 줄 수. */
export const WORKSPACE_ACTIVITY_PAGE = 100;
/** 팀 로고 주소 최대 길이. https 주소만 받는다. */
export const WORKSPACE_LOGO_URL_MAX = 512;
/** 웹 앱의 초대 수락 화면 경로. 메일 링크는 <웹 origin>/join#<token> 이다(프래그먼트라 서버 로그에 남지 않는다). */
export const WORKSPACE_JOIN_PATH = '/join';

export const WorkspaceRoleSchema = z.enum(['admin', 'edit', 'view']);
export type WorkspaceRole = z.infer<typeof WorkspaceRoleSchema>;
/** 팀 작품의 공개 범위. members = 소유자·관리자·명시 구성원, workspace = 팀 전체(팀 역할대로). */
export const WorkVisibilitySchema = z.enum(['members', 'workspace']);
export type WorkVisibility = z.infer<typeof WorkVisibilitySchema>;
/** 편집 권한 요청(edit)과 마켓 올리기 요청(publish). */
export const WorkEditRequestKindSchema = z.enum(['edit', 'publish']);
export type WorkEditRequestKind = z.infer<typeof WorkEditRequestKindSchema>;
export const WorkEditRequestStatusSchema = z.enum(['pending', 'approved', 'declined']);
/** 팀 작품의 진행 상태. published 는 서버가 마켓 게시 여부로 계산하고, 사람이 고르는 값은 draft·review 다. */
export const WorkspaceWorkStatusSchema = z.enum(['draft', 'review', 'published']);
export type WorkspaceWorkStatus = z.infer<typeof WorkspaceWorkStatusSchema>;
export const WorkspaceWorkManualStatusSchema = z.enum(['draft', 'review']);
/** 팀 작품 목록 정렬: 최근 수정 순(updated, 기본)·제목 순(title). */
export const WorkspaceWorkSortSchema = z.enum(['updated', 'title']);
export type WorkEditRequestStatus = z.infer<typeof WorkEditRequestStatusSchema>;

export const WORKSPACE_ACTIVITY_KINDS = [
  'workspace_created', 'workspace_renamed', 'member_invited', 'member_joined', 'invite_declined', 'member_role', 'member_removed', 'member_left',
  'work_added', 'work_removed', 'work_saved', 'work_visibility', 'work_assignee', 'work_status', 'workspace_logo', 'work_member_invited', 'work_member_joined', 'work_member_role', 'work_member_removed',
  'request_created', 'request_decided',
] as const;
export const WorkspaceActivityKindSchema = z.enum(WORKSPACE_ACTIVITY_KINDS);
export type WorkspaceActivityKind = z.infer<typeof WorkspaceActivityKindSchema>;

/** 초대 토큰: 32바이트 난수의 base64url(43자). 서버는 sha256 해시만 둔다. */
export const WORKSPACE_TOKEN = /^[A-Za-z0-9_-]{43}$/;

const name = z.string().trim().min(1).max(WORKSPACE_NAME_MAX).refine(value => !/[\x00-\x1f\x7f]/.test(value), 'invalid_name');
const email = z.string().trim().toLowerCase().email().max(254);

const logoUrl = z.string().trim().max(WORKSPACE_LOGO_URL_MAX).refine(value => {
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}, 'invalid_logo_url');

export const WorkspaceCreateRequestSchema = z.object({ name, logoUrl: logoUrl.optional() }).strict();
/** 이름·로고 바꾸기(관리자). logoUrl null 이면 로고를 지운다. 둘 중 하나는 있어야 한다. */
export const WorkspaceUpdateRequestSchema = z.object({ name: name.optional(), logoUrl: logoUrl.nullable().optional() }).strict()
  .refine(value => value.name !== undefined || value.logoUrl !== undefined, 'empty_update');
/** 팀 작품 담당자·상태 지정(관리자). assigneeAccountId null 이면 담당자를 비운다. status 는 draft·review 만. */
export const WorkspaceWorkUpdateRequestSchema = z.object({
  assigneeAccountId: z.string().min(1).max(64).nullable().optional(), status: WorkspaceWorkManualStatusSchema.optional(),
}).strict().refine(value => value.assigneeAccountId !== undefined || value.status !== undefined, 'empty_update');
export const WorkspaceInviteRequestSchema = z.object({ emails: email.array().min(1).max(WORKSPACE_INVITE_EMAILS_MAX), role: WorkspaceRoleSchema }).strict();
/** 초대 다시 보내기(새 링크·새 기한). role 을 주면 역할도 바꾼다. */
export const WorkspaceInviteResendRequestSchema = z.object({ role: WorkspaceRoleSchema.optional() }).strict();
export const WorkspaceTokenRequestSchema = z.object({ token: z.string().regex(WORKSPACE_TOKEN) }).strict();
export const WorkspaceMemberRoleRequestSchema = z.object({ role: WorkspaceRoleSchema }).strict();
/** 내 공유 작품을 팀으로 옮긴다. visibility 를 안 주면 팀 전체(workspace)로 연다. */
export const WorkspaceMoveWorkRequestSchema = z.object({ workId: z.string().min(1).max(64), visibility: WorkVisibilitySchema.optional() }).strict();
export const WorkVisibilityRequestSchema = z.object({ visibility: WorkVisibilitySchema }).strict();
export const WorkEditRequestCreateSchema = z.object({ workId: z.string().min(1).max(64), kind: WorkEditRequestKindSchema }).strict();
/** 요청 결정. 편집 요청 승인은 이 작품만 편집(work, 기본) 또는 팀 역할을 편집으로 올리기(workspace, 관리자만). */
export const WorkEditRequestDecisionSchema = z.object({ decision: z.enum(['approve', 'decline']), grant: z.enum(['work', 'workspace']).optional() }).strict();

export const WorkspaceSummarySchema = z.object({
  id: z.string(), name: z.string(), logoUrl: z.string().nullable(), role: WorkspaceRoleSchema, members: z.number().int().nonnegative(),
  createdAt: z.number().int(), updatedAt: z.number().int(),
}).strict();
export type WorkspaceSummary = z.infer<typeof WorkspaceSummarySchema>;
export const WorkspaceListSchema = z.object({ workspaces: WorkspaceSummarySchema.array() }).strict();
export type WorkspaceList = z.infer<typeof WorkspaceListSchema>;

/** 멤버 목록 한 줄. 초대(invite)는 수락 전 행이고 관리자에게만 보인다. 관리자가 아니면 남의 이름·id 는 가린 값이다. */
export const WorkspaceMemberSchema = z.object({
  kind: z.enum(['member', 'invite']), id: z.string(), name: z.string(), role: WorkspaceRoleSchema,
  addedAt: z.number().int().optional(), expiresAt: z.number().int().optional(),
}).strict();
export type WorkspaceMember = z.infer<typeof WorkspaceMemberSchema>;
export const WorkspaceDetailSchema = z.object({ workspace: WorkspaceSummarySchema, members: WorkspaceMemberSchema.array() }).strict();
export type WorkspaceDetail = z.infer<typeof WorkspaceDetailSchema>;
/** 초대 결과. 이미 멤버이거나 자기 자신이거나 방금 보낸 주소는 skipped 에 이유와 함께 돌려준다. */
export const WorkspaceInviteResponseSchema = WorkspaceDetailSchema.extend({
  skipped: z.object({ email: z.string(), reason: z.enum(['already_member', 'self', 'too_soon']) }).strict().array(),
}).strict();
export type WorkspaceInviteResponse = z.infer<typeof WorkspaceInviteResponseSchema>;
export const WorkspaceAcceptResponseSchema = z.object({ workspace: WorkspaceSummarySchema }).strict();
/**
 * 초대 미리 보기(웹 /join 수락 화면). 수락과 같은 판정이라 초대받은 주소로 로그인한 계정에게만 보이고, 아무것도 바꾸지 않는다.
 * inviter 는 초대한 사람의 이메일(초대 메일에 이미 적힌 값, 탈퇴했으면 null), member 면 이미 이 팀 멤버이고 role 은 지금 역할이다.
 */
export const WorkspaceInvitationSchema = z.object({
  workspace: z.object({ name: z.string(), logoUrl: z.string().nullable(), members: z.number().int().nonnegative() }).strict(),
  inviter: z.string().nullable(), role: WorkspaceRoleSchema, member: z.boolean(),
}).strict();
export type WorkspaceInvitation = z.infer<typeof WorkspaceInvitationSchema>;

/**
 * 팀 작품 한 줄. manage 는 공유 관리(초대·공개 범위)를 할 수 있는지(소유자·팀 관리자). link 는 보기 전용 공유 링크가 켜져 있는지.
 * assignee 는 담당자(관리자가 아니면 남의 이름·id 는 가린 값), updatedAt 은 최근 수정 시각이다.
 */
export const WorkspaceWorkSchema = WorkShareSummarySchema.extend({
  visibility: WorkVisibilitySchema, manage: z.boolean(), link: z.boolean(), status: WorkspaceWorkStatusSchema,
  assignee: z.object({ id: z.string(), name: z.string() }).strict().nullable(),
}).strict();
export type WorkspaceWork = z.infer<typeof WorkspaceWorkSchema>;
export const WorkspaceWorkListSchema = z.object({ works: WorkspaceWorkSchema.array() }).strict();
export type WorkspaceWorkList = z.infer<typeof WorkspaceWorkListSchema>;

export const WorkEditRequestSchema = z.object({
  id: z.string(), workId: z.string(), requester: z.string(), kind: WorkEditRequestKindSchema, status: WorkEditRequestStatusSchema,
  createdAt: z.number().int(), decidedAt: z.number().int().optional(),
}).strict();
export type WorkEditRequest = z.infer<typeof WorkEditRequestSchema>;
export const WorkEditRequestListSchema = z.object({ requests: WorkEditRequestSchema.array() }).strict();

export const WorkspaceActivitySchema = z.object({
  id: z.string(), workId: z.string().optional(), actor: z.string(), kind: WorkspaceActivityKindSchema,
  detail: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])), at: z.number().int(),
}).strict();
export type WorkspaceActivity = z.infer<typeof WorkspaceActivitySchema>;
export const WorkspaceActivityListSchema = z.object({ activity: WorkspaceActivitySchema.array() }).strict();

const ws = (id: string) => WORKSPACE_PATH + '/' + encodeURIComponent(id);
export const WORKSPACE_PATHS = {
  list: WORKSPACE_PATH,
  accept: WORKSPACE_PATH + '/accept',
  invitation: WORKSPACE_PATH + '/invitation',
  decline: WORKSPACE_PATH + '/decline',
  workspace: ws,
  invites: (id: string) => ws(id) + '/invites',
  invite: (id: string, inviteId: string) => ws(id) + '/invites/' + encodeURIComponent(inviteId),
  member: (id: string, accountId: string) => ws(id) + '/members/' + encodeURIComponent(accountId),
  leave: (id: string) => ws(id) + '/leave',
  works: (id: string) => ws(id) + '/works',
  work: (id: string, workId: string) => ws(id) + '/works/' + encodeURIComponent(workId),
  activity: (id: string) => ws(id) + '/activity',
  requests: (id: string) => ws(id) + '/requests',
  decide: (id: string, requestId: string) => ws(id) + '/requests/' + encodeURIComponent(requestId) + '/decide',
} as const;

/** 초대 메일의 수락 링크. origin 은 웹 앱 오리진(경로 없음). */
export const workspaceJoinUrl = (origin: string, token: string) => origin.replace(/\/+$/, '') + WORKSPACE_JOIN_PATH + '#' + token;

const ROLE_RANK: Record<WorkspaceRole, number> = { view: 0, edit: 1, admin: 2 };
/** 역할 a 가 b 이상인지. */
export const workspaceRoleAtLeast = (a: WorkspaceRole, b: WorkspaceRole) => ROLE_RANK[a] >= ROLE_RANK[b];

/**
 * 팀 경로로 이 작품에 갖는 역할. 작품이 팀 소속이 아니거나 팀 멤버가 아니면 null.
 * 공개 범위 members 면 관리자만 연다. workspace 면 팀 역할 그대로다.
 */
export function workspaceWorkRole(visibility: WorkVisibility, role: WorkspaceRole | null | undefined): WorkspaceRole | null {
  if (!role) return null;
  if (visibility === 'members' && role !== 'admin') return null;
  return role;
}

// 작품 접속 표시·노드 편집 중 잠금(POST /v1/shares/works/:workId/presence). 서버 한 프로세스의 메모리에만 있고 재시작하면 사라진다.
// 앱은 작품을 연 동안 5초마다 보낸다. 노드는 회차·인물·로어 항목 하나이고 '<section>:<id>' 로 쓴다(예 episode:ep3, character:seoha, lore:town).
// 남이 잡은 노드에 editing=true 면 409 node_locked(본문 by = 잡은 사람의 id), 보기 역할의 editing=true 는 403 share_view_only.
// 글자 단위 동시 편집은 하지 않는다. 저장 충돌의 마지막 방어선은 묶음 리비전(409 share_conflict)이다.
/** 이 시간 동안 하트비트가 없으면 접속자 목록에서 빠진다. */
export const WORK_PRESENCE_PEER_TTL_MS = 30_000;
/** 잠금은 마지막 editing=true 하트비트 뒤 이 시간이 지나면 풀린다(앱이 꺼져도 영원히 잡히지 않게). */
export const WORK_PRESENCE_LOCK_TTL_MS = 10 * 60_000;
/** 작품마다 남기는 최근 알림(저장·잠금 풀림·요청) 수. */
export const WORK_PRESENCE_EVENTS_MAX = 100;
/** 접속자 색 인덱스 개수(0~7). 작품·계정마다 결정적으로 정한다. */
export const WORK_PRESENCE_COLORS = 8;
/** 계정 하나가 1분에 보낼 수 있는 하트비트 수. */
export const WORK_PRESENCE_PER_MINUTE = 30;

const presenceNode = z.string().max(WORK_PRESENCE_NODE_MAX).regex(WORK_PRESENCE_NODE);
/** 하트비트. editing=true 면 node 가 있어야 한다. since 를 주면 그 시각 뒤의 알림만 돌려준다. */
export const WorkPresenceRequestSchema = z.object({
  node: presenceNode.optional(), editing: z.boolean(), since: z.number().int().nonnegative().optional(),
}).strict().refine(value => !value.editing || value.node !== undefined, 'editing_requires_node');
export type WorkPresenceRequest = z.infer<typeof WorkPresenceRequestSchema>;

/** 접속자 한 명. 관리자(소유자·팀 관리자)가 아니면 남의 id·이름은 /v1/shares 와 같은 규칙으로 가린 값이다. */
export const WorkPresencePeerSchema = z.object({
  id: z.string(), name: z.string(), role: z.enum(['owner', 'edit', 'view']), node: z.string().optional(), editing: z.boolean(),
  color: z.number().int().min(0).max(WORK_PRESENCE_COLORS - 1),
}).strict();
export type WorkPresencePeer = z.infer<typeof WorkPresencePeerSchema>;
export const WorkPresenceLockSchema = z.object({ node: z.string(), by: z.string(), expiresAt: z.number().int() }).strict();
export type WorkPresenceLock = z.infer<typeof WorkPresenceLockSchema>;
export const WorkPresenceEventKindSchema = z.enum(['saved', 'lock_released', 'request']);
/** 알림 한 줄. saved 는 저장한 사람·새 리비전·그 사람이 잡고 있던 노드, lock_released 는 풀린 노드, request 는 편집·올리기 요청. at 은 작품 안에서 늘 커진다. */
export const WorkPresenceEventSchema = z.object({
  kind: WorkPresenceEventKindSchema, by: z.string(), node: z.string().optional(), revision: z.number().int().positive().optional(), at: z.number().int(),
}).strict();
export type WorkPresenceEvent = z.infer<typeof WorkPresenceEventSchema>;
export const WorkPresenceResponseSchema = z.object({
  peers: WorkPresencePeerSchema.array(), locks: WorkPresenceLockSchema.array(), revision: z.number().int().nonnegative(), events: WorkPresenceEventSchema.array(),
}).strict();
export type WorkPresenceResponse = z.infer<typeof WorkPresenceResponseSchema>;
/** 409 node_locked 의 본문. by 는 그 노드를 잡은 사람의 id(위 가림 규칙). */
export const WorkPresenceLockedSchema = z.object({ error: z.object({ code: z.literal('node_locked'), message: z.string() }).strict(), by: z.string() }).strict();
