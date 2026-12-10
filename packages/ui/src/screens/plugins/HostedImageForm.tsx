import { useI18n, t } from '../../i18n/index.ts';
import { useEffect, useRef, useState } from 'react';
import type { GeneratedImage, HostedImages, ImageRequest, ImageStatus } from '../../hosted-images.ts';
import { approvedImages, forgetApproval, saveApproval, type ImageTarget } from '../../pending-images.ts';
import { errorText } from '../../labels.ts';
import { Button } from '../../parts/Button.tsx';
import { Sheet } from '../../parts/Sheet.tsx';
import { useProductSlots } from '../../product-slots.tsx';

const getReasons = (): Record<string, string> => ({
  minor_appearance: t('plugins-publish.charactersWhoAppearToBeMinorsCanT'),
  real_person: t('plugins-publish.realPeopleSFacesOrNamesCanT'),
  nsfw: t('plugins-publish.adultImagesCanTBeGeneratedInGeneral'),
  not_configured: t('plugins-publish.connectToTheHostedImageServer'),
  project_tool_disabled: t('plugins-publish.theCreatorTurnedOffSceneImagesForThis'),
  image_not_found: t('plugins-publish.noImageYetTryAgainWithTheSame'),
  image_in_progress: t('plugins-publish.yourImageIsBeingGeneratedCheckTheSame'),
  adult_verification_required: t('plugins-publish.checkYourAccountSAgeVerificationStatus'),
  moderation_unavailable: t('plugins-publish.theImageCheckCouldnTFinish'),
});

interface Attempt {
  draft: string;
  input: ImageRequest;
  price: number;
  delivered?: boolean;
  receiptMissing?: boolean;
  pending?: ReturnType<HostedImages['generate']>;
}

const attemptsByClient = new WeakMap<HostedImages, Map<string, Attempt>>();

function attemptsFor(api: HostedImages) {
  let attempts = attemptsByClient.get(api);
  if (!attempts) { attempts = new Map(); attemptsByClient.set(api, attempts); }
  return attempts;
}

interface Props {
  api: HostedImages; title: string; initialPrompt?: string; pluginId?: string; adultWork?: boolean;
  contextId?: string; projectId?: string; conversationId?: string;
  onPreferenceChange?: () => void;
  onGenerated?: (result: GeneratedImage) => void;
  target?: ImageTarget;
  canGenerate?: boolean;
  stylePrompt?: string;
  draft?: { text: string; update: (text: string) => void };
  /** 입력 바가 장면 설명 입력을 맡을 때 이 폼의 입력칸을 그리지 않는다. */
  hideField?: boolean;
  /** 요청 처리 중이거나 영수증 확인 중이라 설명을 바꿀 수 없을 때 알린다. */
  onLockChange?: (locked: boolean) => void;
  /** 받으면 연결 확인 실패를 폼 안에 그리지 않고 화면의 연결 안내로 넘긴다(같은 원인을 두 번 알리지 않는다). 풀리면 undefined. */
  onStatusError?: (problem: { cause: string; retry: () => void; checking: boolean } | undefined) => void;
}

