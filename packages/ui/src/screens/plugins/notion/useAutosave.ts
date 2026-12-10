import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../../../i18n/index.ts';

/**
 * 자동 저장 상태. `invalid` 는 필수 칸이 비어 저장을 미룬 것이고 입력은 그대로 남는다.
 * `error` 는 저장이 거절된 것이다(사유는 message).
 */
export type AutosaveStatus = 'saved' | 'pending' | 'saving' | 'invalid' | 'error';

export interface AutosaveOptions {
  /** 마지막 저장 뒤 바뀐 것이 있는지. */
  dirty: boolean;
  /** 저장할 수 없는 이유(필수 칸 비움 등). 없으면 저장할 수 있다. */
  invalid?: string | undefined;
  /** 실제 저장. 실패하면 던진다. 성공하면 dirty 가 false 가 되도록 부르는 쪽이 기준값을 옮긴다. */
  save(): Promise<void>;
  /** 마지막 입력 뒤 기다리는 시간(ms). 0 이면 자동 저장하지 않고 flush 로만 저장한다. */
  delay?: number;
  /** 바뀔 때마다 오르는 값. 같은 값이면 타이머를 다시 걸지 않는다. */
  revision: number;
  /** 저장을 막는다(읽기 전용·다른 작업 중). */
  disabled?: boolean;
}

export interface Autosave {
  status: AutosaveStatus;
  message: string;
  /** 기다리지 않고 지금 저장한다. 저장할 것이 없으면 true, 저장 실패·미룸이면 false. */
  flush(): Promise<boolean>;
  busy(): boolean;
}

/**
 * 입력이 멈추면 저장하고, 저장은 한 번에 하나만 나간다(겹치면 앞 저장 뒤에 다시 본다).
 * 저장 충돌 검사(previous 비교)가 저장 순서에 기대므로 직렬화가 필수다.
 */
/** 기본 대기 시간. 테스트가 타이밍에 기대지 않도록 바꿀 수 있다(0 이면 flush 로만 저장). */
export const AUTOSAVE_DEFAULTS = { delay: 900 };

export function useAutosave({ dirty, invalid, save, delay = 900, revision, disabled = false }: AutosaveOptions): Autosave {
  const [status, setStatus] = useState<AutosaveStatus>('saved');
  const [message, setMessage] = useState('');
  const latest = useRef({ dirty, invalid, save, disabled });
  latest.current = { dirty, invalid, save, disabled };
  const running = useRef<Promise<boolean> | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; clearTimeout(timer.current); }; }, []);

  const run = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
    while (running.current) await running.current;
    const { dirty: isDirty, invalid: reason, save: write, disabled: off } = latest.current;
    if (off) return !isDirty;
    // 미룬 이유가 있으면 바뀐 것이 없어도(아직 저장 대상이 아닌 미완성 항목) 성공으로 치지 않는다 — 쪽 이동을 막아 글을 지킨다.
    if (reason) { if (mounted.current) { setStatus('invalid'); setMessage(reason); } return false; }
    if (!isDirty) { if (mounted.current) { setStatus('saved'); setMessage(''); } return true; }
    const job = (async () => {
      if (mounted.current) { setStatus('saving'); setMessage(''); }
      try {
        await write();
        if (mounted.current) setStatus('saved');
        return true;
      } catch (cause) {
        if (mounted.current) { setStatus('error'); setMessage(cause instanceof Error ? cause.message : String(cause)); }
        return false;
      }
    })();
    running.current = job;
    try { return await job; } finally { running.current = undefined; }
  }, []);

  useEffect(() => {
    if (disabled) return undefined;
    if (invalid) { setStatus('invalid'); setMessage(invalid); return undefined; }
    // 저장 실패는 다음 입력·저장 전까지 보인다. 그 밖에는 바뀐 것이 없으면 '저장됨' 이다.
    if (!dirty) { if (!running.current && status !== 'error') { setStatus('saved'); setMessage(''); } return undefined; }
    setStatus(current => current === 'saving' ? current : 'pending');
    if (delay <= 0) return undefined;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { void run(); }, delay);
    return () => clearTimeout(timer.current);
    // revision 이 바뀔 때마다(입력할 때마다) 타이머를 다시 건다.
  }, [revision, dirty, invalid, disabled, delay, run]); // eslint-disable-line react-hooks/exhaustive-deps -- status 는 읽기만 한다

  return { status, message, flush: run, busy: () => !!running.current };
}

const AUTOSAVE_KEYS: Record<AutosaveStatus, string> = {
  saved: 'plugins-editor.nbStatusSaved',
  pending: 'plugins-editor.nbStatusPending',
  saving: 'plugins-editor.nbStatusSaving',
  invalid: 'plugins-editor.nbStatusInvalid',
  error: 'plugins-editor.nbStatusError',
};

/** 자동 저장 상태 이름(현재 언어). */
export function autosaveLabel(status: AutosaveStatus): string {
  return t(AUTOSAVE_KEYS[status]);
}
