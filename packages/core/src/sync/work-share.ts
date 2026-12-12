// 작품 단위 공유 계약. 작가가 자기 작품을 이메일로 초대한 계정과 나눈다: 편집(edit)·보기(view) 두 역할.
// 서버는 작품 내용을 .ocpack 묶음(내보내기와 같은 형식) 한 벌로 리비전과 함께 둔다. 편집 역할은 원격 금지 목록을 그대로 따른다:
// 등급(rating)·가격(price·currency) 변경, 회차·인물·로어 삭제는 거절하고, 게시는 소유자만 한다(서버 plugins 의 작가 확인).
// 실시간 동시 편집은 없다. 저장은 base 리비전이 서버 것과 같을 때만 받고, 아니면 share_conflict 로 돌려 기존 충돌 안내를 쓴다.
import { z } from 'zod';
import type { Pack } from '@brnd-corp/altr-pack';

export const WORK_SHARE_PATH = '/v1/shares';
/** /v1/account 의 features 에 이 이름이 있을 때만 앱이 초대·공유 화면을 켠다. */
export const WORK_SHARE_FEATURE = 'share';
/** 초대 메일의 코드가 쓸 수 있는 기간. */
export const WORK_SHARE_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** 작품 묶음 한 벌의 상한(바이트). */
export const WORK_SHARE_BUNDLE_MAX_BYTES = 32 * 1024 * 1024;
/** 작품 하나에 둘 수 있는 구성원과 대기 중 초대의 합. */
export const WORK_SHARE_MEMBERS_MAX = 20;
/** 리비전 헤더. 올릴 때는 보낸 쪽이 마지막으로 받은 리비전, 받을 때는 서버 리비전. */
export const WORK_SHARE_REVISION_HEADER = 'X-OC-Share-Revision';

export const WorkShareRoleSchema = z.enum(['edit', 'view']);
export type WorkShareRole = z.infer<typeof WorkShareRoleSchema>;
export type WorkShareAccess = WorkShareRole | 'owner';

/** 초대 토큰: 32바이트 난수의 base64url(43자). 서버는 해시만 둔다. */
export const WORK_SHARE_TOKEN = /^[A-Za-z0-9_-]{43}$/;

export const WorkShareInviteRequestSchema = z.object({ email: z.string().trim().toLowerCase().email().max(254), role: WorkShareRoleSchema }).strict();
export const WorkShareRoleRequestSchema = z.object({ role: WorkShareRoleSchema }).strict();
export const WorkShareAcceptRequestSchema = z.object({ token: z.string().regex(WORK_SHARE_TOKEN) }).strict();

export const WorkShareSummarySchema = z.object({
  workId: z.string(), packId: z.string(), title: z.string(), access: z.enum(['owner', 'edit', 'view']),
  revision: z.number().int().nonnegative(), owner: z.string(), updatedAt: z.number().int(),
}).strict();
export type WorkShareSummary = z.infer<typeof WorkShareSummarySchema>;

/** 구성원 목록 한 줄. 초대(invite)는 수락 전 행이고 email 은 소유자에게만 보인다. 수락하면 서버가 초대 이메일을 지운다. */
export const WorkShareMemberSchema = z.object({
  kind: z.enum(['owner', 'member', 'invite']), id: z.string(), name: z.string(), access: z.enum(['owner', 'edit', 'view']),
  expiresAt: z.number().int().optional(),
}).strict();
export type WorkShareMember = z.infer<typeof WorkShareMemberSchema>;

export const WorkShareDetailSchema = z.object({ work: WorkShareSummarySchema, members: WorkShareMemberSchema.array() }).strict();
export type WorkShareDetail = z.infer<typeof WorkShareDetailSchema>;
export const WorkShareListSchema = z.object({ works: WorkShareSummarySchema.array() }).strict();
export type WorkShareList = z.infer<typeof WorkShareListSchema>;
export const WorkShareAcceptResponseSchema = z.object({ work: WorkShareSummarySchema }).strict();

