import { useEffect, useRef, type ReactNode } from 'react';
import { useKeepInViewport } from './popupGuard.ts';

export interface PopoverProps {
  open: boolean;
  onClose: () => void;
  /** 화면 읽기 프로그램용 이름. */
  label: string;
  /** 여는 버튼(relative 부모) 기준으로 어느 쪽 끝에 붙일지. */
  align?: 'start' | 'end';
  children: ReactNode;
}

/** 여는 버튼 아래에 붙는 작은 패널. 부모를 relative 로 둔다. Esc·바깥 누르기로 닫고, 화면 밖으로 나가면 안쪽으로 다시 놓는다. */
export function Popover({ open, onClose, label, align = 'end', children }: PopoverProps) {
  const panel = useRef<HTMLDivElement>(null);
  const latest = useRef(onClose);
  useEffect(() => { latest.current = onClose; });
  useKeepInViewport(panel, open);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') latest.current();
    };
    const onPointer = (event: PointerEvent): void => {
      const parent = panel.current?.parentElement;
      if (parent && event.target instanceof Node && !parent.contains(event.target)) latest.current();
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  if (!open) return null;
  return (
    <div ref={panel} role="dialog" aria-label={label}
      className={`absolute top-full z-(--oc-z-popover) mt-2 w-72 max-w-[calc(100vw-1rem)] rounded-md border border-line bg-bg p-3 text-sm text-text ${align === 'end' ? 'right-0' : 'left-0'}`}>
      {children}
    </div>
  );
}
