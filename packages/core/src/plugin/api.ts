import { EngineMessageError } from '../locale/messages/engineMessages.ts';
import type { ApprovalResponse, ApprovedStepId, BillingAccount, Plan, RunEvent, StopReason } from '../agent/types.ts';
import type { ChatProviderId, PackGenre, ProviderId, Rating } from '@brnd-corp/altr-pack';
import type { DangerFinding, TrustLevel } from '@brnd-corp/altr-plugin-api';
import type { CostClass, PluginKind, PluginPermissions } from '@brnd-corp/altr-plugin-api';
import type { Listing, LedgerEntry } from '../market/listing.ts';
import type { PayoutRailKind, PayoutRailReason } from '../market/payout-rail.ts';
import type { CoverOptions } from './cover.ts';
import type { ServiceConnectorConnectResult, ServiceConnectorPreview, ServiceConnectorStatus } from './connectors-catalog.ts';
import type { CheckoutRequest } from '../market/payment-port.ts';
import type { SignupConsent } from '../legal/versions.ts';
import type { WorkShareAccess, WorkShareMember, WorkShareRole, WorkShareSummary } from '../sync/work-share.ts';
import type { StudioLinkInfo, StudioLinkOpenResponse } from '../sync/studio-link.ts';
import type {
  WorkEditRequest, WorkEditRequestKind, WorkPresenceResponse, WorkVisibility, WorkspaceActivity, WorkspaceDetail, WorkspaceInviteResponse,
  WorkspaceMember, WorkspaceRole, WorkspaceSummary, WorkspaceWork, WorkspaceWorkStatus,
} from '../sync/workspace.ts';
import type { WorkShareDetail } from '../sync/work-share.ts';
import type { PackAudioApi } from '../pack/audio.ts';
import type { PackListing } from '../market/listing.ts';
import type { Market } from '../locale/settings.ts';
import type { Character, LoreEntry, Story } from '@brnd-corp/altr-pack';

/**
 * 팩 채팅을 시작한 결과. 플러그인 계약은 내용을 약속하지 않는다(Studio 는 부르지 않는다).
 * 대화 화면이 있는 본 앱은 엔진 인터페이스에서 이 이름을 대화 보기(ConversationView)로 넓힌다(선언 병합).
 */
export interface PackChatView {}

export type StudioEdit = { section: 'characters'; previous: Character[]; value: Character[] }
  | { section:'rating'; previous:Rating; value:Rating }
  /** 장르(manifest.genres, 게시 팝업 '정하기'). 값은 1~2개, 장르를 정하기 전 팩은 빈 배열이다(빈 value 는 장르 칸을 지운다: 버전 기록 되돌리기). */
  | { section: 'genres'; previous: PackGenre[]; value: PackGenre[] }
  | { section:'cover'; previous:string; value:string }
  | { section: 'story'; previous: Story; value: Story }
  /** 소개 문서(manifest.about 이 가리키는 Markdown) 본문. 빈 글이면 문서와 manifest.about 을 지운다. */
  | { section: 'about'; previous: string; value: string }
  /** 상세 HTML(detail.html) 원문. 빈 글이면 파일과 manifest.detailHtml 을 지운다(상세는 기본 장르 구역으로 돌아간다). */
  | { section: 'detailHtml'; previous: string; value: string }
  /** 배경 지식(로어). 있던 항목은 원래 lorebook 파일에, 새 항목은 lorebook/world.yaml 에 쓴다. */
  | { section: 'lore'; previous: LoreEntry[]; value: LoreEntry[] };
export interface DraftInput {
  name: string; kind: 'character' | 'story'; genre: string; role: string; persona: string; lore: string;
  speech?: string; provider?: ChatProviderId; rating?: Rating; refs?: string[]; exampleCount?: number; autoPreview?: boolean;
  /** 이야기 화면 형식. 'vn' 이면 비주얼노벨로 만든다(manifest.format). */
  format?: 'vn';
}
export interface DraftRevision {
  reply: string;
  changes?: Partial<Pick<Character,'persona'|'speech'|'greeting'>>;
}
export interface DraftMessage { role:'user'|'assistant'; content:string }
/** 이 기기에서 작품을 고칠 수 있는지. 판매 중인 작품은 작가 확인이 되어야 고칠 수 있다. */
export type StudioAccess = { editable: true } | { editable: false; reason: string };
/** 작품 하나의 공유 상태. enabled 가 false 면 서버가 공유를 알리지 않은 것이라 초대 칸은 '준비 중' 이다. */
export interface StudioShareState {
  enabled: boolean; access?: WorkShareAccess; workId?: string; members?: WorkShareMember[];
  /** 이 기기가 마지막으로 받거나 올린 리비전. */ revision?: number;
  /** 서버의 최신 리비전. revision 보다 크면 다른 사람이 먼저 저장한 것이라 '최신 내용 받기' 를 보인다. */ latest?: number;
}
/** 최신 내용 받기 결과. backup 은 받기 전 이 기기 내용을 남긴 .ocpack 경로(받을 것이 없었으면 없다). */
export interface StudioSharePull { pulled: boolean; revision: number; backup?: string }
/** 작품 단위 공유(core sync/work-share.ts). 초대·역할·철회는 소유자만, 받은 작품은 open 으로 이 기기 보관함에 들인다. */
export interface StudioShareApi {
  /** 서버가 공유를 알리는지. 아니면 초대 수락 자리를 보이지 않는다. */
  enabled(): Promise<boolean>;
  state(packId: string): Promise<StudioShareState>;
  invite(packId: string, email: string, role: WorkShareRole): Promise<StudioShareState>;
  setRole(packId: string, kind: 'member' | 'invite', id: string, role: WorkShareRole): Promise<StudioShareState>;
  revoke(packId: string, kind: 'member' | 'invite', id: string): Promise<StudioShareState>;
  /** 내가 초대받아 들어간 작품. */
  incoming(): Promise<WorkShareSummary[]>;
  /** 초대 코드를 수락하고 그 작품을 들인다. 작품 id 를 돌려준다. */
  accept(token: string): Promise<string>;
  /** 받은 작품의 최신본을 들인다. 작품 id 를 돌려준다. */
  open(workId: string): Promise<string>;
  /** 서버의 최신 리비전을 이 기기 작품에 들인다(소유자·구성원 모두). 들이기 전에 이 기기 내용을 백업한다. */
  pull(packId: string): Promise<StudioSharePull>;
}
/** 작품 하나의 공유 링크(보기 전용) 상태. enabled 가 false 면 서버가 링크 공유를 알리지 않은 것이라 칸을 보이지 않는다. */
export interface StudioLinkState {
  enabled: boolean;
  /** 서버에 있는 링크. url 은 이 기기에서 만든 링크만 있다(서버는 토큰 해시만 안다. 없으면 '다시 발급' 으로 새 주소를 받는다). */
  link?: Omit<StudioLinkInfo, 'token'> & { url?: string };
}
/**
 * Studio 작업 공유 링크(보기 전용, core sync/studio-link.ts). 소유자는 인물·관계·세계관 요약을 올려 링크를 만들고(publish),
 * 최신본을 다시 올리고(같은 publish), 새 주소로 바꾸고(rotate), 취소한다(revoke). 받는 사람은 링크나 토큰으로 최신 요약을 읽기만 한다(open).
 */
