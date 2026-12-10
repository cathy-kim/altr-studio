import { useRef, useState, type ReactNode } from 'react';
import { t, useI18n } from '../../../../i18n/index.ts';
import type { ProviderOption } from '../chat/chat-model.ts';
import { ExampleGrid } from './ExampleGrid.tsx';
import { HomeAsk } from './HomeAsk.tsx';
import { HomeComposer } from './HomeComposer.tsx';
import { HomeProduction } from './HomeProduction.tsx';
import { HomeIcon } from './HomeIcons.tsx';
import { HomeSidebar, type HomeSection } from './HomeSidebar.tsx';
import {
  EMPTY_DRAFT, STUDIO_KINDS, askQuestions, createRequest, draftKind, kindAbout, kindHas, kindIcon, kindLabel, kindSeed, needsProduction, productionFor, withAnswers, withProduction,
  type CreateRequest, type HomeQuestion, type ExampleFilter, type HomeAttachment, type HomeDraft, type HomeExample, type HomeWork, type StudioKind,
} from './home-model.ts';
import type { ProductionSpec } from '@opencharacter/core/studio';
import type { Onboarding } from './useOnboarding.ts';
import type { AppId, AppSet } from '../../../../layout/app-slot.tsx';
import { Welcome, type Subscription } from './Welcome.tsx';
import type { WelcomeDemoData } from './WelcomeDemo.tsx';
import '../studio.css';
import './home.css';

export interface StudioHomeProps {
  readonly onboarding: Onboarding;
  readonly works: readonly HomeWork[];
  /** Examples from example-packs and bundled-packs. */
  readonly examples: readonly HomeExample[];
  /** The worked example the welcome popup shows; without it the popup skips the demo. */
  readonly demo?: WelcomeDemoData;
  /** Connected subscriptions offered as models. */
  readonly providers: readonly ProviderOption[];
  readonly provider: string;
  readonly onProvider: (id: string) => void;
  readonly subscriptions: readonly Subscription[];
  readonly onSubscription?: (id: string, connect: boolean) => void;
  /** Starts studio create; the route moves to the work screen when it resolves. */
  readonly onCreate: (request: CreateRequest) => Promise<void> | void;
  readonly onOpenWork: (id: string) => void;
  /** Opens the invite code and shared works; absent when the server does not announce sharing. */
  readonly onAcceptInvite?: () => void;
  readonly onNav?: (section: HomeSection) => void;
  readonly onReference?: () => Promise<readonly HomeAttachment[] | null | undefined>;
  /** Art styles read from the example packs' scenes. */
  readonly artStyles?: readonly string[];
  readonly onSkills?: () => void;
  /** The window's apps and the switch to one of them (the sidebar's "ALTR Studio" switcher). */
  readonly apps?: AppSet;
  readonly onApp?: (app: AppId) => void;
  /** 사이드바 왼쪽 아래 계정 칸(AI 연결 · 크레딧 · 설정). */
  readonly account?: ReactNode;
  /**
   * 만들기를 누르면 바로 작업 화면으로 간다: 질문·제작 설정 카드는 홈에 띄우지 않고 작업 화면 대화 칸에서 묻는다.
   * 없으면 옛 흐름(홈에서 묻고 확인한 뒤 만든다).
   */
  readonly instant?: boolean;
}

