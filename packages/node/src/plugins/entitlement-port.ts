import type { EntitlementClaims } from '@opencharacter/core/studio';

/**
 * 유료 플러그인 이용권 확인(포트). 설치 관리자는 이 모양만 안다. 이용권을 받아 서명을 검사하는 구현은
 * 비공개 본 앱이 넣는다. 넣지 않은 빌드는 유료 플러그인을 설치하지 않는다(무료만).
 */
export interface Entitlements {
  /** 이 플러그인·버전을 쓸 수 있는 이용권의 내용. 없거나 맞지 않으면 던진다. */
  requireClaims(plugin: string, version: string, adult: boolean): Promise<EntitlementClaims>;
  /** 이용권 서명 키 id. */
  require(plugin: string, version: string, adult: boolean): Promise<string>;
}
