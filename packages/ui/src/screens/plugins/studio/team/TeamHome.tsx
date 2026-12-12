import { useEffect, useMemo, useState } from 'react';
import type { StudioWorkspaceApi, WorkVisibility, WorkspaceActivity as Activity, WorkspaceDetail, WorkspaceSummary, WorkspaceWork } from '@opencharacter/core/studio';
import { t } from '../../../../i18n/index.ts';
import { errorText } from '../../../../labels.ts';
import { Alert } from '../../../../parts/Alert.tsx';
import { Button } from '../../../../parts/Button.tsx';
import { Dialog } from '../../../../parts/Dialog.tsx';
import { Empty } from '../../../../parts/Empty.tsx';
import { IconButton } from '../../../../parts/IconButton.tsx';
import { Popover } from '../../../../parts/Popover.tsx';
import { Skeleton } from '../../../../parts/Skeleton.tsx';
import type { HomeWork } from '../home/home-model.ts';
import {
  NO_FILTER, WORK_STATUSES, assigneesOf, byAssignee, filterWorks, lastEditors, statusCounts, visibilityOf,
  type StatusFilter, type WorkFilter,
} from './team-model.ts';
import { WorkspaceActivity, agoText } from './WorkspaceActivity.tsx';
import { WorkspaceTable, type TableColumn } from './WorkspaceTable.tsx';
import { TeamMark } from './WorkspaceSwitcher.tsx';

export interface TeamHomeProps {
  readonly api: StudioWorkspaceApi;
  readonly workspace: WorkspaceSummary;
  /** 이 기기의 내 작품(가져오기 목록). */
  readonly localWorks: readonly HomeWork[];
  readonly onOpenWork: (packId: string) => void;
  readonly onCreate: () => void;
  readonly onSettings: () => void;
  /** 작품 목록을 처음 읽었을 때(코치마크가 기다린다). */
  readonly onLoaded?: () => void;
  readonly now?: number;
}

interface Loaded { readonly works: WorkspaceWork[]; readonly detail: WorkspaceDetail | null; readonly activity: Activity[] }

/**
 * 팀 홈 = 팀 작품 관리 표: 머리(로고·이름·멤버) → 초대 대기 배너(관리자) → 필터 줄(담당자·상태 탭 개수·정렬) → 작품 표
 * (작품·담당자·상태·공개 범위·최근 수정·더보기) → 팀 활동. 담당자·상태는 관리자만 바꾼다(서버가 다시 본다).
 */
