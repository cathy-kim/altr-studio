import { useCallback, useContext, useEffect, useState } from 'react';
import type { StudioWorkspaceApi, WorkspaceSummary } from '@opencharacter/core/studio';
import { StudioContext } from '../../../../studio-context.ts';

/** 지금 작업공간이 바뀌었음을 같은 창의 다른 칸(사이드바 전환기·팀 홈)에 알리는 이벤트. */
export const WORKSPACE_CHANGE_EVENT = 'altr-ws-change';

export function announceWorkspaceChange(): void {
  globalThis.dispatchEvent?.(new Event(WORKSPACE_CHANGE_EVENT));
}

/** 워크스페이스 API. Studio 밖(사이드바 단독 테스트)이거나 앱이 주지 않으면 없다. */
export function useWorkspaceApi(): StudioWorkspaceApi | undefined {
  return useContext(StudioContext)?.pluginApi?.workspace;
}

export interface WorkspaceList {
  /** 서버가 features 에 workspace 를 알렸는지(OC_WORKSPACES). false 면 화면에 아무것도 더하지 않는다. */
  readonly on: boolean;
  /** 켜짐 여부·목록을 한 번이라도 다 읽었는지. 그 전에는 "팀 없음" 대신 읽는 중을 보인다. */
  readonly ready: boolean;
  readonly list: readonly WorkspaceSummary[];
  /** 지금 작업공간(팀 id). 개인이면 null. */
  readonly current: string | null;
  readonly reload: () => void;
}

/** 켜짐 여부·내 워크스페이스 목록·지금 작업공간. 다른 칸이 작업공간을 바꾸면(announceWorkspaceChange) 다시 읽는다. */
export function useWorkspaceList(api: StudioWorkspaceApi | undefined): WorkspaceList {
  const [state, setState] = useState<Omit<WorkspaceList, 'reload'>>({ on: false, ready: false, list: [], current: null });
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick(value => value + 1), []);
  useEffect(() => {
    if (!api) return undefined;
    let live = true;
    void (async () => {
      const on = await api.enabled().catch(() => false);
      if (!on) { if (live) setState({ on: false, ready: true, list: [], current: null }); return; }
      const [list, current] = await Promise.all([api.list().catch(() => []), api.current().catch(() => null)]);
      if (live) setState({ on: true, ready: true, list, current });
    })();
    return () => { live = false; };
  }, [api, tick]);
  useEffect(() => {
    globalThis.addEventListener?.(WORKSPACE_CHANGE_EVENT, reload);
    return () => globalThis.removeEventListener?.(WORKSPACE_CHANGE_EVENT, reload);
  }, [reload]);
  return { ...state, reload };
}
