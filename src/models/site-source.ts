export type OnlineSiteSource = {
  id: string;
  name: string;
  rootUrl: string;
  apiBase: string;
  description: string;
  valid: boolean;
  error?: string;
};

export type OnlineSiteSourceResult = {
  category: SiteSourceCategory;
  source: string;
  fetchedAt: string;
  items: OnlineSiteSource[];
};
export type SiteSourceCategory = 'video' | 'x';

