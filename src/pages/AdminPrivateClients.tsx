import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import {
  adminPrivateClientsApi,
  type PrivateClientLink,
  type PrivateClientPerson,
} from '@/api/adminPrivateClients';
import { AdminBackButton } from '@/components/admin';
import {
  ClientSilentBadge,
  PaymentBadge,
  PersonActivityLine,
} from '@/components/admin/privateClients/StatusBadges';
import { formatRub } from '@/components/admin/privateClients/format';
import { privateClientErrorMessage } from '@/components/admin/privateClients/errors';
import { PageSkeleton, Skeleton } from '@/components/ui/skeleton';
import { useNotify } from '@/platform';
import { getApiErrorMessage } from '@/utils/api-error';

const DETAIL = '/admin/private-clients';

function Tile({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-xl bg-dark-800/30 p-3">
      <div className="text-xs text-dark-400">{label}</div>
      <div className={`mt-1 text-lg font-semibold ${tone ?? 'text-dark-100'}`}>{value}</div>
    </div>
  );
}

export default function AdminPrivateClients() {
  const { t } = useTranslation();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const [archived, setArchived] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-private-clients', archived],
    queryFn: () => adminPrivateClientsApi.list(archived),
    placeholderData: keepPreviousData,
  });

  const canEdit = data?.can_edit === true;
  const { data: candidates } = useQuery({
    queryKey: ['admin-private-clients', 'candidates'],
    queryFn: () => adminPrivateClientsApi.candidates(),
    enabled: canEdit,
  });

  const rebindMutation = useMutation({
    mutationFn: ({ linkId, personId }: { linkId: number; personId: number; panelUserId: number }) =>
      adminPrivateClientsApi.rebindPerson(linkId, personId),
    onSuccess: (saved, { linkId, personId, panelUserId }) => {
      queryClient.setQueryData(['admin-private-client', linkId], saved);
      queryClient.invalidateQueries({ queryKey: ['admin-private-clients'] });
      queryClient.invalidateQueries({ queryKey: ['admin-private-client', linkId] });
      if (saved.people.find((p) => p.id === personId)?.panel_user_id === panelUserId)
        notify.success(t('admin.privateClients.rebind.done'));
      else notify.info(t('admin.privateClients.rebind.unchanged'));
    },
    onError: (err) => notify.error(privateClientErrorMessage(err, t)),
  });
  const recreated = canEdit ? (candidates?.recreated ?? []) : [];

  const perMonth = (kopeks: number) =>
    t('admin.privateClients.totals.perMonth', { value: formatRub(kopeks) });
  const priceText = (link: PrivateClientLink) =>
    t('admin.privateClients.perPeriod', {
      value: formatRub(link.price_kopeks),
      n: link.period_months,
    });
  const peopleText = (link: PrivateClientLink) => link.people.map((p) => p.name).join(', ');
  const ownerLine = (link: PrivateClientLink) =>
    link.referrer?.name ?? t('admin.privateClients.referrerNone');
  const recreatedName = (entry: { link_id: number; person_id: number }) =>
    data?.items.find((l) => l.id === entry.link_id)?.people.find((p) => p.id === entry.person_id)
      ?.name;
  const activityList = (link: PrivateClientLink) => (
    <div className="space-y-1">
      <ClientSilentBadge link={link} />
      {link.people.map((person: PrivateClientPerson) => (
        <div
          key={person.id}
          data-testid={`person-${person.id}`}
          className="min-w-0 [overflow-wrap:anywhere]"
        >
          {link.people.length > 1 && (
            <div className="text-xs text-dark-200 [overflow-wrap:anywhere]">{person.name}</div>
          )}
          {canEdit && person.panel_username && (
            <div className="text-xs text-dark-400 [overflow-wrap:anywhere]">
              {person.panel_username}
            </div>
          )}
          <PersonActivityLine person={person} />
        </div>
      ))}
    </div>
  );

  if (isLoading) {
    return (
      <PageSkeleton variant="admin" leading={2} titleWidth="w-56" className="space-y-4">
        <Skeleton variant="card" className="h-40" />
      </PageSkeleton>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <AdminBackButton to="/admin" />
          <h1 className="text-xl font-bold text-dark-100">{t('admin.privateClients.title')}</h1>
        </div>
        {canEdit && (
          <Link to={`${DETAIL}/create`} className="btn-primary shrink-0">
            {t('admin.privateClients.add')}
          </Link>
        )}
      </div>

      {error && (
        <p className="text-sm text-error-400">
          {getApiErrorMessage(error, t('admin.privateClients.loadError'))}
        </p>
      )}

      <label className="flex items-center gap-2 text-sm text-dark-300">
        <input
          type="checkbox"
          checked={archived}
          onChange={(event) => setArchived(event.target.checked)}
        />
        {t('admin.privateClients.showArchived')}
      </label>

      {data && (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4 lg:grid-cols-5">
            <Tile
              label={t('admin.privateClients.totals.links')}
              value={String(data.totals.links_count)}
            />
            <Tile
              label={t('admin.privateClients.totals.income')}
              value={perMonth(data.totals.monthly_income_kopeks)}
            />
            {canEdit && data.totals.monthly_cost_kopeks != null && (
              <Tile
                label={t('admin.privateClients.totals.costs')}
                value={perMonth(data.totals.monthly_cost_kopeks)}
              />
            )}
            {canEdit && data.totals.margin_kopeks != null && (
              <Tile
                label={t('admin.privateClients.totals.margin')}
                value={perMonth(data.totals.margin_kopeks)}
                tone={data.totals.margin_kopeks < 0 ? 'text-error-400' : 'text-success-400'}
              />
            )}
            <Tile
              label={t('admin.privateClients.totals.attention')}
              value={String(data.totals.attention_count)}
              tone={data.totals.attention_count > 0 ? 'text-warning-400' : undefined}
            />
          </div>

          {recreated.length > 0 && (
            <div className="rounded-xl border border-warning-500/30 bg-warning-500/10 p-3">
              <div className="text-sm font-medium text-warning-400">
                {t('admin.privateClients.rebind.title')}
              </div>
              <ul className="mt-2 space-y-1">
                {recreated.map((entry) => (
                  <li
                    key={`${entry.link_id}-${entry.person_id}`}
                    className="flex flex-col gap-2 text-sm text-dark-200 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                  >
                    <div className="min-w-0 [overflow-wrap:anywhere]">
                      {recreatedName(entry) && (
                        <div className="text-dark-300">{recreatedName(entry)}</div>
                      )}
                      <div className="font-mono">{entry.username}</div>
                    </div>
                    <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-end">
                      <Link
                        to={`${DETAIL}/${entry.link_id}`}
                        className="text-xs text-dark-300 underline"
                      >
                        {t('admin.privateClients.rebind.open')}
                      </Link>
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={rebindMutation.isPending}
                        onClick={() =>
                          rebindMutation.mutate({
                            linkId: entry.link_id,
                            personId: entry.person_id,
                            panelUserId: entry.panel_user_id,
                          })
                        }
                      >
                        {t('admin.privateClients.rebind.action')}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {canEdit && candidates && candidates.items.length > 0 && (
            <div className="rounded-xl border border-warning-500/30 bg-warning-500/10 p-3">
              <div className="text-sm font-medium text-warning-400">
                {t('admin.privateClients.candidates.title')}
              </div>
              <ul className="mt-2 space-y-1">
                {candidates.items.map((candidate) => (
                  <li
                    key={candidate.panel_user_id}
                    className="flex items-center justify-between gap-3 text-sm text-dark-200"
                  >
                    <span className="min-w-0 truncate">{candidate.username}</span>
                    <Link
                      to={`${DETAIL}/create?username=${encodeURIComponent(candidate.username)}`}
                      className="btn-secondary shrink-0"
                    >
                      {t('admin.privateClients.candidates.add')}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {data.items.length === 0 && (
            <p className="text-sm text-dark-400">{t('admin.privateClients.empty')}</p>
          )}

          {data.items.length > 0 && (
            <>
              <ul className="space-y-2 md:hidden">
                {data.items.map((link) => (
                  <li key={link.id}>
                    <Link
                      to={`${DETAIL}/${link.id}`}
                      className="block space-y-2 rounded-xl bg-dark-800/30 p-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-dark-100">
                            {peopleText(link)}
                          </div>
                          {canEdit && (
                            <div className="truncate text-xs text-dark-400">{ownerLine(link)}</div>
                          )}
                        </div>
                        <div className="shrink-0 space-y-1 text-right">
                          <PaymentBadge link={link} />
                          {!link.is_free && (
                            <div className="text-xs text-dark-300">{priceText(link)}</div>
                          )}
                        </div>
                      </div>
                      <div className="break-words text-xs text-dark-400">
                        {link.location} · {link.server}
                        {link.archived && ` · ${t('admin.privateClients.archivedBadge')}`}
                      </div>
                      {activityList(link)}
                    </Link>
                  </li>
                ))}
              </ul>

              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="text-xs uppercase tracking-wide text-dark-400">
                      <th className="pb-2 pr-3 font-medium">
                        {t('admin.privateClients.columns.people')}
                      </th>
                      <th className="pb-2 pr-3 font-medium">
                        {t('admin.privateClients.columns.server')}
                      </th>
                      <th className="pb-2 pr-3 font-medium">
                        {t('admin.privateClients.columns.activity')}
                      </th>
                      <th className="pb-2 pr-3 font-medium">
                        {t('admin.privateClients.columns.payment')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((link) => (
                      <tr
                        key={link.id}
                        className="border-t border-dark-700/40 align-top hover:bg-dark-800/30"
                      >
                        <td className="py-2 pr-3 [overflow-wrap:anywhere]">
                          <Link to={`${DETAIL}/${link.id}`} className="text-dark-100">
                            {peopleText(link)}
                          </Link>
                          {canEdit && (
                            <div className="text-xs text-dark-400">{ownerLine(link)}</div>
                          )}
                        </td>
                        <td className="py-2 pr-3 text-dark-300 [overflow-wrap:anywhere]">
                          {link.location} · {link.server}
                          {link.archived && (
                            <span className="badge badge-neutral ml-2">
                              {t('admin.privateClients.archivedBadge')}
                            </span>
                          )}
                        </td>
                        <td className="py-2 pr-3">{activityList(link)}</td>
                        <td className="py-2 pr-3">
                          <PaymentBadge link={link} />
                          {!link.is_free && (
                            <div className="mt-1 text-xs text-dark-300">{priceText(link)}</div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
