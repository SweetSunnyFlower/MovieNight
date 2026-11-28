import type { AppSpace } from '@/models/space';

export function scopedSpaceId(space: AppSpace, baseId: string) {
  return space === 'hidden' ? `hidden::${baseId}` : baseId;
}
