// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AxiosError, AxiosHeaders } from 'axios';
import type { WhitelistBypassInfo } from '../../../api/whitelistBypass';

/** Опция «Обход белых списков» в кабинете: предложение, статус, нехватка баланса. */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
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

const renderSheet = async (open = true) => {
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
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

beforeEach(() => vi.resetAllMocks());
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
      },
    });
    await renderSheet(false);
    expect(await screen.findByText('whitelistBypass.rowActive')).toBeTruthy();
  });
});
