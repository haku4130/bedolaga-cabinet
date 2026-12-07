import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { adminPrivateClientsApi, type PrivateClientDetail } from '@/api/adminPrivateClients';
import { DateField } from '@/components/DateField';
import { useNotify } from '@/platform';
import { kopeksToRubInput, rubToKopeks } from './format';
import { privateClientErrorMessage } from './errors';

interface PaymentFormProps {
  link: PrivateClientDetail;
  onDone: () => void;
}

const pad = (n: number) => String(n).padStart(2, '0');
const todayISO = () => {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

export function PaymentForm({ link, onDone }: PaymentFormProps) {
  const { t } = useTranslation();
  const notify = useNotify();
  const queryClient = useQueryClient();

  const [amount, setAmount] = useState(() => kopeksToRubInput(link.price_kopeks));
  const [receivedOn, setReceivedOn] = useState(todayISO);
  const [paidUntil, setPaidUntil] = useState(link.suggested_paid_until ?? '');
  const [note, setNote] = useState('');

  const amountKopeks = rubToKopeks(amount);
  const valid = amountKopeks !== null && receivedOn !== '' && paidUntil !== '';

  const mutation = useMutation({
    mutationFn: () =>
      adminPrivateClientsApi.addPayment(link.id, {
        amount_kopeks: amountKopeks ?? 0,
        received_on: receivedOn,
        paid_until: paidUntil,
        note: note.trim() || null,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-private-clients'] });
      queryClient.invalidateQueries({ queryKey: ['admin-private-client', link.id] });
      onDone();
    },
    onError: (err) => {
      notify.error(privateClientErrorMessage(err, t));
    },
  });

  return (
    <form
      className="space-y-3 rounded-xl bg-dark-800/30 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) mutation.mutate();
      }}
    >
      <h3 className="text-sm font-semibold text-dark-100">
        {t('admin.privateClients.payment.title')}
      </h3>
      <div>
        <label htmlFor="pc-amount" className="label">
          {t('admin.privateClients.payment.amount')}
        </label>
        <input
          id="pc-amount"
          className="input"
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <span className="label">{t('admin.privateClients.payment.receivedOn')}</span>
          <DateField value={receivedOn} onChange={setReceivedOn} />
        </div>
        <div>
          <span className="label">{t('admin.privateClients.payment.paidUntil')}</span>
          <DateField value={paidUntil} onChange={setPaidUntil} />
        </div>
      </div>
      <div>
        <label htmlFor="pc-note" className="label">
          {t('admin.privateClients.payment.note')}
        </label>
        <input
          id="pc-note"
          className="input"
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onDone}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="btn-primary" disabled={!valid || mutation.isPending}>
          {t('common.save')}
        </button>
      </div>
    </form>
  );
}
