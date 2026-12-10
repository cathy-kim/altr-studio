import { useState } from 'react';
import { t } from '../../../../i18n/index.ts';
import { AssetImg } from '../../../../parts/AssetImg.tsx';
import { kindLabel, workMeta, type HomeWork, type StudioKind, type WorkStatus } from '../home/home-model.ts';
import { HomeIcon } from '../home/HomeIcons.tsx';

const STATUSES: readonly [WorkStatus, string][] = [
  ['draft', 'plugins-studio.statusDraft'], ['published', 'plugins-studio.v5Published'], ['selling', 'plugins-studio.statusOnSale'],
];

interface WorksBodyProps {
  readonly tab: 'mine' | 'shared';
  readonly works: readonly HomeWork[];
  readonly onOpenWork: (id: string) => void;
  /** 새 작품: 만들기(Studio 홈)로 간다. */
  readonly onCreate: () => void;
  readonly onAcceptInvite?: (() => void) | undefined;
}

/** Studio › 작품: 내 작품 격자(종류·상태로 거름, 누르면 작업 화면)와 공유받은 작품(초대 코드·보기 링크). */
export function WorksBody({ tab, works, onOpenWork, onCreate, onAcceptInvite }: WorksBodyProps) {
  const [kind, setKind] = useState<StudioKind | 'all'>('all');
  const [status, setStatus] = useState<WorkStatus | 'all'>('all');
  if (tab === 'shared') return <div className="oc-sv5s-note" data-studio="works-shared">
    <p>{t('plugins-studio.v5WorksSharedHint')}</p>
    {onAcceptInvite
      ? <button type="button" className="oc-sv5s-btn" data-studio="works-accept" onClick={onAcceptInvite}>{t('plugins-studio.v5AcceptInvite')}</button>
      : <p className="oc-sv5s-muted">{t('plugins-studio.v5WorksSharedOff')}</p>}
  </div>;
  const kinds = [...new Set(works.map(work => work.kind))];
  const shown = works.filter(work => (kind === 'all' || work.kind === kind) && (status === 'all' || work.status === status));
  return <div className="oc-sv5s-stack" data-studio="works-mine">
    <div className="oc-sv5s-bar">
      {works.length ? <>
        <Filter label={t('plugins-studio.v5WorksFilterKind')} value={kind} onChange={setKind}
          options={[['all', t('plugins-studio.v5WorksFilterAll')], ...kinds.map(k => [k, kindLabel(k)] as const)]} />
        <Filter label={t('plugins-studio.v5WorksFilterStatus')} value={status} onChange={setStatus}
          options={[['all', t('plugins-studio.v5WorksFilterAll')], ...STATUSES.map(([s, key]) => [s, t(key)] as const)]} />
      </> : null}
      <button type="button" className="oc-sv5s-btn oc-sv5s-btn--primary" data-studio="works-new" onClick={onCreate}><HomeIcon name="plus" />{t('plugins-studio.v5WorksNew')}</button>
    </div>
    {!works.length ? <p className="oc-sv5s-muted" data-studio="works-empty">{t('plugins-studio.v5WorksEmpty')}</p> : null}
    {works.length && !shown.length ? <p className="oc-sv5s-muted">{t('plugins-studio.v5WorksFilterNone')}</p> : null}
    <ul className="oc-sv5s-works">
      {shown.map(work => <li key={work.id}>
        <button type="button" className="oc-sv5s-work" data-studio="works-item" data-work={work.id} onClick={() => onOpenWork(work.id)}>
          <span className="oc-sv5s-work__cover">{work.cover ? <AssetImg src={work.cover} alt="" /> : <i aria-hidden="true">{work.title.slice(0, 1)}</i>}</span>
          <b>{work.title}</b><small data-status={work.status}>{workMeta(work)}</small>
        </button>
      </li>)}
    </ul>
  </div>;
}

/** 작은 글자 탭 줄 하나(굵게 + 밑줄이 고른 값). */
function Filter<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (next: T) => void }) {
  return <div className="oc-sv5s-filter" role="radiogroup" aria-label={label}>
    {options.map(([id, text]) => <button key={id} type="button" role="radio" aria-checked={id === value} className="oc-sv5s-filter__item"
      data-studio="works-filter" data-value={id} onClick={() => onChange(id)}>{text}</button>)}
  </div>;
}