export function TeamHome({ api, workspace, localWorks, onOpenWork, onCreate, onSettings, onLoaded, now = Date.now() }: TeamHomeProps) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string>();
  const [tick, setTick] = useState(0);
  const [filter, setFilter] = useState<WorkFilter>(NO_FILTER);
  const [importing, setImporting] = useState(false);
  const [note, setNote] = useState<{ tone: 'info' | 'danger'; text: string }>();
  const admin = workspace.role === 'admin';
  // 보기만 멤버는 작품을 들이거나 만들 수 없다(서버도 막는다): 가져오기·새 작품 단추를 숨긴다.
  const canAdd = workspace.role !== 'view';
  useEffect(() => {
    let live = true;
    setError(undefined);
    void Promise.all([api.works(workspace.id), api.get(workspace.id).catch(() => null), api.activity(workspace.id).catch(() => [])])
      .then(([works, detail, activity]) => { if (live) { setData({ works, detail, activity }); onLoaded?.(); } },
        failure => { if (live) { setData(null); setError(errorText(failure)); } });
    return () => { live = false; };
  }, [api, workspace.id, tick]);
  const reload = () => setTick(value => value + 1);
  const act = async (work: () => Promise<unknown>) => {
    setNote(undefined);
    try { await work(); reload(); } catch (failure) { setNote({ tone: 'danger', text: errorText(failure) }); }
  };
  const works = data?.works ?? [];
  const shown = filterWorks(works, filter);
  const counts = statusCounts(byAssignee(works, filter.assignee));
  const editors = useMemo(() => lastEditors(data?.activity ?? []), [data]);
  const titles = useMemo(() => new Map(works.map(work => [work.workId, work.title])), [works]);
  const members = (data?.detail?.members ?? []).filter(member => member.kind === 'member');
  const pending = (data?.detail?.members ?? []).filter(member => member.kind === 'invite').length;
  const inTeam = new Set(works.map(work => work.packId));
  const columns: TableColumn<WorkspaceWork>[] = [
    { key: 'title', header: t('studio-team.colWork'), primary: true, cell: work => <button type="button" className="oc-ws-title" data-studio="ws-work-open" onClick={() => onOpenWork(work.packId)}>
      <span className="oc-ws-mark" aria-hidden="true">{work.title.slice(0, 1)}</span><b>{work.title}</b>
    </button> },
    { key: 'assignee', header: t('studio-team.colAssignee'), cell: work => admin
      ? <select className="oc-ws-select" data-studio="ws-assignee" aria-label={t('studio-team.assigneeFor', { title: work.title })} value={work.assignee?.id ?? ''}
        onChange={event => { void act(() => api.setWork(workspace.id, work.workId, { assigneeAccountId: event.target.value || null })); }}>
        <option value="">{t('studio-team.noAssignee')}</option>
        {members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
        {work.assignee && !members.some(member => member.id === work.assignee!.id) ? <option value={work.assignee.id}>{work.assignee.name}</option> : null}
      </select>
      : <span data-studio="ws-assignee-text">{work.assignee?.name ?? t('studio-team.noAssignee')}</span> },
    { key: 'status', header: t('studio-team.colStatus'), cell: work => admin && work.status !== 'published'
      ? <select className="oc-ws-select" data-studio="ws-status" aria-label={t('studio-team.statusFor', { title: work.title })} value={work.status}
        onChange={event => { void act(() => api.setWork(workspace.id, work.workId, { status: event.target.value === 'review' ? 'review' : 'draft' })); }}>
        <option value="draft">{t('studio-team.status_draft')}</option><option value="review">{t('studio-team.status_review')}</option>
      </select>
      : <span className="oc-ws-badge" data-status={work.status} data-studio="ws-status-text">{t('studio-team.status_' + work.status)}</span> },
    { key: 'visibility', header: t('studio-team.colVisibility'), hide: 'compact', cell: work => {
      const scope = visibilityOf(work);
      return <span data-scope={scope}>{scope === 'workspace' ? workspace.name : t('studio-team.scope_' + scope)}</span>;
    } },
    { key: 'updated', header: t('studio-team.colUpdated'), cell: work => <span className="oc-ws-muted">
      {editors.get(work.workId) ? editors.get(work.workId) + ' · ' : ''}{agoText(work.updatedAt, now)}
    </span> },
    { key: 'more', header: '', cell: work => <RowMenu work={work} teamName={workspace.name}
      onVisibility={visibility => { void act(() => api.setVisibility(work.workId, visibility)); }}
      onRemove={() => { void act(() => api.removeWork(workspace.id, work.workId)); }} /> },
  ];
  return <div className="oc-ws-home" data-studio="ws-home">
    <header className="oc-ws-head">
      <TeamMark name={workspace.name} logoUrl={workspace.logoUrl} size="lg" />
      <div data-tour="ws-head"><h1>{workspace.name}</h1><p className="oc-ws-muted">{data ? t('studio-team.headMeta', { members: workspace.members, works: works.length }) : t('studio-team.memberCount', { count: workspace.members })}</p></div>
      <div className="oc-ws-head__act">
        {canAdd ? <>
          <Button data-studio="ws-import-open" onClick={() => setImporting(true)}>{t('studio-team.importWorks')}</Button>
          <Button variant="accent" data-studio="ws-new-work" onClick={onCreate}>{t('studio-team.newWork')}</Button>
        </> : null}
        <IconButton icon="sliders" label={t('studio-team.settings')} title={t('studio-team.settings')} data-studio="ws-settings-open" onClick={onSettings} />
      </div>
    </header>
    {admin && pending ? <Alert title={t('studio-team.pendingTitle', { count: pending })}
      action={<Button data-studio="ws-pending-manage" onClick={onSettings}>{t('studio-team.pendingManage')}</Button>}>{t('studio-team.pendingBody')}</Alert> : null}
    {note ? <Alert tone={note.tone}>{note.text}</Alert> : null}
    {error ? <Alert tone="danger" title={t('studio-team.loadFailed')} action={<Button data-studio="ws-retry" onClick={reload}>{t('studio-team.retry')}</Button>}>{error}</Alert> : null}
    {!data && !error ? <div className="oc-ws-skeleton" data-studio="ws-loading" aria-busy="true">
      {[0, 1, 2].map(row => <Skeleton key={row} className="h-11 w-full" />)}
    </div> : null}
    {data && !works.length ? <Empty title={t('studio-team.emptyTitle')} body={t(canAdd ? 'studio-team.emptyBody' : 'studio-team.emptyBodyView')} action={canAdd ? <div className="oc-ws-row">
      <Button variant="accent" data-studio="ws-empty-import" onClick={() => setImporting(true)}>{t('studio-team.importWorks')}</Button>
      <Button onClick={onCreate}>{t('studio-team.newWork')}</Button>
    </div> : undefined} /> : null}
    {data && works.length ? <section className="oc-ws-works" aria-label={t('studio-team.worksLabel')}>
      <div className="oc-ws-filters" data-tour="ws-table">
        <select className="oc-ws-select" data-studio="ws-filter-assignee" aria-label={t('studio-team.colAssignee')} value={filter.assignee}
          onChange={event => setFilter({ ...filter, assignee: event.target.value })}>
          <option value="all">{t('studio-team.allAssignees')}</option>
          <option value="none">{t('studio-team.noAssignee')}</option>
          {assigneesOf(works).map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
        </select>
        <div className="oc-ws-tabs" role="radiogroup" aria-label={t('studio-team.colStatus')}>
          {(['all', ...WORK_STATUSES] as StatusFilter[]).map(status => <button key={status} type="button" role="radio" aria-checked={filter.status === status}
            data-studio="ws-filter-status" data-value={status} onClick={() => setFilter({ ...filter, status })}>
            {t(status === 'all' ? 'studio-team.all' : 'studio-team.status_' + status)} <span>{counts[status]}</span>
          </button>)}
        </div>
        <select className="oc-ws-select" data-studio="ws-sort" aria-label={t('studio-team.sort')} value={filter.sort}
          onChange={event => setFilter({ ...filter, sort: event.target.value === 'title' ? 'title' : 'updated' })}>
          <option value="updated">{t('studio-team.sortUpdated')}</option><option value="title">{t('studio-team.sortTitle')}</option>
        </select>
      </div>
      {shown.length ? <WorkspaceTable label={t('studio-team.worksLabel')} name="ws-work" columns={columns} rows={shown} rowKey={work => work.workId} />
        : <p className="oc-ws-muted" data-studio="ws-filter-none">{t('studio-team.filterNone')}{' '}
          <button type="button" className="oc-ws-link" data-studio="ws-filter-clear" onClick={() => setFilter(NO_FILTER)}>{t('studio-team.filterClear')}</button></p>}
    </section> : null}
    {data ? <section className="oc-ws-side" aria-label={t('studio-team.activity')}>
      <h2>{t('studio-team.activity')}</h2>
      <WorkspaceActivity items={data.activity} titles={titles} now={now} />
    </section> : null}
    {importing ? <ImportDialog works={localWorks.filter(work => !inTeam.has(work.id))} onClose={() => setImporting(false)}
      onImport={async ids => {
        // 중간에 실패해도 이미 옮긴 작품은 표에 보이게 다시 읽고 몇 개를 옮겼는지 알린다. 실패 사유는 가져오기 창이 보인다.
        let done = 0;
        try {
          for (const id of ids) { await api.addWork(workspace.id, id); done += 1; }
          setImporting(false);
        } finally {
          if (done) { reload(); setNote({ tone: 'info', text: t('studio-team.imported', { count: done }) }); }
        }
      }} /> : null}
  </div>;
}

/** 행 더보기: 공개 범위(소유자·관리자), 개인으로 되돌리기(소유자). 할 수 있는 것이 없으면 단추도 없다. */
function RowMenu({ work, teamName, onVisibility, onRemove }: {
  readonly work: WorkspaceWork; readonly teamName: string; readonly onVisibility: (visibility: WorkVisibility) => void; readonly onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const owner = work.access === 'owner';
  if (!work.manage && !owner) return null;
  return <div className="oc-ws-more">
    <IconButton icon="more" size="sm" label={t('studio-team.moreFor', { title: work.title })} data-studio="ws-row-more" aria-expanded={open} onClick={() => setOpen(value => !value)} />
    <Popover open={open} onClose={() => setOpen(false)} label={t('studio-team.moreFor', { title: work.title })}>
      <div className="oc-ws-menu">
        {work.manage ? <fieldset><legend>{t('studio-team.colVisibility')}</legend>
          {(['members', 'workspace'] as const).map(scope => <label key={scope} className="oc-ws-check">
            <input type="radio" name={'scope-' + work.workId} checked={work.visibility === scope} onChange={() => { setOpen(false); onVisibility(scope); }} />
            <span>{scope === 'workspace' ? teamName : t('studio-team.scope_members')}</span>
          </label>)}
        </fieldset> : null}
        {owner ? <button type="button" data-studio="ws-row-remove" onClick={() => { setOpen(false); onRemove(); }}>{t('studio-team.moveToPersonal')}</button> : null}
      </div>
    </Popover>
  </div>;
}

/** 내 작품 가져오기: 이 기기의 내 작품 가운데 아직 팀에 없는 것을 골라 팀으로 옮긴다. */
function ImportDialog({ works, onClose, onImport }: { readonly works: readonly HomeWork[]; readonly onClose: () => void; readonly onImport: (ids: string[]) => Promise<void> }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const run = async () => {
    setBusy(true);
    setError(undefined);
    try { await onImport(picked); } catch (failure) { setError(errorText(failure)); setBusy(false); }
  };
  return <Dialog open title={t('studio-team.importWorks')} onClose={onClose} actions={<>
    <Button onClick={onClose}>{t('studio-team.cancel')}</Button>
    <Button variant="accent" data-studio="ws-import-go" disabled={busy || !picked.length} onClick={() => { void run(); }}>{t('studio-team.importGo', { count: picked.length })}</Button>
  </>}>
    {works.length ? <fieldset className="oc-ws-pick" data-studio="ws-import-list">
      <legend className="sr-only">{t('studio-team.importWorks')}</legend>
      {works.map(work => <label key={work.id} className="oc-ws-check">
        <input type="checkbox" checked={picked.includes(work.id)} disabled={busy}
          onChange={event => setPicked(current => event.target.checked ? [...current, work.id] : current.filter(id => id !== work.id))} />
        <span>{work.title}</span>
      </label>)}
    </fieldset> : <p className="oc-ws-muted">{t('studio-team.importNone')}</p>}
    <p className="oc-ws-muted">{t('studio-team.importNote')}</p>
    {error ? <Alert tone="danger">{error}</Alert> : null}
  </Dialog>;
}
