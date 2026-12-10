import type { ReactNode } from 'react';
import { StudioFrame } from './studio-route.ts';

/** 서재 틀에서 쓰던 앱 공통 화면을 Studio 안에 놓는 자리: 어두운 면 토큰, 안의 이동은 Studio 안으로(StudioFrame). */
export function AppScreen({ children }: { readonly children: ReactNode }) {
  return <StudioFrame.Provider value>
    <div className="oc-sv5s-app" data-theme="dark">{children}</div>
  </StudioFrame.Provider>;
}
