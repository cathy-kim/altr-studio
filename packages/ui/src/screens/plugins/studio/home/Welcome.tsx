import { useId, useState } from 'react';
import { t } from '../../../../i18n/index.ts';
import { AssetImg } from '../../../../parts/AssetImg.tsx';
import { useFloatingPanel } from '../../../../parts/useFloatingPanel.tsx';
import { useModalFocus } from '../../../../parts/useModalFocus.ts';
import { HomeIcon } from './HomeIcons.tsx';
import { STUDIO_KINDS, kindAbout, kindHas, kindIcon, kindLabel, welcomeRows, type KindChoice, type StudioKind } from './home-model.ts';
import { WelcomeDemo, type WelcomeDemoData } from './WelcomeDemo.tsx';

export interface Subscription { readonly id: string; readonly name: string; readonly connected: boolean }

interface WelcomeProps {
  readonly step: 0 | 1;
  /** Subscriptions the author can connect (Connect); connected ones become models. */
  readonly subscriptions: readonly Subscription[];
  readonly onSubscription?: (id: string, connect: boolean) => void;
  /** The model the composer will use: the picked row of page one. */
  readonly provider: string;
  /** Up to three example pictures for the strip at the top of both pages. */
  readonly art: readonly string[];
  readonly demo?: WelcomeDemoData;
  readonly kind: KindChoice;
  readonly onKind: (kind: StudioKind) => void;
  readonly onNext: () => void;
  /** "Start without the guide": closes everything and marks onboarding seen. */
  readonly onSkip: () => void;
  /** Closes the popup and hands focus to the composer. */
  readonly onWrite: () => void;
}

