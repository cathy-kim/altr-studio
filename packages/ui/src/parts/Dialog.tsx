import { t } from '../i18n/index.ts';
import { useId, type ReactNode } from 'react';
import { IconButton } from './IconButton.tsx';
import { useFloatingPanel } from './useFloatingPanel.tsx';
import { useModalFocus } from './useModalFocus.ts';

export interface DialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  description?: ReactNode;
  /** 아래 행동 버튼 줄. 주 행동을 오른쪽 끝에 둔다. */
  actions?: ReactNode;
  children?: ReactNode;
}

/**
 * 화면 가운데 뜨는 모달. 오른쪽 위 X·Esc·바깥 누르기로 닫는다. 제목 줄을 끌거나(초점 뒤 화살표) 옮기고,
 * 가장자리·모서리(또는 제목 줄에서 Shift+화살표)로 크기를 바꾼다. 화면 밖으로는 나가지 않고 본문은 안에서 스크롤한다.
 * 열리면 첫 입력 요소에 초점을 두고 닫히면 연 자리로 돌려준다.
 */
export function Dialog({ open, title, onClose, description, actions, children }: DialogProps) {
  const titleId = useId();
  const hintId = useId();
  const floating = useFloatingPanel({ open });
  useModalFocus(open, floating.panelRef, onClose);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-(--oc-z-modal) grid place-items-center p-4">
      <button type="button" aria-label={t('screenShell.close')} tabIndex={-1} className="absolute inset-0 h-full w-full bg-scrim/40" onClick={onClose} />
      <div ref={floating.panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} data-floating="" data-ui="dialog"
        style={floating.style}
        className="relative flex max-h-[min(85vh,calc(100vh-2rem))] w-full max-w-[420px] flex-col rounded-lg border border-line bg-bg text-text">
        <div {...floating.handleProps} aria-labelledby={titleId} aria-describedby={hintId} data-dialog-title=""
          className="flex shrink-0 items-start justify-between gap-3 rounded-t-lg px-5 pt-5 pb-1 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
          <div className="grid min-w-0 gap-1">
            <h2 id={titleId} className="text-base font-semibold">{title}</h2>
            {description ? <div className="text-sm text-text-2">{description}</div> : null}
          </div>
          <span id={hintId} className="sr-only">{t('screenShell.dialogMoveHint')}</span>
          <IconButton label={t('screenShell.close')} icon="x" size="sm" onClick={onClose} data-dialog-close="" />
        </div>
        {/* 본문을 오른쪽 6px·아래 12px 띄워(여백 합은 그대로 20px) 스크롤바를 크기 조정 손잡이가 덮지 않게 한다. */}
        <div data-dialog-body="" className="mr-1.5 mb-3 grid min-h-0 flex-1 content-start gap-4 overflow-y-auto pt-3 pr-3.5 pb-2 pl-5">
          {children}
          {actions ? <div className="flex flex-wrap justify-end gap-2">{actions}</div> : null}
        </div>
        {floating.resizeHandles}
      </div>
    </div>
  );
}
