import { useEffect, useRef, useState } from 'react';
import { t, useI18n } from '../../../../i18n/index.ts';
import { TOUR, tipPlacement, type Rect, type TourStep } from './onboarding.ts';
import { hasOpenModal } from '../../../../parts/useModalFocus.ts';
import { HomeIcon } from './HomeIcons.tsx';
import './home.css';

interface CoachProps {
  /** Zero based step of {@link TOUR}. */
  readonly step: number;
  readonly onNext: () => void;
  readonly onSkip: () => void;
  /** 안내 장들. 기본은 작업 화면 투어(TOUR), 팀 홈은 첫 방문 2장을 준다. */
  readonly steps?: readonly TourStep[];
}

/** The work screen tour: a ring on the [data-tour] target inside the parent element and a note beside it. Render it as the last child of the work body. */
export function Coach({ step, onNext, onSkip, steps = TOUR }: CoachProps) {
  useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const current = steps[step];
  const key = current?.key;
  const delay = current?.delay ?? 80;
  const skip = useRef(onSkip);
  useEffect(() => { skip.current = onSkip; });
  // 안내 말풍선도 Esc 로 닫는다(건너뛰기와 같다). 모달(출판 창 등)이 떠 있거나 메뉴가 먼저 Esc 를 처리했으면(defaultPrevented) 그 창의 Esc 다.
  // window 에서 들어 document 의 메뉴 닫기(useDismiss)보다 늦게 불린다.
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !hasOpenModal()) skip.current(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);
  useEffect(() => {
    setRect(null);
    const measure = () => {
      const host = ref.current?.parentElement;
      const target = host?.querySelector<HTMLElement>('[data-tour="' + key + '"]');
      if (!host || !target) return;
      const h = host.getBoundingClientRect();
      const e = target.getBoundingClientRect();
      const k = host.offsetWidth ? h.width / host.offsetWidth : 1;
      setRect({ x: (e.left - h.left) / k, y: (e.top - h.top) / k, w: e.width / k, h: e.height / k });
    };
    const timer = setTimeout(measure, delay);
    window.addEventListener('resize', measure);
    return () => { clearTimeout(timer); window.removeEventListener('resize', measure); };
  }, [key, delay]);
  if (!current) return null;
  const last = step === steps.length - 1;
  return <div ref={ref} className="oc-sv5h-coach" data-studio="coach" data-step={step + 1} data-target={current.key}>
    {rect ? <span className="oc-sv5h-coach__ring" aria-hidden="true" style={{ left: rect.x - 4, top: rect.y - 4, width: rect.w + 8, height: rect.h + 8 }} /> : null}
    <div className="oc-sv5h-coach__tip" role="dialog" aria-labelledby="oc-sv5h-coach-title" data-placed={rect ? true : undefined} style={rect ? tipPlacement(rect, current.side) : undefined}>
      <span className="oc-sv5h-coach__n">{step + 1} / {steps.length}</span>
      <button type="button" className="oc-sv5h-coach__x" data-studio="coach-close" aria-label={t('plugins-studio.close')} title={t('plugins-studio.close')} onClick={onSkip}>
        <HomeIcon name="x" size={14} strokeWidth={1.75} />
      </button>
      <b id="oc-sv5h-coach-title">{t(current.title)}</b>
      <p>{t(current.text)}</p>
      <div className="oc-sv5h-foot">
        <button type="button" className="oc-sv5h-skip" data-studio="coach-skip" onClick={onSkip}>{t('plugins-studio.v5Skip')}</button>
        <button type="button" className="oc-sv5h-go" data-studio="coach-next" onClick={onNext}>{last ? t('plugins-studio.v5Begin') : t('plugins-studio.v5Next')}</button>
      </div>
    </div>
  </div>;
}
