import { useTranslation } from 'react-i18next';
import type { PrivateClientLink } from '@/api/adminPrivateClients';
import { formatShortDate, parseCalendarDate } from '@/utils/format';
import { formatBytes } from './format';

const PAYMENT_BADGE = {
  free: 'badge-neutral',
  paid: 'badge-success',
  overdue: 'badge-error',
  unset: 'badge-warning',
} as const;

export function PaymentBadge({ link }: { link: PrivateClientLink }) {
  const { t } = useTranslation();
  const { state, days_overdue } = link.payment;

  let text: string;
  if (state === 'free') {
    text = t('admin.privateClients.status.free');
  } else if (state === 'overdue') {
    text = t('admin.privateClients.status.overdue', { n: days_overdue ?? 0 });
  } else if (state === 'paid' && link.paid_until) {
    const date = formatShortDate(parseCalendarDate(link.paid_until).toISOString());
    text = t('admin.privateClients.status.paidUntil', { date });
  } else {
    text = t('admin.privateClients.status.unset');
  }

  return <span className={`badge ${PAYMENT_BADGE[state] ?? 'badge-neutral'}`}>{text}</span>;
}

export function ActivityLine({ link }: { link: PrivateClientLink }) {
  const { t } = useTranslation();
  const { activity, silent_days } = link;

  if (!activity) {
    return <span className="text-xs text-dark-400">{t('admin.privateClients.activity.none')}</span>;
  }

  const units = { gb: t('common.units.gb'), mb: t('common.units.mb') };
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-dark-300">
      <span>{t('admin.privateClients.activity.devices', { n: activity.devices_count })}</span>
      <span>
        {t('admin.privateClients.activity.traffic30', {
          value: formatBytes(activity.bytes_30d, units),
        })}
      </span>
      <span className="text-dark-400">
        {t('admin.privateClients.activity.total', {
          value: formatBytes(activity.lifetime_bytes, units),
        })}
      </span>
      {!activity.first_connected_at && (
        <span className="badge badge-warning">{t('admin.privateClients.activity.never')}</span>
      )}
      {silent_days != null && (
        <span className="badge badge-warning">
          {t('admin.privateClients.activity.silent', { n: silent_days })}
        </span>
      )}
    </div>
  );
}
