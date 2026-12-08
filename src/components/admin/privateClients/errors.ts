import axios from 'axios';
import type { TFunction } from 'i18next';
import { getApiErrorMessage } from '@/utils/api-error';

const KNOWN_CODES = [
  'link_is_free',
  'not_last_payment',
  'panel_unavailable',
  'panel_user_not_found',
  'link_exists',
  'referrer_not_found',
  'person_has_no_link',
  'person_not_found',
];

function errorCode(err: unknown): string | null {
  if (!axios.isAxiosError(err)) return null;
  const detail = err.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (detail && typeof detail === 'object' && typeof detail.code === 'string') return detail.code;
  return null;
}

export function privateClientErrorMessage(err: unknown, t: TFunction): string {
  const fallback = getApiErrorMessage(err, t('common.error'));
  const code = errorCode(err);
  if (code && KNOWN_CODES.includes(code)) {
    return t(`admin.privateClients.errors.${code}`, { defaultValue: fallback });
  }
  return fallback;
}
