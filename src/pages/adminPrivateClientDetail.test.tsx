// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlatformProvider } from '@/platform/PlatformProvider';
import type {
  PrivateClientActivity,
  PrivateClientDetail,
  PrivateClientPayment,
  PrivateClientPerson,
  PrivateClientPaymentInput,
} from '@/api/adminPrivateClients';

/**
 * One card serves the owner and a referrer. Owner-only parts (buttons, cost, note,
 * payment deletion) follow `can_edit`, never the mere presence of a field, and a
 * link the panel knows nothing about still opens.
 */

import ruLocale from '@/locales/ru.json';

function resolveRu(key: string): string | undefined {
  const value = key
    .split('.')
    .reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], ruLocale);
  return typeof value === 'string' ? value : undefined;
}

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => {
      const template = resolveRu(key) ?? (options?.defaultValue as string) ?? key;
      return template.replace(/{{(\w+)}}/g, (_m, name) => String(options?.[name] ?? ''));
    },
    i18n: { language: 'ru', changeLanguage: () => Promise.resolve() },
  }),
  Trans: ({ children }: { children?: unknown }) => children ?? null,
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const notifications: { type?: string; message?: string }[] = [];
const confirmations: string[] = [];
const confirmAnswer = { value: true };

vi.mock('@/platform', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/platform')>();
  return {
    ...original,
    useNotify: () => ({
      error: (message: string) => {
        notifications.push({ type: 'error', message });
      },
      success: (message: string) => {
        notifications.push({ type: 'success', message });
      },
      info: (message: string) => {
        notifications.push({ type: 'info', message });
      },
    }),
    useDestructiveConfirm: () => async (message: string) => {
      confirmations.push(message);
      return confirmAnswer.value;
    },
  };
});

const pay = (id: number, isLast: boolean): PrivateClientPayment => ({
  id,
  amount_kopeks: 300_000,
  received_on: '2026-11-07',
  paid_until: '2026-12-07',
  previous_paid_until: '2026-11-07',
  note: null,
  is_last: isLast,
});

const activityOf = (overrides: Partial<PrivateClientActivity> = {}): PrivateClientActivity => ({
  panel_status: 'ACTIVE',
  online_at: '2026-12-01T10:00:00Z',
  first_connected_at: '2026-10-01T10:00:00Z',
  lifetime_bytes: 5 * 1024 ** 3,
  bytes_7d: 1024 ** 3,
  bytes_30d: 3 * 1024 ** 3,
  devices_count: 1,
  ...overrides,
});

const personOf = (overrides: Partial<PrivateClientPerson> = {}): PrivateClientPerson => ({
  id: 11,
  name: 'Иван',
  contact: '@ivan',
  has_link: true,
  activity: activityOf(),
  silent_days: null,
  daily: [
    { date: '2026-12-05', bytes: 1024 ** 3 },
    { date: '2026-12-06', bytes: 2 * 1024 ** 3 },
  ],
  devices: [{ platform: 'iOS', model: 'iPhone 15', updated_at: '2026-12-06T10:00:00Z' }],
  ...overrides,
});

// the owner's view of a person: the panel binding is present
const ownerPerson = (overrides: Partial<PrivateClientPerson> = {}): PrivateClientPerson =>
  personOf({ panel_user_id: 180, panel_username: 'de3_personal', ...overrides });

// a linked person the panel knows nothing about
const noData = (overrides: Partial<PrivateClientPerson> = {}): PrivateClientPerson =>
  ownerPerson({ activity: null, daily: [], devices: [], ...overrides });

const unlinked = (overrides: Partial<PrivateClientPerson> = {}): PrivateClientPerson =>
  personOf({
    id: 12,
    name: 'Мария',
    contact: null,
    has_link: false,
    activity: null,
    daily: [],
    devices: [],
    panel_user_id: null,
    panel_username: null,
    ...overrides,
  });