export interface StudioLinkApi {
  /** 서버가 링크 공유를 알리는지. 아니면 링크 칸을 보이지 않는다. */
  enabled(): Promise<boolean>;
  state(packId: string): Promise<StudioLinkState>;
  /** 링크가 없으면 만들고, 있으면 그 링크에 최신 내용을 다시 올린다(주소는 그대로). */
  publish(packId: string): Promise<StudioLinkState>;
  /** 옛 링크를 취소하고 새 주소를 만든다. */
  rotate(packId: string): Promise<StudioLinkState>;
  revoke(packId: string): Promise<StudioLinkState>;
  /** 붙여 넣은 링크 주소(또는 토큰)로 최신 요약을 연다. 형식이 틀리거나 취소됐으면 오류. */
  open(input: string): Promise<StudioLinkOpenResponse>;
}
/** 팀 작품 목록 거르기·정렬(GET /v1/workspaces/:id/works 쿼리). assignee 는 계정 id·'none'(담당자 없음)·'me'(나). */
export interface StudioWorkspaceWorksQuery { assignee?: string; status?: WorkspaceWorkStatus; sort?: 'updated' | 'title' }
/** 새 워크스페이스. invites 는 만들자마자 보낼 초대, packIds 는 팀으로 옮길 이 기기의 내 작품. */
export interface StudioWorkspaceCreateInput {
  name: string; logoUrl?: string; invites?: { emails: string[]; role: WorkspaceRole }; packIds?: string[];
}
/** 만든 결과. 옮기지 못한 작품은 failed 에 사유와 함께 남고, 워크스페이스는 그대로 만들어진다. */
export interface StudioWorkspaceCreated {
  workspace: WorkspaceSummary; skipped: WorkspaceInviteResponse['skipped']; works: WorkspaceWork[]; failed: { packId: string; message: string }[];
}
/** 팀 작품을 이 기기 보관함에 맞춘 결과. added 는 새로 받은 작품, updated 는 최신 리비전을 받은 작품(작품 id). */
export interface StudioWorkspaceSync {
  added: string[]; updated: string[];
  /** 같은 id 의 다른 작품이 이 기기에 있거나(id_in_use) 받다가 실패한(failed) 팀 작품. */
  skipped: { workId: string; packId: string; reason: 'id_in_use' | 'failed'; message?: string }[];
}
/** 지금 보고 있는 노드('<section>:<id>', 예 episode:ep3)와 고치는 중인지. */
export interface StudioPresenceFocus { node?: string; editing: boolean }
/** 하트비트 한 번. since 를 주면 그 시각 뒤의 알림만 받는다. */
export interface StudioPresenceInput extends StudioPresenceFocus { since?: number }
/**
 * 접속 표시 응답. locked 는 editing=true 로 잡으려던 노드를 남이 이미 잡고 있었을 때(서버 409 node_locked)의 잡은 사람이고,
 * 그때 peers·locks·events 는 내 잠금을 그대로 둔 채 다시 읽은 값이다.
 */
/** 하트비트를 멈추는 함수. poke 는 다음 틱을 기다리지 않고 바로 보낸다(고른 노드가 바뀌었을 때 잠금을 곧바로 잡거나 풀게). */
export type StudioPresenceStop = (() => void) & { readonly poke?: () => void };
export type StudioPresence = WorkPresenceResponse & { workId: string; locked?: { node: string; by: string; name: string } };
/**
 * 워크스페이스(팀, core sync/workspace.ts). 서버가 features 에 workspace 를 알릴 때만 enabled() 가 true 다.
 * 팀 작품은 작품 단위 공유(StudioShareApi)와 같은 묶음 경로로 이 기기 보관함에 들이고(sync), 저장하면 같은 길로 올린다.
 * 관리 행위(초대·역할·내보내기·공개 범위·담당자·상태)는 서버가 관리자인지 다시 본다.
 */
