import React, { createContext, useContext, useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useSQLiteContext } from 'expo-sqlite';
import { useSpace } from '@/context/space-context';
import { getAllSites, setActiveSite as dbSetActiveSite } from '@/services/database';
import type { CmsSite } from '@/models/site';

interface SiteContextValue {
  isHydrating: boolean;
  site: CmsSite | null;
  sites: CmsSite[];
  setActiveSite: (id: number) => Promise<void>;
  refreshSites: () => Promise<void>;
}

const SiteContext = createContext<SiteContextValue>({
  isHydrating: true,
  site: null,
  sites: [],
  setActiveSite: async () => {},
  refreshSites: async () => {},
});

export function SiteProvider({ children }: { children: React.ReactNode }) {
  const db = useSQLiteContext();
  const { space } = useSpace();
  const spaceRef = useRef(space);
  const [site, setSite] = useState<CmsSite | null>(null);
  const [sites, setSites] = useState<CmsSite[]>([]);
  const [isHydrating, setIsHydrating] = useState(true);

  const refreshSites = useCallback(async () => {
    const requestSpace = space;
    const allSites = await getAllSites(db, requestSpace);
    if (spaceRef.current !== requestSpace) return;
    const mapped: CmsSite[] = allSites.map((s) => ({
      ...s,
      isDefault: s.isDefault === 1,
      isActive: s.isActive === 1,
    }));
    setSites(mapped);
    const active = mapped.find((s) => s.isActive) ?? mapped[0] ?? null;
    setSite(active);
  }, [db, space]);

  useEffect(() => {
    let mounted = true;
    spaceRef.current = space;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset loading state immediately when switching space
    setIsHydrating(true);
    refreshSites()
      .catch((error) => {
        console.warn('[Site] Initial load failed:', error);
      })
      .finally(() => {
        if (mounted) setIsHydrating(false);
      });
    return () => {
      mounted = false;
    };
  }, [refreshSites, space]);

  const handleSetActiveSite = useCallback(
    async (id: number) => {
      await dbSetActiveSite(db, id, space);
      await refreshSites();
    },
    [db, refreshSites, space]
  );

  const value = useMemo(
    () => ({ isHydrating, site, sites, setActiveSite: handleSetActiveSite, refreshSites }),
    [isHydrating, site, sites, handleSetActiveSite, refreshSites]
  );

  return (
    <SiteContext.Provider value={value}>
      {children}
    </SiteContext.Provider>
  );
}

export function useSite() {
  return useContext(SiteContext);
}
