import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Profile } from '../types/auction';
import { auctionBackend, isSupabaseConfigured } from '../services/backend';
import { supabase } from '../services/supabaseClient';

interface AuthContextValue {
  profile: Profile | null;
  loading: boolean;
  isConfigured: boolean;
  deviceRevokedMessage: string | null;
  clearDeviceRevokedMessage: () => void;
  signIn: (identifier: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  updateCaptainProfile: (input: {
    displayName: string;
    teamName: string;
    teamCode?: string;
    teamColor?: string;
  }) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const PROFILE_CACHE_KEY = 'kpfs_profile_cache';

function readCachedProfile(userId: string): Profile | null {
  try {
    const cached = JSON.parse(window.localStorage.getItem(PROFILE_CACHE_KEY) ?? 'null') as Profile | null;
    return cached?.id === userId ? cached : null;
  } catch {
    return null;
  }
}

function cacheProfile(profile: Profile | null): void {
  try {
    if (profile) {
      window.localStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify({ ...profile, inviteToken: undefined }));
    } else {
      window.localStorage.removeItem(PROFILE_CACHE_KEY);
    }
  } catch {
    // The cache only makes the next visit open sooner.
  }
}

function isSameProfile(a: Profile, b: Profile): boolean {
  return (Object.keys({ ...a, ...b }) as (keyof Profile)[]).every((key) => a[key] === b[key]);
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [deviceRevokedMessage, setDeviceRevokedMessage] = useState<string | null>(null);
  const signingIn = useRef(false);

  const clearDeviceRevokedMessage = useCallback(() => {
    setDeviceRevokedMessage(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    try {
      const current = await auctionBackend.getSessionProfile((userId) => {
        // Open the portal from the last known profile while Supabase confirms it.
        const cached = readCachedProfile(userId);
        if (cached) {
          setProfile((prev) => prev ?? cached);
          setLoading(false);
        }
      });
      // Keep the same object when nothing changed so portals don't resubscribe on every tab focus.
      setProfile((prev) => (prev && current && isSameProfile(prev, current) ? prev : current));
    } catch {
      // Keep UI responsive if transient network error interrupts auth bootstrap
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshProfile();
    if (!supabase) return undefined;

    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        setProfile(null);
        setLoading(false);
        return;
      }
      // The local password flow already loads the approved profile. Other tabs still need this event.
      if ((event === 'SIGNED_IN' && !signingIn.current) || event === 'USER_UPDATED') {
        void refreshProfile();
      }
    });
    return () => {
      data.subscription.unsubscribe();
    };
  }, [refreshProfile]);

  useEffect(() => {
    if (!loading) cacheProfile(profile);
  }, [profile, loading]);

  // Track active device session and automatically sign out this device if Admin revokes it
  useEffect(() => {
    if (!isSupabaseConfigured || !profile?.id) return undefined;

    let cancelled = false;
    let checking = false;
    const checkDeviceHeartbeat = async () => {
      if (cancelled || checking) return;
      checking = true;
      const portal =
        typeof window !== 'undefined' ? window.location.pathname || '/' : '/';
      const res = await auctionBackend.heartbeatDeviceSession(portal);
      checking = false;
      if (res.revoked && !cancelled) {
        setDeviceRevokedMessage(
          'Access for this device was revoked by Account Security Admin. Sign in again if authorized.'
        );
        await auctionBackend.signOut().catch(() => {});
        if (typeof window !== 'undefined') {
          window.history.replaceState(null, '', '/');
        }
        setProfile(null);
      }
    };

    void checkDeviceHeartbeat();
    const timer = window.setInterval(() => {
      void checkDeviceHeartbeat();
    }, 60000);
    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        void checkDeviceHeartbeat();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [profile?.id]);

  const signIn = useCallback(async (identifier: string, password: string) => {
    setDeviceRevokedMessage(null);
    signingIn.current = true;
    try {
      const loggedIn = await auctionBackend.signIn(identifier, password);
      setProfile(loggedIn);
    } finally {
      signingIn.current = false;
    }
  }, []);

  const signOut = useCallback(async () => {
    await auctionBackend.signOut();
    if (typeof window !== 'undefined') {
      const path = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
      if (path !== '' && path !== 'projector' && path !== 'player-registration' && path !== 'register') {
        window.history.replaceState(null, '', '/');
      }
    }
    setProfile(null);
  }, []);

  const updateCaptainProfile = useCallback(
    async (input: {
      displayName: string;
      teamName: string;
      teamCode?: string;
      teamColor?: string;
    }) => {
      const updated = await auctionBackend.completeCaptainProfile(input);
      setProfile(updated);
    },
    []
  );

  return (
    <AuthContext.Provider
      value={{
        profile,
        loading,
        isConfigured: isSupabaseConfigured,
        deviceRevokedMessage,
        clearDeviceRevokedMessage,
        signIn,
        signOut,
        refreshProfile,
        updateCaptainProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
