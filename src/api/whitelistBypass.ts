import apiClient from './client';

export interface WhitelistBypassAddon {
  status: 'active' | 'limited' | 'paused' | 'expired' | 'revoked' | string;
  running: boolean;
  /** Подписка неактивна: остаток дней и ГБ заморожен до её продления, running=false. */
  paused: boolean;
  paused_remaining_seconds: number | null;
  used_bytes: number;
  limit_bytes: number;
  end_date: string | null;
  autopay: boolean;
}

export interface WhitelistBypassInfo {
  available: boolean;
  eligible: boolean;
  price_kopeks: number;
  period_days: number;
  traffic_gb: number;
  topup_gb: number;
  topup_price_kopeks: number;
  subscription_end_date: string | null;
  addon: WhitelistBypassAddon | null;
}

const BASE = '/cabinet/subscription/whitelist-bypass';

const params = (subscriptionId?: number) =>
  subscriptionId != null ? { params: { subscription_id: subscriptionId } } : {};

export const whitelistBypassApi = {
  get: async (subscriptionId?: number): Promise<WhitelistBypassInfo> =>
    (await apiClient.get(BASE, params(subscriptionId))).data,
  purchase: async (subscriptionId?: number): Promise<WhitelistBypassInfo> =>
    (await apiClient.post(`${BASE}/purchase`, {}, params(subscriptionId))).data,
  topup: async (subscriptionId?: number): Promise<WhitelistBypassInfo> =>
    (await apiClient.post(`${BASE}/topup`, {}, params(subscriptionId))).data,
  setAutopay: async (enabled: boolean, subscriptionId?: number): Promise<WhitelistBypassInfo> =>
    (await apiClient.patch(`${BASE}/autopay`, { enabled }, params(subscriptionId))).data,
};
