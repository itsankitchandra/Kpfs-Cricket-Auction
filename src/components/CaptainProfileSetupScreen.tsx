import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Check, Shield, UserCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { KpfsLogo } from './KpfsLogo';
import { ThemeToggleButton } from './ThemeToggleButton';
import { useEventProfile } from '../utils/useEventProfile';

const APPLE_ACCENTS = [
  '#007AFF',
  '#3851A1',
  '#0DC0E8',
  '#10B981',
  '#F59E0B',
  '#EF4444',
  '#AF52DE',
  '#FF2D55',
];

function deriveTeamCode(teamName: string): string {
  const words = teamName.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return words
      .map((w) => w[0])
      .join('')
      .replace(/[^a-zA-Z0-9]/g, '')
      .toUpperCase()
      .slice(0, 4);
  }
  return teamName
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 4);
}

export const CaptainProfileSetupScreen: React.FC = () => {
  const { profile, updateCaptainProfile, signOut } = useAuth();
  const { showToast } = useToast();
  const eventProfile = useEventProfile();

  const [displayName, setDisplayName] = useState(profile?.displayName ?? '');
  const [teamName, setTeamName] = useState(profile?.teamName ?? '');
  const [teamCode, setTeamCode] = useState(profile?.teamCode ?? '');
  const [teamColor, setTeamColor] = useState(profile?.teamColor ?? '#007AFF');
  const [codeEdited, setCodeEdited] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!profile) return null;

  const handleTeamChange = (val: string) => {
    setTeamName(val);
    if (!codeEdited) {
      setTeamCode(deriveTeamCode(val));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = displayName.trim();
    const cleanTeam = teamName.trim();
    if (!cleanName || !cleanTeam) {
      showToast('Please enter both your Captain Name and Team Name.', 'warning');
      return;
    }

    setSaving(true);
    try {
      await updateCaptainProfile({
        displayName: cleanName,
        teamName: cleanTeam,
        teamCode: teamCode.trim().toUpperCase() || deriveTeamCode(cleanTeam) || 'CAPT',
        teamColor,
      });
      showToast(`Profile ready! Welcome, Captain ${cleanName}.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update profile.', 'error');
    } finally {
      setSaving(false);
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
        transition={{ duration: 0.22 }}
        className="w-full max-w-[480px] glass-card rounded-3xl p-7 sm:p-8 space-y-6"
      >
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="inline-flex items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-2">
            <KpfsLogo logoUrl={eventProfile.logoUrl} alt={eventProfile.eventName} heightClass="h-9" />
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3 py-1 text-[11px] font-bold text-emerald-300">
            <UserCheck className="h-3.5 w-3.5" />
            Step 1 of 1 • Captain Onboarding
          </span>
          <div>
            <h1 className="font-geo text-2xl font-extrabold tracking-tight text-white">
              Set Up Your Franchise Profile
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              Confirm your Captain Name &amp; Team Name before entering the live auction lobby.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Captain Name *
            </label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g., Rohit Sharma"
              className="h-11 w-full rounded-xl border border-white/15 bg-slate-950/80 px-3.5 text-sm font-semibold text-white focus:border-[#0DC0E8] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Team Name *
              </label>
              <div className="relative">
                <Shield className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  required
                  value={teamName}
                  onChange={(e) => handleTeamChange(e.target.value)}
                  placeholder="e.g., Royal Challengers"
                  className="h-11 w-full rounded-xl border border-white/15 bg-slate-950/80 pl-9 pr-3 text-sm font-semibold text-white focus:border-[#0DC0E8] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Code
              </label>
              <input
                type="text"
                maxLength={4}
                value={teamCode}
                onChange={(e) => {
                  setCodeEdited(true);
                  setTeamCode(e.target.value.toUpperCase());
                }}
                placeholder="RC"
                className="h-11 w-full rounded-xl border border-white/15 bg-slate-950/80 px-3 text-center font-display text-base font-extrabold uppercase tracking-wider text-white focus:border-[#0DC0E8] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Franchise Accent Color
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {APPLE_ACCENTS.map((hex) => {
                const selected = teamColor.toLowerCase() === hex.toLowerCase();
                return (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setTeamColor(hex)}
                    style={{ backgroundColor: hex }}
                    className={`h-8 w-8 rounded-full flex items-center justify-center transition-transform ${
                      selected ? 'scale-110 ring-2 ring-offset-2 ring-[#0DC0E8]' : 'opacity-80 hover:opacity-100'
                    }`}
                  >
                    {selected && <Check className="h-4 w-4 text-white stroke-[3]" />}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="h-12 w-full inline-flex items-center justify-center gap-2 rounded-2xl kpfs-gradient text-sm font-extrabold uppercase tracking-wider text-white shadow-glowKpfs hover:brightness-110 disabled:opacity-50 transition"
          >
            {saving ? 'Saving Profile...' : 'Save & Enter Bidding Lobby'}
            <ArrowRight className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => void signOut()}
            className="w-full py-2 text-xs font-semibold text-slate-400 hover:text-white transition"
          >
            Sign Out
          </button>
        </form>
      </motion.div>
    </div>
  );
};
