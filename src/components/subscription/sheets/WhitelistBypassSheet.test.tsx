// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AxiosError, AxiosHeaders } from 'axios';
import type { WhitelistBypassInfo } from '../../../api/whitelistBypass';

/** Опция «Обход белых списков» в кабинете: предложение, статус, нехватка баланса. */

const tCalls = vi.hoisted(() => [] as Array<[string, Record<string, unknown> | undefined]>);
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => {
      tCalls.push([key, options]);
      return key;
    },
    i18n: { language: 'ru', changeLanguage: () => Promise.resolve() },
  }),
  Trans: ({ children }: { children?: unknown }) => children ?? null,
  initReactI18next: { type: '3rdParty', init: () => {} },
}));
vi.mock('@/hooks/useCurrency', () => ({
  useCurrency: () => ({ formatAmount: (value: number) => `${value}`, currencySymbol: '₽' }),
}));
vi.mock('../../Toast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/platform', () => ({ usePlatform: () => ({ haptic: { impact: () => {} } }) }));

const api = vi.hoisted(() => ({
  get: vi.fn(),
  purchase: vi.fn(),
  topup: vi.fn(),
  setAutopay: vi.fn(),
}));
vi.mock('../../../api/whitelistBypass', () => ({ whitelistBypassApi: api }));

const GB = 1024 ** 3;
const offer: WhitelistBypassInfo = {
  available: true,
  eligible: true,
  price_kopeks: 9900,
  period_days: 30,
  traffic_gb: 30,
  topup_gb: 20,
  topup_price_kopeks: 4900,
  subscription_end_date: new Date(Date.now() + 90 * 86_400_000).toISOString(),
  addon: null,
};

const pausedAddon = {
  status: 'paused',
  running: false,
  used_bytes: 12 * GB,
  limit_bytes: 50 * GB,
  end_date: new Date(Date.now() - 86_400_000).toISOString(),
  autopay: true,
  paused: true,
  paused_remaining_seconds: 10 * 86_400 + 1,
};

const optionsOf = (key: string) => tCalls.filter(([k]) => k === key).pop()?.[1];

const renderSheet = async (open = true, renewTo?: string) => {
  const { WhitelistBypassSheet } = await import('./WhitelistBypassSheet');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <WhitelistBypassSheet
          open={open}
          onOpen={() => {}}
          onClose={() => {}}
          subscriptionId={16}
          isDark
          renewTo={renewTo}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  vi.resetAllMocks();
  tCalls.length = 0;
});
afterEach(cleanup);

