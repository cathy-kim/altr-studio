import { useEffect, useId, useRef, type ReactNode } from 'react';
import { t } from '../../../../i18n/index.ts';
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

/** A centered Studio dialog over a scrim. Escape, the close button or a press on the scrim closes it. */
export function StudioModal({ title, name, wide = false, onClose, children }: StudioModalProps) {
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef(onClose);
  useEffect(() => { latest.current = onClose; });
  useEffect(() => {
    box.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') latest.current(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, []);
  return <div className="oc-sv5m-scrim" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div ref={box} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className="oc-sv5m" data-wide={wide || undefined} data-studio={name}>
      <div className="oc-sv5m__head">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="oc-sv5m__x" data-studio="modal-close" aria-label={t('plugins-studio.close')} title={t('plugins-studio.close')} onClick={onClose}>
          <TopIcon name="x" size={16} strokeWidth={1.75} />
        </button>
      </div>
      {children}
    </div>
  </div>;
}
