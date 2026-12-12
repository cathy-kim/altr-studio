import { useState, type ReactNode } from 'react';
import { WORLD_TIERS, type WorldTier } from '@brnd-corp/altr-world-format';
import { useI18n } from '../../../../../i18n/index.ts';
import { errorText, m, type WorldEditorProps } from './fields.tsx';
import { TIER_REQUIRED, chooseTier, editWorld, fieldId, setAt } from './game-model.ts';

const TIER_LABEL: Record<WorldTier, [string, string]> = {
  teen: ['tierTeen', 'tierTeenHint'], general: ['tierGeneral', 'tierGeneralHint'], adult: ['tierAdult', 'tierAdultHint'],
};

export interface WorldCheckProps extends WorldEditorProps {
  /** 오류를 눌렀을 때 그 칸 경로로 옮겨 간다. */
  readonly onJump: (path: string) => void;
  /** world.json 내보내기. 없으면 버튼을 그리지 않는다. 등급 미선택·오류가 있으면 버튼이 막힌다. */
  /** 내보내기. Promise 를 돌려주면 끝날 때까지 버튼을 잠근다. */
  readonly onExport?: () => void | Promise<void>;
  /** 내보내기 줄 아래에 둘 것(World 올리기 줄). */
  readonly children?: ReactNode;
}

/** 이용 등급 고르기·검사 오류 목록·내보내기. 등급을 고르기 전에는 문서가 맞아도 내보낼 수 없다. */
export function WorldCheck({ state, onChange, onJump, onExport, children }: WorldCheckProps) {
  const { locale } = useI18n();
  const [exportBusy, setExportBusy] = useState(false);
  const handleExport = onExport ? async () => {
    if (exportBusy) return;
    setExportBusy(true);
    try { await onExport(); } finally { setExportBusy(false); }
  } : undefined;
  const tier = state.doc.tier;
  const errors = state.errors.filter(error => error.code !== TIER_REQUIRED);
  const status = !state.tierChosen ? m('exportBlockedTier') : errors.length > 0 ? m('exportBlockedErrors') : m('exportReady', { bytes: state.bytes ?? 0 });
  return <div className="wg-editor wg-check" role="group" aria-label={m('sectionCheck')}>
    <section className="wg-group" aria-labelledby="wg-tier-title">
      <header className="wg-group__head"><b id="wg-tier-title">{m('tier')}</b></header>
      <div id={fieldId('tier')} tabIndex={-1} role="radiogroup" aria-labelledby="wg-tier-title" className="wg-tiers wg-focus"
        {...(!state.tierChosen && { 'aria-invalid': true })}>
        {WORLD_TIERS.map(value => {
          const [label, hint] = TIER_LABEL[value];
          return <label key={value} className="wg-tier" data-on={tier === value || undefined}>
            <input type="radio" name="wg-tier" value={value} checked={tier === value} onChange={() => onChange(chooseTier(state, value))} />
            <span><b>{m(label)}</b><small>{m(hint)}</small></span>
          </label>;
        })}
      </div>
    </section>

    <section className="wg-group" aria-labelledby="wg-errors-title">
      <header className="wg-group__head">
        <b id="wg-errors-title">{m('errors')}</b>
        {errors.length > 0 && <span className="wg-count">{m('errorCount', { n: errors.length })}</span>}
      </header>
      {errors.length === 0
        ? <p className="wg-empty">{m('errorsNone')}</p>
        : <ul className="wg-errors" aria-labelledby="wg-errors-title">
          {errors.map((error, index) => {
            const body = <>
              <code>{error.path || '/'}</code>
              <span className="wg-error__code">{error.code}</span>
              <span className="wg-error__text">{errorText(error, locale)}</span>
            </>;
            return <li key={`${error.path}-${error.code}-${index}`} className="wg-error-row">
              {/* 문서 전체 오류(path '')는 옮겨 갈 칸이 없어 버튼으로 두지 않는다. */}
              {error.path === ''
                ? <div className="wg-error">{body}</div>
                : <button type="button" className="wg-error" onClick={() => onJump(error.path)} title={m('jump')}>{body}</button>}
              {/* 형식에 없는 칸은 화면에 그 칸이 없으니 여기서 바로 지운다. */}
              {error.code === 'unknown_field' && <button type="button" className="studio-mini" aria-label={`${m('removeField')}: ${error.path}`}
                onClick={() => onChange(editWorld(state, draft => setAt(draft, error.path, undefined, { optional: true })))}>{m('removeField')}</button>}
            </li>;
          })}
        </ul>}
    </section>

    {onExport && <div className="wg-export">
      <button type="button" className="studio-mini" disabled={state.exportDisabled || exportBusy} onClick={handleExport} aria-describedby="wg-export-status">{m('export')}</button>
      <small id="wg-export-status" role="status">{status}</small>
    </div>}
    {children}
  </div>;
}
