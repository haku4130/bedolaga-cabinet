import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { adminPrivateClientsApi, type PrivateClientDetail } from '@/api/adminPrivateClients';
import { AdminBackButton } from '@/components/admin';
import { PaymentForm } from '@/components/admin/privateClients/PaymentForm';
import { ActivityLine, PaymentBadge } from '@/components/admin/privateClients/StatusBadges';
import { TrafficChart } from '@/components/admin/privateClients/TrafficChart';
import { privateClientErrorMessage } from '@/components/admin/privateClients/errors';
import { formatRub } from '@/components/admin/privateClients/format';
import { PageSkeleton, Skeleton } from '@/components/ui/skeleton';
import { useDestructiveConfirm, useNotify } from '@/platform';
import { getApiErrorMessage } from '@/utils/api-error';
import { formatShortDate, parseCalendarDate } from '@/utils/format';

const LIST = '/admin/private-clients';

const calendarDate = (value: string) => formatShortDate(parseCalendarDate(value).toISOString());

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 space-y-2 rounded-xl bg-dark-800/30 p-3">
      <h2 className="text-sm font-semibold text-dark-200">{title}</h2>
      {children}
    </section>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-3 text-sm">
      <span className="min-w-0 break-words text-dark-400">{label}</span>
      <span className="min-w-0 break-words text-right text-dark-100">{value}</span>
    </div>
  );
}

