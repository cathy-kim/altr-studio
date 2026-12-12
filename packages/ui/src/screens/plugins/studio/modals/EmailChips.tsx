import { useId, useState, type KeyboardEvent } from 'react';
import { t } from '../../../../i18n/index.ts';
import { HomeIcon } from '../home/HomeIcons.tsx';
import '../team/team.css';

/** 입력 글을 주소 목록으로 나눈다(공백·쉼표·세미콜론). */
export const splitEmails = (text: string): string[] => text.split(/[\s,;]+/).map(part => part.trim().toLowerCase()).filter(Boolean);

/** 이메일 모양인지(서버가 다시 본다). 칩의 빨간 테두리에만 쓴다. */
export const looksLikeEmail = (value: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

interface EmailChipsProps {
  readonly value: readonly string[];
  readonly onChange: (next: string[]) => void;
  /** 입력칸 이름(화면 읽기·placeholder). */
  readonly label: string;
  readonly max?: number;
  readonly disabled?: boolean;
  /** 아직 칩이 되지 않은 입력. 주면 부모가 쥐고(보내기 단추가 입력 중인 주소도 셀 수 있게), 안 주면 이 칸이 쥔다. */
  readonly draft?: string;
  readonly onDraft?: (draft: string) => void;
}

/**
 * 이메일 여러 개를 칩으로 받는 입력(새 워크스페이스·멤버 초대가 같이 쓴다). Enter·쉼표·공백·칸을 떠날 때 칩이 되고,
 * 붙여 넣은 여러 주소는 한 번에 나뉜다. 이메일 모양이 아닌 칩은 빨간 테두리(data-invalid)로 남겨 고치게 한다.
 */
export function EmailChips({ value, onChange, label, max = 20, disabled = false, draft: outer, onDraft }: EmailChipsProps) {
  const [inner, setInner] = useState('');
  const draft = outer ?? inner;
  const setDraft = (next: string) => { if (onDraft) onDraft(next); else setInner(next); };
  const hintId = useId();
  const commit = (text: string) => {
    const parts = splitEmails(text);
    if (!parts.length) return;
    const next = [...value];
    for (const part of parts) if (!next.includes(part) && next.length < max) next.push(part);
    onChange(next);
    setDraft('');
  };
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',' || event.key === ' ') {
      if (!draft.trim()) return;
      event.preventDefault();
      commit(draft);
    } else if (event.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1));
  };
  const invalid = value.filter(email => !looksLikeEmail(email)).length;
  return <div className="oc-ws-chips" data-studio="email-chips" data-disabled={disabled || undefined}>
    {value.map(email => <span key={email} className="oc-ws-chip" data-studio="email-chip" data-invalid={!looksLikeEmail(email) || undefined}>
      {email}
      <button type="button" aria-label={t('studio-team.removeEmail', { email })} disabled={disabled} onClick={() => onChange(value.filter(item => item !== email))}><HomeIcon name="x" size={12} /></button>
    </span>)}
    <input type="email" value={draft} disabled={disabled || value.length >= max} aria-label={label} placeholder={value.length ? '' : label}
      aria-describedby={invalid ? hintId : undefined} onChange={event => setDraft(event.target.value)} onKeyDown={onKey} onBlur={() => commit(draft)}
      onPaste={event => { const text = event.clipboardData.getData('text'); if (/[\s,;]/.test(text.trim())) { event.preventDefault(); commit(draft + text); } }} />
    {invalid ? <span id={hintId} className="oc-ws-chips__error" role="alert">{t('studio-team.invalidEmails', { count: invalid })}</span> : null}
  </div>;
}
