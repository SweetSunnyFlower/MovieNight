import type { AppSpace } from '@/models/space';
import { scopedSpaceId } from '@/utils/space';

export function canonicalEpisodeUrl(episodeUrl: string) {
  try {
    const url = new URL(episodeUrl);
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return episodeUrl.split(/[?#]/)[0] ?? episodeUrl;
  }
}

export function stableWatchHistoryId(input: {
  siteUrl?: string;
  vodId?: string | null;
  sourceIndex?: number | null;
  sourceName?: string;
  episodeName?: string;
  episodeUrl: string;
  space?: AppSpace;
}) {
  const canonicalUrl = canonicalEpisodeUrl(input.episodeUrl);
  if (input.siteUrl && input.vodId) {
    return scopedSpaceId(input.space ?? 'normal', [
      input.siteUrl,
      input.vodId,
      input.sourceIndex ?? '',
      input.sourceName ?? '',
      input.episodeName ?? '',
      canonicalUrl,
    ].join('::'));
  }
  return scopedSpaceId(input.space ?? 'normal', `local::${canonicalUrl}`);
}
