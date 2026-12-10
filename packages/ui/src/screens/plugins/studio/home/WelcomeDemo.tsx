import { useState } from 'react';
import { t } from '../../../../i18n/index.ts';

export interface DemoScene { readonly image?: string; readonly title: string }

/** The worked example the welcome popup walks through, read from an example pack. */
export interface WelcomeDemoData {
  readonly title: string;
  /** The one line the author typed. */
  readonly prompt: string;
  readonly cover?: string;
  readonly portrait?: string;
  readonly cast: string;
  readonly episodes: number;
  readonly endings: number;
  /** Three scenes: the second step picks one, the third plays the second and third. */
  readonly scenes: readonly DemoScene[];
  /** The sample change request and the rewritten line it produces. */
  readonly request: string;
  readonly edited: string;
  /** The reader's choice in the play step, the line before it and the line after it. */
  readonly choice: string;
  readonly lineBefore: string;
  readonly lineAfter: string;
}

const STEPS = ['plugins-studio.v5DemoStep1', 'plugins-studio.v5DemoStep2', 'plugins-studio.v5DemoStep3'];
const HEADS = ['plugins-studio.v5DemoHead1', 'plugins-studio.v5DemoHead2', 'plugins-studio.v5DemoHead3'];

/** Three tabs showing how a work is made: one line, fixing in the flow, playing and listing. Nothing here publishes or pays. */
export function WelcomeDemo({ demo }: { demo: WelcomeDemoData }) {
  const [step, setStep] = useState(0);
  return <section className="oc-sv5h-demo" data-studio="welcome-demo" aria-label={t('plugins-studio.v5DemoLabel')}>
    <div className="oc-sv5h-demo__tabs" role="tablist" aria-label={t('plugins-studio.v5DemoTabs')}>
      {STEPS.map((key, i) => <button key={key} type="button" role="tab" id={'oc-sv5h-demo-tab-' + i} aria-selected={step === i}
        aria-controls="oc-sv5h-demo-panel" onClick={() => setStep(i)}><i>{i + 1}</i><b>{t(key)}</b></button>)}
    </div>
    <div className="oc-sv5h-demo__panel" id="oc-sv5h-demo-panel" role="tabpanel" aria-labelledby={'oc-sv5h-demo-tab-' + step}>
      <div className="oc-sv5h-demo__head"><b>{t(HEADS[step] ?? HEADS[0]!)}</b><span>{t('plugins-studio.v5DemoRealExample')}</span></div>
      {step === 0 ? <DemoLine demo={demo} /> : null}
      {step === 1 ? <DemoEdit demo={demo} /> : null}
      {step === 2 ? <DemoPlay demo={demo} /> : null}
    </div>
    <div className="oc-sv5h-demo__pager">
      <span>{t('plugins-studio.v5DemoPager', { step: step + 1, total: STEPS.length, title: demo.title })}</span>
      <div>
        {step > 0 ? <button type="button" onClick={() => setStep(step - 1)}>{t('plugins-studio.v5Prev')}</button> : null}
        {step < STEPS.length - 1 ? <button type="button" onClick={() => setStep(step + 1)}>{t('plugins-studio.v5NextExample')}</button> : null}
      </div>
    </div>
  </section>;
}

function DemoLine({ demo }: { demo: WelcomeDemoData }) {
  return <>
    <div className="oc-sv5h-demo__prompt"><small>{t('plugins-studio.v5DemoMyLine')}</small>{demo.prompt}</div>
    <div className="oc-sv5h-demo__result">
      {demo.cover ? <img src={demo.cover} alt="" /> : null}
      {demo.portrait ? <img src={demo.portrait} alt="" /> : null}
      <div>
        <b>{demo.title}</b>
        <p>{t('plugins-studio.v5DemoResultMeta', { name: demo.cast, episodes: demo.episodes, endings: demo.endings })}<br />{t('plugins-studio.v5DemoResultEach')}</p>
      </div>
      <span>{t('plugins-studio.v5DemoMadeTogether')}</span>
    </div>
  </>;
}

function DemoEdit({ demo }: { demo: WelcomeDemoData }) {
  const [selected, setSelected] = useState(Math.min(1, demo.scenes.length - 1));
  const [request, setRequest] = useState(demo.request);
  const [edited, setEdited] = useState(false);
  const scene = demo.scenes[selected];
  return <>
    <div className="oc-sv5h-demo__nodes">
      {demo.scenes.map((s, i) => <button type="button" key={s.title} aria-pressed={selected === i} onClick={() => { setSelected(i); setEdited(false); }}>
        {s.image ? <img src={s.image} alt="" /> : <i aria-hidden="true" />}<span>{s.title}</span>
      </button>)}
    </div>
    <div className="oc-sv5h-demo__edit">
      <input aria-label={t('plugins-studio.v5DemoEditLabel')} value={request} onChange={e => { setRequest(e.target.value); setEdited(false); }} />
      <button type="button" disabled={!request.trim()} onClick={() => setEdited(true)}>{t('plugins-studio.v5DemoShowEdit')}</button>
    </div>
    <div className="oc-sv5h-demo__note" aria-live="polite">
      {edited ? t('plugins-studio.v5DemoEditedNote', { text: demo.edited }) : t('plugins-studio.v5DemoSelectedNote', { scene: scene?.title ?? '' })}
    </div>
  </>;
}

function DemoPlay({ demo }: { demo: WelcomeDemoData }) {
  const [played, setPlayed] = useState(false);
  const scene = demo.scenes[played ? 2 : 1] ?? demo.scenes[0];
  return <>
    <div className="oc-sv5h-demo__play">
      <div className="oc-sv5h-demo__scene">
        {scene?.image ? <img src={scene.image} alt="" /> : null}
        <div><b>{demo.cast}</b><p>{played ? demo.lineAfter : demo.lineBefore}</p></div>
      </div>
      <div className="oc-sv5h-demo__sale">
        <b>{demo.title}</b>
        <button type="button" onClick={() => setPlayed(!played)}>{played ? t('plugins-studio.v5DemoReplay') : demo.choice}</button>
        <p>{t('plugins-studio.v5DemoReadAndChoose')}<br />{t('plugins-studio.v5DemoSellNote')}</p>
        <small>{t('plugins-studio.v5DemoPipeline')}</small>
      </div>
    </div>
    <div className="oc-sv5h-demo__note">{t('plugins-studio.v5DemoGuideNote')}</div>
  </>;
}
