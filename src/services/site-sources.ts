import { SITE_SOURCE_ENDPOINTS } from '@/constants/api';
import type { OnlineSiteSourceResult, SiteSourceCategory } from '@/models/site-source';
import { fetchJsonWithTimeout } from '@/services/http';

export function fetchOnlineSiteSources(
  category: SiteSourceCategory,
  refresh = false,
  signal?: AbortSignal
) {
  const params = new URLSearchParams({ category });
  if (refresh) params.set('refresh', '1');
  const separator = SITE_SOURCE_ENDPOINTS.list.includes('?') ? '&' : '?';
  const url = `${SITE_SOURCE_ENDPOINTS.list}${separator}${params.toString()}`;
  return fetchJsonWithTimeout<OnlineSiteSourceResult>(url, { signal }, 90000);
}
