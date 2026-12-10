// 본 앱만 끼우는 화면 조각. 공개 Studio 는 이 모양만 알고, 값이 없으면 무료 올리기·간이 미리보기·글자 이름으로 그린다.
// 본 앱은 결제·정산·상세 미리보기·상표 부품을 채운 값을 그대로 끼운다.
import { createContext, useContext, type ComponentType } from 'react';
import type { BillingAccount, CostClass, Currency, Listing, Pack, PluginPrice } from '@opencharacter/core/studio';
import type { HomeWork } from './screens/plugins/studio/home/home-model.ts';

/** 한 번 구매 가격의 나눔(PG·플랫폼·작가·원작). */
export interface SaleQuote { gross: number; pg?: number; platform: number; creator: number; royalty: number }
/** 크레딧 한 턴의 나눔. creatorMilli 가 0 이면 이 가격에서 작가 몫이 없다. */
export interface TurnSplit { platform: number; creator: number; creatorMilli: number }

/** 유료 판매. 없으면 올리기·게시 화면은 무료로만 올린다. */
export interface SaleSlots {
  quoteOnce(price: PluginPrice, options: { currency?: Currency; royaltyAuthorId?: string; launchPercent?: number }): SaleQuote;
  creditTurnEstimate(perTurnCredits: number, currency: Currency): TurnSplit;
  /** 원 → 밀리원 배율(턴당 크레딧 입력 검사). */
  readonly MILLIWON_PER_KRW: number;
  /** 판매자 확인·정산 계좌 연결. */
  readonly PayoutConnect: ComponentType;
  /** 첫 유료 게시의 판매자 인증. */
  readonly SellerStepUp: ComponentType<{ onDone(): void; onCancel(): void }>;
  /** 예상 수익 표. */
  readonly WorkRevenue: ComponentType<{ price: PluginPrice; currency?: Currency; originalAuthorId?: string; derivativePercent: number }>;
  /** Studio › 판매·정산의 이번 달 판매 지표(개요)와 수익 칸이 있는 게시한 작품 표. 없으면 수익 칸 없는 게시 목록. */
  readonly SalesSummary: ComponentType<{ tab: 'overview' | 'published'; works: readonly HomeWork[] }>;
  /** Studio › 판매·정산의 정산 탭: 정산 계좌·지급 기록·판매/지급 장부. 없으면 그 탭이 없다. */
  readonly SalesPayouts: ComponentType;
}

/** 플러그인 결제·충전·결제 계정. 없으면 무료 플러그인만 설치·실행한다. */
export interface BillingSlots {
  /** 유료 플러그인 구매 창. */
  readonly Checkout: ComponentType<{ listing: Listing; onClose: () => void; refresh(): Promise<void> }>;
  /** 크레딧 충전(지연 화면). */
  readonly Topup: ComponentType;
  /** 실행 계획 한 단계의 결제 수단·예상 금액·바깥 계정 메모. */
  readonly BillingDetail: ComponentType<{ cost: CostClass; plugin: string; account?: BillingAccount | undefined; estimate: number; onSaved?: (value: BillingAccount) => void }>;
  /** 결제 수단 값(선불·구독·카드)을 지금 언어 문구로. */
  methodLabel(method: string): string;
}

/** 상세 페이지 탭의 독자 화면 미리보기 한 장. */
export interface ReaderPreviewProps {
  pack: Pack;
  html: string;
  assetUrl: (path: string) => string;
  picked: string | null;
  onPick?: ((section: { id: string; label: string }) => void) | undefined;
}

/** 올리기 전 자동 대화 점검(Story 엔진). */
export interface PackPreviewProps {
  pack: Pack;
  characterId: string;
  turns: 4 | 12;
  onChecked?: (ok: boolean) => void;
}

export interface ProductSlots {
  readonly sale?: SaleSlots;
  readonly billing?: BillingSlots;
  /** 서재 상세와 같은 머리·탭으로 그린 독자 화면. 없으면 HTML 간이 미리보기. */
  readonly ReaderPreview?: ComponentType<ReaderPreviewProps>;
  /** 없으면 올리기에 대화 점검 단계가 없다. */
  readonly PackPreview?: ComponentType<PackPreviewProps>;
  /** 상표 락업(TRADEMARKS.md). 없으면 글자 이름. */
  readonly BrandMark?: ComponentType<{ size: 'sm' | 'md' }>;
}

export const ProductSlotsContext = createContext<ProductSlots>({});

export function useProductSlots(): ProductSlots {
  return useContext(ProductSlotsContext);
}
