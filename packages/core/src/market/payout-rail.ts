import type { Currency } from './currency.ts';

// Stripe Connect 국가 간 지급(cross-border payouts)을 받을 수 있는 거주국: US·GB·EEA 30개국·CA·CH.
const EEA_COUNTRIES = [
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT',
  'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO',
] as const;
export const CONNECT_PAYOUT_COUNTRIES: readonly string[] = ['US', 'GB', ...EEA_COUNTRIES, 'CA', 'CH'];

export type PayoutRailKind = 'connect' | 'global_payouts' | 'none';
/** not_allowlisted: 지급 허용 목록 밖이라 레일이 준비돼 있어도 이번 정산은 지급하지 않고 적립한다. */
export type PayoutRailReason = 'ok' | 'country_unsupported' | 'no_account' | 'account_restricted' | 'country_mismatch' | 'currency_pending' | 'not_allowlisted';

export interface ConnectAccountState {
  detailsSubmitted: boolean;
  payoutsEnabled: boolean;
  restricted: boolean;
  stripeCountry?: string | null;
}

export interface PayoutRailInput {
  country: string;
  connect?: ConnectAccountState | null;
  currency?: Currency;
  transferCurrencies?: readonly Currency[];
}

export interface PayoutRail { rail: PayoutRailKind; reason: PayoutRailReason }

export const isConnectPayoutCountry = (country: string): boolean => CONNECT_PAYOUT_COUNTRIES.includes(country.toUpperCase());

// global_payouts 는 아직 어떤 국가도 고르지 않는다(운영 결정 전): 미지원 국가는 none 으로 적립만 한다.
export function payoutRail({ country, connect, currency, transferCurrencies = ['USD'] }: PayoutRailInput): PayoutRail {
  const residence = country.toUpperCase();
  if (!isConnectPayoutCountry(residence)) return { rail: 'none', reason: 'country_unsupported' };
  if (!connect) return { rail: 'connect', reason: 'no_account' };
  if (connect.stripeCountry && connect.stripeCountry.toUpperCase() !== residence) return { rail: 'connect', reason: 'country_mismatch' };
  if (!connect.detailsSubmitted || !connect.payoutsEnabled || connect.restricted) return { rail: 'connect', reason: 'account_restricted' };
  if (currency && !transferCurrencies.includes(currency)) return { rail: 'connect', reason: 'currency_pending' };
  return { rail: 'connect', reason: 'ok' };
}
