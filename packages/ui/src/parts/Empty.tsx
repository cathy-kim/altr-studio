import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon.tsx';

export interface EmptyProps {
  title: string;
  body?: ReactNode;
  icon?: IconName;
  /** 빈 상태에서 바로 할 수 있는 다음 행동(버튼 하나). */
  action?: ReactNode;
}

/** 목록·화면이 비었을 때. 무엇이 비었는지와 다음 행동 하나를 보여 준다. */
export function Empty({ title, body, icon, action }: EmptyProps) {
  return (
    <section className="grid justify-items-center gap-2 px-4 py-10 text-center">
      {icon ? <span className="grid h-10 w-10 place-items-center rounded-md bg-surface-2 text-text-2"><Icon name={icon} size={20} /></span> : null}
      <h3 className="text-sm font-semibold text-text">{title}</h3>
      {body ? <div className="max-w-[360px] text-sm text-text-2">{body}</div> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </section>
  );
}