export interface StudioWorkspaceApi {
  enabled(): Promise<boolean>;
  list(): Promise<WorkspaceSummary[]>;
  /** 만들고, 초대를 보내고, 고른 내 작품을 팀으로 옮긴 뒤 그 워크스페이스를 지금 작업공간으로 정한다. */
  create(input: StudioWorkspaceCreateInput): Promise<StudioWorkspaceCreated>;
  get(id: string): Promise<WorkspaceDetail>;
  rename(id: string, name: string): Promise<WorkspaceDetail>;
  /** 팀 로고(https 주소). null 이면 지운다. */
  setLogo(id: string, logoUrl: string | null): Promise<WorkspaceDetail>;
  invite(id: string, emails: string[], role: WorkspaceRole): Promise<WorkspaceInviteResponse>;
  /** 새 링크·새 기한으로 다시 보낸다. role 을 주면 역할도 바꾼다. */
  resendInvite(id: string, inviteId: string, role?: WorkspaceRole): Promise<WorkspaceDetail>;
  cancelInvite(id: string, inviteId: string): Promise<WorkspaceDetail>;
  members(id: string): Promise<WorkspaceMember[]>;
  setRole(id: string, accountId: string, role: WorkspaceRole): Promise<WorkspaceDetail>;
  /** 멤버를 내보낸다. 나 자신을 내보내 더 볼 수 없으면 null. */
  removeMember(id: string, accountId: string): Promise<WorkspaceDetail | null>;
  /** 이 워크스페이스에서 나간다. 지금 작업공간이었으면 개인으로 돌아간다. */
  leave(id: string): Promise<void>;
  works(id: string, query?: StudioWorkspaceWorksQuery): Promise<WorkspaceWork[]>;
  /** 팀 작품 목록을 보고 아직 없는 작품은 받아 들이고, 서버 리비전이 앞선 작품은 최신본을 받는다(받기 전 백업). */
  sync(id: string): Promise<StudioWorkspaceSync>;
  /** 이 기기의 내 작품을 팀으로 옮긴다. 아직 공유 작품이 아니면 먼저 올린다. */
  addWork(id: string, packId: string, visibility?: WorkVisibility): Promise<WorkspaceWork[]>;
  /** 팀 작품을 개인 공유 작품으로 되돌린다(소유자만). */
  removeWork(id: string, workId: string): Promise<WorkspaceWork[]>;
  /** 담당자·진행 상태(관리자만). assigneeAccountId null 은 담당자 비우기. */
  setWork(id: string, workId: string, change: { assigneeAccountId?: string | null; status?: 'draft' | 'review' }): Promise<WorkspaceWork[]>;
  /** 팀 작품의 공개 범위(소유자·팀 관리자만). */
  setVisibility(workId: string, visibility: WorkVisibility): Promise<WorkShareDetail>;
  requests(id: string): Promise<WorkEditRequest[]>;
  createRequest(id: string, workId: string, kind: WorkEditRequestKind): Promise<WorkEditRequest>;
  decide(id: string, requestId: string, decision: 'approve' | 'decline', grant?: 'work' | 'workspace'): Promise<WorkEditRequest>;
  activity(id: string): Promise<WorkspaceActivity[]>;
  /** 초대 토큰(메일 링크의 # 뒤)으로 들어간다. 들어간 워크스페이스를 지금 작업공간으로 정한다. */
  accept(token: string): Promise<WorkspaceSummary>;
  decline(token: string): Promise<void>;
  /** 하트비트 한 번(작품을 연 동안). 이 기기의 작품이 공유·팀 작품이 아니거나 서버가 접속 표시를 끈 상태면 null. */
  presence(packId: string, input: StudioPresenceInput): Promise<StudioPresence | null>;
  /**
   * 작품을 연 동안 WORK_PRESENCE_INTERVAL_MS 마다 하트비트를 보내고 응답을 넘긴다(창이 보일 때만). 멈추는 함수를 돌려주고,
   * 멈출 때 고치는 중이었으면 잠금을 푸는 하트비트를 한 번 보낸다. 렌더러 쪽 구현만 둔다(메인·원격은 presence 를 쓴다).
   */
  onPresence?(packId: string, focus: () => StudioPresenceFocus, listener: (presence: StudioPresence) => void): StudioPresenceStop;
  /** 마지막으로 고른 작업공간(워크스페이스 id, 개인이면 null). 그 사이 나갔거나 사라졌으면 null 로 되돌린다. */
  current(): Promise<string | null>;
  setCurrent(id: string | null): Promise<void>;
}
/** Studio 작업 화면의 탭. 미리보기 탭은 옛 "플레이" 를 대신한다. */
export const STUDIO_TABS = ['flow', 'canvas', 'preview', 'assets', 'docs'] as const;
export type StudioTab = typeof STUDIO_TABS[number];
/**
 * 작품 하나의 작업 상태: 흐름 노드 좌표·캔버스 타일 위치·탭 배치. 팩 폴더 밖 데스크톱 파일에 두고
 * pack.json·서명 대상 파일에는 넣지 않는다. 키는 노드·타일 id 다.
 */
export interface StudioLayout {
  nodes: Record<string, { x: number; y: number }>;
  canvas: Record<string, { dx: number; dy: number }>;
  tabs: StudioTab[];
  active?: StudioTab;
  /**
   * 그림 버전(그리기 대상별). 키는 studioDrawTargetKey 값이다. versions 는 팩 안 그림 경로(오래된 것부터)이고
   * chosen 은 작가가 고른 버전이다. 다시 그려도 이전 경로는 남는다. 팩 스키마는 바꾸지 않는다.
   */
  images?: Record<string, StudioImageVersions>;
}
export interface StudioImageVersions { versions: string[]; chosen?: string }
/** AI 플레이: 데스크톱 엔진이 연결한 모델로 독자 턴을 만들어 미리보기 대화를 돌린다. */
export interface StudioPlayInput {
  runId: string;
  packId: string;
  provider: ChatProviderId;
  characterId?: string;
  maxTurns: number;
  /**
   * 미리보기 대화(작가가 직접 말 걸기). 있으면 독자 턴을 만들지 않고 이 글을 보내 한 턴만 돌린다.
   * 같은 runId 로 다시 부르면 같은 대화에 이어지고, cancelPlay(runId) 가 그 대화를 닫는다.
   */
  reader?: string;
}
export interface StudioPlayTurn {
  /** AI 가 독자로서 보낸 글 */
  reader: string;
  reply: string;
  /** 이 턴이 끝났을 때의 회차(스토리) */
  episodeId?: string;
  /** 이 턴이 바꾼 상태값 */
  variables?: Record<string, number>;
}
/** 내보내기: 팩 파일 .ocpack, 원고 .docx, 이미지 묶음 .zip, ALTR World 게임 .world.json(segye.world/1) */
export type StudioExportFormat = 'ocpack' | 'docx' | 'zip' | 'world';
export interface StudioExport { format: StudioExportFormat; name: string; bytes: Uint8Array }
/** 팩의 World 게임 초안(world/world.json). 없으면 world 가 없다. */
export interface StudioWorldDraft { world?: unknown }
/** 초안 저장 결과. 검사를 통과한 문서만 저장하고(ok) 저장한 정규화 문서를 돌려준다. 통과하지 못하면 저장하지 않고 오류를 돌려준다. */
export type StudioWorldDraftSave =
  | { ok: true; world: unknown }
  | { ok: false; errors: { path: string; code: string; message: string }[] };
/** Studio 채팅 한 턴의 입력. input 은 대기열에서 붙은 글이 먼저, 보낸 글이 끝이다. */
export interface StudioChatInput {
  runId: string;
  packId: string;
  provider: ChatProviderId;
  input: string[];
  /** 붙인 맥락 칩의 이름 */
  context: string[];
  plan: boolean;
  /** 생각 깊이. 없으면 normal 이다. fast 는 짧게, deep 은 더 깊게 생각하라고 모델에 전한다. */
  depth?: StudioChatDepth;
}
/** 채팅 생각 깊이 */
export const STUDIO_CHAT_DEPTHS = ['fast', 'normal', 'deep'] as const;
export type StudioChatDepth = (typeof STUDIO_CHAT_DEPTHS)[number];
/** 턴이 밟은 일. 화면이 자기 언어로 적는다. */
export type StudioChatStep = 'read' | 'edit' | 'draw';
/** 화면이 띄울 질문 카드 종류 */
export type StudioChatQuestion = 'scope' | 'redraw';
/**
 * 채팅이 고친 값 하나. path 는 팩 안 자리다: characters/<id>/<persona|speech|greeting|scenario>, episodes/<id>/<title|goal|body|advanceWhen>,
 * scenes/<id>/header, lore/<id>/content, variables/<id>/label, arcs/<인물 id>/<단계 id>/text.
 * characterId·field 는 인물 세 칸을 고쳤을 때만 함께 온다(옛 화면 호환).
 */
