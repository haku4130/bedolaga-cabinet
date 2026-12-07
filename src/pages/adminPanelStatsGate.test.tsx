// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { PlatformProvider } from '@/platform/PlatformProvider';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ruLocale from '@/locales/ru.json';

function resolveRu(key: string): string | undefined {
  const value = key
    .split('.')
    .reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], ruLocale);
  return typeof value === 'string' ? value : undefined;
}

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => resolveRu(key) ?? key,
    i18n: { language: 'ru', changeLanguage: () => Promise.resolve() },
  }),
}));

const granted = new Set<string>();

vi.mock('@/store/permissions', () => ({
  usePermissionStore: (selector: (state: unknown) => unknown) =>
    selector({
      hasPermission: (perm: string) => granted.has(perm),
      hasAnyPermission: (...perms: string[]) => perms.some((p) => granted.has(p)),
      hasAllPermissions: (...perms: string[]) => perms.every((p) => granted.has(p)),
    }),
}));

const calls = { getSystemInfo: 0, getDashboardStats: 0 };

vi.mock('@/api/admin', async () => {
  const actual = await vi.importActual<typeof import('@/api/admin')>('@/api/admin');
  return {
    ...actual,
    statsApi: {
      ...actual.statsApi,
      getSystemInfo: () => {
        calls.getSystemInfo += 1;
        return Promise.resolve({ uptime_seconds: 100, bot_version: '1.0.0' });
      },
      getDashboardStats: () => {
        calls.getDashboardStats += 1;
        return Promise.resolve({ subscriptions: { trial: 1, paid: 2, purchased_today: 0 } });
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

async function renderPanel() {
  const AdminPanel = (await import('./AdminPanel')).default;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <PlatformProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AdminPanel />
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

beforeEach(() => {
  granted.clear();
  calls.getSystemInfo = 0;
  calls.getDashboardStats = 0;
});

afterEach(cleanup);

describe('статистика на главной админки', () => {
  it('без stats:read статистика не запрашивается и не рисуется', async () => {
    granted.add('private_clients:read');
    await renderPanel();
    expect(await screen.findByText(resolveRu('admin.nav.privateClients') as string)).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calls.getSystemInfo + calls.getDashboardStats).toBe(0);
    expect(screen.queryByText(resolveRu('admin.panel.statsUptime') as string)).toBeNull();
  });

  it('со stats:read запрашивается, как раньше', async () => {
    granted.add('stats:read');
    granted.add('private_clients:read');
    await renderPanel();
    await waitFor(() => {
      expect(calls.getSystemInfo).toBe(1);
      expect(calls.getDashboardStats).toBe(1);
    });
    expect(
      screen.getAllByText(resolveRu('admin.panel.statsUptime') as string).length,
    ).toBeGreaterThan(0);
  });
});
