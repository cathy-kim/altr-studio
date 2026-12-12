import { useId, type ReactNode } from 'react';
import { t } from '../../../../i18n/index.ts';
import { useFloatingPanel } from '../../../../parts/useFloatingPanel.tsx';
import { useModalFocus } from '../../../../parts/useModalFocus.ts';
import { TopIcon } from '../top/TopIcons.tsx';
import './modals.css';

interface StudioModalProps {
  readonly title: string;
  /** data-studio name of the dialog box. */
  readonly name: string;
  readonly wide?: boolean;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

/**
 * A centered Studio dialog over a scrim. Escape, the close button or a press on the scrim closes it.
 * Drag the title row (or focus it and use the arrow keys) to move it, drag an edge or corner (or Shift+arrows) to resize it.
 * It never leaves the screen, the body scrolls inside, and focus stays inside until it closes.
 */
export function StudioModal({ title, name, wide = false, onClose, children }: StudioModalProps) {
  const titleId = useId();
  const hintId = useId();
  const floating = useFloatingPanel({ open: true });
  useModalFocus(true, floating.panelRef, onClose);
  return <div className="oc-sv5m-scrim" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div ref={floating.panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className="oc-sv5m" data-ui="studio.modal" data-wide={wide || undefined} data-studio={name}
      style={floating.style}>
      <div className="oc-sv5m__head" {...floating.handleProps} aria-labelledby={titleId} aria-describedby={hintId}>
        <h2 id={titleId}>{title}</h2>
        <span id={hintId} className="oc-sv5m__sr">{t('screenShell.dialogMoveHint')}</span>
        <button type="button" className="oc-sv5m__x" data-studio="modal-close" data-dialog-close="" aria-label={t('plugins-studio.close')} title={t('plugins-studio.close')} onClick={onClose}>
          <TopIcon name="x" size={16} strokeWidth={1.75} />
        </button>
      </div>
      <div className="oc-sv5m__body">{children}</div>
      {floating.resizeHandles}
    </div>
  </div>;
}