export default function AdminPrivateClientDetail() {
  const { t } = useTranslation();
  const notify = useNotify();
  const confirm = useDestructiveConfirm();
  const queryClient = useQueryClient();
  const linkId = Number(useParams<{ id: string }>().id);
  const [paying, setPaying] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-private-client', linkId],
    queryFn: () => adminPrivateClientsApi.get(linkId),
    enabled: Number.isInteger(linkId),
  });

  const refresh = (saved: PrivateClientDetail) => {
    queryClient.setQueryData(['admin-private-client', linkId], saved);
    queryClient.invalidateQueries({ queryKey: ['admin-private-clients'] });
    queryClient.invalidateQueries({ queryKey: ['admin-private-client', linkId] });
  };
  const onError = (err: unknown) => notify.error(privateClientErrorMessage(err, t));

  const archiveMutation = useMutation({
    mutationFn: (archive: boolean) =>
      archive ? adminPrivateClientsApi.archive(linkId) : adminPrivateClientsApi.unarchive(linkId),
    onSuccess: (saved) => {
      setPaying(false);
      refresh(saved);
    },
    onError,
  });
  const deleteMutation = useMutation({
    mutationFn: (paymentId: number) => adminPrivateClientsApi.deletePayment(linkId, paymentId),
    onSuccess: (saved) => {
      setPaying(false);
      refresh(saved);
    },
    onError,
  });

  const rebindMutation = useMutation({
    mutationFn: (_before: number | undefined) => adminPrivateClientsApi.rebind(linkId),
    onSuccess: (saved, before) => {
      refresh(saved);
      if (saved.panel_user_id === before) notify.info(t('admin.privateClients.rebind.unchanged'));
      else notify.success(t('admin.privateClients.rebind.done'));
    },
    onError,
  });

  const handleDelete = async (paymentId: number) => {
    const ok = await confirm(
      t('admin.privateClients.detail.deleteConfirm'),
      t('admin.privateClients.detail.deletePayment'),
    );
    if (ok) deleteMutation.mutate(paymentId);
  };

  const canEdit = data?.can_edit === true;

  if (isLoading) {
    return (
      <PageSkeleton variant="admin" leading={2} titleWidth="w-56" className="space-y-4">
        <Skeleton variant="card" className="h-40" />
      </PageSkeleton>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex min-w-0 items-center gap-3">
        <AdminBackButton to={LIST} />
        <h1 className="truncate text-xl font-bold text-dark-100">
          {data ? data.people.map((p) => p.name).join(', ') : t('admin.privateClients.title')}
        </h1>
      </div>

      {error && !data && (
        <p className="text-sm text-error-400">
          {getApiErrorMessage(error, t('admin.privateClients.detail.loadError'))}
        </p>
      )}

      {data && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <PaymentBadge link={data} />
            {data.archived && (
              <span className="badge badge-neutral">{t('admin.privateClients.archivedBadge')}</span>
            )}
            <ActivityLine link={data} />
            {canEdit && data.activity === null && (
              <button
                type="button"
                className="btn-secondary"
                disabled={rebindMutation.isPending}
                onClick={() => rebindMutation.mutate(data.panel_user_id)}
              >
                {t('admin.privateClients.rebind.actionCard')}
              </button>
            )}
          </div>
          {canEdit && data.activity === null && (
            <p className="-mt-2 text-xs text-dark-400">{t('admin.privateClients.rebind.hint')}</p>
          )}

          {canEdit && (
            <div className="flex flex-wrap gap-2">
              {!data.is_free && !paying && (
                <button type="button" className="btn-primary" onClick={() => setPaying(true)}>
                  {t('admin.privateClients.detail.recordPayment')}
                </button>
              )}
              <Link to={`${LIST}/${data.id}/edit`} className="btn-secondary">
                {t('admin.privateClients.detail.edit')}
              </Link>
              <button
                type="button"
                className="btn-secondary"
                disabled={archiveMutation.isPending}
                onClick={() => archiveMutation.mutate(!data.archived)}
              >
                {data.archived
                  ? t('admin.privateClients.detail.unarchive')
                  : t('admin.privateClients.detail.archive')}
              </button>
            </div>
          )}

          {canEdit && paying && !data.is_free && (
            <PaymentForm link={data} onDone={() => setPaying(false)} />
          )}

          <div className="grid gap-3 md:grid-cols-2">
            <Section title={t('admin.privateClients.detail.people')}>
              {data.people.map((person) => (
                <Row
                  key={`${person.name}-${person.contact ?? ''}`}
                  label={person.name}
                  value={person.contact ?? '—'}
                />
              ))}
              {canEdit && (
                <Row
                  label={t('admin.privateClients.detail.referrer')}
                  value={data.referrer?.name ?? t('admin.privateClients.referrerNone')}
                />
              )}
            </Section>

            <Section title={t('admin.privateClients.detail.serverBlock')}>
              <Row label={data.location} value={data.server} />
              <Row label={t('admin.privateClients.detail.exitIp')} value={data.exit_ip ?? '—'} />
              {canEdit && data.panel_username && (
                <Row
                  label={t('admin.privateClients.detail.panelUser')}
                  value={data.panel_username}
                />
              )}
              {!data.is_free && (
                <Row
                  label={t('admin.privateClients.detail.price')}
                  value={t('admin.privateClients.detail.perPeriod', {
                    value: formatRub(data.price_kopeks),
                    n: data.period_months,
                  })}
                />
              )}
              {canEdit && data.monthly_cost_kopeks != null && (
                <Row
                  label={t('admin.privateClients.detail.cost')}
                  value={t('admin.privateClients.totals.perMonth', {
                    value: formatRub(data.monthly_cost_kopeks),
                  })}
                />
              )}
              {canEdit && data.note && (
                <Row label={t('admin.privateClients.detail.note')} value={data.note} />
              )}
            </Section>
          </div>

          {data.activity !== null && data.daily.length > 0 && (
            <Section title={t('admin.privateClients.detail.traffic')}>
              <TrafficChart daily={data.daily} />
            </Section>
          )}

          {data.activity !== null && (
            <Section title={t('admin.privateClients.detail.devices')}>
              {data.devices.length === 0 ? (
                <p className="text-sm text-dark-400">
                  {t('admin.privateClients.detail.noDevices')}
                </p>
              ) : (
                <>
                  <ul className="space-y-1">
                    {data.devices.map((device, index) => (
                      <li
                        key={index}
                        className="flex flex-wrap justify-between gap-x-3 text-sm text-dark-100"
                      >
                        <span className="min-w-0 break-words">
                          {[device.platform, device.model].filter(Boolean).join(' ') ||
                            t('admin.privateClients.detail.unknownDevice')}
                        </span>
                        <span className="text-dark-400">
                          {device.updated_at ? formatShortDate(device.updated_at) : '—'}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-dark-400">
                    {t('admin.privateClients.detail.deviceUpdatedHint')}
                  </p>
                </>
              )}
            </Section>
          )}

          <Section title={t('admin.privateClients.detail.payments')}>
            {data.payments.length === 0 ? (
              <p className="text-sm text-dark-400">{t('admin.privateClients.detail.noPayments')}</p>
            ) : (
              <ul className="space-y-2">
                {data.payments.map((payment) => (
                  <li
                    key={payment.id}
                    className="flex flex-wrap items-start justify-between gap-2 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="text-dark-100">
                        {formatRub(payment.amount_kopeks)} · {calendarDate(payment.received_on)}
                      </div>
                      <div className="text-xs text-dark-400">
                        {t('admin.privateClients.detail.paidTo')} {calendarDate(payment.paid_until)}
                        {canEdit &&
                          payment.previous_paid_until &&
                          ` · ${t('admin.privateClients.detail.previousPaidUntil', {
                            date: calendarDate(payment.previous_paid_until),
                          })}`}
                      </div>
                      {canEdit && payment.note && (
                        <div className="break-words text-xs text-dark-300">{payment.note}</div>
                      )}
                    </div>
                    {canEdit && payment.is_last && (
                      <button
                        type="button"
                        className="btn-danger shrink-0"
                        disabled={deleteMutation.isPending}
                        onClick={() => handleDelete(payment.id)}
                      >
                        {t('admin.privateClients.detail.deletePayment')}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </>
      )}
    </div>
  );
}
