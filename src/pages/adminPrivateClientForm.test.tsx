// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlatformProvider } from '@/platform/PlatformProvider';
import type { PrivateClientDetail, PrivateClientLinkInput } from '@/api/adminPrivateClients';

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

vi.mock('@/platform', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/platform')>();
  return {
    ...original,
    useNotify: () => ({
      error: (message: string) => {
        notifications.push({ type: 'error', message });
      },
    }),
  };
});

const ownerDetail = (overrides: Partial<PrivateClientDetail> = {}): PrivateClientDetail => ({
  id: 5,
  people: [
    {
      id: 11,
      name: 'Иван',
      contact: '@ivan',
      has_link: true,
      activity: null,
      silent_days: null,
      panel_user_id: 180,
      panel_username: 'de3_personal',
    },
  ],
  location: 'DE',
  server: 'de3',
  exit_ip: '1.2.3.4',
  is_free: false,
  price_kopeks: 150_050,
  period_months: 3,
  paid_until: '2026-12-04',
  payment: { state: 'paid', days_left: 5, days_overdue: null },
  silent_days: null,
  archived: false,
  payments: [],
  referrer: { user_id: 7, name: 'Пётр' },
  monthly_cost_kopeks: 50_000,
  note: 'заметка',
  can_edit: true,
  ...overrides,
});

const state: { detail: PrivateClientDetail; failWith: unknown } = {
  detail: ownerDetail(),
  failWith: null,
};
let lastClient: QueryClient;
const calls = {
  candidates: 0,
  referrers: 0,
  create: [] as PrivateClientLinkInput[],
  update: [] as { id: number; body: Partial<PrivateClientLinkInput> }[],
};

