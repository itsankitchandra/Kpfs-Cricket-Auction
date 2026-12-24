import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import confetti from 'canvas-confetti';
import {
  ArrowUpRight,
  Award,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Disc3,
  Flame,
  Gavel,
  LogOut,
  Plus,
  ShieldAlert,
  Sparkles,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { auctionBackend } from '../services/backend';
import { AuctionPublicState, LobbyReadiness, MyBidStatus, Player, UserSnapshot } from '../types/auction';
import { KpfsLogo } from '../components/KpfsLogo';
import { ThemeToggleButton } from '../components/ThemeToggleButton';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { TeamLogoBadge } from '../components/TeamLogoBadge';
import { CaptainLobbyStatusCard } from '../components/CaptainLobbyStatusCard';
import {
  CaptainBoughtSquadPanel,
  CaptainPrintableSquadReport,
} from '../components/CaptainBoughtSquadPanel';
import { CenterCasinoRouletteStage } from '../components/CenterCasinoRouletteStage';
import { HighestBidCenterPop } from '../components/HighestBidCenterPop';
import { ROLE_META, formatCurrency } from '../utils/formatters';
import {
  calculatePurseReservation,
  computeMinimumNextBid,
  createEventProfile,
  getIncrementForBid,
  syncDocumentTitle,
} from '../utils/auctionLogic';
import { compareStage, nextPollAction } from '../utils/liveSync';
import { soundEngine } from '../utils/sound';

// serverNow differs on every response, so it is not part of the comparison.
const isSameBidStatus = (a: MyBidStatus, b: MyBidStatus) =>
  a.isHighestBidder === b.isHighestBidder && a.didIWin === b.didIWin && a.remainingPurse === b.remainingPurse;

export const BidderPortal: React.FC = () => {
  const { profile, signOut } = useAuth();
  const { showToast } = useToast();

  const [snapshot, setSnapshot] = useState<UserSnapshot | null>(null);
  const [wheelPlayers, setWheelPlayers] = useState<Player[]>([]);
  const [readiness, setReadiness] = useState<LobbyReadiness | null>(null);
  const [onlineIds, setOnlineIds] = useState<string[]>([]);
  const [customBid, setCustomBid] = useState('');
  const [bidding, setBidding] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [showSquad, setShowSquad] = useState(false);
  const [dismissedWaitWheel, setDismissedWaitWheel] = useState(false);
  const [verdictReturnedToWheel, setVerdictReturnedToWheel] = useState(false);
  const [limitModalOpen, setLimitModalOpen] = useState(false);

  const prevBidRef = useRef<number>(0);
  const prevStatusRef = useRef<string>('waiting');
  const prevStagePlayerRef = useRef<string | null>(null);
  const prevAudioPlayerRef = useRef<string | null>(null);
  const limitPopupShownKeyRef = useRef<string>('');
  const lastAutoOpenedSpinIdRef = useRef<string | null>(null);
  const inFlightRef = useRef<boolean>(false);
  const queuedSyncRef = useRef<'live' | 'full' | null>(null);
  const liveRevisionRef = useRef(0);
  const stageRef = useRef<AuctionPublicState | null>(null);
  const serverClockOffsetRef = useRef(0);
  const wheelPoolSigRef = useRef<string>('');
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const profileId = profile?.id;

  const updateWheelPlayersIfChanged = useCallback((nextPool: Player[]) => {
    const nextSig = nextPool.map((p) => `${p.id}:${p.status}:${p.name}:${p.role}`).join('|');
    if (nextSig !== wheelPoolSigRef.current) {
      wheelPoolSigRef.current = nextSig;
      setWheelPlayers(nextPool);
    }
  }, []);

  const needWheelPoolRef = useRef<boolean>(true);
  needWheelPoolRef.current =
    !snapshot?.activePlayer ||
    Boolean(snapshot?.stage.rouletteOpen) ||
    snapshot?.stage.status === 'sold' ||
    snapshot?.stage.status === 'unsold';

  // 'live' reloads the stage and this captain's bid status: two small requests.
  // 'full' also reloads settings, the squad with its photos, readiness and the wheel pool.
  const sync = useCallback(
    async (requested: 'live' | 'full'): Promise<void> => {
      if (!profileId) return;
      if (inFlightRef.current) {
        if (requested === 'full' || !queuedSyncRef.current) queuedSyncRef.current = requested;
        return;
      }
      inFlightRef.current = true;
      const kind = stageRef.current ? requested : 'full';
      const revision = liveRevisionRef.current;
      try {
        if (kind === 'live') {
          const live = await auctionBackend.fetchUserLive();
          // Something newer arrived while this was loading; the reload it started follows.
          if (revision !== liveRevisionRef.current || !stageRef.current) return;
          const change = compareStage(stageRef.current, live.stage);
          stageRef.current = live.stage;
          serverClockOffsetRef.current = Date.parse(live.myStatus.serverNow) - Date.now();
          setSnapshot((prev) => {
            if (!prev) return prev;
            const stage = change === 'none' ? prev.stage : live.stage;
            const myStatus = isSameBidStatus(prev.myStatus, live.myStatus) ? prev.myStatus : live.myStatus;
            return stage === prev.stage && myStatus === prev.myStatus ? prev : { ...prev, stage, myStatus };
          });
          if (change === 'stage') queuedSyncRef.current = 'full';
          return;
        }
        const [data, ready, wheelPool] = await Promise.all([
          auctionBackend.fetchUserSnapshot(profileId),
          auctionBackend.fetchLobbyReadiness().catch(() => null),
          needWheelPoolRef.current
            ? auctionBackend.fetchWheelPoolPlayers().catch(() => null)
            : Promise.resolve(null),
        ]);
        const newer = revision !== liveRevisionRef.current;
        if (!newer) stageRef.current = data.stage;
        serverClockOffsetRef.current = Date.parse(data.myStatus.serverNow) - Date.now();
        setSnapshot((prev) =>
          newer && prev ? { ...data, stage: prev.stage, myStatus: prev.myStatus } : data
        );
        if (ready) setReadiness(ready);
        if (wheelPool) updateWheelPlayersIfChanged(wheelPool);
      } catch {
        // Keep what is on screen; the fallback poll retries.
      } finally {
        inFlightRef.current = false;
        const queued = queuedSyncRef.current;
        if (queued) {
          queuedSyncRef.current = null;
          void sync(queued);
        }
      }
    },
    [profileId, updateWheelPlayersIfChanged]
  );

  const refresh = useCallback(() => sync('full'), [sync]);

  useEffect(() => {
    if (!profileId) return undefined;
    void sync('full');
    void auctionBackend.heartbeatPresence();

    let connected = false;
    let dropped = false;
    const unsub = auctionBackend.subscribeUser(profileId, {
      onUpdate: () => void sync('full'),
      onStageChange: (nextStage) => {
        const prevStage = stageRef.current;
        liveRevisionRef.current++;
        if (prevStage) stageRef.current = nextStage;
        setSnapshot((prev) => (prev ? { ...prev, stage: nextStage } : prev));
        // A bid only needs the stage and this captain's status. A new player or verdict needs everything.
        void sync(prevStage && compareStage(prevStage, nextStage) !== 'stage' ? 'live' : 'full');
      },
      // Fires for this captain's own presence heartbeat as well as purse changes.
      onProfileChange: () => void sync('live'),
      onConnectionChange: (online) => {
        // After a dropped connection, reload once to pick up anything missed.
        if (online && dropped) void sync('full');
        dropped = !online;
        connected = online;
      },
    });
    const unsubPresence = auctionBackend.subscribeLobbyPresence(profileRef.current, (ids) => {
      setOnlineIds(ids);
    });
    let seconds = 0;
    const pollTimer = window.setInterval(() => {
      seconds++;
      if (document.hidden) return;
      // Realtime delivers changes at once. This covers a dropped connection or a missed event.
      const action = stageRef.current ? nextPollAction(seconds, connected) : 'full';
      if (action) void sync(action);
    }, 1000);
    let presencePending = false;
    const syncPresenceNow = () => {
      // Never stack heartbeats on a slow database.
      if (presencePending) return;
      presencePending = true;
      void Promise.allSettled([
        auctionBackend.heartbeatPresence(),
        auctionBackend.fetchLobbyReadiness().then(setReadiness),
      ]).then(() => {
        presencePending = false;
      });
    };
    // The database counts a captain as online for at least 60s after a heartbeat.
    const hbInterval = window.setInterval(syncPresenceNow, 25000);
    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        syncPresenceNow();
        void sync('full');
      }
    };
    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);

    return () => {
      unsub();
      unsubPresence();
      window.clearInterval(pollTimer);
      window.clearInterval(hbInterval);
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
    };
  }, [profileId, sync]);

  // Return Captains to default Waiting/Roulette screen right after SOLD / UNSOLD verdict,
  // and always re-open wheel overlay when Roulette Handler spins.
  useEffect(() => {
    const status = snapshot?.stage.status;
    const playerId = snapshot?.activePlayer?.id ?? null;

    if (
      snapshot?.stage.rouletteOpen &&
      snapshot?.stage.rouletteSpinId &&
      lastAutoOpenedSpinIdRef.current !== snapshot.stage.rouletteSpinId
    ) {
      lastAutoOpenedSpinIdRef.current = snapshot.stage.rouletteSpinId;
      setDismissedWaitWheel(false);
    }

    if (playerId !== prevStagePlayerRef.current && status === 'live') {
      prevStagePlayerRef.current = playerId;
      setDismissedWaitWheel(false);
      setVerdictReturnedToWheel(false);
    }

    if (status === 'sold' || status === 'unsold') {
      setVerdictReturnedToWheel(false);
      const timer = window.setTimeout(() => {
        setDismissedWaitWheel(false);
        setVerdictReturnedToWheel(true);
      }, 3150);
      // Stagger fallback verdict auto-return so Admin / Roulette Handler returns first cleanly without 10-way lock contention
      const dbTimer = playerId
        ? window.setTimeout(() => {
            void auctionBackend
              .returnToRouletteAfterVerdict(playerId)
              .then((returned) => {
                if (returned) void refresh();
              })
              .catch(() => {});
          }, 4500)
        : null;
      return () => {
        window.clearTimeout(timer);
        if (dbTimer) window.clearTimeout(dbTimer);
      };
    }

    setVerdictReturnedToWheel(false);
    return undefined;
  }, [
    snapshot?.stage.status,
    snapshot?.activePlayer?.id,
    snapshot?.stage.rouletteOpen,
    snapshot?.stage.rouletteSpinId,
    refresh,
  ]);

  // Trigger audio + confetti when state transitions arrive in real time
  useEffect(() => {
    if (!snapshot) return;
    const { stage, myStatus, activePlayer: curPlayer } = snapshot;

    if (curPlayer?.id !== prevAudioPlayerRef.current) {
      prevAudioPlayerRef.current = curPlayer?.id ?? null;
      prevBidRef.current = stage.currentBid;
    } else if (
      stage.status === 'live' &&
      stage.currentBid > prevBidRef.current &&
      prevBidRef.current > 0
    ) {
      soundEngine.playBidTick(soundEnabled);
    }
    prevBidRef.current = stage.currentBid;

    if (stage.status === 'sold' && prevStatusRef.current !== 'sold') {
      soundEngine.playSoldChime(soundEnabled);
      confetti({
        particleCount: myStatus.didIWin ? 110 : 65,
        spread: 80,
        origin: { y: 0.55 },
        colors: ['#10B981', '#0DC0E8', '#F59E0B', '#FFFFFF'],
      });
    } else if (stage.status === 'unsold' && prevStatusRef.current !== 'unsold') {
      soundEngine.playUnsoldTone(soundEnabled);
    }
    prevStatusRef.current = stage.status;
  }, [snapshot, soundEnabled]);

  const limitSettings = snapshot?.settings;
  const limitStage = snapshot?.stage;
  const limitActivePlayer = snapshot?.activePlayer ?? null;
  const limitMyStatus = snapshot?.myStatus;

  const limitCalc =
    limitSettings && limitMyStatus
      ? calculatePurseReservation(
          limitMyStatus.remainingPurse,
          snapshot?.myWonPlayers ?? [],
          limitSettings,
          limitActivePlayer?.category ?? 'Boys'
        )
      : { balancePlayers: 0, maxBidAllowed: 0, isCategoryFull: false, availableBalance: 0, boysCount: 0, girlsCount: 0, reserveBalance: 0 };

  const limitMinNextBid =
    limitSettings && limitStage
      ? computeMinimumNextBid(limitStage, limitActivePlayer, limitSettings)
      : 0;

  const isOverBidLimitEarly =
    Boolean(limitActivePlayer) &&
    limitStage?.status === 'live' &&
    !limitMyStatus?.isHighestBidder &&
    (limitCalc.balancePlayers <= 0 ||
      limitCalc.isCategoryFull ||
      limitMinNextBid > limitCalc.maxBidAllowed);

  // Auto-pop "Can't Bid More Than Bid Limit" alert once when live bidding crosses Captain's Max Bid Limit
  useEffect(() => {
    if (!limitActivePlayer || limitStage?.status !== 'live') {
      limitPopupShownKeyRef.current = '';
      setLimitModalOpen(false);
      return;
    }
    const playerKey = `${limitActivePlayer.id}:${limitCalc.maxBidAllowed}`;
    if (isOverBidLimitEarly && limitPopupShownKeyRef.current !== playerKey) {
      limitPopupShownKeyRef.current = playerKey;
      setLimitModalOpen(true);
    } else if (!isOverBidLimitEarly && limitPopupShownKeyRef.current === playerKey) {
      limitPopupShownKeyRef.current = '';
      setLimitModalOpen(false);
    }
  }, [limitActivePlayer, limitStage?.status, isOverBidLimitEarly, limitCalc.maxBidAllowed]);

  useEffect(() => {
    if (!snapshot) return;
    syncDocumentTitle(snapshot.settings.eventProfile, snapshot.settings.auctionName);
  }, [snapshot?.settings.auctionName, snapshot?.settings.eventProfile]);

  if (!profile || !profile.approved || profile.role !== 'user') {
    return null;
  }

  if (!snapshot) {
    return (
      <div className="min-h-screen stadium-bg flex items-center justify-center text-slate-400 text-sm">
        Connecting to live auction feed...
      </div>
    );
  }

  const { settings, stage, activePlayer, myStatus, myWonPlayers } = snapshot;
  const activeCategory = activePlayer?.category ?? 'Boys';
  const remainingPurse = myStatus.remainingPurse;
  const {
    summary: myBudgetSummary,
    balancePlayers,
    reserveBalance,
    availableBalance,
    maxBidAllowed,
    boysCount,
    girlsCount,
    isCategoryFull,
  } = calculatePurseReservation(
    remainingPurse,
    myWonPlayers,
    settings,
    activeCategory
  );
  const nextIncrement = getIncrementForBid(stage.currentBid, settings.slabs);
  const minNextBid = computeMinimumNextBid(stage, activePlayer, settings);

  const isOverBidLimit =
    Boolean(activePlayer) &&
    stage.status === 'live' &&
    !myStatus.isHighestBidder &&
    (balancePlayers <= 0 || isCategoryFull || minNextBid > maxBidAllowed);

  const canPlaceQuickBid =
    Boolean(activePlayer) &&
    profile.approved &&
    stage.status === 'live' &&
    !myStatus.isHighestBidder &&
    !isOverBidLimit &&
    !bidding;

  const submitBidAmount = async (amount: number) => {
    if (!profile || bidding) return;
    setBidding(true);
    try {
      const res = await auctionBackend.placeBid(profile.id, amount);
      if (!res.ok) {
        showToast(res.error ?? 'Bid rejected.', 'warning');
        void sync('live');
      } else {
        soundEngine.playBidTick(soundEnabled);
        showToast(`Bid placed: ${formatCurrency(amount, settings.currencyLabel)}`, 'success');
        setCustomBid('');
        // The server accepted the bid, so anything still loading from before it is out of date.
        liveRevisionRef.current++;
        setSnapshot((prev) =>
          prev ? { ...prev, myStatus: { ...prev.myStatus, isHighestBidder: true } } : prev
        );
        void sync('live');
      }
    } finally {
      setBidding(false);
    }
  };

  const handleCustomBidSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(customBid);
    if (!Number.isFinite(numeric) || numeric < minNextBid) {
      showToast(
        `Bid must be at least ${formatCurrency(minNextBid, settings.currencyLabel)}`,
        'warning'
      );
      return;
    }
    if (balancePlayers <= 0 || numeric > maxBidAllowed) {
      setLimitModalOpen(true);
      showToast(
        `Can't bid more than Bid limit (${formatCurrency(maxBidAllowed, settings.currencyLabel)}).`,
        'error'
      );
      return;
    }
    await submitBidAmount(numeric);
  };

  return (
    <div className="min-h-screen stadium-bg text-slate-100 flex flex-col">
      {/* Top Anonymous Bidder Header */}
      <header className="no-print sticky top-0 z-40 border-b border-white/10 bg-[#060A14]/95 backdrop-blur-md">
        <div className="h-[2px] w-full kpfs-gradient" />
        <div className="flex w-full flex-wrap items-center justify-between gap-3 px-4 sm:px-6 lg:px-8 py-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="shrink-0 rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1">
              <KpfsLogo
                logoUrl={settings.eventProfile?.logoUrl}
                alt={settings.auctionName}
                heightClass="h-7"
              />
            </div>
            <TeamLogoBadge
              teamCode={profile.teamCode}
              teamColor={profile.teamColor}
              teamLogoUrl={profile.teamLogoUrl || settings.eventProfile?.teamLogos?.[profile.id]}
              teamName={profile.teamName}
              size="lg"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="max-w-[260px] sm:max-w-[380px] lg:max-w-[460px] line-clamp-2 font-geo text-sm sm:text-base font-extrabold uppercase text-white leading-tight">
                  {settings.auctionName}
                </h1>
                <span className="shrink-0 inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[9px] font-bold uppercase text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Captain Portal
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Captain {profile.displayName} • {profile.teamName}
                {profile.username ? ` (@${profile.username})` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Balance & Max Bid Pills */}
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5">
              <Wallet className="h-4 w-4 text-emerald-400" />
              <div>
                <div className="text-[9px] font-bold uppercase tracking-wider text-emerald-300/80 leading-none">
                  Balance • Pl Left {balancePlayers}
                </div>
                <div className="font-display text-lg font-extrabold text-white leading-tight tabular-nums-strict">
                  {formatCurrency(remainingPurse, settings.currencyLabel)}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-[#0DC0E8]/35 bg-[#0DC0E8]/10 px-3 py-1.5">
              <div>
                <div className="text-[9px] font-bold uppercase tracking-wider text-[#0DC0E8] leading-none">
                  Max Bid
                </div>
                <div className="font-display text-lg font-extrabold text-white leading-tight tabular-nums-strict">
                  {formatCurrency(maxBidAllowed, settings.currencyLabel)}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowSquad((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-white/10"
            >
              <Award className="h-4 w-4 text-amber-400" />
              <span className="hidden sm:inline">My Squad</span> ({myWonPlayers.length})
            </button>

            <ThemeToggleButton />

            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              className="rounded-xl border border-white/15 bg-white/5 p-2 text-slate-200 hover:bg-white/10"
              title="Toggle SFX"
            >
              {soundEnabled ? (
                <Volume2 className="h-4 w-4 text-[#0DC0E8]" />
              ) : (
                <VolumeX className="h-4 w-4 text-rose-400" />
              )}
            </button>

            <button
              type="button"
              onClick={signOut}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-300 hover:bg-rose-500/20"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="w-full flex-1 px-4 sm:px-6 lg:px-8 py-5 flex flex-col gap-5">
        {/* Captain Profile Live Quota & Boys/Girls Stats Bar */}
        {(() => {
          const boysTarget = myBudgetSummary.categories.Boys.slots;
          const girlsTarget = myBudgetSummary.categories.Girls.slots;
          const boysLeft = Math.max(0, boysTarget - boysCount);
          const girlsLeft = Math.max(0, girlsTarget - girlsCount);
          return (
            <div className="no-print grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="glass-card rounded-2xl p-3.5 border border-[#0DC0E8]/25">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Boys Bought
                </div>
                <div className="mt-0.5 flex items-baseline justify-between">
                  <span className="font-display text-2xl font-extrabold text-[#0DC0E8] tabular-nums-strict">
                    {boysCount}
                  </span>
                  <span className="text-xs font-bold text-slate-400 tabular-nums-strict">
                    {boysCount} / {boysTarget}
                  </span>
                </div>
              </div>

              <div className="glass-card rounded-2xl p-3.5 border border-[#0DC0E8]/20">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Boys Left to Buy
                </div>
                <div className="mt-0.5 flex items-baseline justify-between">
                  <span
                    className={`font-display text-2xl font-extrabold tabular-nums-strict ${
                      boysLeft === 0 ? 'text-emerald-400' : 'text-white'
                    }`}
                  >
                    {boysLeft}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-400">
                    {boysLeft === 0 ? 'Full' : 'Slots open'}
                  </span>
                </div>
              </div>

              <div className="glass-card rounded-2xl p-3.5 border border-fuchsia-400/25">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Girls Bought
                </div>
                <div className="mt-0.5 flex items-baseline justify-between">
                  <span className="font-display text-2xl font-extrabold text-fuchsia-300 tabular-nums-strict">
                    {girlsCount}
                  </span>
                  <span className="text-xs font-bold text-slate-400 tabular-nums-strict">
                    {girlsCount} / {girlsTarget}
                  </span>
                </div>
              </div>

              <div className="glass-card rounded-2xl p-3.5 border border-fuchsia-400/20">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Girls Left to Buy
                </div>
                <div className="mt-0.5 flex items-baseline justify-between">
                  <span
                    className={`font-display text-2xl font-extrabold tabular-nums-strict ${
                      girlsLeft === 0 ? 'text-emerald-400' : 'text-white'
                    }`}
                  >
                    {girlsLeft}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-400">
                    {girlsLeft === 0 ? 'Full' : 'Slots open'}
                  </span>
                </div>
              </div>
            </div>
          );
        })()}

        {!profile.approved && (
          <div className="no-print flex items-center gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/15 p-4 text-sm text-amber-200">
            <ShieldAlert className="h-5 w-5 shrink-0 text-amber-400" />
            Your bidder account is pending Admin approval. Bidding controls are disabled until approved.
          </div>
        )}

        {/* My Acquired Squad Drawer/Panel */}
        {showSquad && (
          <CaptainBoughtSquadPanel
            profile={profile}
            settings={settings}
            wonPlayers={myWonPlayers}
            boysCount={boysCount}
            girlsCount={girlsCount}
            boysTarget={myBudgetSummary.categories.Boys.slots}
            girlsTarget={myBudgetSummary.categories.Girls.slots}
            reserveBalance={reserveBalance}
            availableBalance={availableBalance}
            onHide={() => setShowSquad(false)}
          />
        )}

        {/* Default Waiting for Roulette Handler / Live Wheel Screen (with Cross button to close & browse team) */}
        {!activePlayer ||
        stage.rouletteOpen ||
        ((stage.status === 'sold' || stage.status === 'unsold') && verdictReturnedToWheel) ? (
          !dismissedWaitWheel ? (
            <div className="no-print relative flex-1 min-h-[420px] flex items-center justify-center overflow-hidden">
              {/* Softly faded background */}
              {readiness && (
                <div className="pointer-events-none select-none absolute inset-x-0 top-0 opacity-25 blur-[1.5px]">
                  <CaptainLobbyStatusCard readiness={readiness} realtimeOnlineIds={onlineIds} />
                </div>
              )}

              {/* Cross button — always available so Captain can hide the Roulette Wheel anytime */}
              <button
                type="button"
                onClick={() => setDismissedWaitWheel(true)}
                aria-label="Hide Roulette Wheel"
                title="Hide Roulette Wheel & view your team / lobby"
                className="glass-card absolute right-3 top-3 z-40 inline-flex items-center gap-1.5 rounded-full border border-rose-500/45 bg-rose-500/15 px-3.5 py-2 text-xs font-extrabold uppercase tracking-wider text-rose-300 shadow-xl transition hover:bg-rose-500/25 hover:scale-105"
              >
                <X className="h-4 w-4" />
                <span>Hide Wheel</span>
              </button>

              <div className="relative z-10 w-full">
                <CenterCasinoRouletteStage
                  mode="spectator"
                  stage={stage}
                  players={wheelPlayers}
                  currency={settings.currencyLabel}
                  soundEnabled={soundEnabled}
                  wheelTheme={
                    createEventProfile(settings.eventProfile, settings.auctionName).rouletteTheme
                  }
                  serverNow={new Date(Date.now() + serverClockOffsetRef.current).toISOString()}
                  onAfterOpen={() => void refresh()}
                />
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col gap-4 min-h-0">
              <div className="glass-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-3.5">
                <div className="flex items-center gap-2.5 text-sm font-bold text-amber-300">
                  <Disc3 className="h-4 w-4 animate-spin text-amber-400" />
                  <span>
                    {readiness && !readiness.allReady
                      ? `Waiting for ${readiness.pendingCaptains} Captain(s) to join...`
                      : 'Waiting for Roulette Handler to spin the next player...'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setDismissedWaitWheel(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#0DC0E8]/45 bg-[#0DC0E8]/15 px-3.5 py-1.5 text-xs font-extrabold uppercase text-[#0DC0E8] hover:bg-[#0DC0E8]/25 transition"
                >
                  <Disc3 className="h-3.5 w-3.5" />
                  Show Wheel
                </button>
              </div>

              {readiness && (
                <CaptainLobbyStatusCard readiness={readiness} realtimeOnlineIds={onlineIds} />
              )}

              <CaptainBoughtSquadPanel
                profile={profile}
                settings={settings}
                wonPlayers={myWonPlayers}
                boysCount={boysCount}
                girlsCount={girlsCount}
                boysTarget={myBudgetSummary.categories.Boys.slots}
                girlsTarget={myBudgetSummary.categories.Girls.slots}
                reserveBalance={reserveBalance}
                availableBalance={availableBalance}
              />
            </div>
          )
        ) : (
          /* Active Live Stage Card */
          <motion.div
            key={activePlayer.id}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16 }}
            className="no-print glass-card relative flex-1 flex flex-col justify-center overflow-hidden rounded-3xl p-5 sm:p-7 lg:p-8 shadow-2xl"
          >
            <HighestBidCenterPop
              status={stage.status}
              bidCount={stage.bidCount}
              currentBid={stage.currentBid}
              highestBidderName={stage.highestBidderName}
              highestBidderTeam={stage.highestBidderTeam}
              highestBidderColor={stage.highestBidderColor}
              currency={settings.currencyLabel}
            />
            <div className="absolute inset-x-0 top-0 h-1.5 kpfs-gradient" />

            {/* Dramatic Full-Card SOLD / UNSOLD Board Overlay — shows "Sold to (Captain Name)" */}
            <AnimatePresence>
              {stage.status === 'sold' && (
                <motion.div
                  initial={{ scale: 1.4, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                  className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
                >
                  <div className="rounded-3xl border-4 border-[#10B981] bg-slate-950/95 px-8 py-7 text-center shadow-glowSold max-w-md w-full">
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-extrabold uppercase tracking-widest text-emerald-300 mb-2">
                      <Check className="h-4 w-4 stroke-[3]" />
                      {myStatus.didIWin ? 'Congratulations • Winner' : 'Hammer Down'}
                    </div>
                    <div className="font-geo text-4xl sm:text-5xl font-extrabold uppercase text-[#10B981] leading-tight">
                      {stage.highestBidderName
                        ? `SOLD TO ${stage.highestBidderName}`
                        : myStatus.didIWin
                          ? 'SOLD TO YOU!'
                          : 'SOLD!'}
                    </div>
                    {stage.highestBidderTeam && (
                      <div className="mt-2 inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-1 text-xs font-extrabold uppercase text-white">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: stage.highestBidderColor || '#10B981' }}
                        />
                        {stage.highestBidderTeam}
                      </div>
                    )}
                    <div className="mt-3 text-lg font-bold text-white">{activePlayer.name}</div>
                    <div className="mt-1 font-display text-4xl font-extrabold text-amber-400 tabular-nums-strict">
                      {formatCurrency(stage.currentBid, settings.currencyLabel)}
                    </div>
                  </div>
                </motion.div>
              )}

              {stage.status === 'unsold' && (
                <motion.div
                  initial={{ scale: 1.3, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
                >
                  <div className="rounded-3xl border-4 border-[#EF4444] bg-red-950/95 px-10 py-7 text-center shadow-glowUnsold">
                    <div className="font-geo text-5xl sm:text-6xl font-extrabold uppercase tracking-widest text-[#EF4444] leading-none">
                      UNSOLD
                    </div>
                    <div className="mt-2 text-sm font-semibold text-red-200">
                      {activePlayer.name} received no bids
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="grid gap-6 lg:grid-cols-12 flex-1 items-center my-auto">
              {/* Left: Player Info */}
              <div className="lg:col-span-7 flex flex-col justify-between gap-5">
                <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5">
                  <div className="flex flex-col items-center shrink-0">
                    <PlayerAvatar player={activePlayer} size="lg" className="sm:h-36 sm:w-36" />
                    {stage.bidCount > 0 && stage.highestBidderName && (
                      <div
                        data-keep-dark="true"
                        className="mt-2.5 inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-extrabold shadow-lg"
                        style={{
                          borderColor: stage.highestBidderColor || '#0DC0E8',
                          backgroundColor: 'rgba(7, 11, 20, 0.9)',
                          color: '#FFFFFF',
                        }}
                      >
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: stage.highestBidderColor || '#0DC0E8' }}
                        />
                        <span className="text-[10px] uppercase tracking-wider text-amber-300">
                          Highest:
                        </span>
                        <span className="truncate max-w-[160px]">{stage.highestBidderName}</span>
                      </div>
                    )}
                  </div>
                  <div className="flex-1 text-center sm:text-left">
                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 mb-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold uppercase ${ROLE_META[activePlayer.role].badgeClass}`}
                      >
                        {activePlayer.role}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/15 px-3 py-1 text-xs font-bold uppercase text-amber-300">
                        <Sparkles className="h-3 w-3" />
                        {activePlayer.tier}
                      </span>
                    </div>
                    <h2 className="font-geo text-4xl sm:text-5xl font-extrabold uppercase tracking-tight text-white leading-none">
                      {activePlayer.name}
                    </h2>
                  </div>
                </div>

                {/* Base Price */}
                <div className="inline-flex flex-col self-center sm:self-start rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-2.5">
                  <div className="text-[9px] font-bold uppercase text-amber-300">Base Price</div>
                  <div className="font-display text-xl font-extrabold text-white tabular-nums-strict">
                    {formatCurrency(activePlayer.basePrice, settings.currencyLabel)}
                  </div>
                </div>
              </div>

              {/* Right: Live Bid Display + Status + Controls */}
              <div className="lg:col-span-5 flex flex-col justify-between gap-4 rounded-2xl border border-white/10 bg-slate-950/80 p-5 sm:p-6">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-amber-400">
                      <Flame className="h-3.5 w-3.5" />
                      {stage.bidCount > 0 ? 'Current Highest Bid' : 'Base Price'}
                    </span>
                    <motion.div
                      key={stage.currentBid}
                      initial={{ y: 12, opacity: 0.5, scale: 0.96 }}
                      animate={{ y: 0, opacity: 1, scale: 1 }}
                      transition={{ type: 'spring', stiffness: 650, damping: 32 }}
                      className="font-display text-5xl font-extrabold text-white tabular-nums-strict leading-none mt-1"
                    >
                      {formatCurrency(stage.currentBid, settings.currencyLabel)}
                    </motion.div>
                    <div className="mt-2 text-xs text-slate-400">
                      Total Bids Placed: <strong className="text-white">{stage.bidCount}</strong>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1.5">
                    <span
                      className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-extrabold uppercase tracking-wider ${
                        stage.status === 'live'
                          ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                          : stage.status === 'paused'
                          ? 'border-amber-400/50 bg-amber-500/15 text-amber-300'
                          : stage.status === 'sold'
                          ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                          : stage.status === 'unsold'
                          ? 'border-red-400/50 bg-red-500/15 text-red-300'
                          : 'border-[#0DC0E8]/40 bg-[#0DC0E8]/15 text-[#0DC0E8]'
                      }`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${
                          stage.status === 'live'
                            ? 'bg-emerald-400 animate-ping'
                            : stage.status === 'paused'
                            ? 'bg-amber-400'
                            : 'bg-[#0DC0E8]'
                        }`}
                      />
                      {stage.status === 'live'
                        ? 'Live'
                        : stage.status === 'paused'
                        ? 'Paused'
                        : stage.status === 'waiting'
                        ? 'Ready'
                        : stage.status.toUpperCase()}
                    </span>
                  </div>
                </div>

                {/* Particular Captain's Live Max Bid Capacity Card */}
                <div
                  className={`grid grid-cols-2 gap-2.5 rounded-xl border p-3 ${
                    isOverBidLimit
                      ? 'border-red-500/45 bg-red-500/10'
                      : 'border-[#0DC0E8]/35 bg-[#0DC0E8]/10'
                  }`}
                >
                  <div>
                    <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                      Max Bid ({activeCategory})
                    </div>
                    <div
                      className={`font-display text-2xl font-black tabular-nums-strict ${
                        isOverBidLimit ? 'text-red-400' : 'text-[#0DC0E8]'
                      }`}
                    >
                      {isCategoryFull
                        ? 'Slot Full (₹0)'
                        : formatCurrency(maxBidAllowed, settings.currencyLabel)}
                    </div>
                  </div>
                  <div className="border-l border-white/10 pl-3 text-right">
                    <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                      Avail Bal • Req. Res
                    </div>
                    <div className="font-mono text-xs font-bold text-white tabular-nums-strict mt-0.5">
                      {formatCurrency(availableBalance, settings.currencyLabel)} • Res{' '}
                      {formatCurrency(reserveBalance, settings.currencyLabel)}
                    </div>
                    <div className="text-[10px] font-bold text-slate-400 tabular-nums-strict mt-0.5">
                      Boys {boysCount}/{myBudgetSummary.categories.Boys.slots} • Girls{' '}
                      {girlsCount}/{myBudgetSummary.categories.Girls.slots}
                    </div>
                  </div>
                </div>

                {/* Personal Status Badge */}
                {stage.status === 'waiting' ? (
                  <div className="flex items-center gap-2 rounded-xl border border-[#0DC0E8]/35 bg-[#0DC0E8]/10 px-4 py-3 text-xs font-bold text-[#0DC0E8]">
                    <Clock className="h-4 w-4 shrink-0" />
                    Bidding will open as soon as the Auctioneer opens the block.
                  </div>
                ) : stage.status === 'sold' ? (
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-500/45 bg-emerald-500/15 px-4 py-3 text-sm font-bold text-emerald-300">
                    <CheckCircle2 className="h-5 w-5 shrink-0" />
                    {myStatus.didIWin ? 'Won by your franchise!' : 'Lot closed — Player Sold'}
                  </div>
                ) : stage.status === 'unsold' ? (
                  <div className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/15 px-4 py-3 text-sm font-bold text-red-300">
                    <Ban className="h-5 w-5 shrink-0" />
                    Lot closed — Player Unsold
                  </div>
                ) : myStatus.isHighestBidder ? (
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-500/45 bg-emerald-500/15 px-4 py-3 text-sm font-bold text-emerald-300">
                    <CheckCircle2 className="h-5 w-5 shrink-0" />
                    You are the highest bidder!
                  </div>
                ) : isOverBidLimit ? (
                  <div className="flex items-center gap-2 rounded-xl border border-red-500/50 bg-red-500/15 px-4 py-3 text-sm font-bold text-red-300">
                    <Ban className="h-5 w-5 shrink-0" />
                    Blocked — Bid exceeded your Max Bid limit ({formatCurrency(maxBidAllowed, settings.currencyLabel)})
                  </div>
                ) : stage.bidCount > 0 ? (
                  <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-3 text-sm font-bold text-amber-300">
                    <Ban className="h-5 w-5 shrink-0" />
                    Outbid{stage.highestBidderName ? ` by ${stage.highestBidderName}` : ''} — Place a higher bid to take the lead
                  </div>
                ) : (
                  <div className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-xs font-semibold text-slate-300">
                    No bids yet. Be the first to open at{' '}
                    {formatCurrency(activePlayer.basePrice, settings.currencyLabel)}!
                  </div>
                )}

                {/* Bidding Controls */}
                <div className="space-y-2.5 border-t border-white/10 pt-3">
                  <button
                    type="button"
                    disabled={stage.status !== 'live' || myStatus.isHighestBidder || bidding || !profile.approved}
                    onClick={() => {
                      if (isOverBidLimit) {
                        setLimitModalOpen(true);
                        showToast(
                          `Can't bid more than Bid limit (${formatCurrency(maxBidAllowed, settings.currencyLabel)}).`,
                          'error'
                        );
                        return;
                      }
                      if (canPlaceQuickBid) {
                        void submitBidAmount(minNextBid);
                      }
                    }}
                    className={`w-full inline-flex items-center justify-center gap-2 rounded-xl py-3.5 font-geo text-base font-extrabold uppercase tracking-wide text-white active:scale-[0.98] disabled:opacity-35 disabled:shadow-none transition ${
                      isOverBidLimit
                        ? 'border border-red-500/60 bg-red-600/25 text-red-200 hover:bg-red-600/35'
                        : 'kpfs-gradient shadow-glowKpfs hover:brightness-110'
                    }`}
                  >
                    {isOverBidLimit ? <Ban className="h-5 w-5" /> : <Gavel className="h-5 w-5" />}
                    {isOverBidLimit
                      ? balancePlayers <= 0
                        ? 'Squad Full — Bidding Blocked'
                        : isCategoryFull
                          ? `${activeCategory} Slots Full — Blocked`
                          : `Blocked Above Limit (${formatCurrency(maxBidAllowed, settings.currencyLabel)})`
                      : stage.bidCount === 0
                        ? `Open Bid at ${formatCurrency(minNextBid, settings.currencyLabel)}`
                        : `Raise +${formatCurrency(nextIncrement, settings.currencyLabel)} → ${formatCurrency(minNextBid, settings.currencyLabel)}`}
                  </button>

                  <form onSubmit={handleCustomBidSubmit} className="flex gap-2">
                    <input
                      type="number"
                      min={minNextBid}
                      step={50}
                      disabled={stage.status !== 'live' || myStatus.isHighestBidder || isOverBidLimit}
                      placeholder={
                        isOverBidLimit
                          ? `Max Limit: ${formatCurrency(maxBidAllowed, settings.currencyLabel)}`
                          : `Custom ≥ ${formatCurrency(minNextBid, settings.currencyLabel)}`
                      }
                      value={customBid}
                      onChange={(e) => setCustomBid(e.target.value)}
                      className="flex-1 min-w-0 rounded-xl border border-white/15 bg-slate-900 px-3 py-2.5 text-sm font-semibold text-white placeholder:text-slate-500 disabled:opacity-40 focus:border-[#0DC0E8] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={
                        !customBid ||
                        stage.status !== 'live' ||
                        myStatus.isHighestBidder ||
                        isOverBidLimit ||
                        bidding
                      }
                      className="inline-flex items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-2.5 text-xs font-extrabold uppercase text-amber-300 hover:bg-amber-500/25 disabled:opacity-35 transition"
                    >
                      <Plus className="h-4 w-4" />
                      Bid
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  </form>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {/* Dedicated Clean White A4 Print / PDF Squad Report (visible only in @media print) */}
        <CaptainPrintableSquadReport
          profile={profile}
          settings={settings}
          wonPlayers={myWonPlayers}
          boysCount={boysCount}
          girlsCount={girlsCount}
          boysTarget={myBudgetSummary.categories.Boys.slots}
          girlsTarget={myBudgetSummary.categories.Girls.slots}
          reserveBalance={reserveBalance}
          availableBalance={availableBalance}
        />
      </main>

      {/* Captain Max Bid Limit Reached Pop-Up */}
      <AnimatePresence>
        {limitModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.8, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ type: 'spring', stiffness: 360, damping: 24 }}
              data-keep-dark="true"
              className="relative w-full max-w-md rounded-3xl border-2 border-red-500/60 bg-[#0B111E]/95 p-7 text-center shadow-[0_30px_90px_rgba(0,0,0,0.75)]"
            >
              <button
                type="button"
                onClick={() => setLimitModalOpen(false)}
                aria-label="Close bid limit alert"
                className="absolute right-4 top-4 rounded-full border border-white/15 bg-white/5 p-1.5 text-slate-300 hover:text-white transition"
              >
                <X className="h-4 w-4" />
              </button>

              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-red-500/45 bg-red-600/20 text-red-400">
                <Ban className="h-7 w-7" />
              </div>

              <h3 className="font-display text-2xl sm:text-3xl font-black uppercase tracking-wide text-white">
                Can&apos;t Bid More Than Bid Limit
              </h3>
              <p className="mt-2 text-sm text-slate-300">
                {balancePlayers <= 0
                  ? `You have filled all ${myBudgetSummary.squadSize} player slots in your squad.`
                  : isCategoryFull
                    ? `You have already filled all ${myBudgetSummary.categories[activeCategory].slots} ${activeCategory} slots.`
                    : `Live bid (${formatCurrency(minNextBid, settings.currencyLabel)}) exceeds your ${activeCategory} Max Bid Limit of ${formatCurrency(maxBidAllowed, settings.currencyLabel)} (after reserving ${formatCurrency(reserveBalance, settings.currencyLabel)} for remaining unfilled slots).`}
              </p>

              <button
                type="button"
                onClick={() => setLimitModalOpen(false)}
                className="mt-6 inline-flex w-full items-center justify-center rounded-2xl bg-red-600 px-6 py-3 text-sm font-black uppercase tracking-wider text-white shadow-lg transition hover:bg-red-500"
              >
                OK, Got It
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
