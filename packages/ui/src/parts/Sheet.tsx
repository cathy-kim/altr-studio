import { t } from '../i18n/index.ts';
import { useEffect, type ReactNode } from 'react';

export interface SheetProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  placement?: 'side' | 'center' | 'wide' | 'chat';
  dimBackground?: boolean;
}

const panels = {
  side: 'md:inset-y-0 md:right-0 md:left-auto md:max-h-none md:w-[400px] md:rounded-none md:border-y-0 md:border-r-0',
  center: 'md:inset-auto md:top-1/2 md:left-1/2 md:-translate-x-1/2 md:-translate-y-1/2 md:w-[420px]',
  wide: 'md:inset-auto md:top-1/2 md:left-1/2 md:-translate-x-1/2 md:-translate-y-1/2 md:w-[min(860px,94vw)]',
  chat: 'max-h-[72vh] md:inset-x-auto md:bottom-16 md:left-[max(1rem,calc(50%-22rem))] md:w-[420px]',
};

/** 좁은 화면에서는 아래에서 올라오고, 넓은 화면에서는 오른쪽에 붙는 패널. 뒤를 흐리게 하지 않고 바탕색으로 덮는다. */
export function Sheet({ open, title, onClose, children, placement = 'side', dimBackground = false }: SheetProps) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40">
      <button type="button" aria-label={t('screenShell.close')} tabIndex={-1}
        className={`absolute inset-0 h-full w-full ${placement === 'chat' ? 'bg-primary/40 md:bg-transparent' : dimBackground ? 'bg-scrim/40' : 'bg-bg/70'}`} onClick={onClose} />
      <div
        role="dialog"
        data-placement={placement}
        aria-modal="true"
        aria-label={title}
        className={`absolute inset-x-0 bottom-0 flex max-h-[85vh] flex-col rounded-lg border border-line bg-bg ${panels[placement]}`}
      >
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-line px-4">
          <h2 className="text-sm font-semibold text-text">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-sm text-text-2 hover:bg-surface-2">{t('screenShell.close')}</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
      </div>
    </div>
  );
}
