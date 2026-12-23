import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Profile } from '../types/auction';
import { auctionBackend, isSupabaseConfigured } from '../services/backend';
import { supabase } from '../services/supabaseClient';

interface AuthContextValue {
  profile: Profile | null;
  loading: boolean;
  isConfigured: boolean;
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

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshProfile = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    try {
      const current = await auctionBackend.getSessionProfile();
      setProfile(current);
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
      if (event === 'SIGNED_IN' || event === 'USER_UPDATED') {
        void refreshProfile();
      }
    });
    return () => {
      data.subscription.unsubscribe();
    };
  }, [refreshProfile]);

  const signIn = useCallback(async (identifier: string, password: string) => {
    const loggedIn = await auctionBackend.signIn(identifier, password);
    setProfile(loggedIn);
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