/** The first visit popup: page one picks the model source and shows a worked example, page two picks what to make. */
export function Welcome(props: WelcomeProps) {
  const { step, kind } = props;
  const anyConnected = props.subscriptions.some(s => s.connected);
  const [more, setMore] = useState(false);
  const rows = welcomeRows(props.subscriptions, props.provider);
  const row = (s: Subscription) => <div key={s.id} data-studio="welcome-provider" data-provider={s.id} data-on={(s.connected && s.id === props.provider) || undefined}>
    <b>{t('plugins-studio.v5ProviderSubscription', { provider: s.name })}</b>
    <small>{s.connected ? t('plugins-studio.v5Connected') : t('plugins-studio.v5UseMySubscription')}</small>
    {s.connected && s.id === props.provider ? <HomeIcon name="check" size={14} strokeWidth={2.2} /> : null}
    <button type="button" className="oc-sv5h-provs__act" disabled={!props.onSubscription} onClick={() => props.onSubscription?.(s.id, !s.connected)}>
      {s.connected ? t('plugins-studio.v5Disconnect') : t('plugins-studio.v5AddProvider')}
    </button>
  </div>;
  const art = props.art.slice(0, 3);
  const titleKeys = welcomeTitleKeys(anyConnected);
  const hintId = useId();
  // 안내 창도 모달 기본 동작을 따른다: 오른쪽 위 X·Esc 는 '안내 없이 시작'과 같고, 위 띠를 끌어 옮기고 가장자리로 크기를 바꾼다.
  const floating = useFloatingPanel({ open: true });
  useModalFocus(true, floating.panelRef, props.onSkip);
  return <div className="oc-sv5h-scrim">
    <div ref={floating.panelRef} style={floating.style} tabIndex={-1} className="oc-sv5h-welcome" data-studio="welcome" data-step={step + 1} role="dialog" aria-modal="true" aria-labelledby="oc-sv5h-welcome-title" data-wide={step === 0 && props.demo ? true : undefined}>
      <div className="oc-sv5h-welcome__grip" {...floating.handleProps} aria-labelledby="oc-sv5h-welcome-title" aria-describedby={hintId}><span id={hintId} className="oc-sv5h-welcome__sr">{t('screenShell.dialogMoveHint')}</span></div>
      <button type="button" className="oc-sv5h-welcome__x" data-studio="welcome-close" data-dialog-close="" aria-label={t('plugins-studio.close')} title={t('plugins-studio.close')} onClick={props.onSkip}>
        <HomeIcon name="x" size={16} strokeWidth={1.75} />
      </button>
      <div className="oc-sv5h-welcome__body">
      {step === 1 && art.length ? <div className="oc-sv5h-welcome__art" data-studio="welcome-art" aria-hidden="true">
        {art.map(src => <AssetImg key={src} src={src} alt="" />)}
      </div> : null}
      {step === 0 ? <>
        <h2 className="oc-sv5h-welcome__title" id="oc-sv5h-welcome-title" data-studio="welcome-title">{t(titleKeys[0])}<br />{t(titleKeys[1])}</h2>
        <p className="oc-sv5h-welcome__sub">{t(titleKeys[2])}</p>
        <div className="oc-sv5h-provs">
          {rows.main.map(row)}
          {more ? rows.more.map(row) : null}
          {rows.more.length ? <button type="button" className="oc-sv5h-provs__more" data-studio="welcome-more" aria-expanded={more} onClick={() => setMore(v => !v)}>
            {more ? t('plugins-studio.v5FewerProviders') : t('plugins-studio.v5MoreProviders', { count: rows.more.length })}
          </button> : null}
        </div>
        {props.demo ? <WelcomeDemo demo={props.demo} /> : null}
      </> : <>
        <h2 className="oc-sv5h-welcome__title" id="oc-sv5h-welcome-title">{t('plugins-studio.v5WelcomeTitle2')}</h2>
        <p className="oc-sv5h-welcome__sub">{t('plugins-studio.v5WelcomeSub2')}</p>
        <div className="oc-sv5h-welcome__kinds">
          {STUDIO_KINDS.map(k => <button key={k} type="button" className="oc-sv5h-tip" data-studio="welcome-kind" data-kind={k} aria-pressed={kind === k}
            data-on={kind === k || undefined} onClick={() => props.onKind(k)}>
            <span className="oc-sv5h-tip__ico"><HomeIcon name={kindIcon(k)} /></span><b>{kindLabel(k)}</b><span>{kindAbout(k)}</span><small>{kindHas(k)}</small>
          </button>)}
        </div>
      </>}
      <div className="oc-sv5h-foot">
        <span className="oc-sv5h-dots">
          {[0, 1].map(i => <i key={i} data-studio="welcome-step" data-step={i + 1} data-on={step === i || undefined}
            aria-label={t('plugins-studio.v5WelcomeStep', { step: i + 1, total: 2 })} aria-current={step === i ? 'step' : undefined} />)}
        </span>
        {step === 0 ? <>
          <button type="button" className="oc-sv5h-skip" data-studio="welcome-skip" onClick={props.onSkip}>{t('plugins-studio.v5StartWithoutGuide')}</button>
          <button type="button" className="oc-sv5h-go" data-studio="welcome-next" onClick={props.onNext}>{t('plugins-studio.v5NextWrite')}</button>
        </> : <>
          <button type="button" className="oc-sv5h-skip" data-studio="welcome-write" onClick={props.onWrite}>{t('plugins-studio.v5WriteMyself')}</button>
          <button type="button" className="oc-sv5h-go" data-studio="welcome-start" disabled={kind === 'auto'} data-off={kind === 'auto' || undefined}
            onClick={props.onWrite}>{t('plugins-studio.v5StartWithThis')}</button>
        </>}
      </div>
      </div>
      {floating.resizeHandles}
    </div>
  </div>;
}

/** Title, second title line and subtitle of the first page: the connected subscription, or connecting one when none is. */
export function welcomeTitleKeys(connected: boolean): readonly [string, string, string] {
  if (connected) return ['plugins-studio.v5WelcomeTitleConnected', 'plugins-studio.v5WelcomeTitleConnectedMore', 'plugins-studio.v5WelcomeSubConnected'];
  return ['plugins-studio.v5WelcomeTitleConnect', 'plugins-studio.v5WelcomeTitleConnectMore', 'plugins-studio.v5WelcomeSubConnect'];
}
