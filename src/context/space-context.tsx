import type { AppSpace } from '@/models/space';
import { getCurrentSpace, setCurrentSpace } from '@/services/space-state';
import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';

interface SpaceContextValue {
  space: AppSpace;
  isHidden: boolean;
  toggleSpace: () => void;
}

const SpaceContext = createContext<SpaceContextValue>({
  space: 'normal',
  isHidden: false,
  toggleSpace: () => {},
});

export function SpaceProvider({ children }: { children: React.ReactNode }) {
  const [space, setSpace] = useState<AppSpace>(getCurrentSpace());

  const toggleSpace = useCallback(() => {
    setSpace((current) => {
      const next: AppSpace = current === 'normal' ? 'hidden' : 'normal';
      setCurrentSpace(next);
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({ space, isHidden: space === 'hidden', toggleSpace }),
    [space, toggleSpace]
  );

  return <SpaceContext.Provider value={value}>{children}</SpaceContext.Provider>;
}

export function useSpace() {
  return useContext(SpaceContext);
}
