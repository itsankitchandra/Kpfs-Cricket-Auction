import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Disc3,
  Flame,
  LogOut,
  Radio,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { auctionBackend } from '../services/backend';
import { PlayerRole, RouletteOperatorSnapshot } from '../types/auction';
import { KpfsLogo } from '../components/KpfsLogo';
import { ThemeToggleButton } from '../components/ThemeToggleButton';
import { CaptainLobbyStatusCard } from '../components/CaptainLobbyStatusCard';
import { CenterCasinoRouletteStage } from '../components/CenterCasinoRouletteStage';
import { HighestBidCenterPop } from '../components/HighestBidCenterPop';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { formatCurrency } from '../utils/formatters';
import { soundEngine } from '../utils/sound';

export const RouletteOperatorPortal: React.FC = () => {
  const { profile, signOut } = useAuth();
  const { showToast } = useToast();

  const [snapshot, setSnapshot] = useState<RouletteOperatorSnapshot | null>(null);
  const [onlineIds, setOnlineIds] = useState<string[]>([]);
  const [pocketFilter, setPocketFilter] = useState<'all' | 'black' | 'red'>('all');
  const [roleFilter, setRoleFilter] = useState<PlayerRole | 'ALL'>('ALL');
  const [spinning, setSpinning] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [verdictReturnedToWheel, setVerdictReturnedToWheel] = useState(false);
  const [cueModalOpen, setCueModalOpen] = useState(false);

  const refreshInFlightRef = useRef(false);
  const lastCueAtRef = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    try {
      const data = await auctionBackend.fetchRouletteOperatorSnapshot();
      setSnapshot(data);
    } catch {
      // ignore transient poll error
    } finally {
      refreshInFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!profile || !profile.approved || profile.role !== 'roulette') return undefined;
    void refresh();
    const unsubBroadcast = auctionBackend.subscribePublicBroadcast(() => {
      void refresh();
    });
    const unsubPresence = auctionBackend.subscribeLobbyPresence(profile, (ids) => {
      setOnlineIds(ids);
    });
    const interval = window.setInterval(() => {
      void refresh();
    }, 1000);
    return () => {
      unsubBroadcast();
      unsubPresence();
      window.clearInterval(interval);
    };
  }, [profile, refresh]);

  // Auto-return centered Roulette Wheel ~3.1s after SOLD / UNSOLD verdict
  useEffect(() => {
    if (!profile || profile.role !== 'roulette' || !snapshot) return undefined;
    const status = snapshot.stage.status;
    const playerId = snapshot.activePlayer?.id ?? snapshot.stage.activePlayerId;
    if ((status !== 'sold' && status !== 'unsold') || !playerId) {
      setVerdictReturnedToWheel(false);
      return undefined;
    }

    setVerdictReturnedToWheel(false);
    const localTimer = window.setTimeout(() => {
      setVerdictReturnedToWheel(true);
    }, 3200);

    const dbTimer = window.setTimeout(async () => {
      try {
        const returned = await auctionBackend.returnToRouletteAfterVerdict(playerId);
        if (returned) {
          await refresh();
        }
      } catch {
        // Already returned by Admin or another client
      }
    }, 3100);

    return () => {
      window.clearTimeout(localTimer);
      window.clearTimeout(dbTimer);
    };
  }, [
    profile,
    snapshot?.stage.status,
    snapshot?.activePlayer?.id,
    snapshot?.stage.activePlayerId,
    refresh,
  ]);

  // Show middle-screen "Continue to Spin" pop-up when Admin clicks Spin
  useEffect(() => {
    const cueAt = snapshot?.stage.rouletteCueAt ?? null;
    const spinStarted = Boolean(snapshot?.stage.rouletteSpinId);
    if (!cueAt || spinStarted) {
      if (!cueAt) {
        lastCueAtRef.current = null;
        setCueModalOpen(false);
      }
      return;
    }

    if (lastCueAtRef.current !== cueAt) {
      lastCueAtRef.current = cueAt;
      setCueModalOpen(true);
      soundEngine.playCasinoJackpot(soundEnabled);
    }
  }, [snapshot?.stage.rouletteCueAt, snapshot?.stage.rouletteSpinId, soundEnabled]);

  const handleDismissCue = async () => {
    setCueModalOpen(false);
    try {
      await auctionBackend.dismissRouletteCue();
      await refresh();
    } catch {
      // Ignore transient error
    }
  };

  if (!profile || !profile.approved || profile.role !== 'roulette') {
    return null;
  }

  if (!snapshot) {
    return (
      <div className="min-h-screen stadium-bg flex items-center justify-center text-slate-400 text-sm">
        Connecting to KPFS Roulette Control Room...
      </div>
    );
  }

  const { settings, stage, activePlayer, players, readiness } = snapshot;

  const onlineSet = new Set(onlineIds);
  const enrichedActiveCount = readiness.captains.filter(
    (c) => c.isOnline || onlineSet.has(c.id)
  ).length;
  const allCaptainsReady =
    readiness.totalCaptains > 0 && enrichedActiveCount === readiness.totalCaptains;

  const stageBusyBidding =
    Boolean(activePlayer) && (stage.status === 'live' || stage.status === 'paused');
  const stageVerdictActive =
    Boolean(activePlayer) &&
    (stage.status === 'sold' || stage.status === 'unsold') &&
    !verdictReturnedToWheel;
  const showCenteredWheel = !stageBusyBidding && !stageVerdictActive;

  const handleSpin = async (slotIds?: string[]) => {
    if (spinning) return undefined;
    setCueModalOpen(false);
    setSpinning(true);
    try {
      await auctionBackend.dismissRouletteCue().catch(() => {});
      const res = await auctionBackend.spinCasinoRoulette(pocketFilter, roleFilter, true, slotIds);
      showToast(
        `Roulette spun! Landed on ${res.pocketColor.toUpperCase()} — ${res.playerName}`,
        'success'
      );
      void refresh();
      return res;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to spin roulette.', 'warning');
      return undefined;
    } finally {
      setSpinning(false);
    }
  };

  return (
    <div className="min-h-screen stadium-bg text-slate-100 flex flex-col">
      {/* Sticky Operator Header */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#060A14]/95 backdrop-blur-md">
        <div className="h-[2px] w-full bg-gradient-to-r from-red-600 via-amber-400 to-zinc-900" />
        <div className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="h-9 shrink-0 flex items-center rounded-xl border border-white/10 bg-white/[0.03] px-2.5">
              <KpfsLogo heightClass="h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-geo text-sm font-extrabold uppercase text-white">
                  {settings.auctionName}
                </h1>
                <span className="rounded-md bg-red-600 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-white">
                  Roulette Handler
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {profile.displayName} • Spin-Only Access
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggleButton />

            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              className="h-9 w-9 inline-flex items-center justify-center rounded-xl border border-white/15 bg-white/5 hover:bg-white/10"
              title="Toggle Roulette Audio"
            >
              {soundEnabled ? (
                <Volume2 className="h-4 w-4 text-amber-400" />
              ) : (
                <VolumeX className="h-4 w-4 text-rose-400" />
              )}
            </button>

            <button
              type="button"
              onClick={signOut}
              className="h-9 inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 text-xs font-bold text-rose-300 hover:bg-rose-500/20"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="w-full flex-1 px-4 py-5 sm:px-6 lg:px-8 space-y-6 flex flex-col justify-center">
        <HighestBidCenterPop
          status={stage.status}
          bidCount={stage.bidCount}
          currentBid={stage.currentBid}
          highestBidderName={stage.highestBidderName}
          highestBidderTeam={stage.highestBidderTeam}
          highestBidderColor={stage.highestBidderColor}
          currency={settings.currencyLabel}
        />

        {/* Unboxed Centered Spinning Wheel over Faded Background OR Active Lot Monitor */}
        {showCenteredWheel ? (
          <div className="relative flex-1 min-h-[calc(100vh-6.5rem)] flex flex-col items-center justify-center overflow-hidden">
            {/* Background Captains Lobby & Pool Status visible softly faded behind the floating wheel */}
            <div className="pointer-events-none select-none absolute inset-x-0 top-0 opacity-25 blur-[1.5px] space-y-4">
              <CaptainLobbyStatusCard readiness={readiness} realtimeOnlineIds={onlineIds} />
            </div>

            <div className="relative z-10 w-full flex flex-col items-center">
              <CenterCasinoRouletteStage
                mode="operator"
                stage={stage}
                players={players}
                currency={settings.currencyLabel}
                soundEnabled={soundEnabled}
                canFinalizeOpen
                onAfterOpen={() => void refresh()}
                readiness={readiness}
                allCaptainsReady={allCaptainsReady}
                enrichedActiveCount={enrichedActiveCount}
                pocketFilter={pocketFilter}
                onPocketFilterChange={setPocketFilter}
                roleFilter={roleFilter === 'ALL' ? 'All' : roleFilter}
                onRoleFilterChange={(val) => setRoleFilter(val === 'All' ? 'ALL' : val)}
                onSpin={(slotIds) => handleSpin(slotIds)}
                spinningRequest={spinning}
                operatorEmail={profile.email}
              />
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <CaptainLobbyStatusCard readiness={readiness} realtimeOnlineIds={onlineIds} />
            <div className="grid gap-6 lg:grid-cols-12 items-stretch">
              <div className="lg:col-span-7 glass-card flex flex-col items-center justify-center rounded-3xl p-8 text-center space-y-4">
                <div
                  className={`flex h-16 w-16 items-center justify-center rounded-2xl border ${
                    stage.status === 'sold'
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400'
                      : stage.status === 'unsold'
                        ? 'border-rose-500/40 bg-rose-500/15 text-rose-400'
                        : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  }`}
                >
                  <Radio className="h-8 w-8 animate-pulse" />
                </div>
                <div>
                  <h3 className="font-geo text-3xl font-extrabold uppercase text-white">
                    {stage.status === 'sold'
                      ? `SOLD TO ${stage.highestBidderName || 'Captain'}`
                      : stage.status === 'unsold'
                        ? `UNSOLD — ${activePlayer?.name}`
                        : `Live Bidding Open: ${activePlayer?.name}`}
                  </h3>
                  {stage.status === 'sold' && stage.highestBidderTeam && (
                    <div className="mt-2 inline-flex items-center gap-2 rounded-full bg-emerald-500/15 border border-emerald-500/35 px-4 py-1 text-xs font-extrabold uppercase text-emerald-300">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: stage.highestBidderColor || '#10B981' }}
                      />
                      {stage.highestBidderTeam} • {formatCurrency(stage.currentBid, settings.currencyLabel)}
                    </div>
                  )}
                  <p className="text-xs text-slate-400 mt-2 max-w-md mx-auto">
                    {stage.status === 'sold' || stage.status === 'unsold'
                      ? 'Popping Spinning Roulette Wheel back up for the next spin...'
                      : 'Live bidding is active on the Projector and Captain portals. Wheel returns automatically once sold.'}
                  </p>
                </div>
              </div>

              {/* Right 5 Cols: Active Stage Telemetry */}
              <div className="lg:col-span-5 glass-card rounded-3xl p-5 space-y-3">
                <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-slate-300">
                    Live Block Status
                  </span>
                  <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase text-amber-300">
                    {stage.status.toUpperCase()}
                  </span>
                </div>

                {activePlayer && (
                  <div className="space-y-3">
                    <div className="flex flex-col sm:flex-row items-center gap-3">
                      <div className="flex flex-col items-center shrink-0">
                        <PlayerAvatar player={activePlayer} size="md" />
                        {stage.bidCount > 0 && stage.highestBidderName && (
                          <div
                            data-keep-dark="true"
                            className="mt-1.5 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold"
                            style={{
                              borderColor: stage.highestBidderColor || '#0DC0E8',
                              backgroundColor: 'rgba(7, 11, 20, 0.9)',
                              color: '#FFFFFF',
                            }}
                          >
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: stage.highestBidderColor || '#0DC0E8' }}
                            />
                            {stage.highestBidderName}
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 text-center sm:text-left">
                        <div className="text-[10px] font-bold uppercase text-[#0DC0E8]">
                          {activePlayer.role} • {activePlayer.tier}
                        </div>
                        <div className="truncate font-geo text-xl font-extrabold text-white">
                          {activePlayer.name}
                        </div>
                      </div>
                    </div>
                    <div className="glass-panel flex items-center justify-between rounded-xl p-3">
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-400">
                        <Flame className="h-4 w-4" /> Current Bid
                      </span>
                      <span className="font-display text-3xl font-extrabold text-white tabular-nums-strict">
                        {formatCurrency(stage.currentBid, settings.currencyLabel)}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 text-right">
                      {stage.highestBidderName
                        ? `Leading: ${stage.highestBidderName} (${stage.bidCount} bids)`
                        : `${stage.bidCount} bid(s) placed`}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Admin -> Roulette Handler Middle Screen "Continue to Spin" Pop-Up */}
      <AnimatePresence>
        {cueModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.78, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ type: 'spring', stiffness: 360, damping: 24 }}
              data-keep-dark="true"
              className="relative w-full max-w-md rounded-3xl border-2 border-amber-400/60 bg-[#090F1D]/95 p-7 text-center shadow-[0_30px_90px_rgba(0,0,0,0.75)]"
            >
              <button
                type="button"
                onClick={() => void handleDismissCue()}
                aria-label="Close spin prompt"
                className="absolute right-4 top-4 rounded-full border border-white/15 bg-white/5 p-1.5 text-slate-300 hover:text-white transition"
              >
                <X className="h-4 w-4" />
              </button>

              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-400/50 bg-gradient-to-br from-red-600 via-orange-600 to-amber-500 text-white shadow-lg">
                <Disc3 className="h-8 w-8 animate-spin" />
              </div>

              <h3 className="font-display text-3xl font-black uppercase tracking-wide text-white">
                Continue to Spin
              </h3>
              <p className="mt-2 text-sm text-slate-300">
                Admin Host is ready for the next player. Spin the Roulette wheel to draw the next player live!
              </p>

              <button
                type="button"
                onClick={() => void handleDismissCue()}
                className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-red-600 via-orange-600 to-amber-500 px-6 py-3.5 text-sm font-black uppercase tracking-wider text-white shadow-lg transition hover:brightness-110"
              >
                <Disc3 className="h-4 w-4" />
                Continue to Spin
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
