import type { ReactNode } from 'react';

export interface AlertProps {
  /** danger 는 바로 읽어 주고(role=alert), info 는 차례가 오면 읽는다(role=status). */
  tone?: 'info' | 'danger';
  title?: string;
  children: ReactNode;
  action?: ReactNode;
}

const TONES = {
  info: 'border-line bg-surface text-text',
  danger: 'border-danger/40 bg-surface text-text',
} as const;

/** 화면 안 알림 상자. 색은 경계선에만 쓰고 글자는 본문색이다. */
export function Alert({ tone = 'info', title, children, action }: AlertProps) {
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} data-tone={tone}
      className={`flex items-start justify-between gap-3 rounded-md border px-3 py-2.5 text-sm ${TONES[tone]}`}>
      <div className="grid gap-0.5">
        {title ? <strong className={`font-semibold ${tone === 'danger' ? 'text-danger' : ''}`}>{title}</strong> : null}
        <div className="text-text-2">{children}</div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
