import { useEffect, useState } from 'react';
import { EventProfile } from '../types/auction';
import { auctionBackend, isSupabaseConfigured } from '../services/backend';
import { readCachedEventProfile, syncDocumentTitle } from './auctionLogic';

export function useEventProfile(): EventProfile {
  const [eventProfile, setEventProfile] = useState<EventProfile>(() => readCachedEventProfile());

  useEffect(() => {
    syncDocumentTitle(eventProfile);
  }, [eventProfile]);

  useEffect(() => {
    if (!isSupabaseConfigured) return undefined;
    let disposed = false;
    let connected = false;
    let inFlight = false;
    let queued = false;
    let lastRead = 0;

    const refresh = async () => {
      if (document.hidden || disposed) return;
      if (inFlight) {
        queued = true;
        return;
      }
      inFlight = true;
      try {
        const latest = await auctionBackend.fetchEventProfile();
        lastRead = Date.now();
        if (!disposed) {
          setEventProfile((prev) => (JSON.stringify(prev) === JSON.stringify(latest) ? prev : latest));
        }
      } catch {
        // Keep cached/default branding cleanly
      } finally {
        inFlight = false;
        if (queued) {
          queued = false;
          void refresh();
        }
      }
    };

    void refresh();
    const unsub = auctionBackend.subscribeEventProfile(refresh, (online) => {
      connected = online;
      if (online) void refresh();
    });
    // Realtime reports changes; polling only covers a dropped connection or a missed event.
    const timer = window.setInterval(() => {
      if (!connected || Date.now() - lastRead >= 15000) void refresh();
    }, 5000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      disposed = true;
      unsub();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  return eventProfile;
}
