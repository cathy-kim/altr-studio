import type { ReactNode } from 'react';

export interface ChipProps {
  selected?: boolean;
  onClick?: () => void;
  children: ReactNode;
  className?: string;
}

/** 등급·종류 표시와 고르기 칩. onClick 이 있으면 누를 수 있는 버튼이 된다. */
export function Chip({ selected = false, onClick, children, className = '' }: ChipProps) {
  const tone = selected ? 'border-accent text-accent-text' : 'border-line text-text-2';
  const base = `inline-flex min-h-7 max-w-full items-center gap-1.5 break-words rounded-md border px-2.5 py-0.5 text-xs font-medium ${tone} ${className}`;
  if (!onClick) return <span className={base}>{children}</span>;
  return (
    <button type="button" aria-pressed={selected} onClick={onClick} className={`${base} hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent`}>
      {children}
    </button>
  );
}
