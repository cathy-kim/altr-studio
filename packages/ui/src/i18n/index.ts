import { useSyncExternalStore } from 'react';
import { MARKET_CURRENCY, formatMoney, priceFor } from '@opencharacter/core/currency';
export type { Currency } from '@opencharacter/core/currency';
export { MARKET_CURRENCY, formatMoney, priceFor };
import { GENDERS, LOCALES, SELECTABLE_LOCALES, formatNumber, getLocale, registerMessages, setLocale, subscribeLocale, t } from '@opencharacter/core/locale';

export { GENDERS, LOCALES, SELECTABLE_LOCALES, formatNumber, getLocale, registerMessages, setLocale, t };

export function useI18n() {
  const locale = useSyncExternalStore(subscribeLocale, getLocale, getLocale);
  return { locale, t };
}
