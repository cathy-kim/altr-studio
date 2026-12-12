import type { ButtonHTMLAttributes, ReactNode } from 'react';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'accent' | 'secondary' | 'ghost' | 'danger';
  size?: 'md' | 'lg';
  full?: boolean;
  children: ReactNode;
}

const VARIANTS: Record<NonNullable<ButtonProps['variant']>, string> = {
  primary: 'bg-primary text-on-primary hover:opacity-90',
  // 출판·등록처럼 화면의 마지막 행동. 강조색 위에 bg-primary 를 덧쓰면 CSS 순서로 흰 배경이 이기므로 변형으로 분리한다.
  accent: 'bg-accent text-on-accent hover:bg-accent-press active:bg-accent-press',
  secondary: 'border border-line bg-bg text-text hover:bg-surface-2',
  ghost: 'text-text-2 hover:bg-surface-2 hover:text-text',
  // 되돌리기 어려운 행동(멤버 내보내기 등). 색은 경계선과 글자에만 쓴다.
  danger: 'border border-danger/60 bg-bg text-danger hover:bg-danger/10',
};

const SIZES: Record<NonNullable<ButtonProps['size']>, string> = {
  md: 'min-h-9 px-3 py-1 text-sm',
  lg: 'min-h-12 px-5 py-2 text-base',
};

export function Button({ variant = 'secondary', size = 'md', full = false, className = '', type = 'button', children, ...rest }: ButtonProps) {
  const width = full ? 'w-full' : '';
  return (
    <button
      type={type}
      className={`inline-flex max-w-full items-center justify-center gap-1.5 rounded-md font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40 ${VARIANTS[variant]} ${SIZES[size]} ${width} ${className}`}
      data-variant={variant}
      {...rest}
    >
      {children}
    </button>
  );
}
