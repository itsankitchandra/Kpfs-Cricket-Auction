import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import confetti from 'canvas-confetti';
import {
  Activity,
  Ban,
  Check,
  Dices,
  Flame,
  Gavel,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Send,
  Sparkles,
  Undo2,
  UserCheck,
} from 'lucide-react';
import { AdminSnapshot, LobbyReadiness } from '../../types/auction';
import { auctionBackend } from '../../services/backend';
import { useToast } from '../../context/ToastContext';
import { PlayerAvatar } from '../../components/PlayerAvatar';
import { CaptainLobbyStatusCard } from '../../components/CaptainLobbyStatusCard';
import { HighestBidCenterPop } from '../../components/HighestBidCenterPop';
import { ROLE_META, formatCurrency } from '../../utils/formatters';
import {
  calculateBidderMaxBid,
  computeMinimumNextBid,
  getIncrementForBid,
} from '../../utils/auctionLogic';
import { soundEngine } from '../../utils/sound';

interface AdminStageTabProps {
  snapshot: AdminSnapshot;
  readiness?: LobbyReadiness;
  realtimeOnlineIds?: string[];
  soundEnabled: boolean;
  onRefresh: () => Promise<void>;
}

export const AdminStageTab: React.FC<AdminStageTabProps> = ({
  snapshot,
  readiness,
  realtimeOnlineIds = [],
  soundEnabled,
  onRefresh,
}) => {
  const { showToast } = useToast();
  const { settings, stage, players, profiles, bids } = snapshot;

  const availablePlayers = useMemo(
    () => players.filter((p) => p.status === 'available'),
    [players]
  );

  const eligiblePoolCount = useMemo(
    () => players.filter((p) => p.status === 'available' || p.status === 'unsold').length,
    [players]
  );

  const bidders = useMemo(() => profiles.filter((p) => p.role === 'user'), [profiles]);

  const [selectedPlayerId, setSelectedPlayerId] = useState<string>('');
  const [busy, setBusy] = useState(false);

  const prevStatusRef = useRef(stage.status);
  const prevBidRef = useRef(stage.currentBid);
  const prevPlayerAudioRef = useRef<string | null>(stage.activePlayerId);

  useEffect(() => {
    if (!selectedPlayerId && availablePlayers.length > 0) {
      setSelectedPlayerId(availablePlayers[0].id);
    } else if (
      selectedPlayerId &&
      !availablePlayers.some((p) => p.id === selectedPlayerId) &&
      availablePlayers.length > 0
    ) {
      setSelectedPlayerId(availablePlayers[0].id);
    }
  }, [availablePlayers, selectedPlayerId]);

  const activePlayer = useMemo(
    () => players.find((p) => p.id === stage.activePlayerId) ?? null,
    [players, stage.activePlayerId]
  );

  const profileMap = useMemo(() => new Map(profiles.map((u) => [u.id, u])), [profiles]);
  const highestBidder = stage.highestBidderId ? profileMap.get(stage.highestBidderId) : undefined;

  const activePlayerBids = useMemo(
    () =>
      stage.activePlayerId
        ? bids
            .filter((b) => b.playerId === stage.activePlayerId)
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        : [],
    [bids, stage.activePlayerId]
  );

  useEffect(() => {
    if (stage.activePlayerId !== prevPlayerAudioRef.current) {
      prevPlayerAudioRef.current = stage.activePlayerId;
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
        particleCount: 95,
        spread: 80,
        origin: { y: 0.55 },
        colors: [highestBidder?.teamColor ?? '#10B981', '#F59E0B', '#0DC0E8', '#FFFFFF'],
      });
    } else if (stage.status === 'unsold' && prevStatusRef.current !== 'unsold') {
      soundEngine.playUnsoldTone(soundEnabled);
    }
    prevStatusRef.current = stage.status;
  }, [stage.activePlayerId, stage.status, stage.currentBid, soundEnabled, highestBidder?.teamColor]);

  const runAction = async (fn: () => Promise<void>, successMsg?: string) => {
    setBusy(true);
    try {
      await fn();
      await onRefresh();
      if (successMsg) showToast(successMsg, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const nextIncrement = getIncrementForBid(stage.currentBid, settings.slabs);
  const minNextBid = computeMinimumNextBid(stage, activePlayer, settings);

  return (
    <div className="space-y-4">
      {readiness && (
        <CaptainLobbyStatusCard readiness={readiness} realtimeOnlineIds={realtimeOnlineIds} />
      )}

      <div className="grid gap-5 lg:grid-cols-12 items-stretch">
        {/* LEFT: Stage Command Center */}
      <div className="lg:col-span-8 flex flex-col gap-4">
        {/* Stage Lot Bar (Roulette handled by Divya; manual override kept minimal) */}
        <div className="glass-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-1 min-w-[230px]">
            <select
              value={selectedPlayerId}
              onChange={(e) => setSelectedPlayerId(e.target.value)}
              className="flex-1 min-w-0 rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm font-semibold text-white focus:border-[#0DC0E8] focus:outline-none"
            >
              {availablePlayers.length === 0 ? (
                <option value="">No available players remaining</option>
              ) : (
                availablePlayers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.role} • {p.tier} • {formatCurrency(p.basePrice, settings.currencyLabel)})
                  </option>
                ))
              )}
            </select>

            <button
              type="button"
              disabled={!selectedPlayerId || busy}
              onClick={() =>
                void runAction(
                  () => auctionBackend.pushPlayerLive(selectedPlayerId, true),
                  'Player opened live for bidding.'
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl kpfs-gradient px-4 py-2 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110 disabled:opacity-40 shrink-0"
            >
              <Send className="h-3.5 w-3.5" />
              Push Live
            </button>
          </div>

          <button
            type="button"
            disabled={busy || eligiblePoolCount === 0}
            onClick={() =>
              void runAction(
                () => auctionBackend.cueRouletteSpin(),
                'Spin prompt sent to Roulette Handler!'
              )
            }
            data-keep-dark="true"
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/60 bg-gradient-to-r from-red-600 via-zinc-900 to-red-600 px-5 py-2 text-xs font-extrabold uppercase tracking-wider text-white shadow-md hover:brightness-110 disabled:opacity-45"
          >
            <Dices className="h-3.5 w-3.5 text-amber-300" />
            Spin
          </button>
        </div>

        {/* Active Spotlight Stage */}
        {!activePlayer ? (
          <div className="glass-card rounded-3xl p-10 sm:p-12 text-center">
            <Radio className="mx-auto h-11 w-11 text-[#0DC0E8] mb-3 animate-pulse" />
            <h3 className="font-geo text-2xl font-extrabold text-white">
              Waiting for Divya&apos;s Roulette Spin
            </h3>
            <p className="mt-1.5 text-sm text-slate-400 max-w-md mx-auto">
              Once all Captains are online, Divya Shinde spins the Roulette wheel and the selected player opens live for bidding.
            </p>
          </div>
        ) : (
          <motion.div
            key={activePlayer.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.15 }}
            className="glass-card relative overflow-hidden rounded-3xl p-5 sm:p-6 shadow-2xl"
          >
            <HighestBidCenterPop
              status={stage.status}
              bidCount={stage.bidCount}
              currentBid={stage.currentBid}
              highestBidderName={highestBidder?.displayName || stage.highestBidderName}
              highestBidderTeam={highestBidder?.teamName || stage.highestBidderTeam}
              highestBidderColor={highestBidder?.teamColor || stage.highestBidderColor}
              currency={settings.currencyLabel}
            />
            <div className="absolute inset-x-0 top-0 h-1.5 kpfs-gradient" />

            <AnimatePresence>
              {stage.status === 'sold' && (
                <motion.div
                  initial={{ scale: 1.4, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4"
                >
                  <div className="rounded-3xl border-4 border-[#10B981] bg-slate-950/95 px-8 py-6 text-center shadow-glowSold">
                    <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-widest text-emerald-300 mb-1">
                      <Check className="h-4 w-4 stroke-[3]" /> Hammer Down
                    </div>
                    <div className="font-geo text-5xl sm:text-6xl font-extrabold uppercase text-[#10B981] leading-none">
                      SOLD TO {highestBidder?.displayName || stage.highestBidderName || 'Winner'}
                    </div>
                    <div className="mt-3 text-xl font-bold text-white">
                      {activePlayer.name} →{' '}
                      <span className="text-amber-400">
                        {highestBidder
                          ? `${highestBidder.teamName} (${highestBidder.displayName})`
                          : stage.highestBidderTeam || 'Winner'}
                      </span>
                    </div>
                    <div className="mt-1 font-display text-3xl font-extrabold text-emerald-300 tabular-nums-strict">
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
                  className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4"
                >
                  <div className="rounded-3xl border-4 border-[#EF4444] bg-red-950/95 px-10 py-6 text-center shadow-glowUnsold">
                    <div className="font-geo text-6xl font-extrabold uppercase tracking-widest text-[#EF4444] leading-none">
                      UNSOLD
                    </div>
                    <div className="mt-2 text-sm font-semibold text-red-200">
                      {activePlayer.name} marked Unsold
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="grid gap-5 md:grid-cols-12 items-stretch">
              <div className="md:col-span-7 flex flex-col justify-between gap-5">
                <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4">
                  <div className="flex flex-col items-center shrink-0">
                    <PlayerAvatar player={activePlayer} size="lg" className="sm:h-32 sm:w-32" />
                    {stage.bidCount > 0 && (highestBidder?.displayName || stage.highestBidderName) && (
                      <div
                        data-keep-dark="true"
                        className="mt-2 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-extrabold shadow"
                        style={{
                          borderColor: highestBidder?.teamColor || stage.highestBidderColor || '#0DC0E8',
                          backgroundColor: 'rgba(7, 11, 20, 0.9)',
                          color: '#FFFFFF',
                        }}
                      >
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{
                            backgroundColor:
                              highestBidder?.teamColor || stage.highestBidderColor || '#0DC0E8',
                          }}
                        />
                        <span className="text-[10px] uppercase tracking-wider text-amber-300">
                          Highest:
                        </span>
                        <span className="truncate max-w-[140px]">
                          {highestBidder?.displayName || stage.highestBidderName}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="flex-1 text-center sm:text-left">
                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 mb-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold uppercase ${ROLE_META[activePlayer.role].badgeClass}`}
                      >
                        {activePlayer.role}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/15 px-2.5 py-0.5 text-xs font-bold uppercase text-amber-300">
                        <Sparkles className="h-3 w-3" />
                        {activePlayer.tier}
                      </span>
                    </div>
                    <h2 className="font-geo text-3xl sm:text-4xl font-extrabold uppercase text-white leading-none">
                      {activePlayer.name}
                    </h2>
                    <p className="mt-1.5 text-xs text-slate-400">
                      {activePlayer.country || 'India'} • Stage:{' '}
                      <strong className="uppercase text-[#0DC0E8]">{stage.status}</strong>
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-2.5 py-2">
                    <div className="text-[9px] font-bold uppercase text-amber-300">Base</div>
                    <div className="font-display text-lg font-extrabold text-white tabular-nums-strict">
                      {formatCurrency(activePlayer.basePrice, settings.currencyLabel)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-2">
                    <div className="text-[9px] font-bold uppercase text-slate-400">Matches</div>
                    <div className="font-display text-lg font-bold text-white tabular-nums-strict">
                      {activePlayer.stats.matches}
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-2">
                    <div className="text-[9px] font-bold uppercase text-slate-400">Runs</div>
                    <div className="font-display text-lg font-bold text-white tabular-nums-strict">
                      {activePlayer.stats.runs}
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-2">
                    <div className="text-[9px] font-bold uppercase text-slate-400">Wickets</div>
                    <div className="font-display text-lg font-bold text-white tabular-nums-strict">
                      {activePlayer.stats.wickets}
                    </div>
                  </div>
                  <div className="col-span-2 sm:col-span-1 rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-2">
                    <div className="text-[9px] font-bold uppercase text-slate-400">
                      {activePlayer.role === 'Bowler' ? 'Econ' : 'S/R'}
                    </div>
                    <div className="font-display text-lg font-bold text-white tabular-nums-strict">
                      {activePlayer.role === 'Bowler'
                        ? activePlayer.stats.economy || '-'
                        : activePlayer.stats.strikeRate || '-'}
                    </div>
                  </div>
                </div>
              </div>

              <div className="md:col-span-5 flex flex-col gap-3.5 rounded-2xl border border-white/10 bg-slate-950/80 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-amber-400">
                      <Flame className="h-3.5 w-3.5" />
                      {stage.bidCount > 0 ? 'Highest Bid' : 'Base Price'}
                    </span>
                    <div className="font-display text-4xl xl:text-5xl font-extrabold text-white tabular-nums-strict leading-none mt-1">
                      {formatCurrency(stage.currentBid, settings.currencyLabel)}
                    </div>
                    <div className="mt-1 text-xs text-slate-400">
                      Next:{' '}
                      <strong className="text-[#0DC0E8]">
                        +{formatCurrency(nextIncrement, settings.currencyLabel)}
                      </strong>{' '}
                      • {stage.bidCount} bid(s)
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

                <div
                  className="rounded-xl border p-3"
                  style={{
                    borderColor: highestBidder ? `${highestBidder.teamColor}70` : 'rgba(255,255,255,0.08)',
                    background: highestBidder
                      ? `linear-gradient(120deg, ${highestBidder.teamColor}25, rgba(15,23,42,0.9))`
                      : 'rgba(255,255,255,0.03)',
                  }}
                >
                  {highestBidder ? (
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                          <UserCheck className="h-3.5 w-3.5" />
                          Highest Bidder
                        </div>
                        <div className="truncate font-geo text-base font-extrabold text-white mt-0.5">
                          {highestBidder.teamName}
                        </div>
                        <div className="text-[11px] text-slate-300">
                          {highestBidder.displayName} • Purse:{' '}
                          <strong className="text-emerald-300">
                            {formatCurrency(highestBidder.remainingPurse, settings.currencyLabel)}
                          </strong>
                        </div>
                      </div>
                      <span
                        className="shrink-0 rounded-lg px-2 py-1 font-display text-xs font-extrabold text-white"
                        style={{ backgroundColor: highestBidder.teamColor }}
                      >
                        {highestBidder.teamCode}
                      </span>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-400 py-1">No bids placed yet on this lot.</div>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {/* Auctioneer Timer & Override Controls */}
        <div className="glass-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {stage.status === 'waiting' && (
              <button
                type="button"
                disabled={!activePlayer || busy}
                onClick={() =>
                  void runAction(() => auctionBackend.startBidding(), 'Bidding is now OPEN for captains!')
                }
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#10B981] to-teal-500 px-5 py-2.5 font-geo text-sm font-extrabold uppercase tracking-wider text-slate-950 shadow-glowSold hover:brightness-110 disabled:opacity-40"
              >
                <Play className="h-4 w-4 fill-current" />
                Open Bidding
              </button>
            )}

            {stage.status === 'live' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runAction(() => auctionBackend.pauseBidding(), 'Bidding paused.')
                }
                className="inline-flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-2.5 text-xs font-extrabold uppercase text-amber-300 hover:bg-amber-500/25"
              >
                <Pause className="h-4 w-4" />
                Pause
              </button>
            )}

            {stage.status === 'paused' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runAction(() => auctionBackend.resumeBidding(), 'Bidding resumed!')
                }
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-extrabold uppercase text-slate-950 hover:bg-emerald-400"
              >
                <Play className="h-4 w-4 fill-current" />
                Resume
              </button>
            )}

            <button
              type="button"
              disabled={
                !activePlayer ||
                (stage.status !== 'live' && stage.status !== 'paused') ||
                stage.bidCount === 0 ||
                busy
              }
              onClick={() =>
                void runAction(() => auctionBackend.undoLastBid(), 'Reverted last bid.')
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-xs font-bold text-slate-200 hover:bg-white/10 disabled:opacity-35"
            >
              <Undo2 className="h-4 w-4 text-[#0DC0E8]" />
              Undo
            </button>

            <button
              type="button"
              disabled={
                !activePlayer ||
                stage.status === 'sold' ||
                stage.status === 'unsold' ||
                stage.bidCount === 0 ||
                busy
              }
              onClick={() => void runAction(() => auctionBackend.markVerdictNow('sold'))}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2.5 text-xs font-extrabold uppercase text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-35"
            >
              <Gavel className="h-4 w-4" />
              Mark SOLD
            </button>

            <button
              type="button"
              disabled={!activePlayer || stage.status === 'sold' || stage.status === 'unsold' || busy}
              onClick={() => void runAction(() => auctionBackend.markVerdictNow('unsold'))}
              className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/15 px-3.5 py-2.5 text-xs font-extrabold uppercase text-red-300 hover:bg-red-500/25 disabled:opacity-35"
            >
              <Ban className="h-4 w-4" />
              Mark UNSOLD
            </button>

            {activePlayer && stage.status !== 'sold' && stage.status !== 'unsold' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runAction(
                    () => auctionBackend.requestNextRoulette(true),
                    'Marked Unsold & opened Roulette for Divya!'
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/45 bg-amber-500/15 px-3.5 py-2.5 text-xs font-extrabold uppercase text-amber-300 hover:bg-amber-500/25 disabled:opacity-35"
                title="No bids? Mark Unsold and send back to Divya's Roulette"
              >
                <Dices className="h-4 w-4" />
                Next (Unsold &rarr; Roulette)
              </button>
            )}

            {(stage.status === 'sold' || stage.status === 'unsold') && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runAction(
                    () => auctionBackend.requestNextRoulette(false),
                    'Stage cleared! Roulette ready for next spin.'
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl kpfs-gradient px-4 py-2.5 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110 disabled:opacity-40"
              >
                <Dices className="h-4 w-4" />
                Next Lot &rarr; Open Roulette
              </button>
            )}
          </div>
        </div>
      </div>

      {/* RIGHT: Host Floor Team Paddles + Live Bid Feed (Admin Only) */}
      <div className="lg:col-span-4 flex flex-col gap-4">
        {/* Host Floor Team Paddles */}
        <div className="glass-card rounded-2xl p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <div>
              <h3 className="font-geo text-sm font-extrabold uppercase text-white">
                Host Floor Team Paddles
              </h3>
              <p className="text-[11px] text-slate-400">
                Log floor bids directly or let teams bid remotely
              </p>
            </div>
          </div>

          <div className="space-y-2">
            {bidders.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/15 bg-white/[0.02] p-5 text-center text-xs text-slate-400">
                No Captains invited yet. Upload your Captain Excel in <strong>Teams &amp; Purses</strong>.
              </div>
            ) : (
              bidders.map((team) => {
                const activeCat = activePlayer?.category ?? 'Boys';
                const {
                  summary: catSum,
                  squadCount,
                  maxBidAllowed,
                  boysCount,
                  girlsCount,
                  isCategoryFull,
                  reserveBalance,
                } = calculateBidderMaxBid(team, players, settings, activeCat);
                const isLeading = stage.highestBidderId === team.id;
                const canFloorBid =
                  Boolean(activePlayer) &&
                  ['waiting', 'live', 'paused'].includes(stage.status) &&
                  !isLeading &&
                  squadCount < catSum.squadSize &&
                  !isCategoryFull &&
                  minNextBid <= maxBidAllowed &&
                  !busy;

                return (
                  <button
                    key={team.id}
                    type="button"
                    disabled={!canFloorBid}
                    onClick={() =>
                      void runAction(async () => {
                        const res = await auctionBackend.placeBidForTeam(team.id, minNextBid);
                        if (!res.ok) throw new Error(res.error);
                      })
                    }
                    className={`w-full flex items-center justify-between gap-2 rounded-xl border p-2.5 text-left transition ${
                      isLeading
                        ? 'border-emerald-400/70 bg-emerald-500/15'
                        : canFloorBid
                          ? 'border-white/10 bg-white/[0.04] hover:border-[#0DC0E8]/50 hover:bg-white/[0.08]'
                          : 'border-white/5 bg-slate-950/50 opacity-50 cursor-not-allowed'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-display text-xs font-extrabold text-white"
                        style={{ backgroundColor: team.teamColor }}
                      >
                        {team.teamCode}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-white">{team.teamName}</div>
                        <div className="text-[10px] text-slate-400 tabular-nums-strict">
                          Bal: {formatCurrency(team.remainingPurse, settings.currencyLabel)} • Res:{' '}
                          {formatCurrency(reserveBalance, settings.currencyLabel)} • Max({activeCat}):{' '}
                          {isCategoryFull ? 'Full' : formatCurrency(maxBidAllowed, settings.currencyLabel)}
                        </div>
                        <div className="text-[9px] text-slate-500 tabular-nums-strict">
                          Boys {boysCount}/{catSum.categories.Boys.slots} • Girls {girlsCount}/
                          {catSum.categories.Girls.slots} ({squadCount}/{catSum.squadSize})
                        </div>
                      </div>
                    </div>
                    <span
                      className="shrink-0 rounded-lg px-2.5 py-1 font-display text-xs font-extrabold text-white"
                      style={{ backgroundColor: isLeading ? '#10B981' : team.teamColor }}
                    >
                      {isLeading
                        ? 'LEADING'
                        : activePlayer
                          ? formatCurrency(minNextBid, settings.currencyLabel)
                          : '—'}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Live Bid Feed (Admin Only) */}
        <div className="glass-card rounded-2xl p-4 flex-1 flex flex-col">
          <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2.5">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-[#0DC0E8]" />
              <h3 className="font-geo text-sm font-extrabold uppercase text-white">
                Live Bid Feed
              </h3>
            </div>
            <RotateCcw
              onClick={() => void onRefresh()}
              className="h-3.5 w-3.5 text-slate-400 hover:text-white cursor-pointer"
            />
          </div>

          {activePlayerBids.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500">
              Bids will stream here in real time.
            </div>
          ) : (
            <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
              {activePlayerBids.map((bid, idx) => {
                const bidder = profileMap.get(bid.userId);
                return (
                  <div
                    key={bid.id}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
                      idx === 0
                        ? 'border-emerald-500/45 bg-emerald-500/12'
                        : 'border-white/10 bg-white/[0.03]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-white">
                        {bidder ? bidder.teamName : 'Team'}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {new Date(bid.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </div>
                    </div>
                    <span className="font-display text-base font-extrabold text-emerald-300 tabular-nums-strict">
                      {formatCurrency(bid.amount, settings.currencyLabel)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
      </div>
    </div>
  );
};