export interface StudioChatChange {
  /** 없으면 characters/<characterId>/<field> 다(studioChangePath). */
  path?: string;
  characterId?: string;
  field?: 'persona' | 'speech' | 'greeting';
  before: string;
  after: string;
}
export interface StudioChatReply {
  steps: StudioChatStep[];
  /** 모델의 답. 비면 화면이 기본 완료 문구를 쓴다. */
  answer: string;
  questions?: StudioChatQuestion[];
  /** 유료 단계(그림)를 돌리기 전에 받을 승인 */
  approve?: { count: number; credits: number };
  changes?: StudioChatChange[];
  /** 이 턴이 그려 팩에 넣은 그림(팩 안 경로) */
  images?: string[];
  /** 공급자가 알려 준 토큰 사용량. 없으면 화면이 대화 길이로 추정한다. */
  usage?: { inputTokens: number; outputTokens: number };
}
/** 채팅 턴의 단계 진행: steps 는 이 턴이 밟을 단계 전체, current 는 지금 단계 번호(0부터). */
export interface StudioChatStepEvent { runId: string; steps: StudioChatStep[]; current: number }
/** 그림 한 장 그리기. prompt 로 연결한 공급자의 그림 도구를 불러 팩 assets 에 넣는다. */
export interface StudioDrawInput {
  runId: string; packId: string; provider: ChatProviderId; prompt: string;
  /** 무엇을 그리는지. 있으면 그린 그림을 그 대상의 버전 목록(StudioLayout.images)에 쌓는다. */
  target?: StudioDrawTarget;
  /** 화풍(예: 작품의 장면 화풍). 그리기 입력에 함께 실린다. */
  style?: string;
  /** 비율. 그리기 입력에 함께 실린다. */
  aspect?: StudioDrawAspect;
}
export const STUDIO_DRAW_ASPECTS = ['1:1', '3:4', '4:3', '2:3', '3:2', '9:16', '16:9'] as const;
export type StudioDrawAspect = typeof STUDIO_DRAW_ASPECTS[number];
/** 그리기 대상: 인물(표정이 있으면 그 표정), 표지, 장면(회차). */
export type StudioDrawTarget =
  | { kind: 'character'; id: string; expression?: string }
  | { kind: 'cover' }
  | { kind: 'scene'; id: string };
/** 그림 버전 목록(StudioLayout.images)의 키. */
export function studioDrawTargetKey(target: StudioDrawTarget): string {
  if (target.kind === 'cover') return 'cover';
  if (target.kind === 'scene') return 'scenes/' + target.id;
  return 'characters/' + target.id + (target.expression ? '/' + target.expression : '');
}
/** 버전 되돌리기 목록의 항목: 원격 저장 직전 값 기록 하나. 최근 것부터 온다. */
export interface StudioSnapshotInfo { id: string; at: string; section: StudioEdit['section'] }
export interface StudioEditor {
  create(input: DraftInput): Promise<string>;
  /**
   * 이미 있는 작품(빈 틀로 먼저 만든 것)을 초안으로 채운다. create 와 같은 초안을 같은 id 로 다시 만들어 바꿔 넣고,
   * 작가가 올려 둔 그림(assets)은 옮긴다. 만들기를 누르면 빈 작품으로 먼저 이동하고 초안은 작업 화면에서 채운다.
   */
  fill?(id: string, input: DraftInput): Promise<void>;
  /** 없으면 고칠 수 있다고 본다. 고칠 수 없으면 저장·고치기 화면 대신 읽기 전용으로 연다. */
  access?(id: string): Promise<StudioAccess>;
  revise?(id: string, characterId: string, provider: ChatProviderId, messages: DraftMessage[]): Promise<DraftRevision>;
  save(id: string, edit: StudioEdit): Promise<void>;
  assets(id: string): Promise<string[]>;
  importImage?(id: string, dataUrl: string): Promise<string>;
  bundle(id: string): Promise<Uint8Array>;
  /** 작업 상태. 저장된 적이 없으면 null. */
  layout?(id: string): Promise<StudioLayout | null>;
  saveLayout?(id: string, layout: StudioLayout): Promise<void>;
  /** AI 플레이. 멈추거나 maxTurns 에 닿으면 지나간 턴을 돌려준다. */
  play?(input: StudioPlayInput): Promise<StudioPlayTurn[]>;
  cancelPlay?(runId: string): Promise<void>;
  /**
   * 내보내기. ocpack 은 bundle 과 같은 바이트다.
   * world 는 화면이 고친 세계 문서를 함께 받는다(없으면 팩의 world/world.json 초안·변환 결과). 받은 문서는 main 이 다시 검사하고,
   * 등급을 고르지 않았거나 오류가 있으면 바이트 없이 거절한다.
   */
  exportFile?(id: string, format: StudioExportFormat, world?: unknown): Promise<StudioExport>;
  /** 팩의 World 게임 초안(world/world.json, 에이전트 write_world 나 편집기가 저장한 것)을 읽는다. 읽을 수 없는 파일이면 던진다. */
  worldDraft?(id: string): Promise<StudioWorldDraft>;
  /** 편집기 문서를 World 게임 초안으로 저장한다. 저장본을 prev 로 엔진 키를 잇고, 검사를 통과한 문서만 쓴다(write_world 와 같은 규칙). */
  saveWorldDraft?(id: string, world: unknown): Promise<StudioWorldDraftSave>;
  /** Studio 채팅 한 턴. 연결한 모델로 작품을 고치고, 바꾼 값은 changes 로 돌려준다(팩에 쓰는 일은 화면이 한다). */
  chat?(input: StudioChatInput): Promise<StudioChatReply>;
  cancelChat?(runId: string): Promise<void>;
  /** 채팅 턴 단계 진행을 듣는다. 끊는 함수를 돌려준다. */
  onChatStep?(listener: (event: StudioChatStepEvent) => void): () => void;
  /** 그림을 그려 팩 assets 에 넣고 그 경로를 돌려준다. 공급자가 못 그리면 그 이유로 실패한다. */
  draw?(input: StudioDrawInput): Promise<string>;
  cancelDraw?(runId: string): Promise<void>;
  /** Studio 홈 예시 그리드에 보일 예시·번들 팩 id. 이 기기에 설치된 것만 돌려준다. */
  examples?(): Promise<string[]>;
  /** 버전 되돌리기: 원격 저장 직전 값 기록, 최근 것부터. */
  snapshots?(id: string): Promise<StudioSnapshotInfo[]>;
  /**
   * 그 기록의 값으로 되돌린다(지금 값을 previous 로 하는 같은 저장 검사). 되돌리기 직전 값도 새 기록으로 남아
   * 되돌리기를 다시 되돌릴 수 있다. 없는 기록이면 실패한다.
   */
  restoreSnapshot?(id: string, snapshotId: string): Promise<void>;
}

