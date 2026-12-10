import { desktopMessages } from './locale/messages/desktopMessages.ts';
import type { ConnectionId, Market, PackListing, PluginApi } from '@opencharacter/core/studio';

// 팩 상점 서버와 주고받는 약속(마켓 연결 plugin-market.ts 가 만들고, 팩을 받는 쪽이 쓴다).

/** 팩 대화 한 턴의 크레딧·이용권 예약 요청. */
export interface TurnRequest {
  model?: string;
  conversationId: string;
  turnId: string;
  provider: ConnectionId;
  mode: 'owned' | 'credit';
  maxKrw: number;
}

export interface PackTransport extends Required<Pick<PluginApi, 'packMarket' | 'packListing'>> {
  scope: string;
  credentialScope?: string;
  currentMarket?(): Promise<Market>;
  /** 서버가 마지막으로 응답에 적용했다고 알린 시장. 쿨다운으로 로컬 설정과 다를 수 있다. */
  appliedMarket?(): Market | undefined;
  confirmAccount?(): Promise<void>;
  origin: string;
  requireOwnership(item: PackListing): Promise<void>;
  verify(zip: Uint8Array, item: PackListing): Promise<Uint8Array>;
  download(id: string): Promise<Uint8Array>;
  lookupHold(id: string, turnId: string): Promise<{ holdId: string; status: 'held' | 'capture' | 'release' } | null>;
  hold(id: string, request: TurnRequest): Promise<{ holdId: string; amountKrw: number }>;
  finish(id: string, action: 'capture' | 'release', holdId: string): Promise<void>;
}

export class PackRequestError extends Error {
  constructor(readonly status: number, readonly code?: string) {
    // 401 은 로그아웃·세션 만료다. 숫자 대신 다시 로그인할 곳을 알려 준다.
    // 성인 인증이 필요한 19세 작품은 이유를 말하고, 화면이 인증 버튼을 붙이도록 코드를 ' [code]' 로 덧붙인다(ui labels errorCode).
    super(status === 402 ? desktopMessages('insufficientCreditBalance')
      : status === 401 ? desktopMessages('packStoreSignInRequired')
      : status === 403 && code === 'adult_verification_required' ? desktopMessages('packAdultVerificationRequired') + ' [' + code + ']'
      : desktopMessages('packStoreRequestFailedHttp') + status + ')');
  }
}
