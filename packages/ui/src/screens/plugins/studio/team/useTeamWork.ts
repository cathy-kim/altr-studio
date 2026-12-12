import { useCallback, useEffect, useState } from 'react';
import type { StudioWorkspaceApi, WorkspaceSummary, WorkspaceWork } from '@opencharacter/core/studio';
import { WORKSPACE_CHANGE_EVENT } from './useWorkspace.ts';

/** 지금 연 작품이 지금 작업공간(팀)의 작품일 때 그 팀과 작품 행(공개 범위·관리 가능·내 팀 역할). */
export interface TeamWork { readonly workspace: WorkspaceSummary; readonly work: WorkspaceWork }

/**
 * 작품(workId)이 지금 작업공간의 팀 작품인지 읽는다. 워크스페이스가 꺼져 있거나(OC_WORKSPACES) 개인 작업공간이거나
 * 그 팀 작품이 아니면 null 이다. 다른 칸이 작업공간을 바꾸면 다시 읽는다. reload 는 공개 범위를 바꾼 뒤 부른다.
 */
export function useTeamWork(api: StudioWorkspaceApi | undefined, workId: string | undefined): { team: TeamWork | null; reload: () => void } {
  const [team, setTeam] = useState<TeamWork | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick(value => value + 1), []);
  useEffect(() => {
    if (!api || !workId) { setTeam(null); return undefined; }
    let live = true;
    void (async () => {
      if (!(await api.enabled().catch(() => false))) return null;
      const id = await api.current().catch(() => null);
      if (!id) return null;
      const [list, works] = await Promise.all([api.list(), api.works(id)]);
      const workspace = list.find(item => item.id === id);
      const work = works.find(item => item.workId === workId);
      return workspace && work ? { workspace, work } : null;
    })().catch(() => null).then(next => { if (live) setTeam(next); });
    return () => { live = false; };
  }, [api, workId, tick]);
  useEffect(() => {
    globalThis.addEventListener?.(WORKSPACE_CHANGE_EVENT, reload);
    return () => globalThis.removeEventListener?.(WORKSPACE_CHANGE_EVENT, reload);
  }, [reload]);
  return { team, reload };
}
