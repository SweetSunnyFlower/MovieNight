import type { AppSpace } from '@/models/space';
import type { OnlineSiteSource, SiteSourceCategory } from '@/models/site-source';

export function siteSourceCategoryForSpace(space: AppSpace): SiteSourceCategory {
  return space === 'hidden' ? 'x' : 'video';
}

export function selectSiteSourcesForImport(
  items: OnlineSiteSource[],
  existingUrls: ReadonlySet<string>
) {
  const seen = new Set(existingUrls);
  return items.filter((item) => {
    const apiBase = item.apiBase.trim();
    if (!apiBase || seen.has(apiBase)) return false;
    seen.add(apiBase);
    return true;
  });
}
