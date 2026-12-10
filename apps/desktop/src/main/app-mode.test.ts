import { join } from 'node:path';
import { expect, test } from 'vitest';
import { devRepoRoot, preloadFile, rendererPage } from './app-mode.ts';

test('Studio 단독 빌드는 studio.html 과 Studio 프리로드를 열고, 본 앱 빌드는 index.html 과 본 앱 프리로드를 연다', () => {
  expect([rendererPage(true), preloadFile(true)]).toEqual(['studio.html', 'studio.cjs']);
  expect([rendererPage(false), preloadFile(false)]).toEqual(['index.html', 'index.cjs']);
});

test('리포 루트는 앱 경로에서 pnpm-workspace.yaml 이 있는 폴더까지 올라가 찾는다(단독 빌드 산출물 폴더에서도 같다)', () => {
  const root = join('/', 'repo');
  const exists = (path: string) => path === join(root, 'pnpm-workspace.yaml');
  expect(devRepoRoot(join(root, 'apps', 'desktop'), exists)).toBe(root);
  expect(devRepoRoot(join(root, 'apps', 'desktop', 'out', 'studio', 'main'), exists)).toBe(root);
  // 못 찾으면 예전처럼 앱 경로의 두 단계 위.
  expect(devRepoRoot(join('/', 'x', 'apps', 'desktop'), () => false)).toBe(join('/', 'x'));
});
