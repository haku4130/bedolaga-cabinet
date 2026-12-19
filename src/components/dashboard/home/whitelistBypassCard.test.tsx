// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WhitelistBypassInfo } from '@/api/whitelistBypass';
import type { Subscription } from '@/types';

/**
 * Карточка «Обход белых списков» на главной: купленная опция видна с её
 * состоянием (остаток, ГБ кончились, пауза), некупленная — предложением.
 */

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
  useCurrency: () => ({ formatWithCurrency: (value: number) => `${value} ₽` }),
}));

const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/api/whitelistBypass', () => ({ whitelistBypassApi: api }));

import { WhitelistBypassCard, whitelistBypassCardState } from './WhitelistBypassCard';

const GB = 1024 ** 3;
const DAY = 86_400_000;

const sub = (overrides: Partial<Subscription> = {}) =>
  ({
    id: 42,
    is_trial: false,
    is_active: true,
    is_limited: false,
    is_expired: false,
    ...overrides,
  }) as Subscription;
const expired = sub({ is_active: false, is_expired: true });

const offer: WhitelistBypassInfo = {
  available: true,
  eligible: true,
  price_kopeks: 9900,
  period_days: 30,
  traffic_gb: 30,
  topup_gb: 20,
  topup_price_kopeks: 4900,
  subscription_end_date: null,
  addon: null,
};
const addon = {
  status: 'active',
  running: true,
  used_bytes: 12.4 * GB,
  limit_bytes: 50 * GB,
  end_date: new Date(Date.now() + 10 * DAY - 60_000).toISOString(),
  autopay: true,
  paused: false,
  paused_remaining_seconds: null,
};
const active: WhitelistBypassInfo = { ...offer, addon };
const limited: WhitelistBypassInfo = {
  ...offer,
  addon: { ...addon, status: 'limited', used_bytes: 50 * GB },
};
const paused: WhitelistBypassInfo = {
  ...offer,
  eligible: false,
  addon: {
    ...addon,
    status: 'paused',
    running: false,
    paused: true,
    paused_remaining_seconds: 11 * 86_400 - 3_600,
  },
};

const optionsOf = (key: string) => tCalls.filter(([k]) => k === key).pop()?.[1];

const renderCard = (subscription: Subscription | null) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <WhitelistBypassCard subscription={subscription} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.resetAllMocks();
  tCalls.length = 0;
});
afterEach(cleanup);

describe('whitelistBypassCardState', () => {
  it('выбирает состояние по опции и подписке', () => {
    expect(whitelistBypassCardState(sub(), active)).toBe('active');
    expect(whitelistBypassCardState(sub(), limited)).toBe('limited');
    expect(whitelistBypassCardState(expired, paused)).toBe('paused');
    expect(whitelistBypassCardState(sub(), offer)).toBe('offer');
    expect(whitelistBypassCardState(sub({ is_active: false, is_limited: true }), offer)).toBe(
      'offer',
    );
  });

  it('не показывает карточку, когда нечего показать', () => {
    expect(whitelistBypassCardState(null, active)).toBeNull();
    expect(whitelistBypassCardState(sub(), undefined)).toBeNull();
    expect(whitelistBypassCardState(sub({ is_trial: true }), active)).toBeNull();
    expect(whitelistBypassCardState(sub(), { ...active, available: false })).toBeNull();
    expect(whitelistBypassCardState(expired, offer)).toBeNull();
    expect(whitelistBypassCardState(sub(), { ...offer, eligible: false })).toBeNull();
    expect(
      whitelistBypassCardState(sub(), {
        ...offer,
        addon: { ...addon, status: 'expired', running: false },
      }),
    ).toBe('offer');
  });
});

describe('WhitelistBypassCard', () => {
  it('работающая опция: остаток ГБ, дни, автопродление, ссылка на опцию', async () => {
    api.get.mockResolvedValue(active);
    renderCard(sub());
    const card = await screen.findByTestId('home-wlb-active');
    expect(card.getAttribute('href')).toBe('/subscriptions/42?wlb=1');
    expect(screen.getByText('whitelistBypass.stateActive')).toBeTruthy();
    expect(optionsOf('whitelistBypass.home.left')).toEqual({ left: '37.6' });
    expect(optionsOf('whitelistBypass.home.leftOf')).toEqual({ limit: '50' });
    expect(optionsOf('whitelistBypass.home.daysUntil')?.count).toBe(10);
    expect(screen.getByText('whitelistBypass.home.autopayOn')).toBeTruthy();
  });

  it('ГБ закончились: пояснение и докупка', async () => {
    api.get.mockResolvedValue({
      ...limited,
      addon: { ...addon, status: 'limited', used_bytes: 50 * GB, autopay: false },
    });
    renderCard(sub());
    await screen.findByTestId('home-wlb-limited');
    expect(screen.getByText('whitelistBypass.shortLimited')).toBeTruthy();
    expect(screen.getByText('whitelistBypass.home.limitedText')).toBeTruthy();
    expect(screen.getByText('whitelistBypass.topup')).toBeTruthy();
  });

  it('на паузе у закончившейся подписки: сохранённые дни и ГБ', async () => {
    api.get.mockResolvedValue(paused);
    renderCard(expired);
    await screen.findByTestId('home-wlb-paused');
    expect(screen.getByText('whitelistBypass.shortPaused')).toBeTruthy();
    expect(optionsOf('whitelistBypass.pausedSaved')).toEqual({ count: 11, left: '37.6' });
    expect(screen.queryByText('whitelistBypass.home.autopayOn')).toBeNull();
  });

  it('не куплена: предложение с ценой', async () => {
    api.get.mockResolvedValue(offer);
    renderCard(sub());
    await screen.findByTestId('home-wlb-offer');
    expect(screen.getByText('whitelistBypass.intro')).toBeTruthy();
    expect(optionsOf('whitelistBypass.price')).toEqual({ price: '99\u00A0₽', count: 30, gb: 30 });
  });

  it('пробной подписке опцию не запрашивает', async () => {
    api.get.mockResolvedValue(active);
    const { container } = renderCard(sub({ is_trial: true }));
    await waitFor(() => expect(container.textContent).toBe(''));
    expect(api.get).not.toHaveBeenCalled();
  });
});
