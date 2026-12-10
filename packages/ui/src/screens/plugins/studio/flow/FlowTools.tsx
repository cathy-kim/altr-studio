import { t, useI18n } from '../../../../i18n/index.ts';
import { autoLayout, resetView, type LayoutState } from '../state/layout.ts';
import { FlowIcon } from './FlowIcons.tsx';
import './flow.css';

export interface FlowToolsProps {
  readonly layout: LayoutState;
  readonly onLayout: (next: LayoutState) => void;
}

/** The flow tab's strip tools: put the nodes back in their first places, and the zoom that returns to 100% on click. */
export function FlowTools({ layout, onLayout }: FlowToolsProps) {
  useI18n();
  const percent = Math.round(layout.view.zoom * 100);
  return <>
    <button type="button" className="oc-sv5f-tool" data-studio="auto-layout" title={t('plugins-studio.v5AutoLayoutTitle')}
      onClick={() => onLayout(autoLayout(layout))}>
      <FlowIcon name="layout" size={14} />{t('plugins-studio.v5AutoLayout')}
    </button>
    <button type="button" className="oc-sv5f-tool" data-studio="zoom" data-zoom={percent} title={t('plugins-studio.v5ZoomReset')}
      aria-label={t('plugins-studio.v5ZoomValue', { percent }) + ', ' + t('plugins-studio.v5ZoomReset')} onClick={() => onLayout(resetView(layout))}>
      {t('plugins-studio.v5ZoomValue', { percent })}
    </button>
  </>;
}
