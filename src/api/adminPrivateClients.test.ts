import { beforeEach, describe, expect, it, vi } from 'vitest';

const http = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
}));
vi.mock('./client', () => ({ default: http }));

import { adminPrivateClientsApi as api } from './adminPrivateClients';

const BASE = '/cabinet/admin/private-clients';

beforeEach(() => {
  for (const fn of Object.values(http)) fn.mockReset().mockResolvedValue({ data: { ok: true } });
});

describe('adminPrivateClientsApi', () => {
  it('list без archived не шлёт параметр', async () => {
    await api.list();
    expect(http.get).toHaveBeenCalledWith(BASE, { params: undefined });
  });

  it('list(true) шлёт archived=true', async () => {
    await api.list(true);
    expect(http.get).toHaveBeenCalledWith(BASE, { params: { archived: true } });
  });

  it('get', async () => {
    await api.get(5);
    expect(http.get).toHaveBeenCalledWith(`${BASE}/5`);
  });

  it('create', async () => {
    const body = { location: 'DE' } as never;
    await api.create(body);
    expect(http.post).toHaveBeenCalledWith(BASE, body);
  });

  it('update — PATCH с телом', async () => {
    await api.update(5, { location: 'UK' });
    expect(http.patch).toHaveBeenCalledWith(`${BASE}/5`, { location: 'UK' });
  });

  it('archive и unarchive', async () => {
    await api.archive(5);
    await api.unarchive(5);
    expect(http.post).toHaveBeenNthCalledWith(1, `${BASE}/5/archive`);
    expect(http.post).toHaveBeenNthCalledWith(2, `${BASE}/5/unarchive`);
  });

  it('addPayment', async () => {
    const body = {
      amount_kopeks: 300_000,
      received_on: '2026-12-07',
      paid_until: '2027-01-07',
      note: null,
    };
    await api.addPayment(5, body);
    expect(http.post).toHaveBeenCalledWith(`${BASE}/5/payments`, body);
  });

  it('deletePayment', async () => {
    await api.deletePayment(5, 9);
    expect(http.delete).toHaveBeenCalledWith(`${BASE}/5/payments/9`);
  });

  it('candidates и referrers', async () => {
    await api.candidates();
    await api.referrers();
    expect(http.get).toHaveBeenNthCalledWith(1, `${BASE}/candidates`);
    expect(http.get).toHaveBeenNthCalledWith(2, `${BASE}/referrers`);
  });

  it('rebindPerson: POST /cabinet/admin/private-clients/7/people/3/rebind', async () => {
    await api.rebindPerson(7, 3);
    expect(http.post).toHaveBeenCalledWith('/cabinet/admin/private-clients/7/people/3/rebind');
  });

  it('возвращает тело ответа', async () => {
    expect(await api.get(1)).toEqual({ ok: true });
  });
});
