import { useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { whitelistBypassApi, type WhitelistBypassInfo } from '../../../api/whitelistBypass';
import { getErrorMessage, getInsufficientBalanceError } from '../../../utils/subscriptionHelpers';
import { formatShortDate } from '../../../utils/format';
import { ChevronRightIcon } from '../../icons';
import { Switch } from '../../primitives';
import InsufficientBalancePrompt from '../../InsufficientBalancePrompt';
import { useToast } from '../../Toast';

// Опция «Обход белых списков»: отдельная локация через CDN за отдельную плату.
// Сама грузит своё состояние; без опции на бэкенде (available=false) не рисуется.

const GB = 1024 ** 3;

const rubles = (kopeks: number) => {
  const value = kopeks / 100;
  return value % 1 === 0 ? `${value}\u00A0₽` : `${value.toFixed(2)}\u00A0₽`;
};

const gb = (bytes: number) => {
  const value = Math.round((bytes / GB) * 10) / 10;
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
};

export { rubles as formatWlbRubles, gb as formatWlbGb };

// Как в боте: остаток паузы в днях с округлением вверх, не меньше одного.
export const pausedDays = (seconds: number | null) =>
  Math.max(1, Math.ceil((seconds ?? 0) / 86_400));

export interface WhitelistBypassSheetProps {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  subscriptionId: number | undefined;
  isDark: boolean;
  /** Куда вести продлевать подписку, пока опция на паузе. */
  renewTo?: string;
}

export function WhitelistBypassSheet({
  open,
  onOpen,
  onClose,
  subscriptionId,
  isDark,
  renewTo,
}: WhitelistBypassSheetProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [showDetails, setShowDetails] = useState(false);
  const [confirmTopup, setConfirmTopup] = useState(false);
  const queryKey = ['whitelist-bypass', subscriptionId];

  const { data } = useQuery({
    queryKey,
    queryFn: () => whitelistBypassApi.get(subscriptionId),
    retry: false,
  });

  const onSuccess = (info: WhitelistBypassInfo) => {
    queryClient.setQueryData(queryKey, info);
    queryClient.invalidateQueries({ queryKey: ['balance'] });
    queryClient.invalidateQueries({ queryKey: ['purchase-options'] });
  };

  const purchase = useMutation({
    mutationFn: () => whitelistBypassApi.purchase(subscriptionId),
    onSuccess: (info) => {
      onSuccess(info);
      showToast({ type: 'success', message: t('whitelistBypass.bought') });
    },
  });
  const topup = useMutation({
    mutationFn: () => whitelistBypassApi.topup(subscriptionId),
    onSuccess: (info) => {
      onSuccess(info);
      setConfirmTopup(false);
      showToast({
        type: 'success',
        message: t('whitelistBypass.topupDone', { gb: info.topup_gb }),
      });
    },
  });
  const autopay = useMutation({
    mutationFn: (enabled: boolean) => whitelistBypassApi.setAutopay(enabled, subscriptionId),
    onSuccess: (info) => queryClient.setQueryData(queryKey, info),
  });

  if (!data?.available) return null;

  // На паузе опция не работает, но докупка ГБ и автопродление доступны.
  const addon = data.addon?.running || data.addon?.paused ? data.addon : null;
  const paused = addon?.paused === true;
  const saved = addon
    ? {
        count: pausedDays(addon.paused_remaining_seconds),
        left: gb(Math.max(0, addon.limit_bytes - addon.used_bytes)),
      }
    : null;
  const panel = isDark
    ? 'border-dark-700/50 bg-dark-800/50'
    : 'border-champagne-300/60 bg-champagne-200/40';
  const price = rubles(data.price_kopeks);

  if (!open) {
    const hint = addon
      ? paused
        ? t('whitelistBypass.rowPaused', saved ?? {})
        : addon.status === 'limited'
          ? t('whitelistBypass.rowLimited')
          : t('whitelistBypass.rowActive', {
              used: gb(addon.used_bytes),
              limit: gb(addon.limit_bytes),
            })
      : t('whitelistBypass.rowOffer', { price });
    return (
      <button
        onClick={onOpen}
        className={`w-full rounded-xl border p-4 text-left transition-colors ${panel} ${isDark ? 'hover:border-dark-600' : 'hover:border-champagne-400'}`}
      >
        <div className="flex items-center justify-between">
          <div>
            <div className="font-medium text-dark-100">{t('whitelistBypass.title')}</div>
            <div className="mt-1 text-sm text-dark-400">{hint}</div>
          </div>
          <ChevronRightIcon className="text-dark-400" />
        </div>
      </button>
    );
  }

  const failed = purchase.error ?? topup.error ?? autopay.error;
  const shortfall = failed ? getInsufficientBalanceError(failed) : null;
  const subEnd = data.subscription_end_date ? new Date(data.subscription_end_date) : null;
  const subEndsFirst =
    subEnd != null && subEnd.getTime() < Date.now() + data.period_days * 86_400_000;

  return (
    <div className={`rounded-xl border p-5 ${panel}`}>
      <div className="mb-4 flex items-center justify-between">
        <h3 className="font-medium text-dark-100">{t('whitelistBypass.title')}</h3>
        <button
          onClick={onClose}
          className="text-sm text-dark-400 hover:text-dark-200"
          aria-label={t('common.close', 'Close')}
        >
          ✕
        </button>
      </div>

      {addon ? (
        <div className="space-y-4">
          <div
            className={`text-sm ${paused ? 'text-warning-300' : addon.status === 'limited' ? 'text-error-400' : 'text-success-400'}`}
          >
            {paused
              ? t('whitelistBypass.statePaused')
              : addon.status === 'limited'
                ? t('whitelistBypass.stateLimited')
                : t('whitelistBypass.stateActive')}
          </div>
          {paused && (
            <>
              <div className="text-sm text-dark-300">
                {t('whitelistBypass.pausedSaved', saved ?? {})}
              </div>
              {renewTo && (
                <Link to={renewTo} className="btn-primary flex w-full py-3">
                  {t('whitelistBypass.renewSubscription')}
                </Link>
              )}
            </>
          )}
          <div>
            <div className="mb-1 flex justify-between text-sm text-dark-300">
              <span>
                {t('whitelistBypass.used', {
                  used: gb(addon.used_bytes),
                  limit: gb(addon.limit_bytes),
                })}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-dark-700/60">
              <div
                className="h-full rounded-full bg-accent-500"
                style={{
                  width: `${Math.min(100, (addon.used_bytes / Math.max(1, addon.limit_bytes)) * 100)}%`,
                }}
              />
            </div>
          </div>
          {!paused && (
            <div className="text-sm text-dark-300">
              {t('whitelistBypass.validUntil', { date: formatShortDate(addon.end_date) })}
            </div>
          )}
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm text-dark-100">{t('whitelistBypass.autopay')}</div>
              <div className="text-xs text-dark-400">
                {t('whitelistBypass.autopayHint', { price })}
              </div>
            </div>
            <Switch
              checked={addon.autopay}
              disabled={autopay.isPending}
              onCheckedChange={(checked) => autopay.mutate(checked)}
              aria-label={t('whitelistBypass.autopay')}
            />
          </div>
          {confirmTopup ? (
            <div className="space-y-3 rounded-[14px] border border-dark-700/50 p-3">
              <div className="text-sm text-dark-200">
                {t(paused ? 'whitelistBypass.topupConfirmPaused' : 'whitelistBypass.topupConfirm', {
                  gb: data.topup_gb,
                  price: rubles(data.topup_price_kopeks),
                  date: formatShortDate(addon.end_date),
                })}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => topup.mutate()}
                  disabled={topup.isPending}
                  className="btn-primary min-w-[8rem] flex-1 py-3"
                >
                  {t('whitelistBypass.topupPay', { price: rubles(data.topup_price_kopeks) })}
                </button>
                <button
                  onClick={() => setConfirmTopup(false)}
                  disabled={topup.isPending}
                  className="btn-secondary min-w-[8rem] flex-1 py-3"
                >
                  {t('common.cancel')}
                </button>
              </div>
            </div>
          ) : (
            <button onClick={() => setConfirmTopup(true)} className="btn-secondary w-full py-3">
              {t('whitelistBypass.topup', {
                gb: data.topup_gb,
                price: rubles(data.topup_price_kopeks),
              })}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-2 text-sm text-dark-300">
            <p>{t('whitelistBypass.intro')}</p>
            <p>{t('whitelistBypass.needsApp')}</p>
            <p className="font-medium text-dark-100">
              {t('whitelistBypass.price', {
                price,
                count: data.period_days,
                gb: data.traffic_gb,
              })}
            </p>
          </div>

          <button
            onClick={() => setShowDetails((value) => !value)}
            className="text-sm text-accent-400 hover:text-accent-300"
            aria-expanded={showDetails}
          >
            {showDetails ? t('whitelistBypass.detailsHide') : t('whitelistBypass.details')}
          </button>
          {showDetails && (
            <ul className="list-disc space-y-1 pl-5 text-sm text-dark-400">
              <li>{t('whitelistBypass.detailsCdn')}</li>
              <li>{t('whitelistBypass.detailsOperators')}</li>
              <li>{t('whitelistBypass.detailsIpSni')}</li>
              <li>{t('whitelistBypass.detailsApps')}</li>
              <li>{t('whitelistBypass.detailsUpload')}</li>
              <li>{t('whitelistBypass.detailsTip')}</li>
            </ul>
          )}

          {data.eligible ? (
            <>
              {subEndsFirst && subEnd && (
                <div className="rounded-[14px] border border-warning-500/30 bg-warning-500/10 p-3 text-sm text-warning-300">
                  {t('whitelistBypass.subEndsFirst', {
                    date: formatShortDate(data.subscription_end_date),
                  })}
                </div>
              )}
              <button
                onClick={() => purchase.mutate()}
                disabled={purchase.isPending}
                className="btn-primary w-full py-3"
              >
                {purchase.isPending ? (
                  <span className="flex items-center justify-center gap-2">
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                  </span>
                ) : (
                  t('whitelistBypass.buy', { price })
                )}
              </button>
              <div className="text-center text-xs text-dark-400">
                {t('whitelistBypass.fromBalance')}
              </div>
            </>
          ) : (
            <div className="text-sm text-dark-400">{t('whitelistBypass.notEligible')}</div>
          )}
        </div>
      )}

      {failed != null &&
        (shortfall ? (
          <div className="mt-4">
            <InsufficientBalancePrompt missingAmountKopeks={shortfall.missingAmount ?? 0} compact />
          </div>
        ) : (
          <div className="mt-4 text-center text-sm text-error-400">{getErrorMessage(failed)}</div>
        ))}
    </div>
  );
}