describe('WhitelistBypassSheet', () => {
  it('выключенная опция ничего не рисует', async () => {
    api.get.mockResolvedValue({ ...offer, available: false });
    const { container } = await renderSheet();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it('предложение: короткий текст, подробности по кнопке, покупка', async () => {
    api.get.mockResolvedValue(offer);
    api.purchase.mockResolvedValue({
      ...offer,
      addon: {
        status: 'active',
        running: true,
        used_bytes: 0,
        limit_bytes: 30 * GB,
        end_date: null,
        autopay: true,
        paused: false,
        paused_remaining_seconds: null,
      },
    });
    await renderSheet();
    await screen.findByText('whitelistBypass.intro');
    expect(screen.queryByText('whitelistBypass.detailsIpSni')).toBeNull();
    fireEvent.click(screen.getByText('whitelistBypass.details'));
    expect(screen.getByText('whitelistBypass.detailsIpSni')).toBeTruthy();
    expect(screen.queryByText('whitelistBypass.subEndsFirst')).toBeNull();
    fireEvent.click(screen.getByText('whitelistBypass.buy'));
    await screen.findByText('whitelistBypass.stateActive');
    expect(api.purchase).toHaveBeenCalledWith(16);
  });

  it('подписка кончается раньше опции — предупреждение', async () => {
    api.get.mockResolvedValue({
      ...offer,
      subscription_end_date: new Date(Date.now() + 5 * 86_400_000).toISOString(),
    });
    await renderSheet();
    expect(await screen.findByText('whitelistBypass.subEndsFirst')).toBeTruthy();
  });

  it('не хватает денег — пополнение баланса', async () => {
    api.get.mockResolvedValue(offer);
    api.purchase.mockRejectedValue(
      new AxiosError('402', '402', undefined, undefined, {
        status: 402,
        statusText: '',
        headers: {},
        config: { headers: new AxiosHeaders() },
        data: { detail: { code: 'insufficient_funds', missing_amount: 4000 } },
      }),
    );
    await renderSheet();
    fireEvent.click(await screen.findByText('whitelistBypass.buy'));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /balance|topUp|Пополн/i })).toBeTruthy(),
    );
  });

  it('работающая опция: расход, автопродление, докупка', async () => {
    api.get.mockResolvedValue({
      ...offer,
      addon: {
        status: 'limited',
        running: true,
        used_bytes: 30 * GB,
        limit_bytes: 30 * GB,
        end_date: new Date().toISOString(),
        autopay: true,
        paused: false,
        paused_remaining_seconds: null,
      },
    });
    api.topup.mockResolvedValue(offer);
    await renderSheet();
    expect(await screen.findByText('whitelistBypass.stateLimited')).toBeTruthy();
    fireEvent.click(screen.getByText('whitelistBypass.topup'));
    expect(api.topup).not.toHaveBeenCalled();
    expect(screen.getByText('whitelistBypass.topupConfirm')).toBeTruthy();
    fireEvent.click(screen.getByText('whitelistBypass.topupPay'));
    await waitFor(() => expect(api.topup).toHaveBeenCalledWith(16));
  });

  it('свёрнутый вид показывает расход', async () => {
    api.get.mockResolvedValue({
      ...offer,
      addon: {
        status: 'active',
        running: true,
        used_bytes: 3 * GB,
        limit_bytes: 30 * GB,
        end_date: null,
        autopay: true,
        paused: false,
        paused_remaining_seconds: null,
      },
    });
    await renderSheet(false);
    expect(await screen.findByText('whitelistBypass.rowActive')).toBeTruthy();
  });

  it('опция на паузе: сохранённый остаток, продление подписки, без срока действия', async () => {
    api.get.mockResolvedValue({ ...offer, eligible: false, addon: pausedAddon });
    await renderSheet(true, '/subscriptions/16/renew');
    expect(await screen.findByText('whitelistBypass.statePaused')).toBeTruthy();
    expect(screen.getByText('whitelistBypass.pausedSaved')).toBeTruthy();
    expect(optionsOf('whitelistBypass.pausedSaved')).toEqual({ count: 11, left: '38' });
    const renew = screen.getByRole('link', { name: 'whitelistBypass.renewSubscription' });
    expect(renew.getAttribute('href')).toBe('/subscriptions/16/renew');
    expect(screen.queryByText('whitelistBypass.validUntil')).toBeNull();
    expect(screen.queryByText('whitelistBypass.stateActive')).toBeNull();
    expect(screen.queryByText('whitelistBypass.buy')).toBeNull();
  });

  it('на паузе докупка и автопродление работают', async () => {
    api.get.mockResolvedValue({ ...offer, eligible: false, addon: pausedAddon });
    api.setAutopay.mockResolvedValue({
      ...offer,
      eligible: false,
      addon: { ...pausedAddon, autopay: false },
    });
    api.topup.mockResolvedValue({ ...offer, eligible: false, addon: pausedAddon });
    await renderSheet();
    fireEvent.click(await screen.findByRole('switch', { name: 'whitelistBypass.autopay' }));
    await waitFor(() => expect(api.setAutopay).toHaveBeenCalledWith(false, 16));
    fireEvent.click(screen.getByText('whitelistBypass.topup'));
    expect(screen.getByText('whitelistBypass.topupConfirmPaused')).toBeTruthy();
    expect(screen.queryByText('whitelistBypass.topupConfirm')).toBeNull();
    fireEvent.click(screen.getByText('whitelistBypass.topupPay'));
    await waitFor(() => expect(api.topup).toHaveBeenCalledWith(16));
  });

  it('без ссылки на продление кнопку не рисует', async () => {
    api.get.mockResolvedValue({ ...offer, addon: pausedAddon });
    await renderSheet();
    await screen.findByText('whitelistBypass.statePaused');
    expect(screen.queryByText('whitelistBypass.renewSubscription')).toBeNull();
  });

  it('свёрнутый вид на паузе показывает сохранённый остаток', async () => {
    api.get.mockResolvedValue({ ...offer, addon: pausedAddon });
    await renderSheet(false);
    expect(await screen.findByText('whitelistBypass.rowPaused')).toBeTruthy();
    expect(optionsOf('whitelistBypass.rowPaused')).toEqual({ count: 11, left: '38' });
  });

  it('кончившаяся опция без паузы снова предлагается к покупке', async () => {
    api.get.mockResolvedValue({
      ...offer,
      addon: { ...pausedAddon, status: 'expired', paused: false, paused_remaining_seconds: null },
    });
    await renderSheet();
    expect(await screen.findByText('whitelistBypass.buy')).toBeTruthy();
    expect(screen.queryByText('whitelistBypass.statePaused')).toBeNull();
  });
});

describe('pausedDays', () => {
  it('округляет вверх и не опускается ниже дня, как бот', async () => {
    const { pausedDays } = await import('./WhitelistBypassSheet');
    expect(pausedDays(null)).toBe(1);
    expect(pausedDays(0)).toBe(1);
    expect(pausedDays(3_600)).toBe(1);
    expect(pausedDays(86_400)).toBe(1);
    expect(pausedDays(86_401)).toBe(2);
    expect(pausedDays(30 * 86_400)).toBe(30);
  });
});
