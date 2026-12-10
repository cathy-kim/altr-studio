// Studio 단독 앱(@opencharacter/ui/studio-app). 공개 빌드의 데스크톱 렌더러가 이 경로만 가져온다(서재·Story·World 화면을 묶지 않는다). 데스크톱 Studio 조립이 쓰는 호스팅 이미지 타입도 여기서 낸다.
export { StudioApp, studioOnlyRoute, STUDIO_START, type StudioAppProps } from './StudioApp.tsx';
export { changeLocale } from '../i18n/load.ts';
export type { PickImport } from '../studio-context.ts';
export type { HostedImages, ImageRequest, ImageStatus } from '../hosted-images.ts';