import type { ToolDef } from '../connectors/types.ts';

export interface RemoteMcpGrant { url: string; serverId: string; accountId?: string; tools: ToolDef[] }
export type PackAccessMode = 'once' | 'credits' | 'free';

export interface ReferenceMeta {
  id: string;
  scope: string;
  kind: 'pdf' | 'docx' | 'txt' | 'md' | 'image' | 'link';
  coverEligible?: boolean;
  title: string;
  pages?: { n: number; chars: number; imageOnly: boolean }[];
  bytes: number;
  importedAt: number;
  sourceUrl?: string;
}

export interface InstalledPlugin {
  name?: string;
  installation?: import('./management.ts').PluginInstallation;
  imageTools?: string[];
  runsOn?: PluginManifestDevices;
  id: string;
  command?: string;
  version: string;
  dir: string;
  trust: TrustLevel;
  kind: PluginKind;
  enabled: boolean;
  granted: PluginPermissions;
  installedAt: number;
  entitlementKid?: string;
  scope?: PluginInstallScope;
  remoteMcp?: RemoteMcpGrant;
}
export interface PluginInstallScope { provider?: ProviderId; packId?: string; publicationCheck?: boolean; useRemoteAccount?: boolean }
export type InstalledPluginView = Pick<InstalledPlugin, 'id' | 'version' | 'trust' | 'granted' | 'kind'>;
type PluginManifestDevices = import('@brnd-corp/altr-plugin-api').RunsOn[];

export type ChatBilling =
  | { mode: 'credits'; provider: ChatProviderId; capKrw: number; reapprove?: boolean }
  | { mode: 'once' | 'free' };
export interface ChatPluginMenu {
  mobileQuotes?: { provider: ChatProviderId; chargeKrw: number }[];
  /** 이 대화가 승인한 이용 방식. credits 면 provider 와 capKrw 안에서만 턴을 예약한다. */
  billing?: ChatBilling;
  connection: ChatProviderId;
  connected: boolean;
  tools: { id: string; command: string; name: string; cost: CostClass; mobile?: boolean; estimateKrw?: number }[];
  /** 읽지 못해 메뉴에서 뺀 대화 플러그인 안내. 대화를 막지 않는다. */
  warnings?: string[];
}
export interface PackPreviewInput {
  runId: string;
  packId: string;
  characterId: string;
  provider: ChatProviderId;
  turns: 4 | 12;
}
export interface PackPreviewTurn {
  title: string;
  prompt: string;
  reply: string;
  memories: number;
  warning?: string;
}
export interface PluginPlanInput {
  testManifest?: import('@brnd-corp/altr-plugin-api').PluginManifest;
  imageTool?: string;
  projectId?: string;
  sceneId?: string;
  cover?: CoverOptions;
  text: string;
  mentions: string[];
  refs: string[];
  connection: ProviderId;
  packId?: string;
  chat?: { conversationId: string; pluginId: string };
}

export type MediaKind = 'music' | 'tts' | 'sfx';
export const MUSIC_ENGINES = ['elevenlabs', 'minimax', 'stable-audio'] as const;
export type MusicEngine = typeof MUSIC_ENGINES[number];
export interface MediaQuote {
  kind: MediaKind;
  model: string;
  rounding: number;
  provider: string;
  apiCost: number;
  serviceFee: number;
  total: number;
}
export interface MediaInput {
  kind: MediaKind;
  musicEngine?: MusicEngine;
  text: string;
  conversationId?: string;
  projectId?: string;
  durationSeconds?: number;
  loop?: boolean;
}
export interface MediaOrder extends MediaInput {
  quote: MediaQuote;
  idempotencyKey: string;
}

export const PLUGIN_IPC_CHANNEL = 'opencharacter:plugins' as const;
export interface PluginIpcError { code: string; message: string; retryable?: boolean }
export type McpInstallSource = { mcpUrl: string; tools?: string[]; anonymous?: boolean } | { localCommand: string; args: string[]; tools: string[] };
export type InstallSource = { market: string } | { file: string } | { skillUrl: string } | { skillFile: 'folder' | 'skill' } | McpInstallSource;
export interface PluginConnections {
  providers(): Promise<{ name: string; url: string; connected: boolean; oauthSetup?: string }[]>;
  login(url: string): Promise<void>;
  probe(url: string, apiKey?: string, anonymous?: boolean): Promise<{ name: string; description: string; inputSchema?: ToolDef['inputSchema']; effect?: 'read' | 'write' | 'delete' }[]>;
  /** 서비스 커넥터 카탈로그와 연결 상태. 데스크톱이 아닌 곳은 빈 목록. */
  connectors(): Promise<ServiceConnectorStatus[]>;
  /** 커넥터 연결을 끊는다(가능하면 서버에서 해지한 뒤 이 기기의 토큰을 지운다). */
  disconnect(id: string): Promise<void>;
  /** 동의 화면용 정보(이름·접속 호스트·계정·권한). 외부 호출·토큰 없음. */
  previewConnector(id: string): Promise<ServiceConnectorPreview>;
  /** 로그인 → 도구 확인 → 설치를 한 번에. 오류 코드: keychain_required, state_mismatch, sign_in_canceled, sign_in_timeout. */
  connectConnector(id: string): Promise<ServiceConnectorConnectResult>;
}
export interface SkillFileFinding { path: string; script: boolean; warnings: string[] }
export interface InstallTarget { pluginId: string; version: string; digest: string; trust: TrustLevel; remoteMcp?: RemoteMcpGrant; skillReviewDigest?: string }
export interface InstallPreview extends Omit<Listing, 'trust'> {
  skillFiles?: SkillFileFinding[];
  trust: TrustLevel;
  permissions: PluginPermissions;
  danger: DangerFinding[];
  target: InstallTarget;
}
export type PluginAction =
  | { type: 'refs-import'; path: string; scope: string }
  | { type: 'refs-list'; scope: string }
  | { type: 'author-register'; input: RegisterInput }
  | { type: 'author-excerpt-id'; packId: string; target: WorkExcerpt; characterId?: string }
  | { type: 'author-ledger'; period: string }
  | { type: 'author-selling-count' }
  | { type: 'author-step-up'; request: StepUpRequest };