vi.mock('@/api/adminPrivateClients', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/api/adminPrivateClients')>();
  const result = (id = 42) =>
    state.failWith ? Promise.reject(state.failWith) : Promise.resolve(ownerDetail({ id }));
  return {
    ...original,
    adminPrivateClientsApi: {
      get: () => Promise.resolve(state.detail),
      create: (body: PrivateClientLinkInput) => {
        calls.create.push(body);
        return result();
      },
      update: (id: number, body: Partial<PrivateClientLinkInput>) => {
        calls.update.push({ id, body });
        return result(id);
      },
      candidates: () => {
        calls.candidates += 1;
        return Promise.resolve({
          items: [{ panel_user_id: 1, username: 'uk1_personal_b' }],
          panel_available: true,
        });
      },
      referrers: () => {
        calls.referrers += 1;
        return Promise.resolve({ items: [{ user_id: 7, name: 'Пётр' }] });
      },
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
  calls.candidates = 0;
  calls.referrers = 0;
  calls.create = [];
  calls.update = [];
  notifications.length = 0;
});

function Where() {
  const location = useLocation();
  return <div data-testid="where">{location.pathname}</div>;
}

async function renderPage(path: string) {
  const Page = (await import('./AdminPrivateClientForm')).default;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  lastClient = client;
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  render(
    <QueryClientProvider client={client}>
      <PlatformProvider>
        <MemoryRouter initialEntries={[path]}>
          <Where />
          <Routes>
            <Route path="/admin/private-clients/create" element={<Page />} />
            <Route path="/admin/private-clients/:id/edit" element={<Page />} />
            <Route path="/admin/private-clients/:id" element={<div>card</div>} />
          </Routes>
        </MemoryRouter>
      </PlatformProvider>
    </QueryClientProvider>,
  );
  await screen.findByRole('button', { name: 'Сохранить' });
  return invalidate;
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const typeNth = (label: string, index: number, value: string) =>
  fireEvent.change(screen.getAllByLabelText(label)[index], { target: { value } });
const panelInput = (index = 0) =>
  screen.getAllByLabelText('Имя в панели')[index] as HTMLInputElement;
const saveButton = () => screen.getByRole('button', { name: 'Сохранить' }) as HTMLButtonElement;

function fillRequired() {
  type('Локация', 'Британия');
  type('Сервер', 'uk1 · через spb1');
  type('Сумма за период, ₽', '3 000');
  type('Имя', 'Клиент 1');
}

describe('форма частного клиента', () => {
  it('создаёт клиента: имя в панели у человека, null вместо пустого', async () => {
    const invalidate = await renderPage('/admin/private-clients/create?username=uk1_personal_b');
    expect(panelInput().value).toBe('uk1_personal_b');
    fillRequired();
    fireEvent.click(screen.getByRole('button', { name: 'Добавить человека' }));
    typeNth('Имя', 1, 'Клиент 2');
    fireEvent.click(saveButton());

    await waitFor(() => expect(calls.create).toHaveLength(1));
    expect(calls.create[0]).toMatchObject({
      location: 'Британия',
      server: 'uk1 · через spb1',
      price_kopeks: 300_000,
      exit_ip: null,
      note: null,
      referrer_user_id: null,
      monthly_cost_kopeks: null,
      is_free: false,
      period_months: 1,
      paid_until: null,
    });
    expect(calls.create[0].people).toEqual([
      { name: 'Клиент 1', contact: null, panel_username: 'uk1_personal_b' },
      { name: 'Клиент 2', contact: null, panel_username: null },
    ]);
    expect(calls.create[0]).not.toHaveProperty('panel_username');
    await waitFor(() =>
      expect(screen.getByTestId('where').textContent).toBe('/admin/private-clients/42'),
    );
    const keys = invalidate.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    expect(keys).toContain(JSON.stringify(['admin-private-clients']));
    expect(keys).toContain(JSON.stringify(['admin-private-client', 42]));
  });

  it('бесплатный клиент скрывает деньги и шлёт нули', async () => {
    await renderPage('/admin/private-clients/create?username=x');
    type('Локация', 'DE');
    type('Сервер', 'de3');
    type('Имя', 'Клиент');
    fireEvent.click(screen.getByRole('switch', { name: 'Бесплатный клиент' }));

    expect(screen.queryByLabelText('Сумма за период, ₽')).toBeNull();
    expect(screen.queryByLabelText('Период, мес.')).toBeNull();
    expect(screen.queryByText('Оплачено до')).toBeNull();
    fireEvent.click(saveButton());

    await waitFor(() => expect(calls.create).toHaveLength(1));
    expect(calls.create[0]).toMatchObject({ is_free: true, price_kopeks: 0, paid_until: null });
  });

  it.each(['abc', '-5', '1,234'])('сумма «%s» блокирует отправку', async (value) => {
    await renderPage('/admin/private-clients/create?username=x');
    fillRequired();
    expect(saveButton().disabled).toBe(false);
    type('Сумма за период, ₽', value);
    expect(saveButton().disabled).toBe(true);
    fireEvent.click(saveButton());
    expect(calls.create).toHaveLength(0);
  });

  it('неверный расход блокирует отправку, пустой допустим', async () => {
    await renderPage('/admin/private-clients/create?username=x');
    fillRequired();
    type('Расход в месяц, ₽', 'abc');
    expect(saveButton().disabled).toBe(true);
    type('Расход в месяц, ₽', '');
    expect(saveButton().disabled).toBe(false);
  });

  it('без человека с именем отправка неактивна', async () => {
    await renderPage('/admin/private-clients/create?username=x');
    fillRequired();
    type('Имя', '  ');
    expect(saveButton().disabled).toBe(true);
    type('Имя', 'Клиент');
    expect(saveButton().disabled).toBe(false);
  });

  it('человека можно убрать, но не последнего', async () => {
    await renderPage('/admin/private-clients/create?username=x');
    expect(screen.queryByRole('button', { name: 'Убрать человека' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Добавить человека' }));
    const remove = screen.getAllByRole('button', { name: 'Убрать человека' });
    expect(remove).toHaveLength(2);
    fireEvent.click(remove[0]);
    expect(screen.getAllByLabelText('Имя')).toHaveLength(1);
  });

  it('у каждого поля строки человека есть подпись, видимая на узком экране', async () => {
    await renderPage('/admin/private-clients/create?username=x');
    fireEvent.click(screen.getByRole('button', { name: 'Добавить человека' }));
    const captions = [...document.querySelectorAll('span[aria-hidden="true"]')].map(
      (el) => el.textContent,
    );
    expect(captions.filter((c) => c === 'Имя')).toHaveLength(2);
    expect(captions.filter((c) => c === 'Контакт')).toHaveLength(2);
    expect(captions.filter((c) => c === 'Имя в панели')).toHaveLength(2);
  });

  it('правка подставляет текущие значения и шлёт PATCH', async () => {
    const invalidate = await renderPage('/admin/private-clients/5/edit');
    await waitFor(() => expect(panelInput().value).toBe('de3_personal'));
    expect((screen.getByLabelText('Сумма за период, ₽') as HTMLInputElement).value).toBe('1500,5');
    expect((screen.getByLabelText('Расход в месяц, ₽') as HTMLInputElement).value).toBe('500');
    expect((screen.getByLabelText('Период, мес.') as HTMLInputElement).value).toBe('3');
    expect((screen.getByLabelText('Приводящий') as HTMLSelectElement).value).toBe('7');

    type('Заметка', '');
    fireEvent.click(saveButton());

    await waitFor(() => expect(calls.update).toHaveLength(1));
    expect(calls.update[0].id).toBe(5);
    expect(calls.update[0].body).toEqual({
      location: 'DE',
      server: 'de3',
      exit_ip: '1.2.3.4',
      referrer_user_id: 7,
      is_free: false,
      price_kopeks: 150_050,
      period_months: 3,
      paid_until: '2026-12-04',
      monthly_cost_kopeks: 50_000,
      note: null,
      people: [{ id: 11, name: 'Иван', contact: '@ivan', panel_username: 'de3_personal' }],
    });
    await waitFor(() =>
      expect(screen.getByTestId('where').textContent).toBe('/admin/private-clients/5'),
    );
    const keys = invalidate.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    expect(keys).toContain(JSON.stringify(['admin-private-client', 5]));
  });

  it('правка с новым именем в панели шлёт его у человека', async () => {
    await renderPage('/admin/private-clients/5/edit');
    await waitFor(() => expect(panelInput().value).toBe('de3_personal'));
    fireEvent.change(panelInput(), { target: { value: '  de3_other ' } });
    fireEvent.click(saveButton());

    await waitFor(() => expect(calls.update).toHaveLength(1));
    expect(calls.update[0].body.people?.[0].panel_username).toBe('de3_other');
    expect(calls.update[0].body).not.toHaveProperty('panel_username');
  });

  it('?username= подставляется первому человеку', async () => {
    await renderPage('/admin/private-clients/create?username=uk1_personal_b');
    fireEvent.click(screen.getByRole('button', { name: 'Добавить человека' }));

    expect(screen.getAllByLabelText('Имя в панели')).toHaveLength(2);
    expect(panelInput(0).value).toBe('uk1_personal_b');
    expect(panelInput(1).value).toBe('');
    expect((screen.getAllByLabelText('Имя')[0] as HTMLInputElement).value).toBe('');
  });

  it('правка сохраняет id людей, новый без id, удалённый отсутствует', async () => {
    state.detail = ownerDetail({
      people: [
        { ...ownerDetail().people[0] },
        { ...ownerDetail().people[0], id: 12, name: 'Анна', contact: null, panel_username: 'b' },
        { ...ownerDetail().people[0], id: 13, name: 'Олег', contact: null, panel_username: 'c' },
      ],
    });
    await renderPage('/admin/private-clients/5/edit');
    await waitFor(() => expect(panelInput().value).toBe('de3_personal'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Убрать человека' })[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Добавить человека' }));
    typeNth('Имя', 2, 'Новый');
    fireEvent.click(saveButton());

    await waitFor(() => expect(calls.update).toHaveLength(1));
    const people = calls.update[0].body.people ?? [];
    expect(people).toEqual([
      { id: 11, name: 'Иван', contact: '@ivan', panel_username: 'de3_personal' },
      { id: 13, name: 'Олег', contact: null, panel_username: 'c' },
      { name: 'Новый', contact: null, panel_username: null },
    ]);
    expect('id' in people[2]).toBe(false);
  });

  it('стёртое имя в панели уходит как null', async () => {
    await renderPage('/admin/private-clients/5/edit');
    await waitFor(() => expect(panelInput().value).toBe('de3_personal'));
    fireEvent.change(panelInput(), { target: { value: '  ' } });
    fireEvent.click(saveButton());

    await waitFor(() => expect(calls.update).toHaveLength(1));
    expect(calls.update[0].body.people).toEqual([
      { id: 11, name: 'Иван', contact: '@ivan', panel_username: null },
    ]);
  });

  it.each(['a b', 'имя', '../x'])('имя в панели «%s» блокирует отправку', async (value) => {
    await renderPage('/admin/private-clients/create?username=x');
    fillRequired();
    expect(saveButton().disabled).toBe(false);
    fireEvent.change(panelInput(), { target: { value } });

    expect(saveButton().disabled).toBe(true);
    expect(panelInput().className).toContain('input-error');
    expect(screen.getByText(/Только латинские буквы, цифры, «_» и «-»/)).toBeTruthy();
    fireEvent.click(saveButton());
    expect(calls.create).toHaveLength(0);
  });

  it('одно имя в панели у двух людей блокирует отправку', async () => {
    await renderPage('/admin/private-clients/create?username=same_user');
    fillRequired();
    fireEvent.click(screen.getByRole('button', { name: 'Добавить человека' }));
    typeNth('Имя', 1, 'Клиент 2');
    expect(saveButton().disabled).toBe(false);
    fireEvent.change(panelInput(1), { target: { value: 'same_user' } });

    expect(saveButton().disabled).toBe(true);
    expect(panelInput(0).className).toContain('input-error');
    expect(panelInput(1).className).toContain('input-error');
    expect(screen.getAllByText('Это имя в панели уже указано у другого человека')).toHaveLength(2);

    fireEvent.change(panelInput(1), { target: { value: 'other' } });
    expect(saveButton().disabled).toBe(false);
  });

  it('«Сбросить» возвращает срок оплаты в null', async () => {
    await renderPage('/admin/private-clients/5/edit');
    await waitFor(() => expect(panelInput().value).toBe('de3_personal'));
    fireEvent.click(screen.getByRole('button', { name: 'Сбросить' }));
    expect(screen.queryByRole('button', { name: 'Сбросить' })).toBeNull();
    fireEvent.click(saveButton());

    await waitFor(() => expect(calls.update).toHaveLength(1));
    expect(calls.update[0].body.paid_until).toBeNull();
  });

  it('«Сбросить» нет, пока срок не задан', async () => {
    await renderPage('/admin/private-clients/create?username=x');

    expect(screen.queryByRole('button', { name: 'Сбросить' })).toBeNull();
  });

  it('неверная сумма и расход подсвечены с подсказкой', async () => {
    await renderPage('/admin/private-clients/create?username=x');
    fillRequired();
    expect(screen.getByLabelText('Сумма за период, ₽').className).not.toContain('input-error');

    type('Сумма за период, ₽', 'abc');
    type('Расход в месяц, ₽', 'xyz');
    expect(screen.getByLabelText('Сумма за период, ₽').className).toContain('input-error');
    expect(screen.getByLabelText('Расход в месяц, ₽').className).toContain('input-error');
    expect(screen.getAllByText(/Введите сумму в рублях/)).toHaveLength(2);

    type('Сумма за период, ₽', '3000');
    type('Расход в месяц, ₽', '');
    expect(screen.queryByText(/Введите сумму в рублях/)).toBeNull();
  });

  it('очищенная сумма подсвечена с подсказкой, нетронутая пустая нейтральна', async () => {
    await renderPage('/admin/private-clients/create?username=x');
    const price = () => screen.getByLabelText('Сумма за период, ₽');
    expect(price().className).not.toContain('input-error');
    expect(screen.queryByText('Укажите сумму за период')).toBeNull();

    type('Сумма за период, ₽', '3000');
    type('Сумма за период, ₽', '');
    expect(price().className).toContain('input-error');
    expect(screen.getByText('Укажите сумму за период')).toBeTruthy();

    type('Сумма за период, ₽', '3000');
    expect(screen.queryByText('Укажите сумму за период')).toBeNull();
  });

  it('уход из пустой суммы без ввода тоже включает подсказку', async () => {
    await renderPage('/admin/private-clients/create?username=x');
    fireEvent.blur(screen.getByLabelText('Сумма за период, ₽'));

    expect(screen.getByLabelText('Сумма за период, ₽').className).toContain('input-error');
    expect(screen.getByText('Укажите сумму за период')).toBeTruthy();
  });

  it('контакт без имени подсвечивает имя и объясняет блокировку', async () => {
    await renderPage('/admin/private-clients/create?username=x');
    fillRequired();
    type('Имя', '');
    typeNth('Контакт', 0, '@someone');

    expect(screen.getByLabelText('Имя').className).toContain('input-error');
    expect(screen.getByText('Укажите имя для этого контакта')).toBeTruthy();
    expect(saveButton().disabled).toBe(true);

    type('Имя', 'Клиент');
    expect(screen.queryByText('Укажите имя для этого контакта')).toBeNull();
  });

  it('кандидаты запрашиваются под ключом списка и при создании, и в правке', async () => {
    await renderPage('/admin/private-clients/create?username=x');
    await waitFor(() =>
      expect(lastClient.getQueryData(['admin-private-clients', 'candidates'])).toBeTruthy(),
    );
    expect(calls.candidates).toBe(1);
    cleanup();

    await renderPage('/admin/private-clients/5/edit');
    await waitFor(() => expect(calls.candidates).toBe(2));
    expect(lastClient.getQueryData(['admin-private-clients', 'candidates'])).toBeTruthy();
  });

  it.each(['/admin/private-clients/create?username=x', '/admin/private-clients/5/edit'])(
    'подсказки имён в панели из items попадают в datalist (%s)',
    async (path) => {
      await renderPage(path);

      await waitFor(() =>
        expect(document.querySelectorAll('#pc-candidates option')).toHaveLength(1),
      );
      expect(document.querySelector('#pc-candidates option')?.getAttribute('value')).toBe(
        'uk1_personal_b',
      );
      expect(panelInput().getAttribute('list')).toBe('pc-candidates');
    },
  );

  it('у поля «Имя в панели» предел 64 знака', async () => {
    await renderPage('/admin/private-clients/create?username=x');

    expect(panelInput().maxLength).toBe(64);
  });

  it('строка без имени, но с именем в панели блокирует отправку', async () => {
    await renderPage('/admin/private-clients/create?username=x');
    fillRequired();
    fireEvent.click(screen.getByRole('button', { name: 'Добавить человека' }));
    fireEvent.change(panelInput(1), { target: { value: 'other' } });

    expect(saveButton().disabled).toBe(true);
    fireEvent.click(saveButton());
    expect(calls.create).toHaveLength(0);
  });

  it('подсказка у строки без имени, кроме нетронутой первой из ?username=', async () => {
    await renderPage('/admin/private-clients/create?username=x');
    expect(screen.queryByText('Укажите имя человека для этого пользователя панели')).toBeNull();
    fillRequired();
    fireEvent.click(screen.getByRole('button', { name: 'Добавить человека' }));
    fireEvent.change(panelInput(1), { target: { value: 'other' } });

    expect(screen.getAllByText('Укажите имя человека для этого пользователя панели')).toHaveLength(
      1,
    );
    expect(screen.getAllByLabelText('Имя')[1].className).toContain('input-error');
    typeNth('Имя', 1, 'Клиент 2');
    expect(screen.queryByText('Укажите имя человека для этого пользователя панели')).toBeNull();
  });

  it('в правке стёртое имя привязанного человека объясняет блокировку', async () => {
    await renderPage('/admin/private-clients/5/edit');
    await waitFor(() => expect(panelInput().value).toBe('de3_personal'));
    type('Имя', '');
    type('Контакт', '');

    expect(screen.getByText('Укажите имя человека для этого пользователя панели')).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
  });

  it('после сохранения свежая карточка кладётся в кэш', async () => {
    await renderPage('/admin/private-clients/5/edit');
    await waitFor(() => expect(panelInput().value).toBe('de3_personal'));
    fireEvent.click(saveButton());

    await waitFor(() =>
      expect(screen.getByTestId('where').textContent).toBe('/admin/private-clients/5'),
    );
    expect(lastClient.getQueryData(['admin-private-client', 5])).toMatchObject({ id: 5 });
  });

  it('«Отмена» в правке ведёт на карточку, в создании на список', async () => {
    await renderPage('/admin/private-clients/5/edit');
    await waitFor(() => expect(panelInput().value).toBe('de3_personal'));
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    expect(screen.getByTestId('where').textContent).toBe('/admin/private-clients/5');
    cleanup();

    await renderPage('/admin/private-clients/create?username=x');
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    expect(screen.getByTestId('where').textContent).toBe('/admin/private-clients');
  });

  it('без can_edit форма правки не показывается', async () => {
    state.detail = ownerDetail({ can_edit: false });
    const Page = (await import('./AdminPrivateClientForm')).default;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <PlatformProvider>
          <MemoryRouter initialEntries={['/admin/private-clients/5/edit']}>
            <Routes>
              <Route path="/admin/private-clients/:id/edit" element={<Page />} />
            </Routes>
          </MemoryRouter>
        </PlatformProvider>
      </QueryClientProvider>,
    );
    await screen.findByText('Нет прав на редактирование');
    expect(screen.queryByRole('button', { name: 'Сохранить' })).toBeNull();
    expect(screen.queryByLabelText('Имя в панели')).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calls.candidates).toBe(0);
    expect(calls.referrers).toBe(0);
  });

  it('на 20 людях «Добавить человека» заблокирована, виден короткий пояснитель', async () => {
    await renderPage('/admin/private-clients/create?username=x');
    const add = () =>
      screen.getByRole('button', { name: 'Добавить человека' }) as HTMLButtonElement;
    for (let i = 1; i < 20; i += 1) {
      expect(add().disabled).toBe(false);
      fireEvent.click(add());
    }
    expect(screen.getAllByLabelText('Имя')).toHaveLength(20);
    expect(add().disabled).toBe(true);
    expect(screen.getByText('Достигнут предел — 20 человек')).toBeTruthy();
    fireEvent.click(screen.getAllByLabelText('Убрать человека')[0]);
    expect(add().disabled).toBe(false);
    expect(screen.queryByText('Достигнут предел — 20 человек')).toBeNull();
  });

  it('у имени и контакта предел 255 знаков', async () => {
    await renderPage('/admin/private-clients/create?username=x');

    expect((screen.getByLabelText('Имя') as HTMLInputElement).maxLength).toBe(255);
    expect((screen.getByLabelText('Контакт') as HTMLInputElement).maxLength).toBe(255);
  });

  it('показывает перевод кода ошибки бэкенда', async () => {
    state.failWith = Object.assign(new Error('x'), {
      isAxiosError: true,
      response: { status: 409, data: { detail: 'link_exists' } },
    });
    await renderPage('/admin/private-clients/create?username=x');
    fillRequired();
    fireEvent.click(saveButton());

    await waitFor(() => expect(notifications).toHaveLength(1));
    expect(notifications[0]).toMatchObject({
      type: 'error',
      message: 'Этот пользователь панели уже привязан к другому человеку',
    });
    expect(screen.getByTestId('where').textContent).toBe('/admin/private-clients/create');
  });
});
