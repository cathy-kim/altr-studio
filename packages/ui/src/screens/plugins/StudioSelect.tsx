import { StudioPopover } from './StudioPopover.tsx';

export interface StudioSelectOption {
  label: string;
  value: string;
  description?: string;
}

export interface StudioSelectProps {
  /** 트리거의 이름. 고른 값과 함께 `이름 값` 으로 읽힌다. */
  label: string;
  value: string;
  options: StudioSelectOption[];
  onChange(value: string): void;
  disabled?: boolean;
  /** 메뉴를 위로 연다(바닥에 붙은 줄에서). */
  above?: boolean;
}

/** 기본 고르기 상자 대신 쓰는 고르기 버튼. 눌러 메뉴를 열고 위·아래 화살표, Enter, Esc 로 고른다. */
export function StudioSelect({ label, value, options, onChange, disabled = false, above = false }: StudioSelectProps) {
  return <StudioPopover compact label={label} value={value} options={options} onChange={onChange} disabled={disabled} above={above} />;
}