export function HostedImageForm({ api, title, initialPrompt = '', pluginId, adultWork = false, draft, contextId = 'studio', projectId,
  conversationId, onPreferenceChange, onGenerated, target, stylePrompt, canGenerate = true, hideField = false, onLockChange, onStatusError }: Props) {
  const { locale } = useI18n();
  // 크레딧 충전은 본 앱 몫이다. 없으면 부족 안내만 보인다.
  const Topup = useProductSlots().billing?.Topup;
  const attempts = attemptsFor(api);
  const inFlightOnMount = useRef(attempts.get(contextId)?.pending);

  const [localPrompt, setLocalPrompt] = useState(initialPrompt);
  const prompt = draft?.text ?? localPrompt;
  const setPrompt = draft?.update ?? setLocalPrompt;
  const updateDraft = useRef(setPrompt);
  updateDraft.current = setPrompt;
  const [status, setStatus] = useState<ImageStatus>();
  const [image, setImage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [approved, setApproved] = useState(false);
  const [sheet, setSheet] = useState<'verify' | 'topup'>();
  const [refresh, setRefresh] = useState(0);
  const [checking, setChecking] = useState(false);
  const pending = useRef(false);
  const adult = status?.adultVerified === true && (status.adultEnabled || adultWork);
  const locked = busy || approved;
  useEffect(() => { onLockChange?.(locked); }, [locked, onLockChange]);
  const statusFailed = !status && !!error;
  const reportStatus = useRef(onStatusError);
  reportStatus.current = onStatusError;
  useEffect(() => {
    reportStatus.current?.(statusFailed ? { cause: error, retry: () => setRefresh(n => n + 1), checking } : undefined);
  }, [statusFailed, error, checking]);
  useEffect(() => () => reportStatus.current?.(undefined), []);
  const quietStatus = statusFailed && !!onStatusError;

  useEffect(() => {
    let live = true;
    setChecking(true);
    void api.status().then(async value => {
      if (!live) return;
      setChecking(false);
      setStatus(value); setError('');
      const saved = approvedImages(conversationId).find(order => order.context === contextId);
      setApproved(!!saved);
      let attempt = attempts.get(contextId);
      if (saved && attempt?.input.idempotencyKey !== saved.input.idempotencyKey) {
        attempt = { ...saved };
        attempts.set(contextId, attempt);
      }
      if (!attempt || attempt.input.pluginId !== pluginId || attempt.input.adult !== (value.adultVerified && (value.adultEnabled || adultWork))) return;
      if (onGenerated && attempt.delivered) return;
      updateDraft.current(attempt.draft);
      await deliver(attempt, () => live, true, inFlightOnMount.current);
      inFlightOnMount.current = undefined;
    })
      .catch(cause => { if (live) { setChecking(false); setStatus(undefined); setError(errorText(cause)); } });
    return () => { live = false; };
  }, [api, refresh, contextId, pluginId, adultWork]);

  async function startVerification() {
    if (!api.verifyAdult || pending.current) return;
    pending.current = true;
    setBusy(true); setError('');
    try {
      const address = new URL(await api.verifyAdult());
      if (address.origin !== 'https://verify.stripe.com') throw new Error(t('plugins-publish.couldnTVerifyTheAgeVerificationUrl'));
      window.open(address.href, '_blank', 'noopener,noreferrer');
    } catch (cause) { setError(errorText(cause)); }
    finally { pending.current = false; setBusy(false); }
  }
  async function changeMode() {
    if (!status?.adultVerified) { setSheet('verify'); return; }
    if (pending.current) return;
    pending.current = true;
    setBusy(true); setError('');
    try { setStatus(await api.preference(!adult)); setImage(''); setRefresh(n => n + 1); onPreferenceChange?.(); }
    catch (cause) { setError(errorText(cause)); }
    finally { pending.current = false; setBusy(false); }
  }
  async function generate() {
    if (!status || !canGenerate || !prompt.trim() || pending.current) return;
    const description = [prompt.trim(), stylePrompt].filter(Boolean).join('\n');
    if (description.length > 4000) { setError(t('plugins-publish.useUpTo4000CharactersIncludingThe')); return; }
    const previous = attempts.get(contextId);
    if (approved && previous) {
      if (previous.input.adult !== adult || previous.input.pluginId !== pluginId) {
        setError(t('plugins-publish.useTheSameWorkPassAndViewingSettings'));
        return;
      }
      await deliver(previous, () => true, !previous.receiptMissing);
      return;
    }
    if (status.balance < status.price) { setSheet('topup'); return; }
    const attempt: Attempt = {
      draft: prompt, price: status.price,
      input: { prompt: description, adult, idempotencyKey: crypto.randomUUID(),
        ...(pluginId && {pluginId}), ...(projectId && {projectId}), ...(conversationId && {conversationId}) },
    };
    try {
      saveApproval({context:contextId, input:attempt.input, price:attempt.price, draft:prompt, target});
    } catch (cause) {
      setError(t('plugins-publish.couldnTSaveTheImageRequestOnThis') + errorText(cause));
      return;
    }
    attempts.set(contextId, attempt);
    setApproved(true);
    await deliver(attempt, () => true);
  }

  async function deliver(attempt: Attempt, live: () => boolean, restore = false, previous?: Attempt['pending']) {
    pending.current = true;
    setBusy(true); setError('');
    try {
      attempt.receiptMissing = false;
      const response = previous ?? attempt.pending ?? api.generate(restore ? { ...attempt.input, readOnly:true } : attempt.input);
      attempt.pending = response;
      const result = await response;
      if (!live() || attempts.get(contextId) !== attempt) return;
      if ('error' in result) {
        setImage('');
        attempt.receiptMissing = restore && result.status === 404 && result.error === 'image_not_found';
        if (result.status === 402 && result.error === 'insufficient_credit') setSheet('topup');
        else setError(getReasons()[result.error] ?? t('plugins-publish.couldnTVerifyTheResultCheckTheReceipt'));
        if (result.billing === 'refunded' || result.billing === 'not_charged') {
          forgetApproval(attempt.input);
          setApproved(false);
          attempts.delete(contextId);
        }
        return;
      }
      setImage(result.image); setStatus(current => current && ({ ...current, balance: result.balance }));
      if (onGenerated && !attempt.delivered) {
        onGenerated({ ...attempt.input, image: result.image, price: attempt.price });
        attempt.delivered = true;
      }
      forgetApproval(attempt.input);
      setApproved(false);
    } catch (cause) {
      if (live()) setError(t('plugins-publish.couldnTVerifyTheResult') + errorText(cause));
    }
    finally { attempt.pending = undefined; if (live()) { pending.current = false; setBusy(false); } }
  }
  // 연결 실패를 화면 안내에 넘겼으면 이 폼은 할 수 있는 일이 없으니 자리를 차지하지 않는다.
  if (quietStatus) return null;
  return <section className="grid gap-3 rounded-lg border border-line bg-surface p-4" data-hosted-image aria-label={title}>
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      {status && <span className="text-sm text-text-2">{t('plugins-publish.balanceCredits', { value: status.balance.toLocaleString(locale) })}</span>}
    </header>
    {status && <div className="flex flex-wrap items-center gap-3">
      <Button disabled={busy || (adultWork && adult)} aria-pressed={adult} onClick={() => void changeMode()}>{t('plugins-publish.adultView')}</Button>
      <span className="text-sm text-text-2">{adult ? t('plugins-publish.ageVerifiedUnfiltered') : t('plugins-publish.generalAdultImagesBlocked')}</span>
    </div>}
    {!hideField && <label className="grid gap-1 text-sm font-medium">{t('plugins-publish.sceneDescription')}<textarea rows={3} maxLength={4000} value={prompt} disabled={busy || approved} onChange={e => setPrompt(e.target.value)}
        className="rounded-md border border-line bg-bg p-3 font-normal" />
    </label>}
    {!canGenerate && <p>{t('plugins-publish.checkThisWorkSSceneImageToolSettings')}</p>}
    {error && <p role="alert" className="text-sm">{error}</p>}
    {!status && error ? <Button onClick={() => setRefresh(n => n + 1)}>{t('plugins-publish.checkConnection')}</Button> :
      <Button variant="primary" className="justify-self-start" disabled={busy || !canGenerate || !status || !prompt.trim()} onClick={() => void generate()}>
        {busy ? t('plugins-publish.processing') : status ? (approved && !attempts.get(contextId)?.receiptMissing ? t('plugins-publish.checkImageReceiptAgain') : t('plugins-publish.hostedImageCredits') + status.price + ')') : t('plugins-publish.checkingGenerationCost')}
      </Button>}
    {image && !onGenerated && <figure className="grid gap-2"><img src={image} alt={t('plugins-publish.generatedImage')} className="max-h-80 max-w-full object-contain object-left" />
      <a className="justify-self-start text-sm underline" href={image} download="scene.png">{t('plugins-publish.saveImage')}</a></figure>}
    <Sheet title={t('plugins-publish.topUpCredits')} open={sheet === 'topup'} onClose={() => { setSheet(undefined); setRefresh(n => n + 1); }}>
      <p className="mb-3 text-sm">{t('plugins-publish.notEnoughCreditsToGenerateAnImage')}</p>{Topup ? <Topup /> : null}
    </Sheet>
    <Sheet title={t('plugins-publish.ageVerification')} open={sheet === 'verify'} onClose={() => setSheet(undefined)}>
      <p>{t('plugins-publish.verifyYourAgeToGenerateAdultImages')}</p>
      {api.verifyAdult && <>
        <p className="text-sm text-text-2">{t('plugins-publish.verifyYourAgeWithAnIdAndA')}</p>
        <Button disabled={busy} onClick={() => void startVerification()}>{t('plugins-publish.verifyAgeWithStripe')}</Button>
        {error && <p className="text-sm">{error}</p>}
      </>}
      <Button onClick={() => { setSheet(undefined); setRefresh(n => n + 1); }}>{t('plugins-publish.refreshVerificationStatus')}</Button>
    </Sheet>
  </section>;
}
