import { t } from '../i18n/index.ts';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { IconButton } from './IconButton.tsx';

export interface DialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  description?: ReactNode;
  /** 아래 행동 버튼 줄. 주 행동을 오른쪽 끝에 둔다. */
  actions?: ReactNode;
  children?: ReactNode;
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** 화면 가운데 뜨는 모달. Esc·바깥 누르기로 닫고, 열리면 첫 입력 요소에 초점을 두고 닫히면 연 자리로 돌려준다. */
export function Dialog({ open, title, onClose, description, actions, children }: DialogProps) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const first = panel.current?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? panel.current)?.focus();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') { onClose(); return; }
      // 초점 가두기: Tab 이 창 밖으로 나가지 않고 처음과 끝을 돈다.
      if (event.key !== 'Tab' || !panel.current) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const head = items[0];
      const tail = items.at(-1);
      if (!head || !tail) { event.preventDefault(); panel.current.focus(); return; }
      const now = document.activeElement;
      const inside = now instanceof Node && panel.current.contains(now);
      if (event.shiftKey && (!inside || now === head || now === panel.current)) { event.preventDefault(); tail.focus(); }
      else if (!event.shiftKey && (!inside || now === tail)) { event.preventDefault(); head.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      opener?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-(--oc-z-modal) grid place-items-center p-4">
      <button type="button" aria-label={t('screenShell.close')} tabIndex={-1} className="absolute inset-0 h-full w-full bg-scrim/40" onClick={onClose} />
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
        className="relative grid max-h-[85vh] w-full max-w-[420px] gap-4 overflow-y-auto rounded-lg border border-line bg-bg p-5 text-text">
        <div className="flex items-start justify-between gap-3">
          <div className="grid gap-1">
            <h2 id={titleId} className="text-base font-semibold">{title}</h2>
            {description ? <div className="text-sm text-text-2">{description}</div> : null}
          </div>
          <IconButton label={t('screenShell.close')} icon="x" size="sm" onClick={onClose} />
        </div>
        {children}
        {actions ? <div className="flex flex-wrap justify-end gap-2">{actions}</div> : null}
      </div>
    </div>
  );
}
