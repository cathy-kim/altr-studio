import { t } from '../i18n/index.ts';
import { useId, type ReactNode } from 'react';
import { useMediaQuery } from '../layout/media-query.ts';
import { IconButton } from './IconButton.tsx';
import { useFloatingPanel } from './useFloatingPanel.tsx';
import { useModalFocus } from './useModalFocus.ts';

export interface SheetProps {
  open: boolean;
  /** 창 이름(aria-label). heading 이 없으면 제목 줄에도 이것을 보인다. */
  title: string;
  /** 제목 줄에 보일 제목. 폭에 따라 다른 문구를 보이는 창(결제 창)처럼 창 이름과 보이는 글을 나눌 때만 준다. */
  heading?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  /** 넓은 화면에서의 자리. 기본은 화면 가운데(center). side 는 옆에 붙는 탐색 서랍, chat 은 대화 입력창 위에만 쓴다. */
  placement?: 'side' | 'center' | 'wide' | 'chat';
  dimBackground?: boolean;
}

const panels = {
  side: 'md:inset-y-0 md:right-0 md:left-auto md:max-h-none md:w-[400px] md:rounded-none md:border-y-0 md:border-r-0',
  center: 'md:inset-auto md:top-1/2 md:left-1/2 md:-translate-x-1/2 md:-translate-y-1/2 md:w-[min(420px,calc(100vw-2rem))]',
  wide: 'md:inset-auto md:top-1/2 md:left-1/2 md:-translate-x-1/2 md:-translate-y-1/2 md:w-[min(860px,94vw)]',
  chat: 'max-h-[72vh] md:inset-x-auto md:bottom-16 md:left-[max(1rem,calc(50%-22rem))] md:w-[420px]',
};

const WIDE = '(min-width: 768px)';

/**
 * 좁은 화면에서는 아래에서 올라오고, 넓은 화면에서는 가운데 뜨는 패널. 뒤를 흐리게 하지 않고 바탕색으로 덮는다.
 * 오른쪽 위 X·Esc·바깥 누르기로 닫고, 열리면 창 자체에 초점을 둔 채 안에 가뒀다가 닫히면 연 자리로 돌려준다.
 * 넓은 화면의 가운데 창(center·wide)은 제목 줄을 끌어 옮기고 가장자리로 크기를 바꾼다.
 */
export function Sheet({ open, title, heading, onClose, children, placement = 'center', dimBackground = false }: SheetProps) {
  const wide = useMediaQuery(WIDE);
  const hintId = useId();
  const titleId = useId();
  const floats = wide && (placement === 'center' || placement === 'wide');
  const floating = useFloatingPanel({ open, enabled: floats });
  // 시트는 스스로 뜨는 확인·동의 창이 많고 좁은 화면에서도 쓴다. 처음 초점은 창 자체에 두고(토글·입력칸이 아니라) Tab 으로 들어간다.
  useModalFocus(open, floating.panelRef, onClose, true, 'panel');

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40">
      <button type="button" aria-label={t('screenShell.close')} tabIndex={-1}
        className={`absolute inset-0 h-full w-full ${placement === 'chat' ? 'bg-primary/40 md:bg-transparent' : dimBackground ? 'bg-scrim/40' : 'bg-bg/70'}`} onClick={onClose} />
      <div
        ref={floating.panelRef}
        role="dialog"
        data-ui="sheet"
        data-placement={placement}
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        style={floating.style}
        className={`absolute inset-x-0 bottom-0 flex max-h-[85vh] flex-col rounded-lg border border-line bg-bg outline-none ${panels[placement]}`}
      >
        <div {...floating.handleProps} aria-labelledby={floats ? titleId : undefined} aria-describedby={floats ? hintId : undefined}
          className="flex h-12 shrink-0 items-center justify-between gap-2 rounded-t-lg border-b border-line pr-2 pl-4 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
          <h2 id={titleId} className="min-w-0 truncate text-sm font-semibold text-text">{heading ?? title}</h2>
          {floats ? <span id={hintId} className="sr-only">{t('screenShell.dialogMoveHint')}</span> : null}
          <IconButton label={t('screenShell.close')} icon="x" size="sm" onClick={onClose} data-dialog-close="" />
        </div>
        {/* 떠 있는 창은 본문을 오른쪽 6px·아래 12px 띄워(여백 합은 그대로 16px) 스크롤바를 크기 조정 손잡이가 덮지 않게 한다. */}
        <div data-sheet-body="" className={`min-h-0 flex-1 overflow-y-auto ${floats ? 'mr-1.5 mb-3 pt-4 pr-2.5 pb-1 pl-4' : 'p-4'}`}>{children}</div>
        {floating.resizeHandles}
      </div>
    </div>
  );
}