/** 판매·정산 인증. sell_start: 첫 판매 시작, phone_change: 묶인 번호 바꾸기, payout: 정산 계좌(Stripe Connect) 연결. */
export type StepUpPurpose = 'sell_start' | 'phone_change' | 'payout';
export type StepUpRequest =
  | { action: 'phone-start'; phone: string }
  | { action: 'phone-check'; phone: string; code: string; purpose: StepUpPurpose }
  | { action: 'email-start'; purpose: StepUpPurpose }
  | { action: 'email-check'; code: string; purpose: StepUpPurpose };
/** 확인 단계는 남은 단계(pending)나 완료를 돌려준다. 완료면 번호가 계정에 묶인다. */
export type StepUpReply = { sent: true } | { complete: true } | { complete: false; pending: 'sms' | 'email' };
export type PluginIpcCommand =
  | PluginAction
  | { type: 'mcp-providers' }
  | { type: 'mcp-login'; url: string }
  | { type: 'mcp-probe'; url: string; apiKey?: string; anonymous?: boolean }
  | { type: 'mcp-connectors' }
  | { type: 'mcp-disconnect'; id: string }
  | { type: 'mcp-connector-preview' | 'mcp-connector-connect'; id: string }
  | { type: 'pack-preview'; input: PackPreviewInput }
  | { type: 'cancel-pack-preview'; runId: string }
  | { type: 'pack-market'; adult?: boolean }
  | { type: 'pack-listing'; id: string; by: 'pack' | 'product' }
  | { type: 'start-pack-chat'; pluginId: string; mode: PackAccessMode; provider: ChatProviderId; characterId?: string; maxKrw?: number; greeting?: number }
  | { type: 'media-quote'; input: MediaInput }
  | { type: 'media-generate'; input: MediaOrder }
  | { type: 'wallet' }
  | { type: 'author-summary'; period: string }
  | { type: 'author-connect' }
  | { type: 'author-connect-onboard'; residenceCountry: string }
  | { type: 'author-payouts' }
  | { type: 'work-review'; pluginId: string; stars: number }
  | { type: 'save-cover'; receiptId: string }
  | { type: 'checkout'; order: CheckoutOrder; key: string }
  | { type: 'inspect'; src: InstallSource }
  | { type: 'market'; query?: { query?: string; adult?: boolean } }
  | { type: 'detail'; id: string }
  | { type: 'review'; id: string; rating: number; body: string }
  | { type: 'link-install'; id: string; accountKey: string }
  | { type: 'install'; src: InstallSource; consent: PluginPermissions; target: InstallTarget; scope?: PluginInstallScope }
  | { type: 'list' }
  | { type: 'set-enabled'; id: string; on: boolean }
  | { type: 'revoke'; id: string; perms: Partial<PluginPermissions> }
  | { type: 'remove'; id: string }
  | { type: 'chat-tools'; conversationId: string }
  | { type: 'plan'; input: PluginPlanInput }
  | { type: 'run'; plan: Plan; approved: ApprovedStepId[] }
  | { type: 'cancel'; runId: string }
  | { type: 'approval'; response: ApprovalResponse };
export type PluginIpcEvent =
  | { type: 'first-use' }
  | { type: 'run'; event: RunEvent & { runId: string } }
  | { type: 'error'; error: PluginIpcError }
  | { type: 'signed-out' }
  /** 서버가 24시간 시장 변경 잠금으로 요청한 시장을 무시했다. */
  | { type: 'market-locked'; requested: Market; applied: Market; until: string }
  /** Studio 채팅 턴이 단계 하나를 시작했다(계획 진행 카드). */
  | { type: 'studio-chat-step'; event: StudioChatStepEvent };

export type WorkExcerpt = 'character'|'world'|'prose'|'style';
export interface RegisterInput {
  inspectOnly?: boolean;
  excerpt?: WorkExcerpt;
  characterId?: string;
  manifest: unknown;
  localPackId?: string;
  originConfirmed: boolean;
  legacyDraftConfirmed?: boolean;
  licenseConfirmed?: boolean;
  adultConfirmed?: boolean;
  /** Studio 게시: manifest 의 author.id 대신 이 기기에 로그인한 마켓 계정으로 올린다. */
  authorFromAccount?: boolean;
  /** Legacy client fields. The server records the authenticated actor and its own time. */
  originConfirmedBy?: string;
  confirmedAt?: number;
}

/** d17: 매출(grossKrw)에서 PG 수수료 → 플랫폼 수수료 → 원작 로열티를 뗀 나머지가 작가 몫이다. 수수료 항목은 밀리원. */
export interface AuthorSummary {
  currency?: import('../market/currency.ts').Currency;
  grossKrw: number;
  earnedMilliwon: number;
  pgFeeMilliwon?: number;
  platformFeeMilliwon?: number;
  royaltyMilliwon?: number;
  newReviews: number;
  works: { id: string; title: string; adult: boolean; ageRating?: Rating; skillCommand?: string; purchaseCount: number; creditTurns: number;
    rating: number | null; earnedMilliwon: number; grossKrw?: number; newReviews?: number;
    pgFeeMilliwon?: number; platformFeeMilliwon?: number; royaltyMilliwon?: number }[];
  /** rail 이 none 이거나 accruing 이면 scheduledFor 를 두지 않는다(지급 시점을 약속하지 않는다). */
  payout: { status: PayoutStatus; amountKrw: number; carryMilliwon: number;
    scheduledFor?: string; bankLabel: string | null; accountLast4: string | null; withholdingBps: number | null;
    /** settle 이 쓰는 최소 지급액(그 통화 단위). 플래그 off 면 PAYOUT_MINIMUM 상수다. */
    minimum?: number;
    connect?: AuthorConnect };
}
export type PayoutStatus = 'scheduled' | 'requested' | 'held' | 'carried' | 'empty' | 'accruing' | 'transferring' | 'transferred' | 'paid' | 'failed';
export type AuthorConnectState = 'none' | 'pending' | 'needs_info' | 'ready' | 'unsupported_country' | 'locked';
/** enabled: 서버 지급 플래그(OC_CONNECT_PAYOUTS)가 test·live 인지. false 면 화면은 지급 계정 패널·상태줄을 그리지 않는다. */
export interface AuthorConnect { enabled: boolean; state: AuthorConnectState; rail: PayoutRailKind; railReason: PayoutRailReason; residenceCountry?: string; failureCode?: string }
/** 409 payout_country_unsupported 는 오류가 아니라 화면이 분기할 값으로 돌려준다. */
export type AuthorConnectOnboardResult = { url: string } | { refused: 'payout_country_unsupported' };
export interface AuthorPayoutRow { period: string; amount: number; currency: import('../market/currency.ts').Currency; status: PayoutStatus;
  rail: PayoutRailKind; railReason: PayoutRailReason | null; failureCode: string | null }