const baseDetail = (overrides: Partial<PrivateClientDetail> = {}): PrivateClientDetail => ({
  id: 1,
  people: [personOf()],
  location: 'DE',
  server: 'de3',
  exit_ip: '1.2.3.4',
  is_free: false,
  price_kopeks: 300_000,
  period_months: 1,
  paid_until: '2026-12-04',
  payment: { state: 'overdue', days_left: null, days_overdue: 3 },
  silent_days: null,
  archived: false,
  payments: [pay(1, true)],
  can_edit: false,
  ...overrides,
});

const ownerDetail = (overrides: Partial<PrivateClientDetail> = {}): PrivateClientDetail =>
  baseDetail({
    people: [ownerPerson()],
    referrer: { user_id: 7, name: 'Пётр' },
    monthly_cost_kopeks: 50_000,
    note: 'секретная заметка',
    suggested_paid_until: '2027-01-07',
    can_edit: true,
    ...overrides,
  });

const referrerDetail = (overrides: Partial<PrivateClientDetail> = {}): PrivateClientDetail =>
  baseDetail(overrides);

const state: {
  detail: PrivateClientDetail;
  failWith: unknown;
  hold: Promise<void> | null;
  writeResult: PrivateClientDetail | null;
  freezeRefetch: boolean;
  writeHold: Promise<void> | null;
} = {
  detail: ownerDetail(),
  failWith: null,
  hold: null,
  writeResult: null,
  freezeRefetch: false,
  writeHold: null,
};
const calls = {
  addPayment: [] as PrivateClientPaymentInput[],
  deletePayment: [] as number[],
  archive: 0,
  unarchive: 0,
  rebindPerson: [] as [number, number][],
  get: 0,
};

vi.mock('@/api/adminPrivateClients', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/api/adminPrivateClients')>();
  const write = <T,>(record: () => T) => {
    record();
    if (state.failWith) return Promise.reject(state.failWith);
    return (state.writeHold ?? Promise.resolve()).then(() => state.writeResult ?? state.detail);
  };
  return {
    ...original,
    adminPrivateClientsApi: {
      get: () => {
        calls.get += 1;
        if (state.freezeRefetch && calls.get > 1) return new Promise(() => {});
        return state.hold ? state.hold.then(() => state.detail) : Promise.resolve(state.detail);
      },
      addPayment: (_id: number, body: PrivateClientPaymentInput) =>
        write(() => calls.addPayment.push(body)),
      deletePayment: (_id: number, paymentId: number) =>
        write(() => calls.deletePayment.push(paymentId)),
      archive: () => write(() => (calls.archive += 1)),
      unarchive: () => write(() => (calls.unarchive += 1)),
      rebindPerson: (linkId: number, personId: number) =>
        write(() => calls.rebindPerson.push([linkId, personId])),
    },
  };
});

if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

(globalThis as Record<string, unknown>).__APP_VERSION__ ??= '0.0.0-test';

afterEach(() => {
  cleanup();
  state.detail = ownerDetail();
  state.failWith = null;
  state.hold = null;
  state.writeResult = null;
  state.freezeRefetch = false;
  state.writeHold = null;
  calls.addPayment = [];
  calls.deletePayment = [];
  calls.archive = 0;
  calls.unarchive = 0;
  calls.rebindPerson = [];
  calls.get = 0;
  notifications.length = 0;
  confirmations.length = 0;
  confirmAnswer.value = true;
});

async function renderPage(waitForContent = true) {
  const Page = (await import('./AdminPrivateClientDetail')).default;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  render(
    <QueryClientProvider client={client}>
      <PlatformProvider>
        <MemoryRouter initialEntries={['/admin/private-clients/1']}>
          <Routes>
            <Route path="/admin/private-clients/:id" element={<Page />} />
          </Routes>
        </MemoryRouter>
      </PlatformProvider>
    </QueryClientProvider>,
  );
  if (waitForContent) await screen.findByText('История оплат');
  return invalidate;
}

