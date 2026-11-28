export type SiteSourceAvailability = 'unknown' | 'available' | 'unavailable';

export type OnlineSiteSource = {
  id: string;
  name: string;
  rootUrl: string;
  apiBase: string;
  description: string;
  availability?: SiteSourceAvailability;
  checkedAt?: number;
  valid?: boolean;
  error?: string;
};

export type OnlineSiteSourceResult = {
  category: SiteSourceCategory;
  source: string;
  fetchedAt: string;
  items: OnlineSiteSource[];
};
export type SiteSourceCategory = 'video' | 'x';

