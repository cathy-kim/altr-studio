import { useContext, useEffect, useRef, useState } from 'react';
import type { WorkspaceSummary } from '@opencharacter/core/studio';
import { t, useI18n } from '../../../../i18n/index.ts';
import { Alert } from '../../../../parts/Alert.tsx';
import { Empty } from '../../../../parts/Empty.tsx';
import { errorText } from '../../../../labels.ts';
import { Skeleton } from '../../../../parts/Skeleton.tsx';
import { StudioContext } from '../../../../studio-context.ts';
import type { PluginsRoute, StudioTab } from '../../../../studio-store.ts';
import { Coach } from '../home/Coach.tsx';
import type { TourStep } from '../home/onboarding.ts';
import type { HomeWork } from '../home/home-model.ts';
import { studioSectionRoute } from '../section/studio-route.ts';
import { markWsOnboarded, wsOnboarded, type FlagStorage } from './team-model.ts';
import { TeamHome } from './TeamHome.tsx';
import { TeamSettings } from './TeamSettings.tsx';
import { announceWorkspaceChange, useWorkspaceApi, useWorkspaceList } from './useWorkspace.ts';
import { WorkspaceSwitcher } from './WorkspaceSwitcher.tsx';
import { useMobileViewport } from '../../../../layout/mobile-viewport.ts';
import '../home/home.css';
import './team.css';

/** 팀 홈 첫 방문 안내 2장: 작업공간 전환 위치, 같이 고치기. */
export const WS_TOUR: readonly TourStep[] = [
  { key: 'ws-head', side: 'bottom', title: 'studio-team.coachSwitchTitle', text: 'studio-team.coachSwitchText' },
  { key: 'ws-table', side: 'bottom', title: 'studio-team.coachTogetherTitle', text: 'studio-team.coachTogetherText' },
];

function localFlags(): FlagStorage | null {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
}

export interface TeamSectionProps {
  readonly tab?: StudioTab | undefined;
  readonly works: readonly HomeWork[];
  readonly onOpenWork: (packId: string) => void;
  readonly onCreate: () => void;
  readonly storage?: FlagStorage | null;
}

/**
 * Studio › 팀(지금 작업공간이 팀일 때): 팀 홈 또는 설정(탭 settings). 들어오면 팀 작품을 이 기기로 맞춘다(sync).
 * 초대받아 들어온 사람(관리자 아님)의 첫 방문에만 안내 2장을 띄우고, 닫으면 altr-ws-onboarded:&lt;id&gt; 를 남겨 다시 띄우지 않는다.
 */
export function TeamSection({ tab, works, onOpenWork, onCreate, storage = localFlags() }: TeamSectionProps) {
  useI18n();
  const api = useWorkspaceApi();
  const store = useContext(StudioContext)?.store;
  const { on, ready, list, current, reload } = useWorkspaceList(api);
  const team: WorkspaceSummary | undefined = list.find(workspace => workspace.id === current);
  const [step, setStep] = useState<number | null>(null);
  /** 팀 작품을 이 기기로 받는 중인 작업(팀마다 하나). 실패하면 오류를 돌려주고, 열 때 한 번 더 받는다. */
  const synced = useRef<{ id: string; run: Promise<unknown> } | null>(null);
  const [syncError, setSyncError] = useState<string>();
  const syncOf = (id: string) => {
    if (!api) return Promise.resolve(undefined);
    if (synced.current?.id !== id) synced.current = { id, run: api.sync(id).then(() => undefined, (error: unknown) => error) };
    return synced.current.run;
  };
  useEffect(() => { if (team) void syncOf(team.id); }, [api, team?.id]);
  const open = async (id: string, packId: string) => {
    setSyncError(undefined);
    let failed = await syncOf(id);
    if (failed) { synced.current = null; failed = await syncOf(id); }
    // 받지 못했으면 이 기기에 없거나 옛 내용일 수 있어 열지 않고 알린다.
    if (failed) { synced.current = null; setSyncError(errorText(failed)); return; }
    onOpenWork(packId);
  };
  const navigate = (route: PluginsRoute) => store?.getState().navigate(route);
  const settings = tab === 'settings';
  // 900 미만은 사이드바가 없어 전환기(바텀 시트)를 본문 위에 둔다.
  const narrow = useMobileViewport();
  const finish = () => { if (team) markWsOnboarded(storage, team.id); setStep(null); };
  if (api && !ready) return <main className="oc-sv5h-card oc-ws" data-studio="section-card" data-section="team">
    <div className="oc-sv5s-body"><div className="oc-ws-skeleton" data-studio="ws-loading" aria-busy="true">
      <Skeleton className="h-11 w-64" />{[0, 1, 2].map(row => <Skeleton key={row} className="h-11 w-full" />)}
    </div></div>
  </main>;
  if (!api || !on || !team) return <main className="oc-sv5h-card oc-ws" data-studio="section-card" data-section="team">
    <div className="oc-sv5s-body"><Empty title={t('studio-team.noTeam')} body={t('studio-team.noTeamBody')} /></div>
  </main>;
  return <main className="oc-sv5h-card oc-ws" data-studio="section-card" data-section="team">
    <div className="oc-sv5s-body">
      {narrow ? <div className="oc-ws-body-switch"><WorkspaceSwitcher works={works} /></div> : null}
      {syncError ? <div className="oc-ws-sync-error" data-studio="ws-sync-error"><Alert tone="danger" title={t('studio-team.syncFailed')}>{syncError}</Alert></div> : null}
      {settings
        ? <TeamSettings key={team.id} api={api} workspace={team} onBack={() => navigate(studioSectionRoute('team'))}
          onChanged={() => { reload(); announceWorkspaceChange(); }} onOpenWork={packId => { void open(team.id, packId); }}
          onLeft={() => { void api.setCurrent(null).finally(() => { announceWorkspaceChange(); store?.getState().navigate({ name: 'plugins', view: 'studio', studioView: 'home' }); }); }} />
        : <TeamHome key={team.id} api={api} workspace={team} localWorks={works} onCreate={onCreate}
          onOpenWork={packId => { void open(team.id, packId); }}
          onSettings={() => navigate(studioSectionRoute('team', 'settings'))}
          onLoaded={() => { if (team.role !== 'admin' && !wsOnboarded(storage, team.id)) setStep(current => current ?? 0); }} />}
    </div>
    {step !== null && !settings ? <Coach steps={WS_TOUR} step={step} onSkip={finish}
      onNext={() => { if (step >= WS_TOUR.length - 1) finish(); else setStep(step + 1); }} /> : null}
  </main>;
}
