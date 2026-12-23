import { useCallback, useEffect, useState } from 'react';
import { EventProfile } from '../types/auction';
import { auctionBackend } from '../services/backend';
import { readCachedEventProfile, syncDocumentTitle } from './auctionLogic';

export function useEventProfile(): EventProfile {
  const [eventProfile, setEventProfile] = useState<EventProfile>(() => readCachedEventProfile());

  const refresh = useCallback(async () => {
    try {
      const latest = await auctionBackend.fetchEventProfile();
      setEventProfile(latest);
      syncDocumentTitle(latest);
    } catch {
      // Keep cached/default branding cleanly
    }
  }, []);

  useEffect(() => {
    syncDocumentTitle(eventProfile);
  }, [eventProfile]);

  useEffect(() => {
    void refresh();
    const unsub = auctionBackend.subscribePublicBroadcast(() => {
      void refresh();
    });
    const timer = window.setInterval(() => {
      void refresh();
    }, 5000);
    return () => {
      unsub();
      window.clearInterval(timer);
    };
  }, [refresh]);

  return eventProfile;
}
