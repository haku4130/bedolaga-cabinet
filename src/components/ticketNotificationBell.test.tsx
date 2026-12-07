// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback?: string) => (typeof fallback === 'string' ? fallback : _key),
    i18n: { language: 'ru', changeLanguage: () => Promise.resolve() },
  }),
}));

const granted = new Set<string>();

vi.mock('@/store/permissions', () => ({
  usePermissionStore: (selector: (state: unknown) => unknown) =>
    selector({ hasPermission: (perm: string) => granted.has(perm) }),
}));

vi.mock('../store/auth', () => ({
  useAuthStore: (selector: (state: unknown) => unknown) => selector({ isAuthenticated: true }),
}));

vi.mock('./Toast', () => ({ useToast: () => ({ showToast: () => {} }) }));
vi.mock('../hooks/useWebSocket', () => ({ useWebSocket: () => {} }));

const calls = { getUnreadCount: 0, getAdminUnreadCount: 0 };

vi.mock('../api/ticketNotifications', () => ({
  ticketNotificationsApi: {
    getUnreadCount: () => {
      calls.getUnreadCount += 1;
      return Promise.resolve({ unread_count: 0 });
    },
    getAdminUnreadCount: () => {
      calls.getAdminUnreadCount += 1;
      return Promise.resolve({ unread_count: 0 });
    },
    getNotifications: () => Promise.resolve({ items: [], total: 0, unread_count: 0 }),
    getAdminNotifications: () => Promise.resolve({ items: [], total: 0, unread_count: 0 }),
  },
}));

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

import TicketNotificationBell from './TicketNotificationBell';

function renderBell() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <TicketNotificationBell isAdmin />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  granted.clear();
  calls.getUnreadCount = 0;
  calls.getAdminUnreadCount = 0;
});

afterEach(cleanup);

describe('колокольчик тикетов на /admin', () => {
  it('без tickets:read работает в пользовательском режиме', async () => {
    renderBell();
    await waitFor(() => expect(calls.getUnreadCount).toBe(1));
    expect(calls.getAdminUnreadCount).toBe(0);
  });

  it('с tickets:read — админский режим', async () => {
    granted.add('tickets:read');
    renderBell();
    await waitFor(() => expect(calls.getAdminUnreadCount).toBe(1));
    expect(calls.getUnreadCount).toBe(0);
  });
});
