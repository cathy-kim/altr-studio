import { useContext, useState } from 'react';
import type { WorkspaceSummary } from '@opencharacter/core/studio';
import { t, useI18n } from '../../../../i18n/index.ts';
import { errorText } from '../../../../labels.ts';
import { useMobileViewport } from '../../../../layout/mobile-viewport.ts';
import { Popover } from '../../../../parts/Popover.tsx';
import { Sheet } from '../../../../parts/Sheet.tsx';
import { StudioContext } from '../../../../studio-context.ts';
import { HomeIcon } from '../home/HomeIcons.tsx';
import type { HomeWork } from '../home/home-model.ts';
import { studioSectionRoute } from '../section/studio-route.ts';
import { NewWorkspaceDialog } from './NewWorkspaceDialog.tsx';
import { roleLabel } from './RolePicker.tsx';
import { announceWorkspaceChange, useWorkspaceApi, useWorkspaceList } from './useWorkspace.ts';
import './team.css';

/** 팀 로고, 없거나 못 읽으면 이름 첫 글자. */
export function TeamMark({ name, logoUrl, size = 'sm' }: { readonly name: string; readonly logoUrl?: string | null; readonly size?: 'sm' | 'lg' }) {
  const [broken, setBroken] = useState(false);
  return <span className="oc-ws-mark" data-size={size} aria-hidden="true">
    {logoUrl && !broken ? <img src={logoUrl} alt="" onError={() => setBroken(true)} /> : name.slice(0, 1)}
  </span>;
}

/**
 * 작업공간 전환: Studio 사이드바 머리의 지금 작업공간(개인 또는 팀)과 목록. 넓은 폭은 팝오버, 좁은 폭(390)은 바텀 시트.
 * 맨 위는 내 작업공간(개인), 아래에 팀, 끝에 새 워크스페이스. 서버가 워크스페이스를 알리지 않으면(OC_WORKSPACES 꺼짐) 그리지 않는다.
 */
export function WorkspaceSwitcher({ works }: { readonly works: readonly HomeWork[] }) {
  useI18n();
  const api = useWorkspaceApi();
  const store = useContext(StudioContext)?.store;
  const { on, list, current } = useWorkspaceList(api);
  const narrow = useMobileViewport();
  const [open, setOpen] = useState(false);
  const [making, setMaking] = useState(false);
  const [failed, setFailed] = useState<string>();
  if (!api || !on) return null;
  const team = list.find(workspace => workspace.id === current) ?? null;
  const pick = async (id: string | null) => {
    setOpen(false);
    setFailed(undefined);
    // 지금 작업공간을 적지 못하면 옮기지 않는다(옮기면 팀 홈이 옛 작업공간을 그린다).
    try { await api.setCurrent(id); } catch (error) { setFailed(errorText(error)); return; }
    announceWorkspaceChange();
    store?.getState().navigate(id ? studioSectionRoute('team') : { name: 'plugins', view: 'studio', studioView: 'home' });
  };
  const created = (workspace: WorkspaceSummary) => {
    setMaking(false);
    void pick(workspace.id);
  };
  const rows = <ul className="oc-ws-switch__list" role="listbox" aria-label={t('studio-team.switchLabel')}>
    <li><button type="button" role="option" aria-selected={!team} data-studio="ws-pick" data-workspace="" onClick={() => { void pick(null); }}>
      <span className="oc-ws-mark" aria-hidden="true"><HomeIcon name="user-round" size={14} /></span>
      <span><b>{t('studio-team.personal')}</b></span>
      {!team ? <HomeIcon name="check" size={14} /> : null}
    </button></li>
    {list.map(workspace => <li key={workspace.id}><button type="button" role="option" aria-selected={workspace.id === team?.id} data-studio="ws-pick" data-workspace={workspace.id}
      onClick={() => { void pick(workspace.id); }}>
      <TeamMark name={workspace.name} logoUrl={workspace.logoUrl} />
      <span><b>{workspace.name}</b><small>{roleLabel(workspace.role)} · {t('studio-team.memberCount', { count: workspace.members })}</small></span>
      {workspace.id === team?.id ? <HomeIcon name="check" size={14} /> : null}
    </button></li>)}
    <li><button type="button" className="oc-ws-switch__new" data-studio="ws-new-open" onClick={() => { setOpen(false); setMaking(true); }}>
      <span className="oc-ws-mark" aria-hidden="true"><HomeIcon name="plus" size={14} /></span><span><b>{t('studio-team.newWorkspace')}</b></span>
    </button></li>
  </ul>;
  return <div className="oc-ws-switch" data-studio="ws-switch">
    <button type="button" className="oc-ws-switch__now" data-studio="ws-switch-open" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      {team ? <TeamMark name={team.name} logoUrl={team.logoUrl} /> : <span className="oc-ws-mark" aria-hidden="true"><HomeIcon name="user-round" size={14} /></span>}
      <span><small>{t('studio-team.workspace')}</small><b>{team ? team.name : t('studio-team.personal')}</b></span>
      <HomeIcon name="chevrons-up-down" size={14} />
    </button>
    {narrow
      ? <Sheet open={open} title={t('studio-team.switchLabel')} onClose={() => setOpen(false)}>{rows}</Sheet>
      : <Popover open={open} onClose={() => setOpen(false)} label={t('studio-team.switchLabel')} align="start">{rows}</Popover>}
    {failed ? <p className="oc-ws-switch__error" role="alert" data-studio="ws-switch-error">{t('studio-team.switchFailed')} {failed}</p> : null}
    {making ? <NewWorkspaceDialog api={api} works={works} onClose={() => setMaking(false)} onCreated={created} /> : null}
  </div>;
}
