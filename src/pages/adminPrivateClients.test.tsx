// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlatformProvider } from '@/platform/PlatformProvider';
import type {
  PrivateClientActivity,
  PrivateClientLink,
  PrivateClientList,
  PrivateClientPerson,
} from '@/api/adminPrivateClients';

/**
 * The list is read by two audiences from one endpoint: the owner and a referrer.
 * What differs is decided by `can_edit` and by fields the backend leaves out, so
 * these tests hold that the screen follows the response — no cost totals, panel
 * names, candidates or buttons for the referrer, and no row lost for a link the
 * panel has no data about.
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

const activity = (overrides: Partial<PrivateClientActivity> = {}): PrivateClientActivity => ({
  panel_status: 'ACTIVE',
  online_at: '2026-12-01T10:00:00Z',
  first_connected_at: '2026-10-01T10:00:00Z',
  lifetime_bytes: 5 * 1024 ** 3,
  bytes_7d: 1024 ** 3,
  bytes_30d: 3 * 1024 ** 3,
  devices_count: 2,
  ...overrides,
});

const person = (overrides: Partial<PrivateClientPerson> = {}): PrivateClientPerson => ({
  id: 11,
  name: 'Иван',
  contact: '@ivan',
  has_link: true,
  activity: activity(),
  silent_days: null,
  ...overrides,
});

// the owner's view of a person: the panel binding is present
const ownerPerson = (overrides: Partial<PrivateClientPerson> = {}): PrivateClientPerson =>
  person({ panel_user_id: 180, panel_username: 'de3_personal', ...overrides });

const link = (overrides: Partial<PrivateClientLink> = {}): PrivateClientLink => ({
  id: 1,
  people: [person()],
  location: 'DE',
  server: 'de3',
  exit_ip: null,
  is_free: false,
  price_kopeks: 30000,
  period_months: 1,
  paid_until: '2026-12-04',
  payment: { state: 'overdue', days_left: null, days_overdue: 3 },
  silent_days: null,
  archived: false,
  ...overrides,
});

const ownerLinks = (first: Partial<PrivateClientLink> = {}): PrivateClientLink[] => [
  link({
    people: [ownerPerson()],
    referrer: { user_id: 7, name: 'Пётр' },
    monthly_cost_kopeks: 50000,
    ...first,
  }),
  link({
    id: 2,
    people: [
      ownerPerson({
        id: 21,
        name: 'Анна',
        contact: null,
        silent_days: 9,
        panel_user_id: 182,
        panel_username: 'sg1_personal_a',
      }),
    ],
    server: 'sg1',
    is_free: true,
    price_kopeks: 0,
    paid_until: null,
    payment: { state: 'free', days_left: null, days_overdue: null },
    silent_days: 9,
    referrer: null,
    monthly_cost_kopeks: null,
  }),
];

const ownerList = (first: Partial<PrivateClientLink> = {}): PrivateClientList => ({
  items: ownerLinks(first),
  totals: {
    links_count: 2,
    monthly_income_kopeks: 30000,
    attention_count: 1,
    monthly_cost_kopeks: 50000,
    margin_kopeks: -20000,
  },
  can_edit: true,
});

const referrerList = (): PrivateClientList => ({
  items: [link()],
  totals: { links_count: 1, monthly_income_kopeks: 30000, attention_count: 1 },
  can_edit: false,
});

type Candidates = {
  items: { panel_user_id: number; username: string }[];
  recreated?: { link_id: number; person_id: number; panel_user_id: number; username: string }[];
  panel_available: boolean;
};

const state: { list: PrivateClientList; candidates: Candidates } = {
  list: ownerList(),
  candidates: { items: [], panel_available: true },
};
const calls = { candidates: 0, archived: [] as boolean[], rebindPerson: [] as [number, number][] };
const control: {
  hold: Promise<void> | null;
  failArchived: boolean;
  rebindFail: unknown;
  rebindHold: Promise<void> | null;
  rebindResultId: number | null;
} = {
  hold: null,
  failArchived: false,
  rebindFail: null,
  rebindHold: null,
  rebindResultId: null,
};
const notifications: { type: string; message: string }[] = [];

vi.mock('@/platform', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/platform')>();
  return {
    ...original,
    useNotify: () => ({
      success: (message: string) => notifications.push({ type: 'success', message }),
      info: (message: string) => notifications.push({ type: 'info', message }),
      error: (message: string) => notifications.push({ type: 'error', message }),
    }),
  };
});

vi.mock('@/api/adminPrivateClients', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/api/adminPrivateClients')>();
  return {
    ...original,
    adminPrivateClientsApi: {
      list: (archived = false) => {
        calls.archived.push(archived);
        if (archived && control.failArchived) return Promise.reject(new Error('boom'));
        return control.hold ? control.hold.then(() => state.list) : Promise.resolve(state.list);
      },
      candidates: () => {
        calls.candidates += 1;
        return Promise.resolve(state.candidates);
      },
      rebindPerson: (linkId: number, personId: number) => {
        calls.rebindPerson.push([linkId, personId]);
        if (control.rebindFail) return Promise.reject(control.rebindFail);
        return (control.rebindHold ?? Promise.resolve()).then(() => ({
          id: linkId,
          people: [{ id: personId, panel_user_id: control.rebindResultId ?? 190 }],
        }));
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
  state.list = ownerList();
  state.candidates = { items: [], panel_available: true };
  calls.candidates = 0;
  calls.archived = [];
  control.hold = null;
  control.failArchived = false;
  control.rebindFail = null;
  control.rebindHold = null;
  control.rebindResultId = null;
  calls.rebindPerson = [];
  notifications.length = 0;
});

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname}</div>;
}

async function renderPage(waitForContent = true) {
  const Page = (await import('./AdminPrivateClients')).default;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PlatformProvider>
        <MemoryRouter initialEntries={['/admin/private-clients']}>
          <Page />
          <LocationProbe />
        </MemoryRouter>
      </PlatformProvider>
    </QueryClientProvider>,
  );
  if (waitForContent) await screen.findByText('Клиентов');
  return client;
}

describe('список частных клиентов', () => {
  it('владелец видит итоги с расходами, имя в панели, кандидатов и кнопку', async () => {
    state.list = ownerList();
    state.candidates = {
      items: [{ panel_user_id: 181, username: 'uk1_personal_b' }],
      panel_available: true,
    };
    await renderPage();

    expect(await screen.findByText('Серверы')).toBeTruthy();
    expect(screen.getAllByText(/de3_personal/).length).toBeGreaterThan(0);
    expect(screen.getAllByText('просрочено 3 дн.').length).toBeGreaterThan(0);
    expect(screen.getAllByText('бесплатно').length).toBeGreaterThan(0);
    expect(screen.getAllByText('молчит 9 дн.').length).toBeGreaterThan(0);
    expect(await screen.findByText(/uk1_personal_b/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Добавить клиента' })).toBeTruthy();
    const add = screen.getByRole('link', { name: 'Добавить' });
    expect(add.getAttribute('href')).toBe('/admin/private-clients/create?username=uk1_personal_b');
  });

  it('приводящий не видит расходов, имени в панели, кандидатов и кнопок', async () => {
    state.list = referrerList();
    await renderPage();

    expect(await screen.findAllByText('просрочено 3 дн.')).toBeTruthy();
    expect(screen.queryByText('Серверы')).toBeNull();
    expect(screen.queryByText('Не заведены в учёт')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Добавить клиента' })).toBeNull();
    expect(screen.queryByText(/de3_personal/)).toBeNull();
    expect(calls.candidates).toBe(0);
  });

  it('без данных панели строка остаётся', async () => {
    state.list = ownerList({ people: [ownerPerson({ activity: null })] });
    await renderPage();

    expect((await screen.findAllByText('нет данных активности')).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Иван/).length).toBeGreaterThan(0);
  });

  it('владелец видит состояние и имя в панели каждого человека', async () => {
    const online = new Date(Date.now() - 2 * 3_600_000).toISOString();
    state.list = ownerList({
      people: [
        ownerPerson({ activity: activity({ online_at: online }) }),
        ownerPerson({
          id: 12,
          name: 'Мария',
          has_link: false,
          activity: null,
          panel_user_id: null,
          panel_username: null,
        }),
        ownerPerson({
          id: 13,
          name: 'Олег',
          activity: null,
          panel_user_id: 183,
          panel_username: 'de3_personal_c',
        }),
      ],
    });
    await renderPage();

    await screen.findAllByText(/онлайн 2 ч/);
    const lines = (id: number) => screen.getAllByTestId(`person-${id}`);
    expect(lines(11).length).toBeGreaterThan(0);
    for (const line of lines(11)) {
      const row = within(line);
      expect(row.getByText('Иван')).toBeTruthy();
      expect(row.getByText('de3_personal')).toBeTruthy();
      expect(row.getByText(/онлайн 2 ч/)).toBeTruthy();
      expect(row.queryByText('ссылка не выдана')).toBeNull();
      expect(row.queryByText('нет данных активности')).toBeNull();
    }
    for (const line of lines(12)) {
      const row = within(line);
      expect(row.getByText('Мария')).toBeTruthy();
      expect(row.getByText('ссылка не выдана')).toBeTruthy();
      expect(row.queryByText(/онлайн/)).toBeNull();
      expect(row.queryByText(/de3_personal/)).toBeNull();
    }
    for (const line of lines(13)) {
      const row = within(line);
      expect(row.getByText('Олег')).toBeTruthy();
      expect(row.getByText('de3_personal_c')).toBeTruthy();
      expect(row.getByText('нет данных активности')).toBeTruthy();
      expect(row.queryByText(/онлайн/)).toBeNull();
    }
  });

  it('у клиента из одного человека в колонке активности нет имени, у двух — есть', async () => {
    state.list = {
      ...ownerList(),
      items: [
        ...ownerLinks().slice(0, 1),
        link({
          id: 3,
          people: [
            ownerPerson({ id: 31, name: 'Лена', panel_username: 'lena_panel' }),
            ownerPerson({ id: 32, name: 'Олег', panel_username: 'oleg_panel' }),
          ],
        }),
      ],
    };
    await renderPage();

    for (const line of screen.getAllByTestId('person-11')) {
      const row = within(line);
      expect(row.queryByText('Иван')).toBeNull();
      expect(row.getByText('de3_personal')).toBeTruthy();
      expect(row.getByText(/онлайн/)).toBeTruthy();
    }
    for (const [id, name, panel] of [
      [31, 'Лена', 'lena_panel'],
      [32, 'Олег', 'oleg_panel'],
    ] as const) {
      for (const line of screen.getAllByTestId(`person-${id}`)) {
        expect(within(line).getByText(name)).toBeTruthy();
        expect(within(line).getByText(panel)).toBeTruthy();
      }
    }
  });

  it('у приводящего клиент из одного человека: состояние без имени и без имени в панели', async () => {
    state.list = referrerList();
    await renderPage();
    await screen.findAllByText('просрочено 3 дн.');

    for (const line of screen.getAllByTestId('person-11')) {
      expect(within(line).queryByText('Иван')).toBeNull();
      expect(within(line).getByText(/устр\./)).toBeTruthy();
    }
  });

  it('человек без ссылки показывает только «ссылка не выдана»', async () => {
    state.list = ownerList({
      people: [
        ownerPerson({
          has_link: false,
          activity: null,
          panel_user_id: null,
          panel_username: null,
        }),
      ],
    });
    await renderPage();

    expect((await screen.findAllByText('ссылка не выдана')).length).toBeGreaterThan(0);
    expect(screen.queryAllByText('нет данных активности')).toHaveLength(0);
  });

  it('приводящий не видит имён в панели, даже если они пришли', async () => {
    state.list = {
      ...referrerList(),
      items: [
        link({ people: [ownerPerson(), ownerPerson({ id: 12, panel_username: 'x_other' })] }),
      ],
    };
    await renderPage();

    expect((await screen.findAllByText('просрочено 3 дн.')).length).toBeGreaterThan(0);
    expect(screen.queryByText(/de3_personal/)).toBeNull();
    expect(screen.queryByText(/x_other/)).toBeNull();
  });

  it('клиент молчит — плашка по silent_days клиента, не по людям', async () => {
    state.list = {
      ...referrerList(),
      items: [link({ silent_days: null, people: [person({ silent_days: 8 })] })],
    };
    await renderPage();
    await screen.findAllByText('просрочено 3 дн.');
    expect(screen.queryAllByTestId('client-silent')).toHaveLength(0);
    expect(screen.getAllByText('молчит 8 дн.').length).toBeGreaterThan(0);

    cleanup();
    state.list = {
      ...referrerList(),
      items: [
        link({
          silent_days: 12,
          people: [person({ silent_days: 12 }), person({ id: 2, name: 'Олег', silent_days: 12 })],
        }),
      ],
    };
    await renderPage();
    await screen.findAllByText('просрочено 3 дн.');
    expect(screen.getAllByTestId('client-silent').length).toBeGreaterThan(0);
    expect(screen.getAllByText('все молчат 12 дн.').length).toBeGreaterThan(0);
    expect(screen.getAllByText('молчит 12 дн.').length).toBeGreaterThan(0);
  });

  it('у одного привязанного человека плашки клиента нет — она повторила бы плашку человека', async () => {
    state.list = {
      ...referrerList(),
      items: [link({ silent_days: 12, people: [person({ silent_days: 12 })] })],
    };
    await renderPage();
    await screen.findAllByText('просрочено 3 дн.');
    expect(screen.queryAllByTestId('client-silent')).toHaveLength(0);
    expect(screen.getAllByText('молчит 12 дн.').length).toBeGreaterThan(0);
  });

  it('пустой список', async () => {
    state.list = {
      items: [],
      totals: { links_count: 0, monthly_income_kopeks: 0, attention_count: 0 },
      can_edit: false,
    };
    await renderPage();

    expect(await screen.findByText('Пока нет ни одного клиента')).toBeTruthy();
  });

  it('переключатель архивных запрашивает archived=true', async () => {
    await renderPage();
    fireEvent.click(screen.getByLabelText('Показать архивные'));

    await waitFor(() => expect(calls.archived).toContain(true));
  });

  it('строка ведёт на карточку клиента', async () => {
    await renderPage();

    const hrefs = (await screen.findAllByRole('link'))
      .map((a) => a.getAttribute('href'))
      .filter(Boolean);
    expect(hrefs).toContain('/admin/private-clients/1');
  });

  it('данные владельца не показываются при can_edit=false, даже если пришли', async () => {
    const leaked = ownerList();
    state.list = { ...leaked, can_edit: false };
    await renderPage();

    expect((await screen.findAllByText('просрочено 3 дн.')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Серверы')).toBeNull();
    expect(screen.queryByText('Маржа')).toBeNull();
    expect(screen.queryByText(/de3_personal/)).toBeNull();
    expect(screen.queryByText(/Пётр/)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Добавить клиента' })).toBeNull();
    expect(calls.candidates).toBe(0);
  });

  it('сумма за период у платных клиентов, у бесплатного только «бесплатно»', async () => {
    await renderPage();

    const prices = screen.getAllByText((text) => text.replace(/\s/g, ' ') === '300 ₽ / 1 мес.');
    expect(prices.length).toBeGreaterThan(0);
    expect(screen.queryByText((text) => text.replace(/\s/g, ' ') === '0 ₽ / 1 мес.')).toBeNull();
    expect(screen.getAllByText('бесплатно').length).toBeGreaterThan(0);
  });

  it('приводящий тоже видит сумму', async () => {
    state.list = referrerList();
    await renderPage();

    expect(
      screen.getAllByText((text) => text.replace(/\s/g, ' ') === '300 ₽ / 1 мес.').length,
    ).toBeGreaterThan(0);
  });

  it('пока список грузится, нет шапки страницы, только скелетон', async () => {
    let release: () => void = () => {};
    control.hold = new Promise((resolve) => {
      release = resolve;
    });
    await renderPage(false);

    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    expect(screen.queryByText('Частные клиенты')).toBeNull();
    release();
    await screen.findByText('Клиентов');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Частные клиенты');
  });

  it('ошибка запроса архивных видна, переключатель остаётся и возвращает список', async () => {
    await renderPage();
    control.failArchived = true;
    fireEvent.click(screen.getByLabelText('Показать архивные'));

    expect(await screen.findByText('Не удалось загрузить список')).toBeTruthy();
    const toggle = screen.getByLabelText('Показать архивные') as HTMLInputElement;
    expect(toggle.checked).toBe(true);

    control.failArchived = false;
    fireEvent.click(toggle);
    expect((await screen.findAllByText(/Иван/)).length).toBeGreaterThan(0);
    expect(screen.queryByText('Не удалось загрузить список')).toBeNull();
  });

  it('клик по ячейке строки сам не уводит со страницы, переход только по ссылке', async () => {
    await renderPage();

    fireEvent.click(screen.getAllByRole('cell')[2]);
    expect(screen.getByTestId('location').textContent).toBe('/admin/private-clients');

    fireEvent.click(screen.getAllByRole('link', { name: /Иван/ })[0]);
    expect(screen.getByTestId('location').textContent).toBe('/admin/private-clients/1');
  });

  describe('пересозданные в панели', () => {
    const recreated = [
      { link_id: 2, person_id: 21, panel_user_id: 190, username: 'sg1_personal_a' },
    ];

    it('владелец видит отдельный блок со ссылкой на карточку и кнопкой', async () => {
      state.candidates = {
        items: [{ panel_user_id: 181, username: 'uk1_personal_b' }],
        recreated,
        panel_available: true,
      };
      await renderPage();

      expect(await screen.findByText('Пересозданы в панели')).toBeTruthy();
      expect(screen.getByRole('link', { name: 'Открыть карточку' }).getAttribute('href')).toBe(
        '/admin/private-clients/2',
      );
      expect(screen.getByRole('button', { name: 'Перепривязать' })).toBeTruthy();
      expect(screen.getByText('Не заведены в учёт')).toBeTruthy();
      expect(screen.getByText('uk1_personal_b')).toBeTruthy();
      expect(screen.getAllByText('sg1_personal_a').length).toBeGreaterThan(0);
    });

    it('в плашке видно имя человека, если клиент в списке, иначе только имя в панели', async () => {
      state.candidates = {
        items: [],
        recreated: [
          ...recreated,
          { link_id: 99, person_id: 91, panel_user_id: 195, username: 'arch_personal' },
        ],
        panel_available: true,
      };
      await renderPage();
      await screen.findByText('Пересозданы в панели');

      const rows = screen.getByText('Пересозданы в панели').parentElement!.querySelectorAll('li');
      expect(rows).toHaveLength(2);
      expect(rows[0].textContent).toContain('Анна');
      expect(rows[0].textContent).toContain('sg1_personal_a');
      expect(rows[1].textContent).toContain('arch_personal');
      expect(rows[1].textContent).not.toContain('·');
    });

    it('в блоке «Не заведены в учёт» только items, без пересозданных', async () => {
      state.candidates = {
        items: [{ panel_user_id: 181, username: 'uk1_personal_b' }],
        recreated,
        panel_available: true,
      };
      await renderPage();
      await screen.findByText('Пересозданы в панели');

      expect(screen.getAllByRole('link', { name: 'Добавить' })).toHaveLength(1);
    });

    it('без пересозданных блока нет, ответ без поля recreated не ломает страницу', async () => {
      state.candidates = {
        items: [{ panel_user_id: 181, username: 'uk1_personal_b' }],
        panel_available: true,
      };
      await renderPage();
      await screen.findByText('Не заведены в учёт');
      expect(screen.queryByText('Пересозданы в панели')).toBeNull();

      cleanup();
      state.candidates = { items: [], recreated: [], panel_available: true };
      await renderPage();
      await waitFor(() => expect(calls.candidates).toBe(2));
      expect(screen.queryByText('Пересозданы в панели')).toBeNull();
    });

    it('плашка «Пересозданы» перепривязывает человека', async () => {
      state.candidates = { items: [], recreated, panel_available: true };
      await renderPage();
      fireEvent.click(await screen.findByRole('button', { name: 'Перепривязать' }));

      await waitFor(() => expect(calls.rebindPerson).toEqual([[2, 21]]));
      await waitFor(() =>
        expect(notifications).toEqual([{ type: 'success', message: 'Человек перепривязан' }]),
      );
    });

    it('ответ с другим идентификатором панели даёт нейтральное сообщение', async () => {
      control.rebindResultId = 191;
      state.candidates = { items: [], recreated, panel_available: true };
      await renderPage();
      fireEvent.click(await screen.findByRole('button', { name: 'Перепривязать' }));

      await waitFor(() =>
        expect(notifications).toEqual([
          {
            type: 'info',
            message: 'Пользователь панели тот же, перепривязка не понадобилась',
          },
        ]),
      );
    });

    it('после успеха обновляются список и карточка клиента', async () => {
      state.candidates = { items: [], recreated, panel_available: true };
      const client = await renderPage();
      const refetch = calls.candidates;
      fireEvent.click(await screen.findByRole('button', { name: 'Перепривязать' }));

      await waitFor(() => expect(calls.candidates).toBeGreaterThan(refetch));
      expect(client.getQueryData(['admin-private-client', 2])).toEqual({
        id: 2,
        people: [{ id: 21, panel_user_id: 190 }],
      });
    });

    it('кнопка заблокирована, пока запрос идёт', async () => {
      let release: () => void = () => {};
      control.rebindHold = new Promise((resolve) => {
        release = resolve;
      });
      state.candidates = { items: [], recreated, panel_available: true };
      await renderPage();
      const button = (await screen.findByRole('button', {
        name: 'Перепривязать',
      })) as HTMLButtonElement;
      fireEvent.click(button);

      await waitFor(() => expect(button.disabled).toBe(true));
      fireEvent.click(button);
      expect(calls.rebindPerson).toEqual([[2, 21]]);
      release();
      await waitFor(() => expect(button.disabled).toBe(false));
    });

    it('пока идёт перепривязка, все кнопки блока заблокированы', async () => {
      let release: () => void = () => {};
      control.rebindHold = new Promise((resolve) => {
        release = resolve;
      });
      state.candidates = {
        items: [],
        recreated: [
          ...recreated,
          { link_id: 3, person_id: 31, panel_user_id: 191, username: 'pl1_personal_c' },
        ],
        panel_available: true,
      };
      await renderPage();
      const buttons = (await screen.findAllByRole('button', {
        name: 'Перепривязать',
      })) as HTMLButtonElement[];
      expect(buttons).toHaveLength(2);
      fireEvent.click(buttons[0]);

      await waitFor(() => expect(buttons.every((b) => b.disabled)).toBe(true));
      fireEvent.click(buttons[1]);
      expect(calls.rebindPerson).toEqual([[2, 21]]);
      release();
      await waitFor(() => expect(buttons.every((b) => !b.disabled)).toBe(true));
    });

    it('отказ бэкенда показан переведённым текстом', async () => {
      control.rebindFail = Object.assign(new Error('x'), {
        isAxiosError: true,
        response: { status: 409, data: { detail: 'link_exists' } },
      });
      state.candidates = { items: [], recreated, panel_available: true };
      await renderPage();
      fireEvent.click(await screen.findByRole('button', { name: 'Перепривязать' }));

      await waitFor(() => expect(notifications).toHaveLength(1));
      expect(notifications[0].type).toBe('error');
      expect(notifications[0].message).toBe(resolveRu('admin.privateClients.errors.link_exists'));
    });

    it('приводящий блока не видит и кандидатов не запрашивает', async () => {
      state.list = referrerList();
      state.candidates = { items: [], recreated, panel_available: true };
      await renderPage();

      await screen.findAllByText('просрочено 3 дн.');
      expect(screen.queryByText('Пересозданы в панели')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Перепривязать' })).toBeNull();
      expect(calls.candidates).toBe(0);
    });
  });
});