/**
 * 앱이 마켓 서버에 보내는 결제 요청. 1회 구매는 '설치하거나 내려받으면 청약철회가 제한된다' 고지를
 * 확인했다는 표시(withdrawalAck)를 함께 보낸다. 크레딧 충전은 대상이 아니다.
 * 서버는 확인 시각을 purchases.withdrawal_ack_at 에 남기고, 멱등 지문에는 넣지 않는다.
 */
export type CheckoutOrder = Exclude<CheckoutRequest, { kind: 'once' }>
  | (Extract<CheckoutRequest, { kind: 'once' }> & { withdrawalAck?: true });

export type StoryPreviewTarget = { episodeId: string } | { sceneId: string };
/** noMarket: 운영 마켓 오리진이 없는 빌드(개발·e2e). 로그인 관문을 띄우지 않는다. */
export type HostedAuthStatus = { signedIn: false; noMarket?: true } | { signedIn: true; email: string; accountId: string };
export interface HostedAuth {
  status(): Promise<HostedAuthStatus>;
  start(email: string, locale: string): Promise<void>;
  /** consent 는 가입 동의다. 새 계정은 동의 없이 만들지 않고(consent_required), 기록 없는 기존 계정은 받은 동의를 기록한다. */
  verify(email: string, code: string, consent?: SignupConsent): Promise<void>;
  logout(): Promise<void>;
  /** 서버가 Google 로그인을 켰는지. 없거나 false 면 Google 버튼을 숨긴다. */
  googleAvailable?(): Promise<boolean>;
  /** 브라우저로 Google 로그인을 열고 끝나면 로그인 상태가 된다. 새 계정은 consent 가 있어야 만든다. */
  google?(consent?: SignupConsent): Promise<void | { emailCode: string }>;
  /** 진행 중인 Google 로그인을 멈춘다(google 이 google_canceled 로 끝난다). */
  googleCancel?(): Promise<void>;
  /**
   * 리디렉션 흐름(웹): google() 은 페이지를 떠나고, 돌아온 뒤 로그인 화면이 이것으로 결과를 받는다.
   * 돌아온 콜백이 없으면 null. 있으면 google() 과 같은 결과(로그인 완료 또는 emailCode)이거나 같은 오류 코드로 실패한다.
   * consented 는 떠나기 전 이 탭에서 받은 동의를 기다리던 기록에서 확인했다는 뜻이다(화면이 그때만 동의 체크를 되살린다).
   */
  googleResume?(): Promise<null | void | { emailCode: string; consented?: boolean }>;
  /**
   * Sign in with Apple. 서버가 이 플랫폼에서 켰는지. 없거나 false 면 Apple 버튼을 숨긴다.
   * 데스크톱은 아직 두지 않는다(버튼이 보이지 않는다).
   */
  appleAvailable?(): Promise<boolean>;
  /** Apple 로그인을 연다(웹은 Apple 로 떠난다). 결과는 google() 과 같다. 사용자가 그만두면 apple_canceled 로 끝난다. */
  apple?(consent?: SignupConsent): Promise<void | { emailCode: string }>;
  /** 리디렉션 흐름(웹): Apple 에서 돌아온 콜백을 마무리한다. 돌아온 콜백이 없으면 null. 결과는 googleResume 과 같다. */
  appleResume?(): Promise<null | void | { emailCode: string; consented?: boolean }>;
  /** 세션이 끊겨(갱신 실패) 로그아웃됐을 때 부른다. */
  onSignedOut?(listener: () => void): () => void;
}

