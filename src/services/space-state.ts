import type { AppSpace } from '@/models/space';

let processSpace: AppSpace = 'normal';

export function getCurrentSpace() {
  return processSpace;
}

export function setCurrentSpace(space: AppSpace) {
  processSpace = space;
}
