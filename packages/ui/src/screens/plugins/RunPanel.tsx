import { useI18n, t } from '../../i18n/index.ts';
import { planCosts, type ApprovalRequest, type Plan, type RunEvent } from '@opencharacter/core/studio';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { usePluginApi } from '../../studio-context.ts';
import { costText, COST_LABELS, errorText, STOP_LABELS, toolCostText } from '../../labels.ts';
import { Button } from '../../parts/Button.tsx';
import { ConfirmSheet } from './ConfirmSheet.tsx';
import { useProductSlots } from '../../product-slots.tsx';
import { StudioToggle } from './StudioToggle.tsx';
import { createPortal } from 'react-dom';

export function RunPanel({ plan, onEdit, active, onHumanize, coverTransfer, autoStart = false, historical = false, logTarget, display }: {
  logTarget?: HTMLElement | null;
  /** 화면에 낼 결과 글로 바꾼다(모델이 붙인 <state> 같은 기계용 블록을 걷어 낸다). */
  display?: (output: string) => string;
  plan: Plan; onEdit: () => void; active: RefObject<string | null>; onHumanize?: (manuscript: string) => void;
  autoStart?: boolean; historical?: boolean; coverTransfer?: { titles: string[]; destination: string };
}) {
  useI18n();
  const api = usePluginApi();
  // 단계별 결제 수단·바깥 계정 메모는 본 앱 몫이다. 공개 Studio 는 단계 줄의 예상 금액만 보인다.
  const BillingDetail = useProductSlots().billing?.BillingDetail;
  const [billing, setBilling] = useState(plan.billing ?? {});
  const [approved, setApproved] = useState<string[]>([]);
  const [shareRefs, setShareRefs] = useState(false);
  const [phase, setPhase] = useState<'ready' | 'running' | 'done'>('ready');
  const [requests, setRequests] = useState<ApprovalRequest[]>([]);
  const [tools, setTools] = useState<Extract<RunEvent, { type: 'tool' }>[]>([]);
  const [expandedResults, setExpandedResults] = useState<Set<number>>(new Set());
  const [output, setOutput] = useState('');
  const [preview, setPreview] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const isNovel = plan.steps.some(step => step.pluginId === 'builtin_webnovel');
  const isCover = plan.steps.some(step => step.pluginId === 'builtin_webtoon-cover');
  const manuscript = isNovel && status === STOP_LABELS.completed &&
    /^초안 팩 저장 · webnovel-[0-9a-f-]+\n\n([\s\S]+)$/u.exec(output)?.[1];
  const dismiss = useCallback((id: string) => setRequests(list => list.filter(r => r.id !== id)), []);
  useEffect(() => {
    if (historical) return;
    const seen = new Set<string>();
    const off = api.onEvent(e => {
      if (active.current !== plan.runId || e.runId !== plan.runId) return;
      if (e.type === 'approval') {
        const r = e.request;
        if (r.runId === plan.runId && r.expiresAt > Date.now() && !seen.has(r.id)) {
          seen.add(r.id); setRequests(list => [...list, r]);
        }
      }
      if (e.type === 'text') {
        setOutput(text => text + e.delta);
        if (isCover && e.previewDataUrl?.startsWith('data:image/png;base64,')) setPreview(e.previewDataUrl);
      }
      if (e.type === 'tool') setTools(list => [...list, e]);
      if (e.type === 'done') {
        active.current = null; setPhase('done'); setRequests([]); setStatus(STOP_LABELS[e.stop]);
      }
    });
    return () => {
      off();
      if (active.current === plan.runId) { active.current = null; void api.cancel(plan.runId).catch(() => {}); }
    };
  }, [api, plan.runId, active, isCover, historical]);
  async function run() {
    if (active.current || (coverTransfer && !shareRefs)) return;
    active.current = plan.runId; setPhase('running'); setStatus(t('plugins-runs.running')); setError('');
    try { await api.run(plan, approved); }
    catch (e) {
      if (active.current !== plan.runId) return;
      setError(errorText(e));
      try {
        await api.cancel(plan.runId);
        if (active.current !== plan.runId) return;
        active.current = null; setPhase('done'); setRequests([]); setStatus(t('plugins-runs.runError'));
      } catch (cancelError) {
        setStatus(t('plugins-runs.couldnTCheckRunStatus'));
        setError(errorText(e) + t('plugins-runs.cancellationFailed') + errorText(cancelError));
      }
    }
  }
  async function cancel() {
    try { await api.cancel(plan.runId); }
    catch (e) { setError(errorText(e)); }
  }
  const started = useRef(false);
  useEffect(() => {
    let live = true;
    if (autoStart) queueMicrotask(() => { if (live && !started.current) { started.current = true; void run(); } });
    return () => { live = false; };
  }, [autoStart]);
  const log = (tools.length > 0 || (logTarget && requests.length > 0)) && <div>{!logTarget && <h3 className="font-medium">{t('plugins-runs.toolCallHistory')}</h3>}<ol aria-label={t('plugins-runs.toolCallHistory')}>
      {tools.map(({ call, result }, i) => <li key={i} className="text-sm">{call.name} · {result.status}
        {result.isError && result.content === 'insufficient_credit' && t('plugins-runs.insufficientCredits')}
        {result.content && !result.content.startsWith('data:') && <div>
          <button type="button" className="text-text-2 underline" aria-expanded={expandedResults.has(i)} onClick={() => setExpandedResults(previous => {
            const next = new Set(previous);
            if (next.has(i)) next.delete(i); else next.add(i);
            return next;
          })}>{t('plugins-runs.callResult')}</button>
          {expandedResults.has(i) && <p className="whitespace-pre-wrap break-words">{result.content}</p>}
        </div>}</li>)}
      {logTarget && requests.map(request => <li key={request.id}>{t('plugins-runs.awaitingApproval', { tool: request.tool })}</li>)}
    </ol></div>;
  return <section className="grid gap-4 rounded-lg border border-line bg-surface p-4">
    <header className="border-b border-line pb-3"><p className="text-sm text-text-2">{t('plugins-runs.agentRunRunPanel')}</p>
      <h2 className="mt-1 text-xl font-semibold">{plan.goal}</h2>
      <p className="mt-2 text-sm">{t('plugins-runs.executionPlanOtherEstimatedTotal', { length: plan.steps.length, value: costText(planCosts([plan])) })}</p>
      {isNovel && phase === 'ready' && <p>{t('plugins-runs.savesTheEpisodeManuscriptAndLorebookDraftAs')}</p>}
    </header>
    <ol className="grid list-decimal gap-2 pl-6">
      {plan.steps.map(step => <li key={step.stepId} className="border-b border-line py-2">
        <div className="flex items-center gap-2">
          {step.tool && step.cost !== 'subscription' && <StudioToggle bare label={step.summary} disabled={phase !== 'ready'} checked={approved.includes(step.stepId)}
            onChange={next => setApproved(next ? [...approved, step.stepId] : approved.filter(id => id !== step.stepId))} />}
          <span>{step.summary}</span>
        </div>
        <p className="text-sm text-text-2">{step.pluginId} · {step.tool ?? t('plugins-runs.noToolSpecified')} · {COST_LABELS[step.cost]} · {step.cost === 'external' && !step.tool
          ? t('plugins-runs.personalApiFeesBilledSeparately') : toolCostText(step.cost, step.estimateKrw)}</p>
        {BillingDetail && step.cost !== 'subscription' && (step.tool || step.cost !== 'external') && <BillingDetail cost={step.cost} plugin={step.pluginId} account={billing[step.pluginId]} estimate={step.estimateKrw}
          {...(phase === 'ready' && {onSaved: account => setBilling(previous => ({...previous, [step.pluginId]:account}))})}/>}
      </li>)}
    </ol>
    {coverTransfer && phase === 'ready' && <StudioToggle checked={shareRefs} onChange={setShareRefs}
      label={t('plugins-runs.allowSendingTheArtStyleTo', { destination: coverTransfer.destination, value: coverTransfer.titles.join(', ') })} />}
    <div className="flex gap-2">
      {!historical && phase !== 'running' && <Button onClick={onEdit}>{t('plugins-runs.editRequest')}</Button>}
      {phase === 'ready' && <Button variant="primary" disabled={!!coverTransfer && !shareRefs} onClick={() => void run()}>{t('plugins-runs.approveAndRun')}</Button>}
      {phase === 'running' && <Button onClick={() => void cancel()}>{t('plugins-runs.cancelRun')}</Button>}
    </div>
    {status && <p role="status">{status}</p>}
    {logTarget ? createPortal(log, logTarget) : log}
    {preview && <img src={preview} alt={t('plugins-runs.generatedCover')} className="max-h-80 max-w-full object-contain" />}
    {output && (output.startsWith('data:audio/mpeg;base64,')
      ? <audio aria-label={t('plugins-runs.generatedAudio')} controls src={output} />
      : <p className="whitespace-pre-wrap break-words">{display ? display(output) : output}</p>)}
    {!historical && onHumanize && manuscript && <Button onClick={() => onHumanize(manuscript)}>{t('plugins-runs.polishTextHumanize')}</Button>}
    {error && <p role="alert">{error}</p>}
    {requests[0] && <ConfirmSheet key={requests[0].id} request={requests[0]} account={billing[requests[0].pluginId]} onDismiss={dismiss} />}
  </section>;
}
