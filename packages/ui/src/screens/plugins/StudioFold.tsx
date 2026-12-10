import { useState, type MouseEvent, type ReactNode } from 'react';
import './studio-shared.css';

/**
 * 접는 줄: 화살표 아이콘 + hover 표면이 있는 줄을 누르면(Enter·Space 포함) 아래가 펼쳐진다.
 * 기본 `<details>` 삼각형 대신 CSS 화살표를 쓰고, 열림 상태를 `aria-expanded` 로도 알린다.
 * 열림은 `<details>` 가 맡으므로 닫힌 내용은 보이지 않고 키보드·보조기기 동작은 그대로다.
 */
export interface StudioFoldProps {
  summary: ReactNode;
  children?: ReactNode;
  /** 바깥에서 열림을 정할 때. 없으면 사용자가 누르는 대로 둔다. */
  open?: boolean | undefined;
  className?: string;
  /** 줄을 누를 때 기본 펼침을 막고 바깥 상태로 바꾸는 화면이 쓴다. */
  onSummaryClick?(event: MouseEvent<HTMLElement>): void;
}

export function StudioFold({ summary, children, open, className, onSummaryClick }: StudioFoldProps) {
  const [expanded, setExpanded] = useState(open === true);
  return <details className={className ? `studio-fold ${className}` : 'studio-fold'} {...(open !== undefined && { open })}
    onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary aria-expanded={expanded} {...(onSummaryClick && { onClick: onSummaryClick })}>{summary}</summary>
    {children}
  </details>;
}
