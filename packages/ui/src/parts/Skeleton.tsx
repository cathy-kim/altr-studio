export interface SkeletonProps {
  /** 크기는 Tailwind 클래스로 준다(예: 'h-4 w-40'). */
  className?: string;
}

/** 불러오는 동안 자리를 잡아 두는 회색 상자. 화면 읽기 프로그램에는 숨긴다(불러오는 중 알림은 부모가 한다). */
export function Skeleton({ className = 'h-4 w-full' }: SkeletonProps) {
  return <div aria-hidden="true" data-skeleton="" className={`animate-pulse rounded-sm bg-surface-2 motion-reduce:animate-none ${className}`} />;
}
