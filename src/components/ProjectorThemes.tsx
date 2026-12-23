import React from 'react';
import { motion } from 'framer-motion';
import { Coins, Sparkles, Trophy } from 'lucide-react';
import { AuctionThemeId, PublicBroadcastSnapshot } from '../types/auction';
import { PlayerAvatar } from './PlayerAvatar';
import { HighestBidCenterPop } from './HighestBidCenterPop';
import { formatCurrency } from '../utils/formatters';

interface ProjectorStageViewProps {
  theme: AuctionThemeId;
  snapshot: PublicBroadcastSnapshot;
  soundEnabled?: boolean;
  isPreview?: boolean;
}

export const ProjectorStageView: React.FC<ProjectorStageViewProps> = ({
  theme,
  snapshot,
  soundEnabled: _soundEnabled = true,
  isPreview = false,
}) => {
  const { settings, stage, activePlayer, counts, teams } = snapshot;

  const soldWinningTeam =
    stage.status === 'sold' && activePlayer?.soldToUserId
      ? teams.find((t) => t.id === activePlayer.soldToUserId) ?? null
      : null;

  const liveStageBadge = !isPreview ? (
    <span
      className={`inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-extrabold uppercase tracking-wider shadow-lg ${
        stage.status === 'live'
          ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
          : stage.status === 'paused'
          ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
          : 'border-white/25 bg-white/10 text-white'
      }`}
    >
      <span
        className={`h-2.5 w-2.5 rounded-full ${
          stage.status === 'live'
            ? 'bg-emerald-400 animate-ping'
            : stage.status === 'paused'
            ? 'bg-amber-400'
            : 'bg-sky-400'
        }`}
      />
      {stage.status === 'live'
        ? 'Live Bidding'
        : stage.status === 'paused'
        ? 'Paused'
        : stage.status === 'waiting'
        ? 'On Block'
        : stage.status.toUpperCase()}
    </span>
  ) : null;

  if (!activePlayer) {
    const idleThemeStyles: Record<
      AuctionThemeId,
      { background: string; border: string; icon: string }
    > = {
      classic: {
        background:
          'radial-gradient(ellipse 80% 55% at 50% 0%, rgba(56, 81, 161, 0.72) 0%, #0A1530 52%, rgba(4, 217, 157, 0.16) 100%), linear-gradient(155deg, #09132B 0%, #060A14 100%)',
        border: 'border-[#0DC0E8]/40',
        icon: 'text-[#0DC0E8]',
      },
      royal: {
        background: 'linear-gradient(135deg, #2E1065 0%, #4C1D95 48%, #1E1B4B 100%)',
        border: 'border-purple-400/40',
        icon: 'text-amber-300',
      },
      premier: {
        background: 'linear-gradient(125deg, #701A75 0%, #A21CAF 45%, #3B0764 100%)',
        border: 'border-fuchsia-400/45',
        icon: 'text-pink-200',
      },
      neon: {
        background: 'radial-gradient(circle at 50% 20%, #06182A 0%, #04070E 70%)',
        border: 'border-[#0DC0E8]/60',
        icon: 'text-[#0DC0E8]',
      },
      elite: {
        background: 'linear-gradient(160deg, #0B132B 0%, #1C2541 100%)',
        border: 'border-slate-500/45',
        icon: 'text-amber-400',
      },
    };
    const s = idleThemeStyles[theme];
    return (
      <div
        data-keep-dark="true"
        className={`flex flex-col items-center justify-center rounded-3xl border ${s.border} p-12 text-center min-h-[420px] shadow-2xl`}
        style={{ background: s.background }}
      >
        <Trophy className={`h-14 w-14 ${s.icon} mb-4 animate-pulse`} />
        <h2 className="font-geo text-3xl sm:text-4xl font-extrabold uppercase text-white">
          {settings.auctionName}
        </h2>
        <p className="mt-2 text-sm text-slate-200">
          Waiting for Roulette Handler to deal the next player...
        </p>
      </div>
    );
  }

  const soldWinnerCaptain =
    stage.highestBidderName ||
    soldWinningTeam?.captainName ||
    soldWinningTeam?.teamName ||
    'Captain';
  const soldWinnerTeam = soldWinningTeam?.teamName || stage.highestBidderTeam || null;

  const underPhotoBidderBadge =
    stage.bidCount > 0 && stage.highestBidderName ? (
      <div
        className="mt-2.5 inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-extrabold shadow-lg backdrop-blur-md"
        style={{
          borderColor: stage.highestBidderColor || '#0DC0E8',
          backgroundColor: 'rgba(7, 11, 20, 0.9)',
          color: '#FFFFFF',
        }}
      >
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: stage.highestBidderColor || '#0DC0E8' }}
        />
        <span className="text-[10px] uppercase tracking-wider text-amber-300">Highest:</span>
        <span className="truncate max-w-[175px]">{stage.highestBidderName}</span>
      </div>
    ) : null;

  const verdictOverlay =
    stage.status === 'sold' || stage.status === 'unsold' ? (
      <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-black/65 backdrop-blur-[2px]">
        <motion.div
          initial={{ scale: 1.4, opacity: 0, rotate: -10 }}
          animate={{ scale: 1, opacity: 1, rotate: -6 }}
          className={`rounded-2xl border-4 px-10 py-5 text-center shadow-2xl ${
            stage.status === 'sold'
              ? 'border-emerald-400 bg-emerald-950/95'
              : 'border-red-500 bg-red-950/95'
          }`}
        >
          <div
            className={`font-display text-5xl sm:text-6xl font-extrabold uppercase tracking-wider leading-none ${
              stage.status === 'sold' ? 'text-emerald-400' : 'text-red-400'
            }`}
          >
            {stage.status === 'sold' ? `SOLD TO ${soldWinnerCaptain}` : 'UNSOLD'}
          </div>
          {stage.status === 'sold' && (
            <div className="mt-2 space-y-1">
              <div className="font-display text-3xl font-bold text-amber-300 tabular-nums-strict">
                {formatCurrency(stage.currentBid, settings.currencyLabel)}
              </div>
              {soldWinnerTeam && (
                <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-1 text-sm font-extrabold uppercase text-white">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: soldWinningTeam?.teamColor || stage.highestBidderColor || '#10B981' }}
                  />
                  {soldWinnerTeam}
                </div>
              )}
            </div>
          )}
        </motion.div>
      </div>
    ) : null;

  const statusPills = (
    <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold uppercase">
      <span className="rounded-full bg-emerald-600 px-3 py-1 text-white shadow">
        Sold {counts.sold}
      </span>
      <span className="rounded-full bg-red-600 px-3 py-1 text-white shadow">
        UnSold {counts.unsold}
      </span>
      <span className="rounded-full bg-amber-500 px-3 py-1 text-slate-950 shadow">
        Available {counts.available}
      </span>
    </div>
  );

  // Helper wraps selected theme cleanly with Team Purses Bar
  const wrapWithBars = (themeCard: React.ReactNode) => (
    <div data-keep-dark="true" className={!isPreview ? 'flex-1 flex flex-col min-h-0' : undefined}>
      {!isPreview && (
        <HighestBidCenterPop
          status={stage.status}
          bidCount={stage.bidCount}
          currentBid={stage.currentBid}
          highestBidderName={stage.highestBidderName}
          highestBidderTeam={stage.highestBidderTeam}
          highestBidderColor={stage.highestBidderColor}
          currency={settings.currencyLabel}
        />
      )}
      {themeCard}
    </div>
  );

  const lotNumber = Math.max(1, counts.total - counts.available + 1);

  const themeTopStrip = (accentClass = 'text-[#FFD21F]') => (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-white/15 pb-3">
      <div className="flex items-center gap-2.5">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/35 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-white">
          <Trophy className={`h-3.5 w-3.5 ${accentClass}`} />
          {settings.auctionName}
        </span>
        <span className="rounded-full bg-white/10 px-2.5 py-0.5 font-mono text-[11px] font-bold text-slate-200">
          Lot #{lotNumber}
        </span>
      </div>
      <div className="flex items-center gap-2">{liveStageBadge}</div>
    </div>
  );

  // 1. CLASSIC THEME (Official KPFS Royal Blue, Cyan & Mint broadcast ribbons & spotlight coin)
  if (theme === 'classic') {
    const classicStatusPills = (
      <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold uppercase">
        <span className="rounded-full bg-[#58B646] px-3 py-1 text-white shadow">
          Sold {counts.sold}
        </span>
        <span className="rounded-full bg-red-600 px-3 py-1 text-white shadow">
          UnSold {counts.unsold}
        </span>
        <span className="rounded-full bg-[#0DC0E8] px-3 py-1 text-[#060A14] shadow">
          Available {counts.available}
        </span>
      </div>
    );

    return wrapWithBars(
      <div
        className={`relative overflow-hidden rounded-3xl border border-[#0DC0E8]/40 shadow-2xl ${
          isPreview ? 'p-5' : 'p-6 sm:p-8 flex-1 min-h-[420px]'
        } flex flex-col justify-between`}
        style={{
          background:
            'radial-gradient(ellipse 80% 55% at 50% 0%, rgba(56, 81, 161, 0.72) 0%, #0A1530 52%, rgba(4, 217, 157, 0.16) 100%), linear-gradient(155deg, #09132B 0%, #060A14 100%)',
        }}
      >
        {verdictOverlay}
        {themeTopStrip('text-[#0DC0E8]')}

        {/* Top Player Row: Circular Portrait + 3 Skewed KPFS Ribbons + Bid Coin */}
        <div className="grid gap-6 lg:grid-cols-12 items-center my-auto py-2">
          <div className="lg:col-span-8 flex flex-col sm:flex-row items-center gap-5">
            <div className="flex flex-col items-center shrink-0">
              <div className="relative shrink-0">
                <div className="rounded-full p-1.5 bg-gradient-to-br from-[#3851A1] via-[#0DC0E8] to-[#04D99D] shadow-[0_0_38px_rgba(13,192,232,0.42)]">
                  <PlayerAvatar
                    player={activePlayer}
                    size="lg"
                    className="rounded-full !h-36 !w-36 sm:!h-44 sm:!w-44 border-4 border-[#060A14]"
                  />
                </div>
                <span className="absolute -top-1 -left-1 flex h-10 w-10 items-center justify-center rounded-full border-2 border-white bg-gradient-to-br from-[#3851A1] to-[#0DC0E8] font-display text-lg font-extrabold text-white shadow-lg">
                  #{lotNumber}
                </span>
              </div>
              {underPhotoBidderBadge}
            </div>

            <div className="flex-1 w-full space-y-2.5">
              <div className="-skew-x-12 bg-gradient-to-r from-[#0DC0E8] via-[#2CE0F0] to-[#04D99D] px-5 py-2.5 shadow-[0_10px_28px_rgba(13,192,232,0.28)] border-l-8 border-[#3851A1]">
                <div className="skew-x-12 font-display text-3xl sm:text-5xl font-extrabold uppercase tracking-wide text-[#060A14] leading-none">
                  {activePlayer.name}
                </div>
              </div>

              <div className="-skew-x-12 bg-gradient-to-r from-[#2AD3EE] to-[#4CE8BE] px-5 py-1.5 shadow border-l-8 border-[#3851A1] w-11/12">
                <div className="skew-x-12 font-geo text-sm sm:text-base font-extrabold uppercase text-[#060A14]">
                  {activePlayer.tier} • Base{' '}
                  {formatCurrency(activePlayer.basePrice, settings.currencyLabel)}
                </div>
              </div>

              <div className="-skew-x-12 bg-gradient-to-r from-[#04D99D] to-[#58B646] px-5 py-1.5 shadow border-l-8 border-[#3851A1] w-9/12">
                <div className="skew-x-12 font-geo text-sm sm:text-base font-extrabold uppercase text-[#060A14]">
                  {activePlayer.role}
                </div>
              </div>
            </div>
          </div>

          {/* Right: KPFS Coin + Current Bid */}
          <div className="lg:col-span-4 flex flex-col items-center lg:items-end gap-3">
            <div className="flex items-center gap-3.5 rounded-2xl border-2 border-[#0DC0E8]/70 bg-[#060E20]/95 px-5 py-4 shadow-[0_18px_45px_rgba(13,192,232,0.22)]">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full kpfs-gradient text-white shadow-glowKpfs">
                <Coins className="h-8 w-8 stroke-[2.5]" />
              </div>
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-widest text-[#0DC0E8]">
                  {stage.bidCount > 0 ? 'Current Bid' : 'Base Price'}
                </div>
                <div className="font-display text-4xl sm:text-5xl font-extrabold text-white tabular-nums-strict leading-none">
                  {formatCurrency(stage.currentBid, settings.currencyLabel)}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Sold/Unsold/Available Pills */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-white/15 pt-4">
          <span className="text-[11px] font-bold uppercase tracking-widest text-slate-300">
            Bids Placed: <strong className="text-white">{stage.bidCount}</strong>
          </span>
          {classicStatusPills}
        </div>
      </div>
    );
  }

  // 2. ROYAL THEME (Deep purple/violet broadcast card)
  if (theme === 'royal') {
    return wrapWithBars(
      <div
        className={`relative overflow-hidden rounded-3xl border border-purple-400/40 shadow-2xl ${
          isPreview ? 'p-5' : 'p-6 sm:p-8 flex-1 min-h-[420px]'
        } flex flex-col justify-between`}
        style={{
          background: 'linear-gradient(135deg, #2E1065 0%, #4C1D95 48%, #1E1B4B 100%)',
        }}
      >
        {verdictOverlay}
        {themeTopStrip('text-amber-300')}
        <div className="grid gap-6 lg:grid-cols-12 items-center my-auto py-2">
          <div className="lg:col-span-4 flex flex-col items-center">
            <PlayerAvatar
              player={activePlayer}
              size="xl"
              className="border-4 border-amber-400/80 shadow-[0_0_30px_rgba(251,191,36,0.3)]"
            />
            {underPhotoBidderBadge}
          </div>
          <div className="lg:col-span-4 space-y-3 text-center lg:text-left">
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-3.5 py-1 text-xs font-extrabold uppercase text-purple-950 shadow">
              <Sparkles className="h-3.5 w-3.5" /> {activePlayer.tier} • {activePlayer.role}
            </span>
            <h2 className="font-geo text-4xl sm:text-5xl font-extrabold uppercase text-white leading-tight">
              {activePlayer.name}
            </h2>
            <p className="text-xs font-bold uppercase tracking-widest text-purple-200">
              Base {formatCurrency(activePlayer.basePrice, settings.currencyLabel)}
            </p>
          </div>
          <div className="lg:col-span-4 flex flex-col items-center gap-2 rounded-2xl border border-amber-300/35 bg-purple-950/80 p-6 shadow-2xl">
            <div className="text-xs font-extrabold uppercase tracking-widest text-amber-300">
              {stage.bidCount > 0 ? 'Current Bid' : 'Opening Bid'}
            </div>
            <div className="font-display text-4xl sm:text-5xl font-extrabold text-white tabular-nums-strict">
              {formatCurrency(stage.currentBid, settings.currencyLabel)}
            </div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-purple-200">
              {stage.bidCount} Bid{stage.bidCount === 1 ? '' : 's'}
            </div>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap justify-between items-center gap-3 border-t border-white/15 pt-4">
          <span className="text-xs font-bold uppercase tracking-widest text-purple-200">
            Base: {formatCurrency(activePlayer.basePrice, settings.currencyLabel)}
          </span>
          {statusPills}
        </div>
      </div>
    );
  }

  // 3. PREMIER THEME (Magenta stadium + crisp white Player Profile table)
  if (theme === 'premier') {
    return wrapWithBars(
      <div
        className={`relative overflow-hidden rounded-3xl border border-fuchsia-400/45 shadow-2xl ${
          isPreview ? 'p-5' : 'p-6 sm:p-8 flex-1 min-h-[420px]'
        } flex flex-col justify-between`}
        style={{
          background: 'linear-gradient(125deg, #701A75 0%, #A21CAF 45%, #3B0764 100%)',
        }}
      >
        {verdictOverlay}
        {themeTopStrip('text-pink-200')}
        <div className="grid gap-6 lg:grid-cols-12 items-center my-auto py-2">
          <div className="lg:col-span-4 flex flex-col items-center gap-3">
            <PlayerAvatar player={activePlayer} size="xl" className="border-4 border-white/90 shadow-2xl" />
            {underPhotoBidderBadge}
            <div className="rounded-full bg-white px-6 py-2 font-display text-3xl font-extrabold text-fuchsia-950 shadow-xl tabular-nums-strict">
              {formatCurrency(stage.currentBid, settings.currencyLabel)}
            </div>
          </div>
          <div className="lg:col-span-8 rounded-2xl bg-white p-6 text-slate-900 shadow-2xl">
            <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-2">
              <span className="text-xs font-extrabold uppercase tracking-widest text-fuchsia-700">
                Player Profile
              </span>
              <span className="rounded-full bg-fuchsia-100 px-3 py-0.5 text-xs font-extrabold text-fuchsia-900">
                {activePlayer.tier}
              </span>
            </div>
            <h2 className="font-geo text-3xl sm:text-4xl font-extrabold uppercase text-slate-950">
              {activePlayer.name}
            </h2>
            <div className="mt-4 grid grid-cols-3 gap-3 text-sm">
              <div className="rounded-xl bg-fuchsia-50 p-3">
                <div className="text-[10px] font-bold uppercase text-fuchsia-700">Role</div>
                <div className="font-extrabold text-slate-900">{activePlayer.role}</div>
              </div>
              <div className="rounded-xl bg-fuchsia-50 p-3">
                <div className="text-[10px] font-bold uppercase text-fuchsia-700">Base Price</div>
                <div className="font-extrabold text-slate-900">
                  {formatCurrency(activePlayer.basePrice, settings.currencyLabel)}
                </div>
              </div>
              <div className="rounded-xl bg-fuchsia-50 p-3">
                <div className="text-[10px] font-bold uppercase text-fuchsia-700">Bids</div>
                <div className="font-extrabold text-slate-900">{stage.bidCount}</div>
              </div>
            </div>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap justify-end items-center gap-3 border-t border-white/15 pt-4">
          {statusPills}
        </div>
      </div>
    );
  }

  // 4. NEON THEME (Black + Electric Cyan & Gold futuristic angular UI)
  if (theme === 'neon') {
    return wrapWithBars(
      <div
        className={`relative overflow-hidden rounded-3xl border-2 border-[#0DC0E8]/60 bg-[#04070E] shadow-[0_0_50px_-10px_rgba(13,192,232,0.5)] ${
          isPreview ? 'p-5' : 'p-6 sm:p-8 flex-1 min-h-[420px]'
        } flex flex-col justify-between`}
      >
        {verdictOverlay}
        {themeTopStrip('text-[#0DC0E8]')}
        <div className="grid gap-6 lg:grid-cols-12 items-center my-auto py-2">
          <div className="lg:col-span-7 flex flex-col sm:flex-row items-center gap-5">
            <div className="flex flex-col items-center shrink-0">
              <PlayerAvatar
                player={activePlayer}
                size="lg"
                className="!h-40 !w-40 border-2 border-[#0DC0E8] shadow-[0_0_30px_rgba(13,192,232,0.5)]"
              />
              {underPhotoBidderBadge}
            </div>
            <div className="space-y-2.5 flex-1">
              <div className="border-l-4 border-[#0DC0E8] bg-[#0DC0E8]/15 px-4 py-3 rounded-r-xl">
                <div className="text-[11px] font-bold uppercase tracking-widest text-[#0DC0E8]">
                  {activePlayer.tier} • {activePlayer.role}
                </div>
                <h2 className="font-geo text-3xl sm:text-5xl font-extrabold uppercase text-white leading-tight">
                  {activePlayer.name}
                </h2>
                <div className="mt-1.5 text-xs font-bold uppercase tracking-wider text-amber-300">
                  Base: {formatCurrency(activePlayer.basePrice, settings.currencyLabel)}
                </div>
              </div>
            </div>
          </div>
          <div className="lg:col-span-5 flex flex-col items-center gap-2 rounded-2xl border border-[#0DC0E8]/50 bg-slate-950/90 p-6 shadow-[0_0_25px_rgba(13,192,232,0.2)]">
            <span className="text-xs font-mono uppercase tracking-widest text-[#0DC0E8]">
              {stage.bidCount > 0 ? 'CURRENT LIVE BID' : 'OPENING BASE'}
            </span>
            <div className="font-display text-5xl font-extrabold text-[#FFD21F] tabular-nums-strict">
              {formatCurrency(stage.currentBid, settings.currencyLabel)}
            </div>
            <span className="text-[11px] font-mono uppercase text-slate-300">
              {stage.bidCount} Bid{stage.bidCount === 1 ? '' : 's'} Recorded
            </span>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-white/10 pt-4">
          {statusPills}
        </div>
      </div>
    );
  }

  // 5. ELITE THEME (Crisp Dark-Navy & White Tabular Broadcast)
  return wrapWithBars(
    <div
      className={`relative overflow-hidden rounded-3xl border border-slate-600/60 bg-[#0B132B] shadow-2xl ${
        isPreview ? 'p-5' : 'p-6 sm:p-8 min-h-[calc(100vh-11.5rem)]'
      } flex flex-col justify-between`}
    >
      {verdictOverlay}
      {themeTopStrip('text-amber-400')}
      <div className="grid gap-6 lg:grid-cols-12 items-center my-auto py-2">
        <div className="lg:col-span-4 flex flex-col items-center">
          <div className="rounded-2xl border-4 border-white bg-slate-900 p-2 shadow-xl">
            <PlayerAvatar player={activePlayer} size="xl" />
          </div>
          {underPhotoBidderBadge}
        </div>
        <div className="lg:col-span-8 space-y-4">
          <div className="rounded-2xl bg-white p-5 text-slate-900 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2 mb-3">
              <h2 className="font-geo text-3xl font-extrabold uppercase text-[#0B132B]">
                {activePlayer.name}
              </h2>
              <span className="rounded-lg bg-[#0B132B] px-3 py-1 text-xs font-bold uppercase text-white">
                {activePlayer.role}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <div className="text-slate-500 font-bold uppercase">Tier</div>
                <div className="font-extrabold text-sm text-slate-900">{activePlayer.tier}</div>
              </div>
              <div>
                <div className="text-slate-500 font-bold uppercase">Base Price</div>
                <div className="font-extrabold text-sm text-slate-900">
                  {formatCurrency(activePlayer.basePrice, settings.currencyLabel)}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/15 bg-slate-950/85 px-5 py-4">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-widest text-slate-300">
                {stage.bidCount > 0 ? 'Current Bid' : 'Opening Bid'}
              </div>
              <div className="font-display text-4xl font-extrabold text-amber-400 tabular-nums-strict">
                {formatCurrency(stage.currentBid, settings.currencyLabel)}
              </div>
            </div>
            {statusPills}
          </div>
        </div>
      </div>
    </div>
  );
};
