import { useI18n, t } from '../../i18n/index.ts';
import type { ApprovalRequest, ApprovalResponse, BillingAccount } from '@opencharacter/core/studio';
import { useEffect, useRef, useState } from 'react';
import { usePluginApi } from '../../studio-context.ts';
import { COST_LABELS, billingBalanceText, errorText, toolCostText } from '../../labels.ts';
import { Button } from '../../parts/Button.tsx';
import { StudioToggle } from './StudioToggle.tsx';
import { Sheet } from '../../parts/Sheet.tsx';
import { useProductSlots } from '../../product-slots.tsx';

export function ConfirmSheet({ request, onDismiss, account }: { request: ApprovalRequest; onDismiss: (id: string) => void; account?: BillingAccount|undefined }) {
  const { locale } = useI18n();
  const api = usePluginApi();
  // 결제 수단 문구는 본 앱이 결제 조각으로 넘긴다. 공개 Studio 는 바깥 계정 메모가 없어 이 칸에 계정 이름만 보인다.
  const methodLabel = useProductSlots().billing?.methodLabel ?? ((method: string) => method);
  const [busy, setBusy] = useState(false);
  const [remember, setRemember] = useState(false);
  const sending = useRef(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => onDismiss(request.id), Math.max(0, request.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [request, onDismiss]);
  async function answer(decision: ApprovalResponse['decision']) {
    if (sending.current || Date.now() >= request.expiresAt) return;
    sending.current = true;
    setBusy(true); setError('');
    try {
      await api.answerApproval({ requestId: request.id, decision,
        ...(decision === 'approve' && remember && { rememberForRun: true }) });
      onDismiss(request.id);
    } catch (e) { setError(errorText(e)); }
    finally { sending.current = false; setBusy(false); }
  }
  async function cancel() {
    setBusy(true);
    try {
      await api.cancel(request.runId);
      onDismiss(request.id);
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }
  return <Sheet open placement="center" title={request.effect || request.reason === 'effect' ? t('plugins-market.reviewToolEffect') : request.reason === 'off_plan' ? t('plugins-market.reviewUnplannedTool') : t('plugins-market.reviewPlanStep')} onClose={() => void answer('deny')}>
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 break-words text-sm">
      <dt>{t('plugins-market.plugin')}</dt><dd>{request.pluginId}</dd>
      <dt>{t('plugins-market.tool')}</dt><dd>{request.tool}</dd>
      {request.effect && <><dt>{t('plugins-market.effect')}</dt><dd>{request.effect === 'delete' ? t('plugins-market.effectDelete') : t('plugins-market.effectWrite')}</dd></>}
      <dt>{t('plugins-market.inputSummary')}</dt><dd>{request.inputSummary}</dd>
      <dt>{t('plugins-market.costType')}</dt><dd>{COST_LABELS[request.cost]}</dd>
      <dt>{t('plugins-market.paymentMethod')}</dt><dd>{request.cost === 'external' ? (account ? methodLabel(account.method) : request.pluginId+t('plugins-market.connectedAccount')) : COST_LABELS[request.cost]}</dd>
      {request.cost === 'external' && <><dt>{t('plugins-market.accountBalance')}</dt><dd>{account ? billingBalanceText(account) : t('plugins-market.balanceUnavailable')}</dd></>}
      {request.estimateKrw !== undefined && <><dt>{t('plugins-market.estimatedCost')}</dt><dd>{toolCostText(request.cost, request.estimateKrw)}</dd></>}
      {request.capMilliwon !== undefined && <><dt>{t('plugins-market.spendingLimit')}</dt><dd>{toolCostText(request.cost, request.capMilliwon / 1000)}</dd></>}
      <dt>{t('plugins-market.approvalDeadline')}</dt><dd>{new Date(request.expiresAt).toLocaleTimeString(locale)}</dd>
    </dl>
    {request.capMilliwon !== undefined && <StudioToggle disabled={busy} checked={remember} onChange={setRemember} label={t('plugins-market.rememberForThisRunWhenTheToolCost')} />}
    <div className="mt-5 flex gap-2">
      <Button disabled={busy} onClick={() => void answer('deny')}>{t('plugins-market.deny')}</Button>
      <Button disabled={busy} variant="primary" onClick={() => void answer('approve')}>{remember ? t('plugins-market.allowWithinThisScope') : t('plugins-market.allowThisCall')}</Button>
    </div>
    {error && <div className="mt-3 grid gap-2"><p role="alert">{error}</p>
      <Button disabled={busy} onClick={() => void cancel()}>{t('plugins-market.cancelRun')}</Button>
    </div>}
  </Sheet>;
}
