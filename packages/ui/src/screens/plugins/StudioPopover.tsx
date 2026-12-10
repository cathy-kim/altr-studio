import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import './studio-shared.css';

export interface StudioPopoverOption {
  label: string;
  description?: string;
  value?: string;
}

export interface StudioPopoverProps {
  label: string;
  value: string;
  options: StudioPopoverOption[];
  onChange(value: string): void;
  icon?: ReactNode;
  className?: string;
  /** 사이드바 줄처럼 보이는 트리거. 메뉴는 `above` 가 켜져 있으면 위로 열린다. */
  row?: boolean;
  above?: boolean;
  /** 고르는 값이 아니라 이동 메뉴일 때: 항목 역할이 menuitem 이 되고 선택 표시(aria-checked)를 달지 않는다. */
  navigation?: boolean;
  /** 화면 위 막대(필터·정렬)에 놓는 작은 버튼형 트리거. */
  compact?: boolean;
  /** 트리거에 보일 문구. 없으면 `value` 를 그대로 보인다(값이 id 일 때 이름을 따로 보인다). */
  display?: string;
  disabled?: boolean;
}

export function StudioPopover({ label, value, options, onChange, icon, className, row = false, above = false, navigation = false, disabled = false, compact = false, display }: StudioPopoverProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(Math.max(0, options.findIndex(option => (option.value ?? option.label) === value)));
  const id = useId();
  // 값이 선택지의 value 와 같으면 그 선택지의 이름을 보인다(값이 이미 보이는 이름이면 그대로).
  const shown = options.find(option => (option.value ?? option.label) === value)?.label ?? value;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const onChangeRef = useRef(onChange);
  useEffect(() => { onChangeRef.current = onChange; }, [onChange]);
  useEffect(() => {
    const next = options.findIndex(option => (option.value ?? option.label) === value);
    setActive(next < 0 ? 0 : next);
  }, [options, value]);
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent): void => {
      if (!menuRef.current?.contains(event.target as Node) && !buttonRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') { setOpen(false); buttonRef.current?.focus(); return; }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        setActive(index => (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
      }
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        const option = options[active];
        if (option) { onChangeRef.current(option.value ?? option.label); setOpen(false); buttonRef.current?.focus(); }
      }
      if (event.key === 'Tab') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => { document.removeEventListener('pointerdown', onPointerDown); document.removeEventListener('keydown', onKeyDown); };
  }, [active, open, options]);
  useEffect(() => { if (open) optionRefs.current[active]?.focus(); }, [active, open]);
  return <div className="studio-popover-anchor">
    {row
      ? <button ref={buttonRef} type="button" className={`studio-row-trigger${className ? ` ${className}` : ''}`} data-value={value} aria-haspopup="menu" aria-expanded={open} aria-controls={id} disabled={disabled} onClick={() => setOpen(opened => !opened)}>
        <i aria-hidden="true">{icon ?? '⌄'}</i><span>{label}</span>{value && <small>{shown}</small>}
      </button>
      : compact
      ? <button ref={buttonRef} type="button" className={`studio-bar-trigger${className ? ` ${className}` : ''}`} data-value={value} aria-haspopup="menu" aria-expanded={open} aria-controls={id} disabled={disabled} onClick={() => setOpen(opened => !opened)}>
        {icon && <i aria-hidden="true">{icon}</i>}<small>{label}</small><b>{display ?? shown}</b>
      </button>
      : <button ref={buttonRef} type="button" className={`studio-slot studio-popover-trigger${className ? ` ${className}` : ''}`} data-value={value} aria-haspopup="menu" aria-expanded={open} aria-controls={id} disabled={disabled} onClick={() => setOpen(opened => !opened)}>
        <span className="studio-slot-icon">{icon ?? '⌄'}</span><span><small>{label}</small><b>{shown}</b></span>
      </button>}
    {open && <div ref={menuRef} id={id} role="menu" className={`studio-popover${above ? ' studio-popover-above' : ''}`}>
      {options.map((option, index) => <button ref={element => { optionRefs.current[index] = element; }} key={option.value ?? option.label} type="button" role={navigation ? 'menuitem' : 'menuitemradio'} tabIndex={index === active ? 0 : -1} {...(!navigation && { 'aria-checked': (option.value ?? option.label) === value })} aria-current={index === active} onMouseEnter={() => setActive(index)} onClick={() => { onChangeRef.current(option.value ?? option.label); setOpen(false); buttonRef.current?.focus(); }}>
        <span>{option.label}</span>{option.description && <small>{option.description}</small>}
      </button>)}
    </div>}
  </div>;
}