export const WORK_SHARE_PATHS = {
  list: WORK_SHARE_PATH,
  accept: WORK_SHARE_PATH + '/accept',
  work: (workId: string) => WORK_SHARE_PATH + '/works/' + encodeURIComponent(workId),
  bundle: (workId: string) => WORK_SHARE_PATH + '/works/' + encodeURIComponent(workId) + '/bundle',
  invites: (workId: string) => WORK_SHARE_PATH + '/works/' + encodeURIComponent(workId) + '/invites',
  invite: (workId: string, inviteId: string) => WORK_SHARE_PATH + '/works/' + encodeURIComponent(workId) + '/invites/' + encodeURIComponent(inviteId),
  member: (workId: string, accountId: string) => WORK_SHARE_PATH + '/works/' + encodeURIComponent(workId) + '/members/' + encodeURIComponent(accountId),
  /** 접속 표시·노드 편집 중 잠금 하트비트(워크스페이스 켜짐일 때만, workspace.ts WorkPresenceRequestSchema). */
  presence: (workId: string) => WORK_SHARE_PATH + '/works/' + encodeURIComponent(workId) + '/presence',
} as const;

export type WorkShareEditDenial = 'pack' | 'rating' | 'publish' | 'manifest' | 'delete';

/** 서버가 묶음을 풀 때 쓰는 상한. 압축을 푼 합계가 묶음 상한을 넘지 못한다. */
export const WORK_SHARE_UNPACKED_MAX_BYTES = 32 * 1024 * 1024;
/** 계정 하나가 소유자로 둘 수 있는 공유 작품 수와 그 묶음 합계(바이트). */
export const WORK_SHARE_ACCOUNT_MAX_WORKS = 50;
export const WORK_SHARE_ACCOUNT_MAX_BYTES = 512 * 1024 * 1024;

/**
 * 편집 역할이 바꿀 수 있는 pack.json 필드. Studio 편집 화면이 고치는 것(이름·한 줄 소개·태그·표지·문체·화면 형식·배경음·목소리)과
 * 묶을 때 다시 계산되는 파일 해시만 둔다. 나머지(만든 이·라이선스·시장·언어·대화 플러그인·버전·종류·서명 등)는 이전과 같아야 한다.
 */
export const WORK_SHARE_EDITABLE_MANIFEST_FIELDS: readonly string[] = ['name', 'tagline', 'tags', 'cover', 'prose', 'format', 'media', 'files'];

const ids = (items: readonly { id: string }[] | undefined) => new Set((items ?? []).map(item => item.id));
const missing = (before: Iterable<string>, after: Set<string>) => [...before].some(id => !after.has(id));
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** 글(설정 파일)이 아닌 파일. 그림·소리 같은 자산은 경로가 빠지면 지운 것으로 본다. */
const isAsset = (path: string) => !/\.(ya?ml|json|md|txt)$/i.test(path);

/** 묶음 안 파일 경로. 주면 자산 파일이 빠진 저장도 삭제로 본다. */
export interface WorkShareEditFiles { previous: Iterable<string>; next: Iterable<string> }

/**
 * 편집 역할이 올린 새 묶음이 원격 금지 목록에 걸리면 그 사유. 다른 작품(pack), 등급(rating), 가격(publish),
 * 허용 목록 밖 pack.json 필드 변경(manifest), 있던 회차·인물·로어·이미지북 항목·배경음·목소리·자산 파일이 빠진 저장(delete) 순으로 본다.
 * 소유자의 저장에는 쓰지 않는다.
 */
export function workShareEditDenial(previous: Pack, next: Pack, files?: WorkShareEditFiles): WorkShareEditDenial | null {
  const before = previous.manifest as Record<string, unknown>;
  const after = next.manifest as Record<string, unknown>;
  if (previous.manifest.id !== next.manifest.id) return 'pack';
  if (previous.manifest.rating !== next.manifest.rating) return 'rating';
  if (previous.manifest.price !== next.manifest.price || !same(previous.manifest.currency, next.manifest.currency)) return 'publish';
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!WORK_SHARE_EDITABLE_MANIFEST_FIELDS.includes(key) && !same(before[key], after[key])) return 'manifest';
  }
  if (missing(ids(previous.characters), ids(next.characters))) return 'delete';
  if (missing(ids(previous.lore), ids(next.lore))) return 'delete';
  if (missing(ids(previous.story?.episodes), ids(next.story?.episodes))) return 'delete';
  const images = (pack: Pack) => new Set((pack.images ?? []).map(entry => entry.label + '\n' + entry.file));
  if (missing(images(previous), images(next))) return 'delete';
  if (missing(previous.manifest.media?.bgm ?? [], new Set(next.manifest.media?.bgm ?? []))) return 'delete';
  if (missing(Object.keys(previous.manifest.media?.voice ?? {}), new Set(Object.keys(next.manifest.media?.voice ?? {})))) return 'delete';
  if (files && missing([...files.previous].filter(isAsset), new Set(files.next))) return 'delete';
  return null;
}