export interface PluginApi {
  hostedAuth?: HostedAuth;
  startStoryPreview?(packId: string, target: StoryPreviewTarget, provider: ChatProviderId): Promise<string>;
  draftPreviewUrl?(): Promise<string | null>;
  saveBillingAccount?(pluginId: string, input: Omit<BillingAccount, 'asOf'>): Promise<BillingAccount>;
  editor?: StudioEditor;
  /** 작품 단위 공유. 서버가 features 에 share 를 알릴 때만 state().enabled 가 true 다. */
  share?: StudioShareApi;
  /** Studio 작업 공유 링크(보기 전용). 서버가 features 에 studio-link 를 알릴 때만 state().enabled 가 true 다. */
  link?: StudioLinkApi;
  /** 워크스페이스(팀). 서버가 features 에 workspace 를 알릴 때만 enabled() 가 true 다. */
  workspace?: StudioWorkspaceApi;
  management?: import('./management.ts').PluginManagement;
  host?: 'desktop';
  runHistory?(): Promise<PluginRunSummary[]>;
  connections?: PluginConnections;
  authorSummary?(period: string): Promise<AuthorSummary>;
  authorConnect?(): Promise<AuthorConnect>;
  authorConnectOnboard?(residenceCountry: string): Promise<AuthorConnectOnboardResult>;
  authorPayouts?(): Promise<AuthorPayoutRow[]>;
  reviewWork?(pluginId: string, stars: number): Promise<void>;
  audio?: PackAudioApi;
  preview?: { run(input: PackPreviewInput): Promise<PackPreviewTurn[]>; cancel(runId: string): Promise<void> };
  packMarket?(adult?: boolean): Promise<PackListing[]>;
  packListing?(id: string, by: 'pack' | 'product'): Promise<PackListing | null>;
  /** greeting: 고른 시작 세트 번호(0 = 기본 첫인사). 1 이상이면 열어 둔 대화를 잇지 않고 그 시작 세트로 새 대화를 연다. */
  startPackChat?(pluginId: string, mode: PackAccessMode, provider: ChatProviderId, characterId?: string, maxKrw?: number, greeting?: number): Promise<PackChatView>;
  mediaQuote?(input: MediaInput): Promise<MediaOrder>;
  projectTools?: {
    disabled(projectId: string, legacyDisabled?: string[]): Promise<string[]>;
    setEnabled(projectId: string, command: string, enabled: boolean): Promise<string[]>;
  };
  mediaGenerate?(input: MediaOrder): Promise<{ audio: string }>;
  chatTools?(conversationId: string): Promise<ChatPluginMenu>;
  checkout?(order: CheckoutOrder, key: string): Promise<string>;
  saveCover?(receiptId: string): Promise<string | null>;
  wallet?(): Promise<{
    localOnly?: true;
    remoteUnavailable?: true;
    balance: number; monthlySpend: number; monthlyCreditTurns?: number; purchases: string[];
    usage: { id: string; at: number; pluginId: string; tool: string; model?: string | null; subscription?: 'chatgpt' | 'grok' | 'claude';
      apiCost: number; serviceFee: number; rounding?: number; packFee: number; total: number; coverAvailable?: true }[];
    topups: { id: string; at: number; amount: number }[];
    /** 커뮤니티 후원 차감(tip, 음수)과 충전 환불로 되돌린 환급(tip_reversal, 양수). */
    tips?: { id: string; at: number; amount: number; reason: 'tip' | 'tip_reversal' }[];
  }>;
  market(q?: { query?: string; adult?: boolean }): Promise<Listing[]>;
  detail(id: string): Promise<Listing & { permissions: PluginPermissions; trust: TrustLevel; danger: DangerFinding[]; updateAvailable?: boolean;
    canLinkInstall?: boolean; linkAccount?: { id: string; key: string } }>;
  linkInstall?(id: string, accountKey: string): Promise<void>;
  review?(id: string, rating: number, body: string): Promise<void>;
  inspect(src: InstallSource): Promise<InstallPreview>;
  install(src: InstallSource, consent: PluginPermissions, target: InstallTarget, scope?: PluginInstallScope): Promise<InstalledPlugin>;
  list(): Promise<InstalledPlugin[]>;
  setEnabled(id: string, on: boolean): Promise<void>;
  revoke(id: string, perms: Partial<PluginPermissions>): Promise<void>;
  remove(id: string): Promise<void>;
  plan(input: PluginPlanInput): Promise<Plan>;
  run(plan: Plan, approved: ApprovedStepId[]): Promise<{ runId: string }>;
  cancel(runId: string): Promise<void>;
  answerApproval(res: ApprovalResponse): Promise<void>;
  refs: {
    import(path: string, scope: string): Promise<ReferenceMeta>;
    list(scope: string): Promise<ReferenceMeta[]>;
  };
  author: {
    excerptId?(packId: string, target: WorkExcerpt, characterId?: string): Promise<string>;
    checkWriting?(work: { id: string; text: string }): Promise<string | null>;
    sellingCount?(): Promise<number>;
    register(o: RegisterInput): Promise<{ pluginId: string; similarity?: number; keyId?:string; /** 서버가 위험 권한 때문에 관리자 검토로 넘기면 'pending_review' (HTTP 202). 서명·공개 전이다. */ status?: 'pending_review' }>;
    ledger(period: string): Promise<LedgerEntry[]>;
    /** 유료 작품 첫 게시가 step_up_required 로 거절되면 쓰는 SMS·이메일 인증. */
    stepUp?(request: StepUpRequest): Promise<StepUpReply>;
  };
  onEvent(listener: (event: RunEvent & { runId: string }) => void): () => void;
  /** 시장 변경 잠금으로 서버가 다른 시장을 적용했을 때(같은 잠금 시각에는 한 번만). */
  onMarketLocked?(listener: (lock: { requested: Market; applied: Market; until: string }) => void): () => void;
}

export interface PluginRunSummary {
  usage?: import('./management.ts').PluginUsage;
  runId: string;
  pluginId?: string;
  at: number;
  stop?: StopReason;
  steps: number;
  milliwon: number;
  tools: string[];
}

export function publicationHeaders(input: RegisterInput): Record<string, string> {
  const headers: Record<string, string> = {};
  if (input.originConfirmed === true) headers['X-Origin-Confirmed'] = '1';
  if (input.licenseConfirmed === true) headers['X-License-Confirmed'] = '1';
  if (input.adultConfirmed === true) headers['X-Adult-Confirmed'] = '1';
  return headers;
}

type PluginActions = Pick<PluginApi, 'refs' | 'author'>;

export function dispatchPluginAction(host: PluginActions, cmd: PluginAction) {
  switch (cmd.type) {
    case 'refs-import': return host.refs.import(cmd.path, cmd.scope);
    case 'refs-list': return host.refs.list(cmd.scope);
    case 'author-register': return host.author.register(cmd.input);
    case 'author-excerpt-id':
      if (!host.author.excerptId) throw new EngineMessageError('couldNotVerifyTheExcerptListing');
      return host.author.excerptId(cmd.packId, cmd.target, cmd.characterId);
    case 'author-ledger': return host.author.ledger(cmd.period);
    case 'author-selling-count':
      if (!host.author.sellingCount) throw new EngineMessageError('couldNotLoadSalesActivity');
      return host.author.sellingCount();
    case 'author-step-up':
      if (!host.author.stepUp) throw new Error('phone_verification_unavailable');
      return host.author.stepUp(cmd.request);
  }
}

export function createPluginActions(invoke: (cmd: PluginAction) => Promise<unknown>): PluginActions {
  return {
    refs: {
      import: (path, scope) => invoke({ type: 'refs-import', path, scope }) as ReturnType<PluginActions['refs']['import']>,
      list: scope => invoke({ type: 'refs-list', scope }) as Promise<ReferenceMeta[]>,
    },
    author: {
      excerptId: (packId,target,characterId) => invoke({type:'author-excerpt-id',packId,target,characterId}) as Promise<string>,
      sellingCount: () => invoke({ type: 'author-selling-count' }) as Promise<number>,
      register: input => invoke({ type: 'author-register', input }) as ReturnType<PluginActions['author']['register']>,
      ledger: period => invoke({ type: 'author-ledger', period }) as Promise<LedgerEntry[]>,
      stepUp: request => invoke({ type: 'author-step-up', request }) as Promise<StepUpReply>,
    },
  };
}
