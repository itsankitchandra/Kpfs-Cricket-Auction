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
import {
  AuctionPublicState,
  DEFAULT_ROULETTE_THEME,
  PlayerRole,
  RouletteOperatorSnapshot,
} from '../types/auction';
import { KpfsLogo } from '../components/KpfsLogo';
import { ThemeToggleButton } from '../components/ThemeToggleButton';
import { CaptainLobbyStatusCard } from '../components/CaptainLobbyStatusCard';
import { CenterCasinoRouletteStage } from '../components/CenterCasinoRouletteStage';
import { HighestBidCenterPop } from '../components/HighestBidCenterPop';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { formatCurrency } from '../utils/formatters';
import { createEventProfile, syncDocumentTitle } from '../utils/auctionLogic';
import { compareStage, isTeamUnchanged, nextPollAction } from '../utils/liveSync';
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
  const queuedRefreshRef = useRef(false);
  const lastCueAtRef = useRef<string | null>(null);

  const stagePollInFlightRef = useRef(false);
  const refreshStartedAtRef = useRef(0);
  const liveRevisionRef = useRef(0);
  const stageRef = useRef<AuctionPublicState | null>(null);
  const snapshotRef = useRef<RouletteOperatorSnapshot | null>(null);
  snapshotRef.current = snapshot;
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const isOperator = Boolean(profile?.approved && profile.role === 'roulette');

  const refresh = useCallback(async () => {
    if (refreshInFlightRef.current) {
      queuedRefreshRef.current = true;
      return;
    }
    refreshInFlightRef.current = true;
    refreshStartedAtRef.current = Date.now();
    const revision = ++liveRevisionRef.current;
    try {
      const data = await auctionBackend.fetchRouletteOperatorSnapshot();
      // Keep a stage that arrived over Realtime while this was loading; it is newer.
      const newer = revision !== liveRevisionRef.current;
      if (!newer) stageRef.current = data.stage;
      setSnapshot((prev) => (newer && prev ? { ...data, stage: prev.stage } : data));
    } catch {
      // ignore transient poll error
    } finally {
      refreshInFlightRef.current = false;
      if (queuedRefreshRef.current) {
        queuedRefreshRef.current = false;
        void refresh();
      }
    }
  }, []);

  // A bid only changes the stage row, which arrives here directly.
  // A new player, verdict or spin also moves players, purses and photos.
  const applyStage = useCallback(
    (stage: AuctionPublicState) => {
      const change = stageRef.current ? compareStage(stageRef.current, stage) : 'stage';
      if (change === 'none') return;
      if (stageRef.current) {
        liveRevisionRef.current++;
        stageRef.current = stage;
        setSnapshot((prev) => (prev ? { ...prev, stage } : prev));
      }
      if (change === 'stage') void refresh();
    },
    [refresh]
  );

  const pollStage = useCallback(async () => {
    if (refreshInFlightRef.current || stagePollInFlightRef.current) return;
    stagePollInFlightRef.current = true;
    const revision = liveRevisionRef.current;
    try {
      const stage = await auctionBackend.fetchPublicStage();
      // Skip a result that Realtime or a full reload has already overtaken.
      if (revision === liveRevisionRef.current) applyStage(stage);
    } catch {
      // The next poll retries.
    } finally {
      stagePollInFlightRef.current = false;
    }
  }, [applyStage]);

  useEffect(
    () =>
      // Photos load in the background after a snapshot; show each batch as it arrives.
      auctionBackend.onPlayerPhotosLoaded(() => {
        setSnapshot((prev) => {
          if (!prev) return prev;
          const players = auctionBackend.withPlayerPhotos(prev.players);
          return players === prev.players ? prev : { ...prev, players };
        });
      }),
    []
  );

  useEffect(() => {
    if (!isOperator) return undefined;
    void refresh();
    let connected = false;
    let dropped = false;
    let refreshTimer: number | undefined;
    // Coalesce bursts such as a bulk player import into one reload.
    const scheduleRefresh = () => {
      if (refreshTimer !== undefined) return;
      const since = Date.now();
      refreshTimer = window.setTimeout(() => {
        refreshTimer = undefined;
        // A reload that began after this change already includes it.
        if (refreshStartedAtRef.current < since) void refresh();
      }, 400);
    };
    const unsubBroadcast = auctionBackend.subscribePublicBroadcast({
      onUpdate: scheduleRefresh,
      onStageChange: applyStage,
      onProfileChange: (changed) => {
        // Presence heartbeats arrive every few seconds. Reload only when a team changed
        // or a captain shown as offline has come online.
        const current = snapshotRef.current;
        const shownOnline = current?.readiness.captains.find((c) => c.id === changed.id)?.isOnline !== false;
        if (!current || !shownOnline || !isTeamUnchanged(current.teams, changed)) scheduleRefresh();
      },
      onConnectionChange: (online) => {
        // After a dropped connection, reload once to pick up anything missed.
        if (online && dropped) void refresh();
        dropped = !online;
        connected = online;
      },
    });
    const unsubPresence = auctionBackend.subscribeLobbyPresence(profileRef.current, (ids) => {
      setOnlineIds(ids);
    });
    let seconds = 0;
    const interval = window.setInterval(() => {
      seconds++;
      if (document.hidden) return;
      // Realtime delivers changes at once. The reload every 5 s also notices captains going offline.
      const action = stageRef.current ? nextPollAction(seconds, connected, connected ? 5 : 2) : 'full';
      if (action === 'full') void refresh();
      else if (action === 'live') void pollStage();
    }, 1000);
    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void refresh();
      }
    };
    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    return () => {
      unsubBroadcast();
      unsubPresence();
      window.clearInterval(interval);
      window.clearTimeout(refreshTimer);
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
    };
  }, [isOperator, refresh, applyStage, pollStage]);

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
    }, 3350);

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

  // Show middle-screen "Host is Ready" pill when Admin clicks Spin and auto-dismiss after 3s
  useEffect(() => {
    const cueAt = snapshot?.stage.rouletteCueAt ?? null;
    const spinStarted = Boolean(snapshot?.stage.rouletteSpinId);
    if (!cueAt || spinStarted) {
      if (!cueAt) {
        lastCueAtRef.current = null;
      }
      setCueModalOpen(false);
      return;
    }

    if (lastCueAtRef.current !== cueAt) {
      lastCueAtRef.current = cueAt;
      setCueModalOpen(true);
      soundEngine.playCasinoJackpot(soundEnabled);
    }
  }, [snapshot?.stage.rouletteCueAt, snapshot?.stage.rouletteSpinId, soundEnabled]);

  useEffect(() => {
    if (!cueModalOpen) return undefined;
    const timer = window.setTimeout(() => {
      setCueModalOpen(false);
      void auctionBackend.dismissRouletteCue().catch(() => {});
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [cueModalOpen, snapshot?.stage.rouletteCueAt]);

  const handleDismissCue = async () => {
    setCueModalOpen(false);
    try {
      await auctionBackend.dismissRouletteCue();
      await refresh();
    } catch {
      // Ignore transient error
    }
  };

  useEffect(() => {
    if (!snapshot) return;
    syncDocumentTitle(snapshot.settings.eventProfile, snapshot.settings.auctionName);
  }, [snapshot?.settings.auctionName, snapshot?.settings.eventProfile]);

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
  const wheelTheme =
    createEventProfile(settings.eventProfile, settings.auctionName).rouletteTheme ??
    DEFAULT_ROULETTE_THEME;
  const isKpfsWheel = wheelTheme === 'kpfs';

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
        <div
          className={`h-[2px] w-full ${
            isKpfsWheel ? 'kpfs-gradient' : 'bg-gradient-to-r from-red-600 via-amber-400 to-zinc-900'
          }`}
        />
        <div className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 shrink-0 flex items-center rounded-xl border border-white/10 bg-white/[0.03] px-2.5">
              <KpfsLogo
                logoUrl={settings.eventProfile?.logoUrl}
                alt={settings.auctionName}
                heightClass="h-6"
              />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="max-w-[260px] sm:max-w-[380px] lg:max-w-[460px] line-clamp-2 font-geo text-sm font-extrabold uppercase text-white leading-tight">
                  {settings.auctionName}
                </h1>
                <span
                  className={`shrink-0 rounded-md px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-white ${
                    isKpfsWheel ? 'kpfs-gradient' : 'bg-red-600'
                  }`}
                >
                  Roulette Handler
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Roulette Handler • Spin-Only Access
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

      <main className="w-full flex-1 px-4 py-5 sm:px-6 lg:px-8 flex flex-col min-h-0">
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
          <div className="relative flex-1 min-h-0 flex flex-col items-center justify-center overflow-hidden">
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
                wheelTheme={wheelTheme}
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
          <div className="flex-1 flex flex-col gap-5 min-h-0">
            <CaptainLobbyStatusCard readiness={readiness} realtimeOnlineIds={onlineIds} />
            <div className="grid gap-6 lg:grid-cols-12 flex-1 items-stretch min-h-0">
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

      {/* Admin -> Roulette Handler Floating Glassmorphism Pill */}
      <AnimatePresence>
        {cueModalOpen && (
          <motion.div
            initial={{ opacity: 0, y: -16, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 420, damping: 28 }}
            className="pointer-events-none fixed inset-x-0 top-20 z-50 flex justify-center px-4"
          >
            <div className="glass-panel pointer-events-auto inline-flex items-center gap-2.5 rounded-full border border-emerald-400/45 px-5 py-2.5 shadow-[0_14px_40px_rgba(16,185,129,0.28)] backdrop-blur-2xl">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-400 animate-ping" />
              <Disc3 className="h-4 w-4 shrink-0 text-[#0DC0E8] animate-spin" />
              <span className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-white">
                Host is Ready
              </span>
              <button
                type="button"
                onClick={() => void handleDismissCue()}
                aria-label="Dismiss Host Ready pill"
                className="ml-1 inline-flex h-6 w-6 items-center justify-center rounded-full border border-white/15 bg-white/5 text-slate-300 hover:text-white transition"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
