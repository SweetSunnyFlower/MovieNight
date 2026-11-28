import { SITE_SOURCE_ENDPOINTS } from '@/constants/api';
import type { OnlineSiteSourceResult, SiteSourceCategory } from '@/models/site-source';
import { fetchJsonWithTimeout } from '@/services/http';

export function fetchOnlineSiteSources(
  category: SiteSourceCategory,
  signal?: AbortSignal
) {
  const params = new URLSearchParams({ category });
  const separator = SITE_SOURCE_ENDPOINTS.list.includes('?') ? '&' : '?';
  const url = `${SITE_SOURCE_ENDPOINTS.list}${separator}${params.toString()}`;
  return fetchJsonWithTimeout<OnlineSiteSourceResult>(url, { signal });
}
