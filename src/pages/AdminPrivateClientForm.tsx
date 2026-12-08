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
  id?: number;
  name: string;
  contact: string;
  panelUsername: string;
}

const MAX_PEOPLE = 20;
const PANEL_USERNAME = /^[A-Za-z0-9_-]*$/;

let rowKey = 0;
const newRow = (init: Partial<Omit<PersonRow, 'key'>> = {}): PersonRow => {
  rowKey += 1;
  return { key: rowKey, name: '', contact: '', panelUsername: '', ...init };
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

  const [location, setLocation] = useState(initial?.location ?? '');
  const [server, setServer] = useState(initial?.server ?? '');
  const [exitIp, setExitIp] = useState(initial?.exit_ip ?? '');
  const [referrerId, setReferrerId] = useState(
    initial?.referrer ? String(initial.referrer.user_id) : '',
  );
  const [isFree, setIsFree] = useState(initial?.is_free ?? false);
  const [price, setPrice] = useState(initial ? kopeksToRubInput(initial.price_kopeks) : '');
  const [priceTouched, setPriceTouched] = useState(false);
  const [period, setPeriod] = useState(String(initial?.period_months ?? 1));
  const [paidUntil, setPaidUntil] = useState(initial?.paid_until ?? '');
  const [cost, setCost] = useState(
    initial?.monthly_cost_kopeks != null ? kopeksToRubInput(initial.monthly_cost_kopeks) : '',
  );
  const [note, setNote] = useState(initial?.note ?? '');
  const [people, setPeople] = useState<PersonRow[]>(() =>
    initial?.people.length
      ? initial.people.map((p) =>
          newRow({
            id: p.id,
            name: p.name,
            contact: p.contact ?? '',
            panelUsername: p.panel_username ?? '',
          }),
        )
      : [newRow({ panelUsername: presetUsername })],
  );

  const { data: candidates } = useQuery({
    queryKey: ['admin-private-clients', 'candidates'],
    queryFn: adminPrivateClientsApi.candidates,
  });
  const { data: referrers } = useQuery({
    queryKey: ['admin-private-client-referrers'],
    queryFn: adminPrivateClientsApi.referrers,
  });

  const priceKopeks = isFree ? 0 : rubToKopeks(price);
  const costKopeks = cost.trim() === '' ? null : rubToKopeks(cost);
  const periodMonths = /^\d+$/.test(period.trim()) ? Number(period) : 0;
  const priceEmpty = price.trim() === '';
  const priceInvalid = !isFree && (priceEmpty ? priceTouched : priceKopeks === null);
  const costInvalid = cost.trim() !== '' && costKopeks === null;
  const periodInvalid = periodMonths < 1;
  const panelNames = people.map((p) => p.panelUsername.trim());
  const panelInvalid = (index: number) => !PANEL_USERNAME.test(panelNames[index]);
  const panelDuplicate = (index: number) =>
    panelNames[index] !== '' && panelNames.filter((name) => name === panelNames[index]).length > 1;
  const peopleValid =
    people.some((p) => p.name.trim() !== '') &&
    people.every(
      (p) => p.name.trim() !== '' || (p.contact.trim() === '' && p.panelUsername.trim() === ''),
    ) &&
    people.every((_, index) => !panelInvalid(index) && !panelDuplicate(index));
  const valid =
    location.trim() !== '' &&
    server.trim() !== '' &&
    peopleValid &&
    priceKopeks !== null &&
    (cost.trim() === '' || costKopeks !== null) &&
    (isFree || periodMonths >= 1);

  const mutation = useMutation({
    mutationFn: () => {
      const body: PrivateClientLinkInput = {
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
          .map((p) => ({
            ...(p.id !== undefined && { id: p.id }),
            name: p.name.trim(),
            contact: orNull(p.contact),
            panel_username: orNull(p.panelUsername),
          })),
      };
      return isEdit
        ? adminPrivateClientsApi.update(linkId, body)
        : adminPrivateClientsApi.create(body);
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(['admin-private-client', saved.id], saved);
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
                className={priceInvalid ? 'input input-error' : 'input'}
                inputMode="decimal"
                value={price}
                aria-invalid={priceInvalid || undefined}
                onChange={(event) => {
                  setPriceTouched(true);
                  setPrice(event.target.value);
                }}
                onBlur={() => setPriceTouched(true)}
              />
              {priceInvalid && (
                <p className="mt-1 text-xs text-error-400">
                  {label(priceEmpty ? 'priceRequired' : 'invalidAmount')}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="pc-period" className="label">
                {label('period')}
              </label>
              <input
                id="pc-period"
                className={periodInvalid ? 'input input-error' : 'input'}
                inputMode="numeric"
                value={period}
                aria-invalid={periodInvalid || undefined}
                onChange={(event) => setPeriod(event.target.value)}
              />
              {periodInvalid && (
                <p className="mt-1 text-xs text-error-400">{label('invalidPeriod')}</p>
              )}
            </div>
            <div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="label">{label('paidUntil')}</span>
                {paidUntil !== '' && (
                  <button
                    type="button"
                    className="text-xs text-dark-400 transition-colors hover:text-dark-200"
                    onClick={() => setPaidUntil('')}
                  >
                    {label('resetDate')}
                  </button>
                )}
              </div>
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
            className={costInvalid ? 'input input-error' : 'input'}
            inputMode="decimal"
            value={cost}
            aria-invalid={costInvalid || undefined}
            onChange={(event) => setCost(event.target.value)}
          />
          {costInvalid && <p className="mt-1 text-xs text-error-400">{label('invalidAmount')}</p>}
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
          <datalist id="pc-candidates">
            {(candidates?.items ?? []).map((c) => (
              <option key={c.panel_user_id} value={c.username} />
            ))}
          </datalist>
          {people.map((person, index) => {
            const nameMissing = person.name.trim() === '' && person.contact.trim() !== '';
            const linkNameMissing =
              person.name.trim() === '' &&
              person.contact.trim() === '' &&
              person.panelUsername.trim() !== '' &&
              !(index === 0 && !isEdit && person.panelUsername === presetUsername);
            const panelBad = panelInvalid(index) || panelDuplicate(index);
            return (
              <div
                key={person.key}
                className="rounded-xl border border-dark-700/40 p-2 sm:rounded-none sm:border-0 sm:p-0"
              >
                <div className="flex items-start gap-2">
                  <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-3">
                    <div className="min-w-0">
                      <span aria-hidden className="mb-1 block text-xs text-dark-400 sm:hidden">
                        {label('personName')}
                      </span>
                      <input
                        className={
                          nameMissing || linkNameMissing
                            ? 'input input-error min-w-0'
                            : 'input min-w-0'
                        }
                        aria-label={label('personName')}
                        aria-invalid={nameMissing || linkNameMissing || undefined}
                        placeholder={label('personName')}
                        maxLength={255}
                        value={person.name}
                        onChange={(event) => setPerson(person.key, { name: event.target.value })}
                      />
                    </div>
                    <div className="min-w-0">
                      <span aria-hidden className="mb-1 block text-xs text-dark-400 sm:hidden">
                        {label('personContact')}
                      </span>
                      <input
                        className="input min-w-0"
                        aria-label={label('personContact')}
                        placeholder={label('personContact')}
                        maxLength={255}
                        value={person.contact}
                        onChange={(event) => setPerson(person.key, { contact: event.target.value })}
                      />
                    </div>
                    <div className="min-w-0">
                      <span aria-hidden className="mb-1 block text-xs text-dark-400 sm:hidden">
                        {label('personPanelUsername')}
                      </span>
                      <input
                        className={panelBad ? 'input input-error min-w-0' : 'input min-w-0'}
                        aria-label={label('personPanelUsername')}
                        aria-invalid={panelBad || undefined}
                        placeholder={label('personPanelUsername')}
                        list="pc-candidates"
                        maxLength={64}
                        autoComplete="off"
                        value={person.panelUsername}
                        onChange={(event) =>
                          setPerson(person.key, { panelUsername: event.target.value })
                        }
                      />
                    </div>
                  </div>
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
                {nameMissing && (
                  <p className="mt-1 text-xs text-error-400">{label('personNameRequired')}</p>
                )}
                {linkNameMissing && (
                  <p className="mt-1 text-xs text-error-400">
                    {label('personNameRequiredForLink')}
                  </p>
                )}
                {panelInvalid(index) && (
                  <p className="mt-1 break-words text-xs text-error-400">
                    {label('panelUsernameInvalid')}
                  </p>
                )}
                {panelDuplicate(index) && (
                  <p className="mt-1 break-words text-xs text-error-400">
                    {label('panelUsernameDuplicate')}
                  </p>
                )}
              </div>
            );
          })}
          <button
            type="button"
            className="btn-secondary flex items-center gap-1"
            disabled={people.length >= MAX_PEOPLE}
            onClick={() => setPeople((rows) => [...rows, newRow()])}
          >
            <PlusIcon />
            {label('addPerson')}
          </button>
          {people.length >= MAX_PEOPLE && (
            <p className="text-xs text-dark-400">{label('maxPeople')}</p>
          )}
        </fieldset>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => navigate(isEdit ? `${LIST}/${linkId}` : LIST)}
          >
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
