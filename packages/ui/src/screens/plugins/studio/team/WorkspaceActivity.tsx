import type { WorkspaceActivity as Activity } from '@opencharacter/core/studio';
import { t } from '../../../../i18n/index.ts';
import { agoOf } from './team-model.ts';

const KNOWN = new Set(['workspace_created', 'workspace_renamed', 'member_invited', 'member_joined', 'member_role', 'member_removed', 'member_left',
  'work_added', 'work_removed', 'work_saved', 'work_visibility', 'work_assignee', 'work_status', 'workspace_logo', 'request_created', 'request_decided']);

/** 활동 한 줄의 시각("3분 전"). */
export function agoText(at: number, now: number): string {
  const [key, count] = agoOf(at, now);
  return t('studio-team.' + key, { count });
}

/** 팀 활동 목록(팀 홈 아래, 작품 화면 활동 탭이 다시 쓴다): 누가 · 무엇을 · 어느 작품 · 언제. */
export function WorkspaceActivity({ items, titles, now = Date.now(), limit = 8 }: {
  readonly items: readonly Activity[];
  /** 작품 id → 제목(팀 작품 목록에서). */
  readonly titles: ReadonlyMap<string, string>;
  readonly now?: number;
  readonly limit?: number;
}) {
  if (!items.length) return <p className="oc-ws-muted" data-studio="ws-activity-empty">{t('studio-team.activityEmpty')}</p>;
  return <ol className="oc-ws-activity" data-studio="ws-activity">
    {items.slice(0, limit).map(item => {
      const title = item.workId ? titles.get(item.workId) : undefined;
      return <li key={item.id} data-kind={item.kind}>
        <span className="oc-ws-mark" aria-hidden="true">{item.actor.slice(0, 1)}</span>
        <span><b>{item.actor}</b> {t('studio-team.act_' + (KNOWN.has(item.kind) ? item.kind : 'other'))}{title ? <> · <i>{title}</i></> : null}</span>
        <time dateTime={new Date(item.at).toISOString()}>{agoText(item.at, now)}</time>
      </li>;
    })}
  </ol>;
}
