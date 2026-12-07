import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import {
  adminPrivateClientsApi,
  type PrivateClientDetail,
  type PrivateClientLinkInput,
} from '@/api/adminPrivateClients';
import { AdminBackButton } from '@/components/admin';
import { Toggle } from '@/components/admin/Toggle';
import { DropdownSelect } from '@/components/admin/bulkActions/DropdownSelect';
import { privateClientErrorMessage } from '@/components/admin/privateClients/errors';
import { kopeksToRubInput, rubToKopeks } from '@/components/admin/privateClients/format';
import { DateField } from '@/components/DateField';
import { PlusIcon, TrashIcon } from '@/components/icons';
import { PageSkeleton, Skeleton } from '@/components/ui/skeleton';
import { useNotify } from '@/platform';
import { getApiErrorMessage } from '@/utils/api-error';

const LIST = '/admin/private-clients';

interface PersonRow {
  key: number;
  name: string;
  contact: string;
}

let rowKey = 0;
const newRow = (name = '', contact = ''): PersonRow => {
  rowKey += 1;
  return { key: rowKey, name, contact };
};

const orNull = (value: string) => value.trim() || null;

interface FormProps {
  initial: PrivateClientDetail | null;
  linkId: number | null;
  presetUsername: string;
}

function PrivateClientForm({ initial, linkId, presetUsername }: FormProps) {
  const { t } = useTranslation();
  const notify = useNotify();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isEdit = linkId !== null;

  const [panelUsername, setPanelUsername] = useState(initial?.panel_username ?? presetUsername);
  const [location, setLocation] = useState(initial?.location ?? '');
  const [server, setServer] = useState(initial?.server ?? '');
  const [exitIp, setExitIp] = useState(initial?.exit_ip ?? '');
  const [referrerId, setReferrerId] = useState(
    initial?.referrer ? String(initial.referrer.user_id) : '',
  );
  const [isFree, setIsFree] = useState(initial?.is_free ?? false);
  const [price, setPrice] = useState(initial ? kopeksToRubInput(initial.price_kopeks) : '');
  const [period, setPeriod] = useState(String(initial?.period_months ?? 1));
  const [paidUntil, setPaidUntil] = useState(initial?.paid_until ?? '');
  const [cost, setCost] = useState(
    initial?.monthly_cost_kopeks != null ? kopeksToRubInput(initial.monthly_cost_kopeks) : '',
  );
  const [note, setNote] = useState(initial?.note ?? '');
  const [people, setPeople] = useState<PersonRow[]>(() =>
    initial?.people.length
      ? initial.people.map((p) => newRow(p.name, p.contact ?? ''))
      : [newRow()],
  );

  const { data: candidates } = useQuery({
    queryKey: ['admin-private-client-candidates'],
    queryFn: adminPrivateClientsApi.candidates,
  });
  const { data: referrers } = useQuery({
    queryKey: ['admin-private-client-referrers'],
    queryFn: adminPrivateClientsApi.referrers,
  });

  const priceKopeks = isFree ? 0 : rubToKopeks(price);
  const costKopeks = cost.trim() === '' ? null : rubToKopeks(cost);
  const periodMonths = /^\d+$/.test(period.trim()) ? Number(period) : 0;
  const peopleValid =
    people.some((p) => p.name.trim() !== '') &&
    people.every((p) => p.name.trim() !== '' || p.contact.trim() === '');
  const valid =
    panelUsername.trim() !== '' &&
    location.trim() !== '' &&
    server.trim() !== '' &&
    peopleValid &&
    priceKopeks !== null &&
    (cost.trim() === '' || costKopeks !== null) &&
    (isFree || periodMonths >= 1);

  const mutation = useMutation({
    mutationFn: () => {
      const body: PrivateClientLinkInput = {
        panel_username: panelUsername.trim(),
        location: location.trim(),
        server: server.trim(),
        exit_ip: orNull(exitIp),
        referrer_user_id: referrerId === '' ? null : Number(referrerId),
        is_free: isFree,
        price_kopeks: priceKopeks ?? 0,
        period_months: periodMonths >= 1 ? periodMonths : 1,
        paid_until: isFree ? null : paidUntil || null,
        monthly_cost_kopeks: costKopeks,
        note: orNull(note),
        people: people
          .filter((p) => p.name.trim() !== '')
          .map((p) => ({ name: p.name.trim(), contact: orNull(p.contact) })),
      };
      return isEdit
        ? adminPrivateClientsApi.update(linkId, body)
        : adminPrivateClientsApi.create(body);
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['admin-private-clients'] });
      queryClient.invalidateQueries({ queryKey: ['admin-private-client', saved.id] });
      navigate(`${LIST}/${saved.id}`);
    },
    onError: (err) => notify.error(privateClientErrorMessage(err, t)),
  });

  const setPerson = (key: number, patch: Partial<PersonRow>) =>
    setPeople((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  const referrerOptions = [
    { value: '', label: t('admin.privateClients.form.noReferrer') },
    ...(referrers?.items ?? []).map((r) => ({ value: String(r.user_id), label: r.name })),
  ];
  if (referrerId !== '' && !referrerOptions.some((o) => o.value === referrerId)) {
    referrerOptions.push({ value: referrerId, label: initial?.referrer?.name ?? referrerId });
  }

  const label = (key: string) => t(`admin.privateClients.form.${key}`);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <AdminBackButton to={LIST} />
        <h1 className="min-w-0 break-words text-xl font-bold text-dark-100">
          {isEdit ? label('editTitle') : label('createTitle')}
        </h1>
      </div>

      <form
        className="card space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && !mutation.isPending) mutation.mutate();
        }}
      >
        <div>
          <label htmlFor="pc-panel-username" className="label">
            {label('panelUsername')}
          </label>
          <input
            id="pc-panel-username"
            className="input"
            list="pc-candidates"
            autoComplete="off"
            value={panelUsername}
            onChange={(event) => setPanelUsername(event.target.value)}
          />
          <datalist id="pc-candidates">
            {(candidates?.items ?? []).map((c) => (
              <option key={c.panel_user_id} value={c.username} />
            ))}
          </datalist>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="pc-location" className="label">
              {label('location')}
            </label>
            <input
              id="pc-location"
              className="input"
              value={location}
              onChange={(event) => setLocation(event.target.value)}
            />
          </div>
          <div>
            <label htmlFor="pc-server" className="label">
              {label('server')}
            </label>
            <input
              id="pc-server"
              className="input"
              value={server}
              onChange={(event) => setServer(event.target.value)}
            />
          </div>
          <div>
            <label htmlFor="pc-exit-ip" className="label">
              {label('exitIp')}
            </label>
            <input
              id="pc-exit-ip"
              className="input"
              value={exitIp}
              onChange={(event) => setExitIp(event.target.value)}
            />
          </div>
          <div>
            <label htmlFor="pc-referrer" className="label">
              {label('referrer')}
            </label>
            <DropdownSelect
              id="pc-referrer"
              value={referrerId}
              options={referrerOptions}
              onChange={setReferrerId}
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-dark-200">{label('isFree')}</span>
          <Toggle
            checked={isFree}
            onChange={() => setIsFree((value) => !value)}
            aria-label={label('isFree')}
          />
        </div>

        {!isFree && (
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="pc-price" className="label">
                {label('price')}
              </label>
              <input
                id="pc-price"
                className="input"
                inputMode="decimal"
                value={price}
                aria-invalid={priceKopeks === null || undefined}
                onChange={(event) => setPrice(event.target.value)}
              />
            </div>
            <div>
              <label htmlFor="pc-period" className="label">
                {label('period')}
              </label>
              <input
                id="pc-period"
                className="input"
                inputMode="numeric"
                value={period}
                aria-invalid={periodMonths < 1 || undefined}
                onChange={(event) => setPeriod(event.target.value)}
              />
            </div>
            <div>
              <span className="label">{label('paidUntil')}</span>
              <DateField value={paidUntil} onChange={setPaidUntil} />
            </div>
          </div>
        )}

        <div>
          <label htmlFor="pc-cost" className="label">
            {label('cost')}
          </label>
          <input
            id="pc-cost"
            className="input"
            inputMode="decimal"
            value={cost}
            aria-invalid={(cost.trim() !== '' && costKopeks === null) || undefined}
            onChange={(event) => setCost(event.target.value)}
          />
        </div>

        <div>
          <label htmlFor="pc-note" className="label">
            {label('note')}
          </label>
          <textarea
            id="pc-note"
            className="input min-h-[80px]"
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </div>

        <fieldset className="space-y-2">
          <legend className="label">{label('people')}</legend>
          {people.map((person) => (
            <div key={person.key} className="flex items-center gap-2">
              <input
                className="input min-w-0 flex-1"
                aria-label={label('personName')}
                placeholder={label('personName')}
                value={person.name}
                onChange={(event) => setPerson(person.key, { name: event.target.value })}
              />
              <input
                className="input min-w-0 flex-1"
                aria-label={label('personContact')}
                placeholder={label('personContact')}
                value={person.contact}
                onChange={(event) => setPerson(person.key, { contact: event.target.value })}
              />
              {people.length > 1 && (
                <button
                  type="button"
                  aria-label={label('removePerson')}
                  className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center text-dark-400 transition-colors hover:text-error-400"
                  onClick={() => setPeople((rows) => rows.filter((r) => r.key !== person.key))}
                >
                  <TrashIcon className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            className="btn-secondary flex items-center gap-1"
            onClick={() => setPeople((rows) => [...rows, newRow()])}
          >
            <PlusIcon />
            {label('addPerson')}
          </button>
        </fieldset>

        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={() => navigate(-1)}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-primary" disabled={!valid || mutation.isPending}>
            {t('common.save')}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function AdminPrivateClientForm() {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const idParam = useParams<{ id: string }>().id;
  const isEdit = idParam !== undefined;
  const linkId = isEdit ? Number(idParam) : null;

  // отдельный ключ и gcTime 0: форма не должна стартовать с устаревшей карточки из кэша
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-private-client', linkId, 'edit'],
    queryFn: () => adminPrivateClientsApi.get(linkId as number),
    enabled: linkId !== null && Number.isInteger(linkId),
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });

  if (!isEdit) {
    return (
      <PrivateClientForm
        initial={null}
        linkId={null}
        presetUsername={searchParams.get('username') ?? ''}
      />
    );
  }

  if (isLoading) {
    return (
      <PageSkeleton variant="admin" leading={1} titleWidth="w-56" className="space-y-6">
        <Skeleton variant="card" className="h-96" />
      </PageSkeleton>
    );
  }

  if (error || !data) {
    return (
      <div className="space-y-4">
        <AdminBackButton to={LIST} />
        <p className="text-sm text-error-400">
          {error
            ? getApiErrorMessage(error, t('admin.privateClients.detail.loadError'))
            : t('admin.privateClients.detail.loadError')}
        </p>
      </div>
    );
  }

  if (!data.can_edit) {
    return (
      <div className="space-y-4">
        <AdminBackButton to={LIST} />
        <p className="text-sm text-dark-300">{t('admin.privateClients.form.noAccess')}</p>
      </div>
    );
  }

  return <PrivateClientForm initial={data} linkId={linkId} presetUsername="" />;
}
