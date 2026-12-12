import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'electron-vite';

// 운영 빌드: OC_MARKET_ORIGIN 이 설정돼 있으면 운영 서명 키도 반드시 있어야 한다.
if (process.env.OC_MARKET_ORIGIN && !process.env.OC_PROD_SIGNER_PUBLIC_KEYS) {
  throw new Error('OC_PROD_SIGNER_PUBLIC_KEYS must be set when OC_MARKET_ORIGIN is configured');
}

// 빌드 시 운영 서명 공개 키 목록을 prod-keys.ts 의 __BUILD_PROD_KEYS__ 에 주입한다.
const buildProdKeys = JSON.stringify(
  process.env.OC_PROD_SIGNER_PUBLIC_KEYS?.split(',').map(k => k.trim()).filter(Boolean) ?? [],
);

/**
 * 빌드 때 박는 값. updatePublicKey: 업데이트 매니페스트 서명 공개키(ed25519 raw 32바이트 base64url, 비면 자동 업데이트가 꺼진다),
 * releasesRepo: 업데이트를 받는 GitHub 릴리스 저장소(owner/name, 비면 업데이트를 확인하지 않는다),
 * webOrigin: Studio 작업 공유 링크를 받는 웹 앱 오리진(비면 링크 기능이 꺼진다).
 * 운영 빌드(OC_MARKET_ORIGIN 있음)는 저장소·웹 오리진이 없으면 업데이트·공유 링크가 조용히 꺼지므로 빌드를 멈춘다.
 */
export function buildValues(env: Record<string, string | undefined>): { updatePublicKey: string; releasesRepo: string; webOrigin: string } {
  const updatePublicKey = env.OC_UPDATE_PUBLIC_KEY?.trim() ?? '';
  const releasesRepo = env.OC_RELEASES_REPO?.trim() ?? '';
  const webOrigin = env.OC_WEB_ORIGIN?.trim() ?? '';
  if (env.OC_MARKET_ORIGIN && (!releasesRepo || !webOrigin)) {
    throw new Error('OC_RELEASES_REPO and OC_WEB_ORIGIN must be set when OC_MARKET_ORIGIN is configured');
  }
  if (env.OC_MARKET_ORIGIN && !updatePublicKey) {
    console.warn('[build] OC_UPDATE_PUBLIC_KEY 가 없다: 이 빌드는 자동 업데이트가 꺼진다');
  }
  return { updatePublicKey, releasesRepo, webOrigin };
}
const { updatePublicKey, releasesRepo, webOrigin } = buildValues(process.env);

// 운영 마켓 오리진도 빌드 때 고정한다. 배포 앱은 Finder 에서 열려 실행 환경 변수가 없다.
// 워크스페이스 패키지는 TS 원본이라 모두 묶는다(dependencies 가 비어 있어 밖으로 빼는 것이 없다).
// 렌더러·프리로드는 배포 빌드(electron-vite build)에서만 줄인다(창이 시작할 때 파싱할 JS 를 줄이려고). dev 의 프리로드는 그대로 둬 읽기 쉽게 한다.
// sourcemap 정책은 바꾸지 않는다(기본값: 만들지 않음).

