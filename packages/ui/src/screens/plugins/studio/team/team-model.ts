// 팀 홈·설정의 순수 계산: 작품 표 거르기·정렬·개수, 공개 범위 이름, 최근 수정한 사람, 첫 방문 표시(코치마크).
import type { WorkspaceActivity, WorkspaceMember, WorkspaceWork, WorkspaceWorkStatus } from '@opencharacter/core/studio';

/** 담당자 거르기: all(전체)·none(담당자 없음)·계정 id. */
export type AssigneeFilter = 'all' | 'none' | (string & {});
export type StatusFilter = 'all' | WorkspaceWorkStatus;
export type WorkSort = 'updated' | 'title';
export interface WorkFilter { readonly assignee: AssigneeFilter; readonly status: StatusFilter; readonly sort: WorkSort }
export const NO_FILTER: WorkFilter = { assignee: 'all', status: 'all', sort: 'updated' };
export const WORK_STATUSES: readonly WorkspaceWorkStatus[] = ['draft', 'review', 'published'];

/** 담당자로 거른 작품(상태 탭 개수의 바탕). */
export function byAssignee(works: readonly WorkspaceWork[], assignee: AssigneeFilter): WorkspaceWork[] {
  if (assignee === 'all') return [...works];
  if (assignee === 'none') return works.filter(work => !work.assignee);
  return works.filter(work => work.assignee?.id === assignee);
}

/** 표에 보일 작품: 담당자·상태로 거르고 최근 수정 순(같으면 제목 순) 또는 제목 순으로 정렬한다. */
export function filterWorks(works: readonly WorkspaceWork[], filter: WorkFilter): WorkspaceWork[] {
  const shown = byAssignee(works, filter.assignee).filter(work => filter.status === 'all' || work.status === filter.status);
  const title = (a: WorkspaceWork, b: WorkspaceWork) => a.title.localeCompare(b.title, 'ko');
  return shown.sort(filter.sort === 'title' ? title : (a, b) => b.updatedAt - a.updatedAt || title(a, b));
}

/** 상태 탭 개수(전체 포함). 담당자 거르기를 먼저 적용한 목록을 넘긴다. */
export function statusCounts(works: readonly WorkspaceWork[]): Record<StatusFilter, number> {
  const counts: Record<StatusFilter, number> = { all: works.length, draft: 0, review: 0, published: 0 };
  for (const work of works) counts[work.status] += 1;
  return counts;
}

/** 담당자 거르기 선택지: 지금 작품에 있는 담당자(이름 순). */
export function assigneesOf(works: readonly WorkspaceWork[]): { id: string; name: string }[] {
  const seen = new Map<string, string>();
  for (const work of works) if (work.assignee) seen.set(work.assignee.id, work.assignee.name);
  return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

/** 공개 범위 칸: 링크가 켜졌으면 링크, 아니면 팀 전체(workspace) 또는 비공개(members). */
export function visibilityOf(work: Pick<WorkspaceWork, 'visibility' | 'link'>): 'link' | 'workspace' | 'members' {
  return work.link ? 'link' : work.visibility;
}

/** 작품마다 마지막으로 저장한 사람(활동 기록의 work_saved 중 가장 최근). 기록이 없으면 없다. */
export function lastEditors(activity: readonly WorkspaceActivity[]): Map<string, string> {
  const editors = new Map<string, { name: string; at: number }>();
  for (const item of activity) {
    if (item.kind !== 'work_saved' || !item.workId) continue;
    const seen = editors.get(item.workId);
    if (!seen || item.at > seen.at) editors.set(item.workId, { name: item.actor, at: item.at });
  }
  return new Map([...editors].map(([id, value]) => [id, value.name]));
}

/** 이 멤버를 내보내면 관리자가 한 명도 남지 않는지(그때는 버튼 대신 안내). */
export function isLastAdmin(members: readonly WorkspaceMember[], id: string): boolean {
  const admins = members.filter(member => member.kind === 'member' && member.role === 'admin');
  return admins.length === 1 && admins[0]!.id === id;
}

/** 시각을 "방금·n분 전·n시간 전·n일 전" 로 줄인다. 반환은 [문구 키, 수]. */
export function agoOf(at: number, now: number): [key: 'justNow' | 'minutesAgo' | 'hoursAgo' | 'daysAgo', count: number] {
  const minutes = Math.floor(Math.max(0, now - at) / 60_000);
  if (minutes < 1) return ['justNow', 0];
  if (minutes < 60) return ['minutesAgo', minutes];
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return ['hoursAgo', hours];
  return ['daysAgo', Math.floor(hours / 24)];
}

/** 팀 홈 첫 방문 표시(코치마크). 워크스페이스마다 한 번만 보인다. */
export const WS_ONBOARDED_PREFIX = 'altr-ws-onboarded:';
export interface FlagStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }

export function wsOnboarded(storage: FlagStorage | null | undefined, workspaceId: string): boolean {
  try { return storage?.getItem(WS_ONBOARDED_PREFIX + workspaceId) === '1'; } catch { return false; }
}

export function markWsOnboarded(storage: FlagStorage | null | undefined, workspaceId: string): void {
  try { storage?.setItem(WS_ONBOARDED_PREFIX + workspaceId, '1'); } catch { /* 저장소가 막혀도(사생활 모드) 이번 세션은 닫힌 채로 둔다 */ }
}