/** The Studio home: sidebar, one big composer, the first visit tips, kind chips and the example grid, plus the welcome popup. */
export function StudioHome(props: StudioHomeProps) {
  useI18n();
  const { onboarding, examples } = props;
  const [draft, setDraft] = useState<HomeDraft>(EMPTY_DRAFT);
  const [filter, setFilter] = useState<ExampleFilter>('all');
  const [busy, setBusy] = useState(false);
  // "Ask before making": the request waits here while its questions are answered one by one.
  const [asking, setAsking] = useState<{ readonly request: CreateRequest; readonly questions: readonly HomeQuestion[]; readonly picked: readonly number[] } | null>(null);
  // The production card: the request waits here, as the next turn under the sentence, until its settings are confirmed.
  const [producing, setProducing] = useState<{ readonly request: CreateRequest; readonly spec: ProductionSpec } | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const scroll = useRef<HTMLDivElement>(null);

  const pickKind = (kind: StudioKind) => {
    const seed = kindSeed(examples, kind);
    setDraft(d => ({ ...d, kind, from: null, text: seed }));
  };
  const follow = (example: HomeExample) => {
    setDraft(d => ({ ...d, from: example, text: example.recipe }));
    scroll.current?.scrollTo?.({ top: 0, behavior: 'smooth' });
    input.current?.focus({ preventScroll: true });
  };
  const make = async (request: CreateRequest) => {
    setBusy(true);
    try { await props.onCreate(request); } finally { setBusy(false); }
  };
  /** Every request but a world stops at the production card; a world is made right away. */
  const settle = async (request: CreateRequest) => {
    if (needsProduction(request)) { setProducing({ request, spec: productionFor(request) }); return; }
    await make(request);
  };
  const send = async () => {
    const request = createRequest(draft, props.provider);
    if (!request || busy || asking || producing) return;
    if (props.instant) { await make(request); return; }
    if (request.askFirst) { setAsking({ request, questions: askQuestions(request), picked: [] }); return; }
    await settle(request);
  };
  const confirmProduction = async () => {
    if (!producing) return;
    const request = withProduction(producing.request, producing.spec);
    setProducing(null);
    await make(request);
  };
  const answer = (option: number) => {
    if (!asking) return;
    const picked = [...asking.picked, option];
    if (picked.length < asking.questions.length) { setAsking({ ...asking, picked }); return; }
    setAsking(null);
    void settle(withAnswers(asking.request, asking.questions, picked));
  };
  const write = () => { onboarding.dispatch({ type: 'welcome-close' }); input.current?.focus(); };

  return <div className="oc-sv5h" data-studio="home">
    <HomeSidebar works={props.works} {...(props.account ? { account: props.account } : {})} onOpenWork={props.onOpenWork} onNav={props.onNav} {...(props.onAcceptInvite ? { onAcceptInvite: props.onAcceptInvite } : {})}
      {...(props.apps ? { apps: props.apps } : {})} {...(props.onApp ? { onApp: props.onApp } : {})}
      onReplay={() => { onboarding.dispatch({ type: 'replay' }); setDraft(EMPTY_DRAFT); }} />
    <main className="oc-sv5h-card">
      <div className="oc-sv5h-scroll" ref={scroll}>
        <div className="oc-sv5h-hero" data-tips={onboarding.tips || undefined}>
          <h1 className="oc-sv5h-hero__title">{t('plugins-studio.v5HeroTitle')}</h1>
          <p className="oc-sv5h-hero__sub">{t('plugins-studio.v5HeroSub')}</p>
          {onboarding.tips ? <section className="oc-sv5h-tips" data-studio="home-tips" aria-labelledby="oc-sv5h-tips-title">
            <div className="oc-sv5h-tips__head">
              <b id="oc-sv5h-tips-title">{t('plugins-studio.v5TipsTitle')}</b><span>{t('plugins-studio.v5TipsSub')}</span>
              <button type="button" className="oc-sv5h-iconbtn oc-sv5h-tips__x" data-studio="home-tips-close" aria-label={t('plugins-studio.v5CloseTips')} title={t('plugins-studio.v5CloseTips')}
                onClick={() => onboarding.dispatch({ type: 'tips-close' })}><HomeIcon name="x" /></button>
            </div>
            <div className="oc-sv5h-tips__row">
              {STUDIO_KINDS.map(k => <button key={k} type="button" className="oc-sv5h-tip" data-studio="home-tip" data-kind={k} aria-pressed={draft.kind === k && !draft.from}
                data-on={(draft.kind === k && !draft.from) || undefined} onClick={() => pickKind(k)}>
                <span className="oc-sv5h-tip__ico"><HomeIcon name={kindIcon(k)} /></span><b>{kindLabel(k)}</b><span>{kindAbout(k)}</span><small>{kindHas(k)}</small>
              </button>)}
            </div>
          </section> : null}
          <HomeComposer draft={draft} onDraft={setDraft} onSend={() => void send()} busy={busy} inputRef={input}
            providers={props.providers} provider={props.provider} onProvider={props.onProvider} works={props.works}
            onReference={props.onReference} {...(props.artStyles ? { artStyles: props.artStyles } : {})} onSkills={props.onSkills} />
          {draftKind(draft) === 'world' ? <p className="oc-sv5h-note" data-studio="home-world-note">{t('plugins-studio.v5WorldNote')}</p> : null}
          {draft.baseWorkId ? <p className="oc-sv5h-note" data-studio="home-base-note">{t('plugins-studio.v5BaseWorkNote')}</p> : null}
          {asking ? <HomeAsk questions={asking.questions} index={asking.picked.length} onAnswer={answer} onCancel={() => setAsking(null)} /> : null}
          {producing ? <HomeProduction text={producing.request.text} spec={producing.spec} busy={busy}
            onChange={spec => setProducing(current => current ? { ...current, spec } : current)}
            onConfirm={() => void confirmProduction()} onCancel={() => setProducing(null)} /> : null}
        </div>
        <ExampleGrid examples={examples} filter={filter} onFilter={setFilter} onFollow={follow} />
      </div>
    </main>
    {onboarding.welcome ? <Welcome step={onboarding.welcomeStep} subscriptions={props.subscriptions} onSubscription={props.onSubscription}
      provider={props.provider} art={examples.flatMap(e => e.image ? [e.image] : []).slice(0, 3)}
      demo={props.demo} kind={draft.from ? draft.from.kind : draft.kind} onKind={pickKind}
      onNext={() => onboarding.dispatch({ type: 'welcome-next' })} onSkip={() => onboarding.dispatch({ type: 'welcome-skip' })} onWrite={write} /> : null}
  </div>;
}
