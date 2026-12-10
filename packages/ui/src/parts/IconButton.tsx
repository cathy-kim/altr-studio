import type { ButtonHTMLAttributes } from 'react';
import { Icon, type IconName } from './Icon.tsx';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label'> {
  /** 화면 읽기 프로그램과 툴팁에 쓰는 이름. 아이콘만 있는 버튼이라 꼭 있어야 한다. */
  label: string;
  icon: IconName;
  size?: 'sm' | 'md';
  variant?: 'ghost' | 'secondary';
}

const SIZES = { sm: 'h-8 w-8', md: 'h-9 w-9' } as const;
const VARIANTS = {
  ghost: 'text-text-2 hover:bg-surface-2 hover:text-text',
  secondary: 'border border-line bg-bg text-text hover:bg-surface-2',
} as const;

/** 아이콘만 있는 정사각 버튼. 이름(label)이 없으면 타입 오류가 난다. */
export function IconButton({ label, icon, size = 'md', variant = 'ghost', className = '', type = 'button', title, ...rest }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={title ?? label}
      className={`grid shrink-0 place-items-center rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40 ${SIZES[size]} ${VARIANTS[variant]} ${className}`}
      {...rest}
    >
      <Icon name={icon} size={size === 'sm' ? 16 : 18} />
    </button>
  );
}
