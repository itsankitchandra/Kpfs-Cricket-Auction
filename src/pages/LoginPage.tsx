import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { auctionBackend } from '../services/backend';
import { InvitePreview } from '../types/auction';
import { KpfsLogo } from '../components/KpfsLogo';
import { ThemeToggleButton } from '../components/ThemeToggleButton';
import { useEventProfile } from '../utils/useEventProfile';

interface LoginPageProps {
  accessNotice?: string | null;
}

export const LoginPage: React.FC<LoginPageProps> = ({ accessNotice = null }) => {
  const { isConfigured, signIn, deviceRevokedMessage } = useAuth();
  const effectiveNotice = accessNotice || deviceRevokedMessage;
  const { showToast } = useToast();
  const eventProfile = useEventProfile();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [invitePreview, setInvitePreview] = useState<InvitePreview | null>(null);

  const inviteToken =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('invite')?.trim() ?? ''
      : '';

  useEffect(() => {
    if (!inviteToken || !isConfigured) {
      setInvitePreview(null);
      return;
    }
    void auctionBackend.getInvitePreview(inviteToken).then((preview) => {
      setInvitePreview(preview);
      if (preview.valid && (preview.username || preview.email)) {
        setIdentifier(preview.username || preview.email || '');
      }
    });
  }, [inviteToken, isConfigured]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isConfigured) {
      showToast('Supabase environment variables are not configured.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await signIn(identifier, password);
      showToast('Signed in to KPFS Auction Portal.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Authentication failed.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen stadium-bg flex flex-col items-center justify-center px-4 py-10 relative">
      <div className="absolute top-5 right-5">
        <ThemeToggleButton showLabel />
      </div>
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18 }}
        className="w-full max-w-[460px] space-y-5"
      >
        {/* Symmetrical Top Brand Header */}
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="inline-flex items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-2.5 shadow-saas">
            <KpfsLogo logoUrl={eventProfile.logoUrl} alt={eventProfile.eventName} heightClass="h-10" />
          </div>
          <div>
            <h1 className="font-geo text-2xl font-extrabold uppercase tracking-tight text-white leading-tight break-words">
              {eventProfile.eventName}
            </h1>
            <p className="mt-1 text-xs font-medium text-slate-400">
              {eventProfile.subtitle} • Invite-Only Portal
            </p>
          </div>
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3 py-1 text-[11px] font-bold text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            Live Supabase Realtime
          </div>
        </div>

        {/* Restricted URL Notice when redirected from protected route */}
        {effectiveNotice && (
          <div className="rounded-2xl border border-amber-500/45 bg-amber-500/10 p-3.5 text-xs text-amber-200 flex items-start gap-2.5">
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
            <div>
              <div className="font-extrabold uppercase tracking-wider text-amber-300 text-[11px]">
                Access Restricted
              </div>
              <p className="mt-0.5 leading-relaxed">{effectiveNotice}</p>
            </div>
          </div>
        )}

        {/* Invite Banner when arriving via /captain?invite=<token> */}
        {inviteToken && (
          <div
            className={`rounded-2xl border p-4 ${
              invitePreview?.valid
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-100'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
            }`}
          >
            {invitePreview?.valid ? (
              <div className="flex items-start gap-3">
                <UserCheck className="h-5 w-5 shrink-0 text-emerald-400 mt-0.5" />
                <div className="text-xs leading-relaxed">
                  <div className="font-bold text-white text-sm">
                    Welcome, Captain {invitePreview.displayName}
                  </div>
                  <div className="text-emerald-200/90 mt-0.5">
                    Team: <strong>{invitePreview.teamName}</strong> • Username{' '}
                    <code className="rounded bg-black/30 px-1.5 py-0.5 font-mono text-white">
                      {invitePreview.username}
                    </code>{' '}
                    is pre-filled. Enter your password to sign in.
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs font-semibold text-center">
                Invalid or expired Captain Invite Link. Contact the Admin for a new invite.
              </p>
            )}
          </div>
        )}

        {/* Geometric Centered Auth Card */}
        <div className="glass-card rounded-2xl p-6 sm:p-7 space-y-5">
          <div className="flex items-center justify-between border-b border-white/[0.08] pb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl kpfs-gradient text-white">
                <ShieldCheck className="h-4.5 w-4.5" />
              </div>
              <div>
                <h2 className="font-geo text-base font-extrabold uppercase text-white leading-none">
                  Portal Sign In
                </h2>
                <p className="text-[11px] text-slate-400 mt-1">
                  Admin &amp; Invited Captains
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-300">
              <Lock className="h-3 w-3" />
              Invite-Only
            </span>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Username or Email
              </label>
              <input
                type="text"
                required
                autoComplete="username"
                placeholder="Enter your username or email"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="h-11 w-full rounded-xl border border-white/15 bg-slate-950/80 px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-[#0DC0E8] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Password
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-11 w-full rounded-xl border border-white/15 bg-slate-950/80 pl-10 pr-3.5 text-sm text-white placeholder:text-slate-500 focus:border-[#0DC0E8] focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="h-11 w-full inline-flex items-center justify-center gap-2 rounded-xl kpfs-gradient text-sm font-extrabold uppercase tracking-wider text-white hover:brightness-110 disabled:opacity-50 transition shadow-glowKpfs"
            >
              {submitting ? 'Signing In...' : 'Enter Portal'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <p className="text-[11px] text-center text-slate-400 leading-relaxed pt-1 border-t border-white/[0.06]">
            Access is restricted to Admin-invited Captains. Open your personal Invite Link or enter
            your assigned Username &amp; Password.
          </p>
        </div>

        {/* Public Player Self-Registration Link */}
        <div className="flex justify-center">
          <a
            href="/player-registration"
            className="h-11 w-full inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-4 text-xs font-bold text-slate-200 hover:border-[#0DC0E8]/50 hover:bg-[#0DC0E8]/10 transition"
          >
            <UserPlus className="h-4 w-4 text-[#0DC0E8]" />
            Player Registration Portal
          </a>
        </div>
      </motion.div>
    </div>
  );
};
