import { formatDecimal } from './formatNumber';
import { uiLocale } from './uiLocale';

/**
 * Сумма для показа по правилам языка; копейки пишем, только когда они есть —
 * «109 ₽», но «193,33 ₽».
 */
export function fixedMoney(amount: number, decimals = 2, locale: string = uiLocale()): string {
  const whole = decimals > 0 && Number.isInteger(Number(amount.toFixed(decimals)));
  return formatDecimal(amount, whole ? 0 : decimals, locale);
}

/** То же для готовых подписей цен от бота («109.00 ₽» → «109 ₽»). */
export function tidyPriceLabel<T extends string | undefined>(label: T): T {
  return (label === undefined ? label : label.replace(/(\d)[.,]00(?!\d)/g, '$1')) as T;
}