describe('карточка частного клиента', () => {
  it('владелец записывает оплату со значениями по умолчанию', async () => {
    state.detail = ownerDetail({
      price_kopeks: 300_000,
      suggested_paid_until: '2027-01-07',
      payments: [],
    });
    const invalidate = await renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Записать оплату' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(calls.addPayment).toHaveLength(1));
    expect(calls.addPayment[0]).toMatchObject({ amount_kopeks: 300_000, paid_until: '2027-01-07' });
    expect(calls.addPayment[0].received_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await waitFor(() => {
      const keys = invalidate.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
      expect(keys).toContain(JSON.stringify(['admin-private-clients']));
      expect(keys).toContain(JSON.stringify(['admin-private-client', 1]));
    });
  });

  it('неверная сумма блокирует отправку', async () => {
    await renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Записать оплату' }));
    fireEvent.change(screen.getByLabelText('Сумма, ₽'), { target: { value: 'abc' } });

    const save = screen.getByRole('button', { name: 'Сохранить' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(save);
    expect(calls.addPayment).toHaveLength(0);

    fireEvent.change(screen.getByLabelText('Сумма, ₽'), { target: { value: '1 500,5' } });
    expect(save.disabled).toBe(false);
  });

  it('удалить можно только последнюю оплату, с подтверждением', async () => {
    state.detail = ownerDetail({ payments: [pay(1, false), pay(2, true)] });
    await renderPage();
    const buttons = screen.getAllByRole('button', { name: 'Удалить последнюю оплату' });
    expect(buttons).toHaveLength(1);

    fireEvent.click(buttons[0]);
    await waitFor(() => expect(calls.deletePayment).toEqual([2]));
    expect(confirmations).toHaveLength(1);
  });

  it('отказ в подтверждении ничего не удаляет', async () => {
    confirmAnswer.value = false;
    await renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Удалить последнюю оплату' }));

    await waitFor(() => expect(confirmations).toHaveLength(1));
    expect(calls.deletePayment).toHaveLength(0);
  });

  it('без оплат и срока', async () => {
    state.detail = ownerDetail({
      paid_until: null,
      payments: [],
      payment: { state: 'unset', days_left: null, days_overdue: null },
    });
    await renderPage();

    expect(screen.getByText('срок не задан')).toBeTruthy();
    expect(screen.getByText('Оплат пока нет')).toBeTruthy();
  });

  it('приводящий видит историю, но не кнопки, расход и заметку', async () => {
    state.detail = referrerDetail();
    await renderPage();

    expect(screen.getByText('История оплат')).toBeTruthy();
    for (const name of ['Записать оплату', 'Изменить', 'В архив', 'Удалить последнюю оплату']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
      expect(screen.queryByRole('link', { name })).toBeNull();
    }
    expect(screen.queryByText('Расход')).toBeNull();
    expect(screen.queryByText('Заметка')).toBeNull();
  });

  it('данные владельца не показываются при can_edit=false, даже если пришли', async () => {
    state.detail = {
      ...ownerDetail(),
      payments: [{ ...pay(1, true), note: 'заметка к оплате' }],
      can_edit: false,
    };
    await renderPage();

    expect(screen.queryByText(/заметка к оплате/)).toBeNull();
    expect(screen.queryByText(/было до/)).toBeNull();
    for (const name of ['Записать оплату', 'Изменить', 'В архив', 'Удалить последнюю оплату']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
      expect(screen.queryByRole('link', { name })).toBeNull();
    }
    expect(screen.queryByText('Расход')).toBeNull();
    expect(screen.queryByText('Заметка')).toBeNull();
    expect(screen.queryByText(/секретная заметка/)).toBeNull();
    expect(screen.queryByText(/de3_personal/)).toBeNull();
    expect(screen.queryByText(/Пётр/)).toBeNull();
  });

  it('владелец видит расход, заметку, ссылку «Изменить» и кнопку архива', async () => {
    await renderPage();

    expect(screen.getByText('Расход')).toBeTruthy();
    expect(screen.getByText('Заметка')).toBeTruthy();
    expect(screen.getByText('секретная заметка')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Изменить' }).getAttribute('href')).toBe(
      '/admin/private-clients/1/edit',
    );
    fireEvent.click(screen.getByRole('button', { name: 'В архив' }));
    await waitFor(() => expect(calls.archive).toBe(1));
  });

  it('архивного клиента можно вернуть', async () => {
    state.detail = ownerDetail({ archived: true });
    await renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Вернуть из архива' }));

    await waitFor(() => expect(calls.unarchive).toBe(1));
    expect(screen.queryByRole('button', { name: 'В архив' })).toBeNull();
  });

  it('без данных панели карточка открывается', async () => {
    state.detail = ownerDetail({ people: [noData()] });
    await renderPage();

    expect(screen.getByText('нет данных активности')).toBeTruthy();
    expect(screen.queryByText('Трафик за 30 дней')).toBeNull();
  });

  it('график и подпись устройств при наличии данных', async () => {
    await renderPage();

    expect(screen.getByText('Трафик за 30 дней')).toBeTruthy();
    expect(screen.getByText('Последний запрос подписки, а не соединение')).toBeTruthy();
    expect(screen.getByText(/iPhone 15/)).toBeTruthy();
  });

  it('у бесплатного клиента нет записи оплаты', async () => {
    state.detail = ownerDetail({
      is_free: true,
      price_kopeks: 0,
      payment: { state: 'free', days_left: null, days_overdue: null },
    });
    await renderPage();

    expect(screen.queryByRole('button', { name: 'Записать оплату' })).toBeNull();
    expect(screen.getByRole('button', { name: 'В архив' })).toBeTruthy();
  });

  it('владелец видит заметку к оплате и прежний срок', async () => {
    state.detail = ownerDetail({ payments: [{ ...pay(1, true), note: 'заметка к оплате' }] });
    await renderPage();

    expect(screen.getByText('заметка к оплате')).toBeTruthy();
    expect(screen.getByText(/было до/)).toBeTruthy();
  });

  it('последний онлайн показан, если известен', async () => {
    const online = new Date(Date.now() - 3 * 3_600_000).toISOString();
    state.detail = ownerDetail({
      people: [ownerPerson({ activity: activityOf({ online_at: online }) })],
    });
    await renderPage();

    expect(screen.getByText(/онлайн 3 ч/)).toBeTruthy();
  });

  it('без онлайна строки «онлайн» нет', async () => {
    state.detail = ownerDetail({
      people: [
        ownerPerson({ activity: activityOf({ online_at: null, first_connected_at: null }) }),
      ],
    });
    await renderPage();

    expect(screen.queryByText(/онлайн/)).toBeNull();
    expect(screen.getByText('не подключался')).toBeTruthy();
  });

  it.each([
    ['DISABLED', 'отключён в панели'],
    ['EXPIRED', 'истёк в панели'],
    ['LIMITED', 'лимит в панели'],
    ['SOMETHING_NEW', 'SOMETHING_NEW'],
  ])('статус панели %s — бейдж «%s»', async (status, text) => {
    state.detail = ownerDetail({
      people: [ownerPerson({ activity: activityOf({ panel_status: status }) })],
    });
    await renderPage();

    expect(screen.getByText(text)).toBeTruthy();
  });

  it('активный статус панели бейджа не даёт', async () => {
    await renderPage();

    expect(screen.queryByText('ACTIVE')).toBeNull();
    expect(screen.queryByText(/(отключён|истёк|лимит) в панели/)).toBeNull();
  });

  it('архивного платного клиента можно оплатить', async () => {
    state.detail = ownerDetail({ archived: true });
    await renderPage();

    expect(screen.getByRole('button', { name: 'Записать оплату' })).toBeTruthy();
  });

  it('архивирование закрывает открытую форму оплаты', async () => {
    await renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Записать оплату' }));
    expect(screen.getByText('Новая оплата')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'В архив' }));
    await waitFor(() => expect(calls.archive).toBe(1));
    await waitFor(() => expect(screen.queryByText('Новая оплата')).toBeNull());
  });

  it('без предложенного срока форма оплаты открывается с пустой датой и неактивной кнопкой', async () => {
    state.detail = ownerDetail({ suggested_paid_until: null, payments: [] });
    await renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Записать оплату' }));

    const save = screen.getByRole('button', { name: 'Сохранить' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(save);
    expect(calls.addPayment).toHaveLength(0);
  });

  it('удаление последней оплаты закрывает открытую форму, повторное открытие берёт свежие значения', async () => {
    state.detail = ownerDetail({
      price_kopeks: 300_000,
      suggested_paid_until: '2027-02-07',
      payments: [pay(1, true)],
    });
    await renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Записать оплату' }));
    fireEvent.change(screen.getByLabelText('Сумма, ₽'), { target: { value: '777' } });
    expect(screen.getByText('Новая оплата')).toBeTruthy();

    state.writeResult = ownerDetail({
      price_kopeks: 300_000,
      suggested_paid_until: '2027-01-07',
      payments: [],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Удалить последнюю оплату' }));
    await waitFor(() => expect(calls.deletePayment).toEqual([1]));
    await waitFor(() => expect(screen.queryByText('Новая оплата')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Записать оплату' }));
    expect((screen.getByLabelText('Сумма, ₽') as HTMLInputElement).value).toBe('3000');
  });

  it('без данных панели блок устройств скрыт', async () => {
    state.detail = ownerDetail({ people: [noData()] });
    await renderPage();

    expect(screen.queryByText('Устройства')).toBeNull();
    expect(screen.queryByText('Устройств нет')).toBeNull();
  });

  it('с данными панели и пустым списком — «Устройств нет»', async () => {
    state.detail = ownerDetail({ people: [ownerPerson({ devices: [] })] });
    await renderPage();

    expect(screen.getByText('Устройств нет')).toBeTruthy();
  });

  it('пока карточка грузится, нет шапки страницы, только скелетон', async () => {
    let release: () => void = () => {};
    state.hold = new Promise((resolve) => {
      release = resolve;
    });
    await renderPage(false);

    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    expect(screen.queryByText('Частные клиенты')).toBeNull();
    release();
    await screen.findByText('История оплат');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Иван');
  });

  it('вторая оплата берёт срок из ответа первой, не дожидаясь перезапроса', async () => {
    state.freezeRefetch = true;
    state.writeResult = ownerDetail({ suggested_paid_until: '2027-02-07', payments: [] });
    await renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Записать оплату' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(() => expect(calls.addPayment).toHaveLength(1));
    expect(calls.addPayment[0].paid_until).toBe('2027-01-07');

    fireEvent.click(await screen.findByRole('button', { name: 'Записать оплату' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(() => expect(calls.addPayment).toHaveLength(2));
    expect(calls.addPayment[1].paid_until).toBe('2027-02-07');
  });

  it('ошибка бэка с кодом показывается переводом', async () => {
    state.failWith = Object.assign(new Error('x'), {
      isAxiosError: true,
      response: { status: 409, data: { detail: 'not_last_payment' } },
    });
    await renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Удалить последнюю оплату' }));

    await waitFor(() => expect(notifications).toHaveLength(1));
    expect(notifications[0]).toMatchObject({
      type: 'error',
      message: 'Удалить можно только последнюю оплату',
    });
  });

  describe('молчит', () => {
    it('молчит клиент — плашка клиента в шапке', async () => {
      state.detail = ownerDetail({
        silent_days: 12,
        people: [
          ownerPerson({ silent_days: 12 }),
          ownerPerson({ id: 14, name: 'Олег', silent_days: 12 }),
        ],
      });
      await renderPage();

      expect(screen.getAllByTestId('client-silent')).toHaveLength(1);
      expect(screen.getByTestId('client-silent').textContent).toBe('все молчат 12 дн.');
      expect(screen.getAllByText('молчит 12 дн.')).toHaveLength(2);
    });

    it('у одного привязанного человека плашки клиента нет, остаётся плашка человека', async () => {
      state.detail = ownerDetail({
        silent_days: 12,
        people: [ownerPerson({ silent_days: 12 })],
      });
      await renderPage();

      expect(screen.queryByTestId('client-silent')).toBeNull();
      expect(screen.getAllByText('молчит 12 дн.')).toHaveLength(1);
    });

    it('молчит человек — «молчит» в его блоке, плашки клиента нет', async () => {
      state.detail = ownerDetail({
        silent_days: null,
        people: [ownerPerson(), ownerPerson({ id: 14, name: 'Олег', silent_days: 8 })],
      });
      await renderPage();

      expect(screen.queryByTestId('client-silent')).toBeNull();
      expect(screen.getAllByText('молчит 8 дн.')).toHaveLength(1);
    });
  });

  describe('люди', () => {
    it('блок на каждого человека со своими устройствами и графиком', async () => {
      state.detail = ownerDetail({
        people: [
          ownerPerson(),
          ownerPerson({
            id: 13,
            name: 'Олег',
            contact: '@oleg',
            panel_username: 'de3_personal_c',
            devices: [
              { platform: 'Android', model: 'Pixel 8', updated_at: '2026-12-06T10:00:00Z' },
            ],
          }),
        ],
      });
      await renderPage();

      expect(screen.getByText(/iPhone 15/)).toBeTruthy();
      expect(screen.getByText(/Pixel 8/)).toBeTruthy();
      expect(screen.getAllByText('Трафик за 30 дней')).toHaveLength(2);
      expect(screen.getAllByText('Устройства')).toHaveLength(2);
      expect(screen.getByText('de3_personal')).toBeTruthy();
      expect(screen.getByText('de3_personal_c')).toBeTruthy();
      expect(screen.getByText('@ivan')).toBeTruthy();
      expect(screen.getByText('@oleg')).toBeTruthy();
    });

    it('человек без ссылки: «ссылка не выдана», нет устройств, графика и кнопки', async () => {
      state.detail = ownerDetail({ people: [ownerPerson(), unlinked()] });
      await renderPage();

      expect(screen.getByText('Мария')).toBeTruthy();
      expect(screen.getAllByText('ссылка не выдана')).toHaveLength(1);
      expect(screen.queryByText('нет данных активности')).toBeNull();
      expect(screen.getAllByText('Трафик за 30 дней')).toHaveLength(1);
      expect(screen.getAllByText('Устройства')).toHaveLength(1);
      expect(screen.queryByRole('button', { name: 'Перепривязать к панели' })).toBeNull();
    });

    it('график не рисуется при пустых daily, но устройства остаются', async () => {
      state.detail = ownerDetail({ people: [ownerPerson({ daily: [] })] });
      await renderPage();

      expect(screen.queryByText('Трафик за 30 дней')).toBeNull();
      expect(screen.getByText(/iPhone 15/)).toBeTruthy();
    });

    it('приводящий не видит имён в панели и кнопок перепривязки, даже если данные пришли', async () => {
      state.detail = {
        ...ownerDetail({ people: [ownerPerson(), noData({ id: 14, name: 'Олег' })] }),
        can_edit: false,
      };
      await renderPage();

      expect(screen.getAllByText('нет данных активности')).toHaveLength(1);
      expect(screen.queryByText(/de3_personal/)).toBeNull();
      expect(screen.queryByRole('button', { name: 'Перепривязать к панели' })).toBeNull();
      expect(
        screen.queryByText('Если пользователя панели пересоздали под тем же именем'),
      ).toBeNull();
    });
  });

  describe('перепривязка к панели', () => {
    const REBIND = 'Перепривязать к панели';

    it('владелец без данных активности видит кнопку и подсказку', async () => {
      state.detail = ownerDetail({ people: [noData()] });
      await renderPage();

      expect(screen.getByRole('button', { name: REBIND })).toBeTruthy();
      expect(
        screen.getByText('Если пользователя панели пересоздали под тем же именем'),
      ).toBeTruthy();
    });

    it('привязанный без данных активности: владельцу — кнопка перепривязки', async () => {
      state.detail = ownerDetail({ people: [ownerPerson(), noData({ id: 14, name: 'Олег' })] });
      await renderPage();

      expect(screen.getAllByRole('button', { name: REBIND })).toHaveLength(1);
    });

    it('с данными активности кнопки нет', async () => {
      await renderPage();

      expect(screen.queryByRole('button', { name: REBIND })).toBeNull();
    });

    it('приводящий кнопки не видит, даже без данных активности', async () => {
      state.detail = referrerDetail({ people: [personOf({ activity: null })] });
      await renderPage();

      expect(screen.getByText('нет данных активности')).toBeTruthy();
      expect(screen.queryByRole('button', { name: REBIND })).toBeNull();
      expect(
        screen.queryByText('Если пользователя панели пересоздали под тем же именем'),
      ).toBeNull();
    });

    it('перепривязка обновляет карточку из ответа и сообщает итог по panel_user_id человека', async () => {
      state.detail = ownerDetail({ people: [noData()] });
      state.writeResult = ownerDetail({ people: [ownerPerson({ panel_user_id: 181 })] });
      const invalidate = await renderPage();
      state.freezeRefetch = true;
      fireEvent.click(screen.getByRole('button', { name: REBIND }));

      await waitFor(() => expect(calls.rebindPerson).toEqual([[1, 11]]));
      await waitFor(() => expect(screen.queryByRole('button', { name: REBIND })).toBeNull());
      expect(screen.queryByText('нет данных активности')).toBeNull();
      expect(notifications).toEqual([{ type: 'success', message: 'Человек перепривязан' }]);
      const keys = invalidate.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
      expect(keys).toContain(JSON.stringify(['admin-private-clients']));
    });

    it('идентификатор другого человека итог не меняет', async () => {
      state.detail = ownerDetail({
        people: [noData(), ownerPerson({ id: 14, panel_user_id: 200 })],
      });
      state.writeResult = ownerDetail({
        people: [noData(), ownerPerson({ id: 14, panel_user_id: 201 })],
      });
      await renderPage();
      fireEvent.click(screen.getByRole('button', { name: REBIND }));

      await waitFor(() =>
        expect(notifications).toEqual([
          { type: 'info', message: 'Пользователь панели тот же, перепривязка не понадобилась' },
        ]),
      );
    });

    it('новый идентификатор при activity=null — всё равно успех', async () => {
      state.detail = ownerDetail({ people: [noData()] });
      state.writeResult = ownerDetail({ people: [noData({ panel_user_id: 181 })] });
      await renderPage();
      fireEvent.click(screen.getByRole('button', { name: REBIND }));

      await waitFor(() =>
        expect(notifications).toEqual([{ type: 'success', message: 'Человек перепривязан' }]),
      );
    });

    it('тот же идентификатор — нейтральное сообщение, даже если активность пришла', async () => {
      state.detail = ownerDetail({ people: [noData()] });
      state.writeResult = ownerDetail();
      await renderPage();
      fireEvent.click(screen.getByRole('button', { name: REBIND }));

      await waitFor(() =>
        expect(notifications).toEqual([
          { type: 'info', message: 'Пользователь панели тот же, перепривязка не понадобилась' },
        ]),
      );
    });

    it('пока идёт перепривязка, кнопки всех людей заблокированы', async () => {
      state.detail = ownerDetail({ people: [noData(), noData({ id: 14, name: 'Олег' })] });
      let release: () => void = () => {};
      state.writeHold = new Promise((resolve) => {
        release = resolve;
      });
      await renderPage();
      const buttons = screen.getAllByRole('button', { name: REBIND }) as HTMLButtonElement[];
      expect(buttons).toHaveLength(2);
      fireEvent.click(buttons[0]);

      await waitFor(() => expect(buttons.every((b) => b.disabled)).toBe(true));
      fireEvent.click(buttons[1]);
      expect(calls.rebindPerson).toEqual([[1, 11]]);
      release();
      await waitFor(() => expect(buttons.every((b) => !b.disabled)).toBe(true));
    });

    it('отказ бэкенда показан переведённым текстом', async () => {
      state.detail = ownerDetail({ people: [noData()] });
      state.failWith = Object.assign(new Error('x'), {
        isAxiosError: true,
        response: { status: 422, data: { detail: 'panel_user_not_found' } },
      });
      await renderPage();
      fireEvent.click(screen.getByRole('button', { name: REBIND }));

      await waitFor(() => expect(notifications).toHaveLength(1));
      expect(notifications[0]).toEqual({
        type: 'error',
        message: resolveRu('admin.privateClients.errors.panel_user_not_found'),
      });
    });
  });
});
