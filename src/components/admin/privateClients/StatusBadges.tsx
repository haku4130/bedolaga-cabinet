import { useTranslation } from 'react-i18next';
import type { PrivateClientLink, PrivateClientPerson } from '@/api/adminPrivateClients';
import { relativeAge } from '@/components/admin/reachability/relativeAge';
import { formatShortDate, parseCalendarDate } from '@/utils/format';
import { formatBytes } from './format';

const PAYMENT_BADGE = {
  free: 'badge-neutral',
  paid: 'badge-success',
  overdue: 'badge-error',
  unset: 'badge-warning',
} as const;

const PANEL_STATUS_BADGE: Record<string, string> = {
  DISABLED: 'badge-error',
  EXPIRED: 'badge-warning',
  LIMITED: 'badge-warning',
};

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

export function ClientSilentBadge({ link }: { link: PrivateClientLink }) {
  const { t } = useTranslation();
  // у одного привязанного человека значок клиента повторял бы значок человека
  if (link.silent_days == null || link.people.filter((p) => p.has_link).length < 2) return null;
  return (
    <span className="badge badge-warning" data-testid="client-silent">
      {t('admin.privateClients.activity.silentAll', { n: link.silent_days })}
    </span>
  );
}

export function PersonActivityLine({ person }: { person: PrivateClientPerson }) {
  const { t, i18n } = useTranslation();
  const { activity, silent_days } = person;

  if (!person.has_link) {
    return (
      <span className="text-xs text-dark-400">{t('admin.privateClients.activity.noLink')}</span>
    );
  }
  if (!activity) {
    return <span className="text-xs text-dark-400">{t('admin.privateClients.activity.none')}</span>;
  }

  const units = { gb: t('common.units.gb'), mb: t('common.units.mb') };
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-dark-300">
      {activity.panel_status !== 'ACTIVE' && (
        <span className={`badge ${PANEL_STATUS_BADGE[activity.panel_status] ?? 'badge-neutral'}`}>
          {t(`admin.privateClients.activity.panelStatus.${activity.panel_status}`, {
            defaultValue: activity.panel_status,
          })}
        </span>
      )}
      <span>{t('admin.privateClients.activity.devices', { n: activity.devices_count })}</span>
      {activity.online_at && (
        <span>
          {t('admin.privateClients.activity.online', {
            age: relativeAge(activity.online_at, i18n.language),
          })}
        </span>
      )}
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
