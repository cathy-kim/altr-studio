import { useId, type ReactNode } from 'react';
import './studio-shared.css';

export interface StudioToggleProps {
  checked: boolean;
  onChange(checked: boolean): void;
  /** 스위치의 이름이자 보이는 글. */
  label: ReactNode;
  /** 이름 아래 작은 설명. */
  description?: ReactNode;
  /** 보조 기기용 이름. 보이는 글이 길 때 따로 준다. */
  ariaLabel?: string;
  describedBy?: string;
  disabled?: boolean;
  className?: string;
  /** 글 없이 스위치만. 이름은 `ariaLabel` 로 준다(표·목록 줄 안에서). */
  bare?: boolean;
}

/**
 * 기본 체크박스 대신 쓰는 스위치. 누르거나 Enter·Space 로 바꾸고, 상태는 `aria-checked` 로 알린다.
 * 한 줄 전체가 눌리는 목록 행(`.studio-toggle`)이라 모달 목록·카드 안 어디에 놓아도 같다.
 */
export function StudioToggle({ checked, onChange, label, description, ariaLabel, describedBy, disabled = false, className, bare = false }: StudioToggleProps) {
  const id = useId();
  const labelId = `${id}-label`;
  const descriptionId = `${id}-description`;
  // 이름은 보이는 글(label)만, 설명은 aria-describedby 로 따로 읽힌다.
  const described = [!bare && description ? descriptionId : undefined, describedBy].filter(Boolean).join(' ');
  return <button type="button" role="switch" aria-checked={checked} disabled={disabled} {...(ariaLabel ? { 'aria-label': ariaLabel } : !bare && { 'aria-labelledby': labelId })} {...(described && { 'aria-describedby': described })}
    className={`studio-toggle${bare ? ' studio-toggle-bare' : ''}${className ? ` ${className}` : ''}`} onClick={() => onChange(!checked)}>
    {bare ? <span className="sr-only">{label}</span> : <span className="studio-toggle-text"><b id={labelId}>{label}</b>{description && <small id={descriptionId}>{description}</small>}</span>}
    <span className="studio-toggle-track" aria-hidden="true" />
  </button>;
}
