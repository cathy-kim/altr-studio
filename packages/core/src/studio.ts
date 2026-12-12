// Studio 전용 진입점(@opencharacter/core/studio). Studio 화면·Studio 단독 앱·데스크톱 Studio 조립은 core 를 이 경로로만 가져온다.
// 공개 모듈만 다시 내보낸다: 팩 포맷·검사, 플러그인 계약·실행, 작업 요청 에이전트, MCP, AI 연결, 로케일, Studio 모델, 판매 목록 모양.
// Story 엔진·기억·릴레이·프롬프트 조립·대화 트리는 여기서 닿지 않는다(본 앱의 구조 시험이 막는다). 본 앱 진입점(index.ts)은 이것을 확장한다.

// @brnd-corp/altr-pack 문구 키를 엔진·검증 문구로 옮기는 번역을 먼저 끼운다(index.ts 와 같다).
import './pack/sdk-messages.ts';

export * from './locale/settings.ts';
export * from './locale/runtime.ts';
export { validationMessage } from './locale/messages/validation.ts';
export { validationErrorText } from './locale/validation-error.ts';

export * from '@brnd-corp/altr-pack';
export * from './pack/load.ts';
export * from './pack/genres.ts';
export * from './pack/detail-html.ts';
export * from './pack/lore-document.ts';
export * from './pack/lint.ts';
export * from './pack/summary.ts';
export * from './pack/ocpack.ts';
export * from './pack/shared-assets.ts';
export * from './pack/audio.ts';
export * from './pack/studio-fields.ts';
export * from './pack/text-files.ts';
export * from './archive/zip.ts';

export * from './connections/model.ts';
export * from './connectors/types.ts';
export * from './connectors/sse.ts';
export * from './connectors/openai-compatible.ts';
export * from './connectors/chatgpt.ts';
export * from './connectors/gemini.ts';
export * from './connectors/grok.ts';
export * from './connectors/anthropic.ts';
export * from './auth/token-source.ts';
export * from './auth/pkce.ts';
export * from './auth/chatgpt.ts';
export * from './auth/chatgpt-agent.ts';
export * from './auth/device-code.ts';
export * from './auth/chatgpt-device.ts';
export { base64UrlEncode } from './auth/oauth.ts';

export * from './plugin/index.ts';
export * from './agent/index.ts';
export * from './agent/untrusted.ts';
export * from './mcp/index.ts';

export * from './market/currency.ts';
export * from './market/listing.ts';
export * from './market/payment-port.ts';
export * from './market/stripe-checkout.ts';
export { CONNECT_PAYOUT_COUNTRIES, isConnectPayoutCountry, payoutRail } from './market/payout-rail.ts';
export type { ConnectAccountState, PayoutRail, PayoutRailInput, PayoutRailKind, PayoutRailReason } from './market/payout-rail.ts';

export * from './legal/versions.ts';
export * from './sync/work-share.ts';
export * from './sync/workspace.ts';
export * from './sync/workspace-client.ts';
export * from './sync/studio-link.ts';
export * from './studio/production.ts';
export * from './studio/production-check.ts';
export * from './studio/host-api.ts';
export * from './studio/layout.ts';
