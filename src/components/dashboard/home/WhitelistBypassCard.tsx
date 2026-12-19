import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { ChevronRightIcon } from '@/components/icons';
import { whitelistBypassApi, type WhitelistBypassInfo } from '@/api/whitelistBypass';
import {
  formatWlbGb,
  formatWlbRubles,
  pausedDays,
} from '@/components/subscription/sheets/WhitelistBypassSheet';
import type { Subscription } from '@/types';
import { useHomeFormat } from './useHomeFormat';

export type WhitelistBypassCardState = 'active' | 'limited' | 'paused' | 'offer';

/**
 * Что показать на главной: работающую опцию, кончившиеся ГБ, паузу или
 * предложение. Предложение — только живой платной подписке, которой опцию
 * можно купить; пауза — и закончившейся подписке.
 */
export function whitelistBypassCardState(
  subscription: Pick<Subscription, 'is_trial' | 'is_active' | 'is_limited'> | null,
  info: WhitelistBypassInfo | undefined,
): WhitelistBypassCardState | null {
  if (!subscription || subscription.is_trial || !info?.available) return null;
  const addon = info.addon;
  if (addon?.paused) return 'paused';
  if (addon?.running) return addon.status === 'limited' ? 'limited' : 'active';
  if ((subscription.is_active || subscription.is_limited) && info.eligible) return 'offer';
  return null;
}

const PILL = {
  active: 'bg-success-500/15 text-success-400',
  limited: 'bg-error-500/15 text-error-400',
  paused: 'bg-warning-500/15 text-warning-300',
} as const;

const daysLeft = (iso: string | null) =>
  iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000)) : 0;

/** Карточка «Обход белых списков» под главной карточкой подписки. */
export function WhitelistBypassCard({ subscription }: { subscription: Subscription | null }) {
  const { t } = useTranslation();
  const format = useHomeFormat();
  const { data } = useQuery({
    queryKey: ['whitelist-bypass', undefined],
    queryFn: () => whitelistBypassApi.get(),
    enabled: Boolean(subscription) && !subscription?.is_trial,
    retry: false,
  });

  const state = whitelistBypassCardState(subscription, data);
  if (!state || !data || !subscription) return null;
  const addon = data.addon;

  let body: ReactNode;
  if (state === 'offer') {
    body = (
      <div className="space-y-1 text-sm">
        <p className="text-dark-300">{t('whitelistBypass.intro')}</p>
        <p className="font-medium text-dark-100">
          {t('whitelistBypass.price', {
            price: formatWlbRubles(data.price_kopeks),
            count: data.period_days,
            gb: data.traffic_gb,
          })}
        </p>
      </div>
    );
  } else if (addon && state === 'paused') {
    body = (
      <p className="text-sm leading-relaxed text-dark-200">
        {t('whitelistBypass.pausedSaved', {
          count: pausedDays(addon.paused_remaining_seconds),
          left: formatWlbGb(Math.max(0, addon.limit_bytes - addon.used_bytes)),
        })}
      </p>
    );
  } else if (addon && state === 'limited') {
    body = (
      <div className="space-y-3">
        <p className="text-sm leading-relaxed text-dark-300">
          {t('whitelistBypass.home.limitedText', {
            date: addon.end_date ? format.date(addon.end_date) : '',
          })}
        </p>
        {/* Вся карточка — ссылка, поэтому «кнопка» здесь только вид. */}
        <span className="btn-secondary flex w-full items-center justify-center py-3 text-sm font-medium">
          {t('whitelistBypass.topup', {
            gb: data.topup_gb,
            price: formatWlbRubles(data.topup_price_kopeks),
          })}
        </span>
      </div>
    );
  } else if (addon) {
    const left = Math.max(0, addon.limit_bytes - addon.used_bytes);
    const leftPercent = addon.limit_bytes > 0 ? (left / addon.limit_bytes) * 100 : 0;
    const days = daysLeft(addon.end_date);
    body = (
      <div className="space-y-3">
        <div className="space-y-1.5">
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-2xl font-bold text-dark-50">
              {t('whitelistBypass.home.left', { left: formatWlbGb(left) })}
            </span>
            <span className="text-sm text-dark-400">
              {t('whitelistBypass.home.leftOf', { limit: formatWlbGb(addon.limit_bytes) })}
            </span>
          </p>
          <div className="h-1.5 overflow-hidden rounded-full bg-dark-700">
            <div
              className="h-full rounded-full bg-accent-400"
              style={{ width: `${Math.min(100, Math.max(0, leftPercent))}%` }}
            />
          </div>
        </div>
        <div className="space-y-0.5 text-sm text-dark-400">
          {addon.end_date && (
            <p>
              {t('whitelistBypass.home.daysUntil', {
                count: days,
                date: format.date(addon.end_date),
              })}
            </p>
          )}
          <p>
            {addon.autopay
              ? t('whitelistBypass.home.autopayOn', { price: formatWlbRubles(data.price_kopeks) })
              : t('whitelistBypass.home.autopayOff')}
          </p>
        </div>
      </div>
    );
  }

  const pill =
    state === 'offer' ? null : (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${PILL[state]}`}
      >
        {state === 'active'
          ? t('whitelistBypass.stateActive')
          : state === 'limited'
            ? t('whitelistBypass.shortLimited')
            : t('whitelistBypass.shortPaused')}
      </span>
    );

  return (
    <Link
      to={`/subscriptions/${subscription.id}?wlb=1`}
      className="bento-card-hover block space-y-3"
      data-testid={`home-wlb-${state}`}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 text-[15px] font-semibold text-dark-50">
          {t('whitelistBypass.title')}
        </span>
        <ChevronRightIcon className="h-4 w-4 shrink-0 text-dark-400" />
      </div>
      {pill}
      {body}
    </Link>
  );
}
