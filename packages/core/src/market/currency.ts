// 통화·판매가 표시(공개). 크레딧 묶음·정산 최소액·크레딧 환산은 비공개 모듈에 둔다.
import type { Market } from '../locale/settings.ts';
import { getLocale } from '../locale/runtime.ts';
import type { PluginPrice } from '@brnd-corp/altr-plugin-api';

/** 원 단위 금액. */
export type Krw = number;
/** 원의 1/1000 단위(정산 계산). */
export type Milliwon = number;

export const MARKET_CURRENCY = { KR: 'KRW', US: 'USD', JP: 'JPY' } as const;
export type Currency = typeof MARKET_CURRENCY[Market];
export interface Money { currency: Currency; amount: number }
export type MarketPrices = Partial<Record<Currency, number>>;
export const isCurrency = (value: unknown): value is Currency => value === 'KRW' || value === 'USD' || value === 'JPY';

export function priceFor(price: PluginPrice, currency: Currency): number | undefined {
  return price.prices?.[currency] ?? (currency === 'KRW' ? price.krw : undefined);
}

export function formatMoney(amount: number, currency: Currency = 'KRW', locale = getLocale()): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: 'narrowSymbol',
    ...(currency === 'KRW' && !Number.isInteger(amount) && { maximumFractionDigits: 3 }) })
    .format(currency === 'USD' ? amount / 100 : amount).normalize('NFKC');
}

