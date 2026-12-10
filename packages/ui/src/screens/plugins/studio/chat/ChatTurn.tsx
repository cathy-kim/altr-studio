import { useContext } from 'react';
import { StudioContext } from '../../../../studio-context.ts';
import { pluginsRoute } from '../../../../studio-store.ts';
import { t } from '../../../../i18n/index.ts';
import { AssetImg } from '../../../../parts/AssetImg.tsx';
import { untimed } from '../state/chat-threads.ts';
import type { Turn } from '../state/chat-turns.ts';
import { DETAIL_HTML_PATH } from '../state/studio-text.ts';
import { allApplied, formatDuration, formatEnded, type TurnExtra } from './chat-model.ts';
import { ChatIcon, type ChatIconName } from './ChatIcons.tsx';

interface ChatTurnProps {
  readonly turn: Turn;
  readonly extra: TurnExtra;
  readonly last: boolean;
  readonly now: number;
  /** A question or approval card is waiting on the writer. */
  readonly waiting: boolean;
  readonly onToggle: (id: string) => void;
  readonly onFlip: (id: string) => void;
  readonly onEdit: (text: string) => void;
  readonly onFork?: (id: string) => void;
}

/** The change card of a turn that wrote the detail page names it and counts its sections instead of the changed places. */
function changesLabel(changes: TurnExtra['changes']): string {
  const list = changes ?? [];
  const detail = list.length === 1 && list[0]!.path === DETAIL_HTML_PATH ? list[0]! : null;
  if (!detail) return t('plugins-studio.v5ChangesCount', { count: list.length });
  const count = (detail.after.match(/<section\b[^>]*\sdata-section="/g) ?? []).length;
  return t(detail.before.trim() ? 'plugins-studio.v5DetailEdited' : 'plugins-studio.v5DetailMade', { count });
}

const secsOf = (turn: Turn, now: number) => Math.max(0, Math.floor(((turn.endedAt ?? now) - turn.startedAt) / 1000));

function MiniButton({ icon, label, onClick, studio }: { icon: ChatIconName; label: string; onClick: () => void; studio?: string }) {
  return <button type="button" className="oc-sv5c-mini" aria-label={label} title={label} data-studio={studio} onClick={onClick}>
    <ChatIcon name={icon} size={13} />
  </button>;
}

function Live({ turn, now, waiting }: { turn: Turn; now: number; waiting: boolean }) {
  const current = turn.steps.at(-1);
  if (waiting) return <div className="oc-sv5c-live" role="status"><i className="oc-sv5c-spin" aria-hidden="true" />{t('plugins-studio.v5WaitingAnswer')}</div>;
  if (!current) return <div className="oc-sv5c-live" role="status"><i className="oc-sv5c-spin" aria-hidden="true" />{t('plugins-studio.v5Thinking')}</div>;
  return <div className="oc-sv5c-live" role="status">
    <i className="oc-sv5c-spin" aria-hidden="true" />{t('plugins-studio.v5WorkingSecs', { secs: secsOf(turn, now) + 1 })}<span>{current}</span>
  </div>;
}

/** One turn: the writer's message, then the work folded to a line, the answer and the change card. */
export function ChatTurn({ turn, extra, last, now, waiting, onToggle, onFlip, onEdit, onFork }: ChatTurnProps) {
  const text = turn.input.join('\n');
  const changes = extra.changes ?? [];
  const undone = changes.length > 0 && !allApplied(changes);
  const copy = (value: string) => { void navigator.clipboard?.writeText(value); };
  // 인증 오류(키 만료·로그인 풀림)면 연결 관리로 바로 가는 단추를 둔다. 연결을 마치면 지금 Studio 화면으로 돌아온다. 앱 밖(단독 렌더)에서는 숨긴다.
  const app = useContext(StudioContext);
  return <div className="oc-sv5c-turn" data-studio="turn" data-status={turn.status} data-seed={untimed(turn) || undefined}>
    <div className="oc-sv5c-me">
      {extra.context.length > 0 ? <span className="oc-sv5c-me__chips">
        {extra.context.map(c => <span key={c} className="oc-sv5c-chip"><ChatIcon name="crosshair" size={12} strokeWidth={2} />{c}</span>)}
      </span> : null}
      {text}
    </div>
    <div className="oc-sv5c-me__acts">
      <MiniButton icon="copy" label={t('plugins-studio.v5Copy')} onClick={() => copy(text)} />
      {last ? <MiniButton icon="pencil" label={t('plugins-studio.v5EditResend')} studio="edit-resend" onClick={() => onEdit(text)} /> : null}
    </div>
    {turn.status === 'running' ? <>
      {turn.steps.map((s, i) => <div key={i} className="oc-sv5c-step"><ChatIcon name="check" strokeWidth={2} /><span>{s}</span></div>)}
      <Live turn={turn} now={now} waiting={waiting} />
    </> : null}
    {turn.status === 'error' ? <div className="oc-sv5c-worked" data-studio="turn-error">
      {extra.stopped ? t('plugins-studio.v5StoppedAfter', { secs: secsOf(turn, now) + 1 }) : turn.error}
      {!extra.stopped && extra.authError && app ? <> <button type="button" className="underline" data-studio="turn-error-connect"
        onClick={() => {
          const { route: current, navigate } = app.store.getState();
          const route = pluginsRoute(current);
          navigate({ name: 'connect', ...(route?.view === 'studio' ? { returnTo: { name: 'plugins', view: 'studio', ...(route.studioView ? { studioView: route.studioView } : {}), ...(route.packId ? { packId: route.packId } : {}) } } : {}) });
        }}>{t('plugins-studio.v5ManageConnections')}</button></> : null}
    </div> : null}
    {turn.status === 'done' ? <>
      <button type="button" className="oc-sv5c-worked" data-studio="worked" aria-expanded={turn.expanded} onClick={() => onToggle(turn.id)}>
        {untimed(turn) ? t('plugins-studio.v5MadeSteps') : t('plugins-studio.v5WorkedFor', { duration: formatDuration(secsOf(turn, now)) })}
        <span className="oc-sv5c-worked__chev" data-open={turn.expanded || undefined}><ChatIcon name="chevron-right" size={12} strokeWidth={2} /></span>
      </button>
      {turn.expanded ? <div className="oc-sv5c-steps" data-studio="turn-steps">
        {turn.steps.map((s, i) => <div key={i} className="oc-sv5c-step"><ChatIcon name="check" strokeWidth={2} /><span>{s}</span></div>)}
      </div> : null}
      {extra.answer ? <p className="oc-sv5c-ai">{extra.answer}</p> : null}
      {extra.images && extra.images.length > 0 ? <div className="oc-sv5c-arts">{extra.images.map(src => <AssetImg key={src} src={src} alt="" />)}</div> : null}
      {changes.length > 0 ? <div className="oc-sv5c-changes" data-studio="changes" data-undone={undone || undefined}>
        <ChatIcon name="file-text" />
        <b>{changesLabel(changes)}</b>
        <span>{undone ? t('plugins-studio.v5Undone') : t('plugins-studio.v5Applied')}</span>
        {changes.some(c => c.stale) ? <span data-studio="changes-stale">{t('plugins-studio.v5ChangedSince', { count: changes.filter(c => c.stale).length })}</span> : null}
        {extra.fixed ? null : <button type="button" className="oc-sv5c-changes__flip" data-studio="changes-flip" onClick={() => onFlip(turn.id)}>
          <ChatIcon name={undone ? 'redo' : 'undo'} size={13} strokeWidth={2} />{undone ? t('plugins-studio.v5Reapply') : t('plugins-studio.v5Undo')}
        </button>}
      </div> : null}
      <div className="oc-sv5c-foot">
        {extra.answer ? <MiniButton icon="copy" label={t('plugins-studio.v5Copy')} onClick={() => copy(extra.answer ?? '')} /> : null}
        {onFork ? <MiniButton icon="branch" label={t('plugins-studio.v5Fork')} studio="fork" onClick={() => onFork(turn.id)} /> : null}
        {untimed(turn) ? null : <span>{formatEnded(turn.endedAt ?? now, now)}</span>}
      </div>
    </> : null}
  </div>;
}
