import { useState, type ReactNode } from 'react';
import './studio-shared.css';

export interface StudioDisclosureProps {
  /** 버튼에 보이는 글. */
  summary: ReactNode;
  /** 버튼의 이름(보이는 글이 길거나 모호할 때). */
  ariaLabel?: string;
  /** 열린 내용이 버튼 아래 흐름 안에 놓이는지, 위로 떠서 열리는지. */
  floating?: boolean;
  children: ReactNode;
}

/** 기본 펼침 요소 대신 쓰는 펼침 버튼(떠서 열리는 비교 상자용). 열림은 `aria-expanded` 로 알린다. */
export function StudioDisclosure({ summary, ariaLabel, floating = false, children }: StudioDisclosureProps) {
  const [open, setOpen] = useState(false);
  return <div className={floating ? 'studio-disclosure studio-disclosure-floating' : 'studio-disclosure'}>
    <button type="button" aria-expanded={open} {...(ariaLabel && { 'aria-label': ariaLabel })} className="studio-disclosure-button" onClick={() => setOpen(opened => !opened)}>{summary}</button>
    {open && <div className="studio-disclosure-body">{children}</div>}
  </div>;
}
