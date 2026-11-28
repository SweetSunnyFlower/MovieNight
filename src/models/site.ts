import type { AppSpace } from '@/models/space';

export interface CmsSite {
  id: number;
  url: string;
  name: string;
  detail: string;
  isDefault: boolean;
  isActive: boolean;
  space: AppSpace;
  createdAt: number;
}

export type CmsSiteInput = Omit<CmsSite, 'id' | 'isActive' | 'space' | 'createdAt'>;