// core 와, core 에서 떼어 낸 공개 패키지(팩 포맷 @brnd-corp/altr-pack·플러그인 계약 @brnd-corp/altr-plugin-api)의 소스. 스키마 모듈 규칙을 같이 받는다.
const schemaSrcRoots = ['core', 'pack', 'plugin-api'].map(name => resolve(import.meta.dirname, '../../packages', name, 'src').replaceAll('\\', '/') + '/');
const SCHEMA_IMPORT = /^\s*import\s+(?!type\b)[^;]*?\bfrom\s+['"](?:zod|yaml)(?:\/[^'"]*)?['"]/m;
/** 맨 위에서 문구를 등록하는 모듈(core·공개 패키지에서 맨 위 호출문은 이 둘과 스키마 생성뿐이다). */
const REGISTRATION = /^(?:registerMessages|setPackMessages)\(/m;
/**
 * 다른 모듈을 통째로 다시 내보내는 진입점(index.ts·studio.ts·locale/index.ts 등). 화면은 문구를 t('ratings.19') 처럼 키 문자열로도 부르므로,
 * 진입점이 실어 오는 문구 등록(ratings 등)은 export 를 쓰지 않아도 남겨야 한다. 진입점을 남겨도 다시 내보낸 모듈 가운데
 * 부수효과 없는 모듈(쓰지 않는 기억·프롬프트 계산 등)은 쓰는 값이 없으면 빠진다.
 */
const BARREL = /^export \* from /m;

/**
 * 렌더러 번들에서 import 만으로 부수효과가 있는 모듈인지(렌더러에 zod·yaml 을 싣지 않으려고).
 * core·@brnd-corp/altr-pack·@brnd-corp/altr-plugin-api 의 스키마 모듈(zod·yaml 을 값으로 가져오는 모듈)은 맨 위에서 스키마를 만든다(`z.object(...)`). 이 호출은 부수효과로 남아,
 * 배럴(@opencharacter/core)로 묶인 스키마 모듈 하나가 zod·yaml 을 렌더러로 끌고 온다. 스키마 모듈의 맨 위 효과는 스키마 생성뿐이므로
 * 쓰는 값이 없으면 빼게 한다. 그 밖의 core·공개 패키지 모듈도 맨 위 효과가 문구 등록(REGISTRATION)이나 다시 내보내기(BARREL)가 아니면
 * 쓰는 값이 있을 때만 묶는다: 배럴이 실어 오던 기억·프롬프트 계산과 그것이 등록하는 프롬프트 문구(다섯 언어)가 렌더러에서 빠진다.
 * 문구 등록 모듈과 진입점은 그대로 둔다. 메인·웹·CLI 빌드는 그대로 다 검사한다.
 * `read` 는 테스트가 바꿔 끼운다.
 */
export function rendererModuleSideEffects(id: string, read: (path: string) => string = path => readFileSync(path, 'utf8')): boolean {
  const path = id.replaceAll('\\', '/');
  if (!schemaSrcRoots.some(root => path.startsWith(root)) || !/\.tsx?$/.test(path)) return true;
  const text = read(path);
  if (SCHEMA_IMPORT.test(text)) return false;
  return REGISTRATION.test(text) || BARREL.test(text);
}

/**
 * Studio 단독 빌드인지. 이 리포에서는 `electron-vite build --mode studio` 하나로만 정한다(환경 변수로 바꾸지 않는다).
 * 단독 빌드는 메인 진입을 Studio 단독 메인(src/main/studio.ts)으로, 렌더러 진입을 studio.html 하나로 묶는다. 본 앱 메인(src/main/index.ts)은
 * 묶지 않아, 그 파일이 없는 체크아웃(공개 리포)도 빌드된다. --mode studio 산출물은 out/studio 라 본 앱 빌드(out)를 덮지 않는다.
 * 본 앱 렌더러 진입(src/renderer/index.html)이 없는 체크아웃(공개 리포)은 모드 없이도 늘 단독 빌드다.
 */
export function isStudioOnlyBuild(mode: string | undefined, exists: (path: string) => boolean = existsSync): boolean {
  return mode === 'studio' || !exists(resolve(import.meta.dirname, 'src/renderer/index.html'));
}

export default defineConfig(({ command, mode }) => {
  const minify = command === 'build' ? 'esbuild' : false;
  const studioOnly = isStudioOnlyBuild(mode);
  const rendererInput: Record<string, string> = studioOnly
    ? { studio: resolve(import.meta.dirname, 'src/renderer/studio.html') }
    : { index: resolve(import.meta.dirname, 'src/renderer/index.html') };
  // Studio 단독 빌드의 프리로드는 Studio 가 쓰는 중계만 연다(릴레이·모바일 데이터·커뮤니티·World 없음, src/preload/studio.ts).
  const preloadInput: Record<string, string> = studioOnly
    ? { studio: resolve(import.meta.dirname, 'src/preload/studio.ts') }
    : { index: resolve(import.meta.dirname, 'src/preload/index.ts'), world: resolve(import.meta.dirname, 'src/preload/world.ts') };
  // 이 리포의 --mode studio 는 out/studio 라 본 앱 빌드(out)를 덮지 않는다. 본 앱이 없는 체크아웃(공개 리포)은 out 그대로라 package.json main 이 맞는다.
  const out = mode === 'studio' ? 'out/studio' : 'out';
  return {
    main: {
      // ws 의 선택 네이티브 모듈(bufferutil·utf-8-validate)은 번들에서 빈 모듈로 묶여 mask 가 없다. 순수 JS 경로로 고정한다(릴레이 소켓).
      define: { 'process.env.WS_NO_BUFFER_UTIL': '"1"', 'process.env.WS_NO_UTF_8_VALIDATE': '"1"', __BUILD_PROD_KEYS__: buildProdKeys, __BUILD_UPDATE_PUBLIC_KEY__: JSON.stringify(updatePublicKey), __BUILD_RELEASES_REPO__: JSON.stringify(releasesRepo), __BUILD_WEB_ORIGIN__: JSON.stringify(webOrigin), __BUILD_MARKET_ORIGIN__: JSON.stringify(process.env.OC_MARKET_ORIGIN ?? '') },
      // 산출물 이름은 둘 다 index.js 다(package.json main·e2e 가 그 이름을 연다). 단독 빌드는 Story 엔진·릴레이·World 를 조립하지 않는 Studio 단독 메인이다.
      build: { outDir: out + '/main', rollupOptions: { input: {
        index: resolve(import.meta.dirname, studioOnly ? 'src/main/studio.ts' : 'src/main/index.ts'),
        'extract-worker': resolve(import.meta.dirname, '../../packages/node/src/refs/extract-worker.ts'),
      } } },
    },
    preload: {
      // sandbox 프리로드는 CommonJS 한 파일이어야 한다.
      build: {
        outDir: out + '/preload',
        minify,
        rollupOptions: { input: preloadInput, output: { format: 'cjs', entryFileNames: '[name].cjs' } },
      },
    },
    renderer: {
      root: resolve(import.meta.dirname, 'src/renderer'),
      esbuild: { jsx: 'automatic' },
      plugins: [tailwindcss()],
      build: { outDir: out + '/renderer', minify, rollupOptions: {
        input: rendererInput,
        treeshake: { moduleSideEffects: id => rendererModuleSideEffects(id) },
      } },
    },
  };
});
