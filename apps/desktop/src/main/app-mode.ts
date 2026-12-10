// 데스크톱 앱의 창 화면과 프리로드. 본 앱 메인(index.ts)은 index.html·index.cjs 를, Studio 단독 메인(studio.ts)은 studio.html·studio.cjs 를 연다.
// 빌드는 진입 메인을 고르는 것으로 갈린다(electron.vite.config.ts: --mode studio 나 본 앱 렌더러 진입이 없는 체크아웃은 studio.ts).
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

export type RendererPage = 'index.html' | 'studio.html';

/** 창이 여는 렌더러 화면. */
export function rendererPage(studioOnly: boolean): RendererPage {
  return studioOnly ? 'studio.html' : 'index.html';
}

/** 창의 프리로드 파일(빌드 산출물 preload 폴더 안). Studio 단독 빌드는 Studio 중계만 여는 studio.cjs. */
export function preloadFile(studioOnly: boolean): 'index.cjs' | 'studio.cjs' {
  return studioOnly ? 'studio.cjs' : 'index.cjs';
}

/**
 * 패키지하지 않은 실행의 리포 루트(번들 팩·기본 플러그인을 읽는 곳). 앱 경로(apps/desktop, Studio 단독 빌드는 그 아래 out/studio/main)에서
 * pnpm-workspace.yaml 이 있는 폴더까지 올라간다. 못 찾으면 예전처럼 앱 경로의 두 단계 위다.
 */
export function devRepoRoot(appPath: string, exists: (path: string) => boolean = existsSync): string {
  for (let dir = appPath; ; dir = dirname(dir)) {
    if (exists(join(dir, 'pnpm-workspace.yaml'))) return dir;
    if (dirname(dir) === dir) return join(appPath, '..', '..');
  }
}
