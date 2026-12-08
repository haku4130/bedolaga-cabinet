import apiClient from './client';

export type PaymentState = 'free' | 'paid' | 'overdue' | 'unset';

export interface PrivateClientActivity {
  panel_status: string;
  online_at: string | null;
  first_connected_at: string | null;
  lifetime_bytes: number;
  bytes_7d: number;
  bytes_30d: number;
  devices_count: number;
}

export interface PrivateClientDevice {
  platform: string | null;
  model: string | null;
  updated_at: string | null;
}

export interface PrivateClientPerson {
  id: number;
  name: string;
  contact: string | null;
  has_link: boolean;
  activity: PrivateClientActivity | null;
  silent_days: number | null;
  // only for the owner (can_edit)
  panel_user_id?: number | null;
  panel_username?: string | null;
  // only in the detail
  daily?: { date: string; bytes: number }[];
  devices?: PrivateClientDevice[];
}

export interface PrivateClientLink {
  id: number;
  people: PrivateClientPerson[];
  location: string;
  server: string;
  exit_ip: string | null;
  is_free: boolean;
  price_kopeks: number;
  period_months: number;
  paid_until: string | null;
  payment: {
    state: PaymentState;
    days_left: number | null;
    days_overdue: number | null;
  };
  // the client is silent: every linked person is
  silent_days: number | null;
  archived: boolean;
  // only for the owner (can_edit)
  referrer?: { user_id: number; name: string } | null;
  monthly_cost_kopeks?: number | null;
  note?: string | null;
  created_at?: string;
}

export interface PrivateClientTotals {
  links_count: number;
  monthly_income_kopeks: number;
  attention_count: number;
  monthly_cost_kopeks?: number;
  margin_kopeks?: number;
}

export interface PrivateClientList {
  items: PrivateClientLink[];
  totals: PrivateClientTotals;
  can_edit: boolean;
}

export interface PrivateClientPayment {
  id: number;
  amount_kopeks: number;
  received_on: string;
  paid_until: string;
  previous_paid_until?: string | null;
  note?: string | null;
  created_at?: string;
  is_last?: boolean;
}

export interface PrivateClientDetail extends PrivateClientLink {
  payments: PrivateClientPayment[];
  suggested_paid_until?: string | null;
  can_edit: boolean;
}

export interface PrivateClientPersonInput {
  id?: number;
  name: string;
  contact: string | null;
  panel_username: string | null;
}

export interface PrivateClientLinkInput {
  location: string;
  server: string;
  exit_ip: string | null;
  referrer_user_id: number | null;
  is_free: boolean;
  price_kopeks: number;
  period_months: number;
  paid_until: string | null;
  monthly_cost_kopeks: number | null;
  note: string | null;
  people: PrivateClientPersonInput[];
}

export interface PrivateClientPaymentInput {
  amount_kopeks: number;
  received_on: string;
  paid_until: string;
  note: string | null;
}

const BASE = '/cabinet/admin/private-clients';

export const adminPrivateClientsApi = {
  list: async (archived = false): Promise<PrivateClientList> => {
    const response = await apiClient.get<PrivateClientList>(BASE, {
      params: archived ? { archived: true } : undefined,
    });
    return response.data;
  },

  get: async (id: number): Promise<PrivateClientDetail> => {
    const response = await apiClient.get<PrivateClientDetail>(`${BASE}/${id}`);
    return response.data;
  },

  create: async (body: PrivateClientLinkInput): Promise<PrivateClientDetail> => {
    const response = await apiClient.post<PrivateClientDetail>(BASE, body);
    return response.data;
  },

  update: async (
    id: number,
    body: Partial<PrivateClientLinkInput>,
  ): Promise<PrivateClientDetail> => {
    const response = await apiClient.patch<PrivateClientDetail>(`${BASE}/${id}`, body);
    return response.data;
  },

  archive: async (id: number): Promise<PrivateClientDetail> => {
    const response = await apiClient.post<PrivateClientDetail>(`${BASE}/${id}/archive`);
    return response.data;
  },

  unarchive: async (id: number): Promise<PrivateClientDetail> => {
    const response = await apiClient.post<PrivateClientDetail>(`${BASE}/${id}/unarchive`);
    return response.data;
  },

  addPayment: async (id: number, body: PrivateClientPaymentInput): Promise<PrivateClientDetail> => {
    const response = await apiClient.post<PrivateClientDetail>(`${BASE}/${id}/payments`, body);
    return response.data;
  },

  deletePayment: async (id: number, paymentId: number): Promise<PrivateClientDetail> => {
    const response = await apiClient.delete<PrivateClientDetail>(
      `${BASE}/${id}/payments/${paymentId}`,
    );
    return response.data;
  },

  rebindPerson: async (linkId: number, personId: number): Promise<PrivateClientDetail> => {
    const response = await apiClient.post<PrivateClientDetail>(
      `${BASE}/${linkId}/people/${personId}/rebind`,
    );
    return response.data;
  },

  candidates: async (): Promise<{
    items: { panel_user_id: number; username: string }[];
    recreated?: { link_id: number; person_id: number; panel_user_id: number; username: string }[];
    panel_available: boolean;
  }> => {
    const response = await apiClient.get(`${BASE}/candidates`);
    return response.data;
  },

  referrers: async (): Promise<{
    items: { user_id: number; name: string }[];
  }> => {
    const response = await apiClient.get(`${BASE}/referrers`);
    return response.data;
  },
};
