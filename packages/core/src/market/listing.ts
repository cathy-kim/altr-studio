// 판매 목록(플러그인·작품)·구매 이용권·작가 장부 항목의 모양. Studio 출판·마켓 화면과 서버가 같이 쓴다(공개). 계산은 비공개 모듈에 있다.
import type { CostClass, License, PluginKind, PluginManifest, PluginPrice, RunsOn } from '@brnd-corp/altr-plugin-api';
import type { ChatProviderId, PackGenre, Rating } from '@brnd-corp/altr-pack';
import type { Currency, Money } from './currency.ts';
import type { Locale, Market } from '../locale/settings.ts';

export interface PackTurnQuote {
  provider: ChatProviderId;
  model?: string;
  apiCostKrw: number;
  feePercent: number;
  packFeeKrw: number;
  chargeKrw: number;
}
export interface PackListing {
  currency?: Currency;
  market?: Market;
  language?: Locale;
  localPackId?: string;
  trialRemaining?: number;
  hasCover?: boolean;
  pluginId: string;
  packId: string;
  version: string;
  title: string;
  kind: 'character' | 'story';
  /** 이야기 화면 형식. 서버가 팩 manifest.format 'vn'(스토리)일 때만 싣는다(isVnSummary 와 같은 기준). 없으면 일반 스토리다. 목록은 ?format=vn 으로 거를 수 있다. */
  format?: 'vn';
  rating: Rating;
  author: { id: string; name: string };
  /** 작가의 커뮤니티 핸들. 커뮤니티가 켜진 서버가 상세 조회에만 붙인다(프로필이 없거나 차단 관계면 없다). 작품 상세의 작가 링크에 쓴다. */
  authorHandle?: string;
  tags: string[];
  /** 장르 1~2개(팩 manifest.genres). 서버가 장르 필드 있는 팩에만 싣는다. 없으면 장르를 정하지 않은 팩이다(옛 서버·옛 팩). */
  genres?: PackGenre[];
  tagline?: string;
  /** 팩 소개 문서(about.md) Markdown 원문. 상세 조회에만 온다(목록에는 없다). 화면은 HTML 로 해석하지 않는다. */
  aboutText?: string;
  /** 팩 상세 HTML(detail.html). 서버가 sanitizeDetailHtml 로 정화한 값이고 상세 조회에만 온다. 화면은 다시 정화해 그린다. */
  detailHtml?: string;
  /** alternateGreetings 는 상세 조회에만 온다(목록은 기본 첫인사와 greetingLabel 까지). */
  characters?: { id: string; name: string; greeting?: string; greetingLabel?: string; alternateGreetings?: { label?: string; text: string }[] }[];
  /** 서버 목록 요약 모양의 판 번호. */
  previewVersion?: number;
  episodeCount?: number;
  price: PluginPrice;
  purchaseQuote?: { currency?: Currency; withoutCoupon?: number; withCoupon?: number; withoutCouponKrw?: number; withCouponKrw?: number };
  publishedAt: number;
  conversations: number;
  weeklyConversations: number;
  owned: boolean;
  quotes: PackTurnQuote[];
}
export interface Listing {
  currency?: Currency;
  language?: Locale;
  tags?: string[];
  listing?: PluginManifest['listing'];
  purchaseQuote?: PackListing['purchaseQuote'];
  priceHistory?: { version: string; at: number; price: PluginPrice }[];
  pluginId: string;
  command?: string;
  description?: string;
  runsOn?: RunsOn[];
  cost?: CostClass;
  version: string;
  title: string;
  author: { id: string; name: string };
  license: License;
  price: PluginPrice;
  adult: boolean;
  trust: 'verified' | 'builtin';
  kind: PluginKind;
  badges: string[];
  originalAuthorId?: string;
  popularity?: number;
  demo?: { before: string; after: string };
  history?: { version: string; note?: string }[];
  reviews?: { author: string; rating: number; body: string }[];
}
export interface EntitlementClaims { sub: string; plugin: string; versionRange: string; iat: number; exp: number; kid: string; paid?: Money; paidKrw?: number }
export interface EntitlementToken { claims: EntitlementClaims; sig: string }
export type LedgerType = 'SALE_GROSS' | 'PG_FEE' | 'PLATFORM_FEE' | 'CREATOR_SHARE' | 'ROYALTY_SHARE' | 'REFUND_REVERSAL' | 'CREDIT_CONSUME_PACK_FEE' | 'PAYOUT' | 'PAYOUT_REVERSAL' | 'CARRY_FORWARD' | 'ADJUSTMENT';
export interface LedgerEntry { currency?: Currency; id: string; authorId: string; type: LedgerType; amount: number; balance: number; ref: string; period: string; at: number }

/** 마켓에 올릴 수 있는 라이선스. */
export const MARKET_LICENSES: readonly License[] = ['personal', 'derivative-attribution', 'commercial'];

/** 팩 라이선스를 마켓 라이선스로. 마켓에 올릴 수 없는 라이선스면 undefined. Studio 올리기 화면이 쓴다. */
export function packMarketLicense(source: string): License | undefined {
  if (source === 'CC-BY-4.0') return 'derivative-attribution';
  return MARKET_LICENSES.find(license => license === source);
}
