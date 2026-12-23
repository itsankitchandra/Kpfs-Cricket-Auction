import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Disc3,
  Palette,
  RefreshCw,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {
  AdminSnapshot,
  AuctionThemeId,
  DEFAULT_ROULETTE_THEME,
  EventProfile,
  PublicBroadcastSnapshot,
  RouletteThemeId,
  WELCOME_THEME_IDS,
  WelcomeAnimationIntensity,
  WelcomeThemeStyleId,
} from '../../types/auction';
import { auctionBackend } from '../../services/backend';
import { useToast } from '../../context/ToastContext';
import { ProjectorStageView } from '../../components/ProjectorThemes';
import { WelcomeStageView } from '../../components/WelcomeStageView';
import {
  CasinoRouletteWheelDisc,
  buildPreviewRouletteSlots,
} from '../../components/CenterCasinoRouletteStage';
import {
  clampWelcomeIntervalMinutes,
  clampWelcomeSpeed,
  createEventProfile,
  resolveConcreteWelcomeStyle,
} from '../../utils/auctionLogic';

export const WELCOME_STYLES: {
  id: WelcomeThemeStyleId;
  name: string;
  isNew: boolean;
  desc: string;
}[] = [
  {
    id: 'stadium',
    name: 'Stadium Glow',
    isNew: false,
    desc: 'Sweeping corner floodlight beams, warm trophy halo & drifting bokeh dust.',
  },
  {
    id: 'minimal',
    name: 'Clean Minimal',
    isNew: false,
    desc: 'Architectural precision, drawing hairline rule, title shimmer & serene dot grid.',
  },
  {
    id: 'broadcast',
    name: 'Broadcast Pulse',
    isNew: false,
    desc: 'Pulsing sonar rings, horizon scanline sweep & live eyebrow equalizer bars.',
  },
  {
    id: 'aurora',
    name: 'Aurora Silk',
    isNew: true,
    desc: 'Fluid multi-layered silk ribbon waves flowing smoothly in KPFS colors.',
  },
  {
    id: 'cricket',
    name: 'Cricket Arena',
    isNew: true,
    desc: '3D perspective pitch grid & parabolic sixer ball-trajectory spark arcs.',
  },
  {
    id: 'playground',
    name: 'Cricket Playground',
    isNew: true,
    desc: 'Starts with Cricket Arena then dissolves into a live top-down stadium match using real players.',
  },
  {
    id: 'kinetic',
    name: 'Kinetic Frame',
    isNew: true,
    desc: 'Locking corner brackets, laser perimeter border & split-clip title entrance.',
  },
  {
    id: 'plexus',
    name: 'Plexus Mesh',
    isNew: true,
    desc: 'Interactive constellation nodes with amber pulse signals along edges.',
  },
  {
    id: 'orbital',
    name: 'Orbital Halo',
    isNew: true,
    desc: 'Dual 3D counter-rotating orbital comet rings & mouse tilt parallax.',
  },
  {
    id: 'victory',
    name: 'Victory Embers',
    isNew: true,
    desc: 'Three depth layers of rising embers & prism confetti from a glowing floor.',
  },
];

export const AUCTION_THEMES: {
  id: AuctionThemeId;
  label: string;
  desc: string;
  swatches: [string, string, string];
}[] = [
  {
    id: 'classic',
    label: 'CLASSIC',
    desc: 'KPFS Cobalt, Cyan & Mint broadcast stage with angled ribbons & spotlight coin.',
    swatches: ['#3851A1', '#0DC0E8', '#04D99D'],
  },
  {
    id: 'royal',
    label: 'ROYAL',
    desc: 'Regal violet gradient broadcast stage with gold hierarchy.',
    swatches: ['#2E1065', '#FBBF24', '#1E1B4B'],
  },
  {
    id: 'premier',
    label: 'PREMIER',
    desc: 'Magenta prime-time arena with crisp white Player Profile card.',
    swatches: ['#701A75', '#FFFFFF', '#A21CAF'],
  },
  {
    id: 'neon',
    label: 'NEON',
    desc: 'Obsidian esports cyber frame with electric KPFS cyan telemetry.',
    swatches: ['#04070E', '#0DC0E8', '#FFD21F'],
  },
  {
    id: 'elite',
    label: 'ELITE',
    desc: 'Executive deep-navy & high-contrast clean tabular board.',
    swatches: ['#0B132B', '#FFFFFF', '#38BDF8'],
  },
];

export const ROULETTE_THEMES: {
  id: RouletteThemeId;
  label: string;
  tag: string;
  desc: string;
  swatches: [string, string, string];
}[] = [
  {
    id: 'kpfs',
    label: 'KPFS COLOR CODE',
    tag: 'KPFS Official',
    desc: 'Official KPFS Cobalt Blue, Electric Cyan & Mint Green roulette wheel with glowing cyan rim and pointer.',
    swatches: ['#3851A1', '#0DC0E8', '#04D99D'],
  },
  {
    id: 'classic',
    label: 'CLASSIC CASINO',
    tag: 'Current',
    desc: 'Traditional Crimson Red & Obsidian Black roulette wheel with metallic gold turret and diamond pointer.',
    swatches: ['#DC2626', '#0B111E', '#F59E0B'],
  },
];

function computeLiveCounts(players: AdminSnapshot['players']) {
  let available = 0;
  let sold = 0;
  let unsold = 0;
  for (const p of players) {
    if (p.status === 'available') available += 1;
    else if (p.status === 'sold') sold += 1;
    else unsold += 1;
  }
  return { total: players.length, available, sold, unsold };
}

interface WelcomeThemePanelProps {
  snapshot: AdminSnapshot;
  livePreviewEventProfile: EventProfile;
  onRefresh: () => Promise<void>;
}

const INTERVAL_PRESETS = [5, 10, 15, 30];

export const WelcomeThemePanel: React.FC<WelcomeThemePanelProps> = ({
  snapshot,
  livePreviewEventProfile,
  onRefresh,
}) => {
  const { showToast } = useToast();
  const { settings, stage, players, profiles } = snapshot;

  const savedProfile = createEventProfile(settings.eventProfile, settings.auctionName);
  const savedIsAuto = savedProfile.welcomeStyle === 'auto';
  const savedConcreteStyle = resolveConcreteWelcomeStyle(savedProfile);
  const savedInterval = clampWelcomeIntervalMinutes(savedProfile.welcomeAutoIntervalMinutes);
  const savedIntensity = savedProfile.welcomeIntensity ?? 'balanced';
  const savedSpeed = clampWelcomeSpeed(savedProfile.welcomeSpeed);

  const [isAutoMode, setIsAutoMode] = useState<boolean>(savedIsAuto);
  const [previewStyle, setPreviewStyle] = useState<WelcomeThemeStyleId>(savedConcreteStyle);
  const [intervalMinutes, setIntervalMinutes] = useState<number>(savedInterval);
  const [intensity, setIntensity] = useState<WelcomeAnimationIntensity>(savedIntensity);
  const [speed, setSpeed] = useState<number>(savedSpeed);
  const [replayKey, setReplayKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const lastServerSigRef = useRef(
    JSON.stringify([savedIsAuto, savedConcreteStyle, savedInterval, savedIntensity, savedSpeed])
  );

  useEffect(() => {
    const sig = JSON.stringify([
      savedIsAuto,
      savedConcreteStyle,
      savedInterval,
      savedIntensity,
      savedSpeed,
    ]);
    if (!isDirty && sig !== lastServerSigRef.current) {
      lastServerSigRef.current = sig;
      setIsAutoMode(savedIsAuto);
      setPreviewStyle(savedConcreteStyle);
      setIntervalMinutes(savedInterval);
      setIntensity(savedIntensity);
      setSpeed(savedSpeed);
    }
  }, [savedIsAuto, savedConcreteStyle, savedInterval, savedIntensity, savedSpeed, isDirty]);

  const counts = useMemo(() => computeLiveCounts(players), [players]);
  const teamsCount = useMemo(
    () => profiles.filter((u) => u.role === 'user').length,
    [profiles]
  );

  const handleApplyWelcome = async () => {
    setSaving(true);
    try {
      const cleanInterval = clampWelcomeIntervalMinutes(intervalMinutes);
      const cleanSpeed = clampWelcomeSpeed(speed);
      const selectedIdx = Math.max(0, WELCOME_THEME_IDS.indexOf(previewStyle));
      const nextProfile = createEventProfile(
        {
          ...livePreviewEventProfile,
          welcomeStyle: isAutoMode ? 'auto' : previewStyle,
          welcomeAutoIndex: isAutoMode
            ? savedProfile.welcomeAutoIndex ?? selectedIdx
            : selectedIdx,
          welcomeAutoUpdatedAt: isAutoMode
            ? savedProfile.welcomeAutoUpdatedAt ?? new Date().toISOString()
            : savedProfile.welcomeAutoUpdatedAt ?? null,
          welcomeAutoIntervalMinutes: cleanInterval,
          welcomeIntensity: intensity,
          welcomeSpeed: cleanSpeed,
        },
        settings.auctionName
      );

      await auctionBackend.updateSettings({
        ...settings,
        auctionName: nextProfile.eventName,
        eventProfile: nextProfile,
      });

      lastServerSigRef.current = JSON.stringify([
        isAutoMode,
        previewStyle,
        cleanInterval,
        intensity,
        cleanSpeed,
      ]);
      setIsDirty(false);
      await onRefresh();

      const previewLabel = WELCOME_STYLES.find((s) => s.id === previewStyle)?.name ?? previewStyle;
      showToast(
        isAutoMode
          ? `Applied Auto Mode (rotates all 10 variants, every ${cleanInterval}m steady)!`
          : `Applied ${previewLabel} Welcome Stage style live!`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed saving Welcome settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAdvanceNextNow = async () => {
    setAdvancing(true);
    try {
      const res = await auctionBackend.advanceWelcomeAutoTheme('enter');
      setPreviewStyle(res.activeStyle);
      setReplayKey((k) => k + 1);
      await onRefresh();
      const label = WELCOME_STYLES.find((s) => s.id === res.activeStyle)?.name ?? res.activeStyle;
      showToast(`Advanced Auto theme to ${label}!`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed advancing Auto theme.', 'error');
    } finally {
      setAdvancing(false);
    }
  };

  const activeServerLabel =
    WELCOME_STYLES.find((s) => s.id === savedConcreteStyle)?.name ?? savedConcreteStyle;
  const previewLabel =
    WELCOME_STYLES.find((s) => s.id === previewStyle)?.name ?? previewStyle;

  return (
    <div className="glass-card rounded-2xl p-5 space-y-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl kpfs-gradient text-white shadow-glowKpfs">
            <Sparkles className="h-4.5 w-4.5" />
          </div>
          <div>
            <h3 className="font-geo text-base sm:text-lg font-extrabold uppercase text-white">
              Welcome Stage Animation Studio (10 Variants)
            </h3>
            <p className="text-xs text-slate-400">
              Live `/projector` Welcome mode • Active:{' '}
              {savedIsAuto ? (
                <strong className="text-emerald-300 uppercase">
                  Auto Rotate ({savedInterval}m steady) • {activeServerLabel}
                </strong>
              ) : (
                <strong className="text-amber-300 uppercase">{activeServerLabel}</strong>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setReplayKey((k) => k + 1)}
            className="h-9 inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-bold text-slate-200 hover:bg-white/10"
          >
            <RotateCcw className="h-3.5 w-3.5 text-emerald-300" />
            Replay Entrance
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleApplyWelcome()}
            className="h-9 inline-flex items-center gap-1.5 rounded-xl kpfs-gradient px-4 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110 disabled:opacity-60"
          >
            <Check className="h-4 w-4" />
            {saving
              ? 'Saving...'
              : isAutoMode
              ? 'Apply Auto Rotation'
              : `Apply ${previewLabel}`}
          </button>
        </div>
      </div>

      {/* Main Split Geometry (5 : 7 columns) */}
      <div className="grid gap-5 lg:grid-cols-12 items-stretch">
        {/* Left Controls (5 cols) */}
        <div className="lg:col-span-5 flex flex-col gap-3.5">
          {/* 1. Mode Switcher: Auto vs Fixed */}
          <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                Rotation Mode
              </span>
              <span className="text-[10px] font-semibold text-slate-400">
                Synced via Server DB
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsDirty(true);
                  setIsAutoMode(true);
                }}
                className={`rounded-xl border p-2.5 text-left transition ${
                  isAutoMode
                    ? 'border-[#0DC0E8] bg-[#0DC0E8]/15 text-white'
                    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.06]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-geo text-xs font-extrabold uppercase">Auto All 10</span>
                  {savedIsAuto && (
                    <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-extrabold text-emerald-300">
                      Live
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[10px] text-slate-400 leading-snug">
                  Next theme on visit, refresh, tab return &amp; timer.
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsDirty(true);
                  setIsAutoMode(false);
                }}
                className={`rounded-xl border p-2.5 text-left transition ${
                  !isAutoMode
                    ? 'border-[#0DC0E8] bg-[#0DC0E8]/15 text-white'
                    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.06]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-geo text-xs font-extrabold uppercase">Fixed Theme</span>
                  {!savedIsAuto && (
                    <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-extrabold text-emerald-300">
                      Live
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[10px] text-slate-400 leading-snug">
                  Keep projector locked to one chosen theme.
                </p>
              </button>
            </div>

            {/* Steady Auto Timer Control (Shown when Auto Mode selected) */}
            {isAutoMode && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-200">
                    <Clock className="h-3.5 w-3.5 text-emerald-400" />
                    Steady-Screen Rotation Limit
                  </div>
                  <button
                    type="button"
                    disabled={advancing || !savedIsAuto}
                    onClick={() => void handleAdvanceNextNow()}
                    title={
                      savedIsAuto
                        ? 'Advance live Projector to next theme now'
                        : 'Save Auto mode first to advance live'
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2 py-1 text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-45"
                  >
                    <RefreshCw className={`h-3 w-3 ${advancing ? 'animate-spin' : ''}`} />
                    Next Now
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {INTERVAL_PRESETS.map((mins) => {
                    const selected = intervalMinutes === mins;
                    return (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => {
                          setIsDirty(true);
                          setIntervalMinutes(mins);
                        }}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                          selected
                            ? 'border-emerald-400 bg-emerald-500 text-slate-950'
                            : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
                        }`}
                      >
                        {mins === 10 ? '10m (Default)' : `${mins}m`}
                      </button>
                    );
                  })}

                  <div className="ml-auto flex items-center gap-1.5">
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={intervalMinutes}
                      onChange={(e) => {
                        setIsDirty(true);
                        setIntervalMinutes(Math.max(1, Math.min(180, Number(e.target.value) || 10)));
                      }}
                      className="w-14 rounded-lg border border-white/15 bg-slate-900 px-2 py-1 text-center text-xs font-bold text-white focus:border-[#0DC0E8] focus:outline-none"
                    />
                    <span className="text-[11px] font-semibold text-slate-300">min</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 2. Compact 3x3 Theme Selector Grid */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
              <span>{isAutoMode ? 'Preview Any Variant (10)' : 'Select Active Theme (10)'}</span>
              <span className="text-[#0DC0E8]">{previewLabel}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {WELCOME_STYLES.map((opt) => {
                const selected = previewStyle === opt.id;
                const isLive =
                  (!savedIsAuto && savedConcreteStyle === opt.id) ||
                  (savedIsAuto && savedConcreteStyle === opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    title={opt.desc}
                    onClick={() => {
                      if (!isAutoMode) setIsDirty(true);
                      setPreviewStyle(opt.id);
                      setReplayKey((k) => k + 1);
                    }}
                    className={`rounded-xl border p-2.5 text-left transition flex flex-col justify-between gap-1 ${
                      selected
                        ? 'border-[#0DC0E8] bg-[#0DC0E8]/15 shadow-sm'
                        : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-geo text-[11px] font-extrabold text-white leading-tight truncate">
                        {opt.name}
                      </span>
                      {opt.isNew && (
                        <span className="shrink-0 rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[8px] font-black text-amber-300">
                          NEW
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-1 text-[9px]">
                      <span className="text-slate-400 truncate">
                        {opt.isNew ? 'Motion FX' : 'Core'}
                      </span>
                      {isLive && (
                        <span className="font-extrabold text-emerald-300">
                          {savedIsAuto ? 'Serving' : 'Active'}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Intensity & Motion Speed Controls */}
          <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3 grid gap-3 sm:grid-cols-2 items-center">
            <div className="space-y-1.5">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Animation Intensity
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(['subtle', 'balanced', 'vivid'] as WelcomeAnimationIntensity[]).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => {
                      setIsDirty(true);
                      setIntensity(lvl);
                    }}
                    className={`rounded-lg border py-1.5 text-[11px] font-bold capitalize transition ${
                      intensity === lvl
                        ? 'border-[#0DC0E8] bg-[#0DC0E8]/20 text-white'
                        : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider">
                <span className="text-slate-400">Motion Speed</span>
                <span className="text-[#0DC0E8] tabular-nums-strict">{speed.toFixed(1)}×</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={1.8}
                step={0.1}
                value={speed}
                onChange={(e) => {
                  setIsDirty(true);
                  setSpeed(clampWelcomeSpeed(Number(e.target.value)));
                }}
                className="w-full accent-[#0DC0E8] cursor-pointer"
              />
            </div>
          </div>
        </div>

        {/* Right Live Preview (7 cols) */}
        <div className="lg:col-span-7 flex flex-col">
          <WelcomeStageView
            eventProfile={livePreviewEventProfile}
            welcomeStyle={previewStyle}
            players={snapshot.players}
            intensity={intensity}
            speed={speed}
            soundEnabled={false}
            stageStatus={stage.status}
            rouletteOpen={stage.rouletteOpen}
            teamsCount={teamsCount}
            counts={counts}
            replayKey={replayKey}
            isPreview
          />
        </div>
      </div>
    </div>
  );
};

interface ProjectorThemePanelProps {
  snapshot: AdminSnapshot;
  onRefresh: () => Promise<void>;
}

export const ProjectorThemePanel: React.FC<ProjectorThemePanelProps> = ({
  snapshot,
  onRefresh,
}) => {
  const { showToast } = useToast();
  const { settings, stage, players, profiles } = snapshot;

  const [previewTheme, setPreviewTheme] = useState<AuctionThemeId>(settings.auctionTheme);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPreviewTheme(settings.auctionTheme);
  }, [settings.auctionTheme]);

  const previewSnapshot: PublicBroadcastSnapshot = useMemo(() => {
    const active =
      players.find((p) => p.id === stage.activePlayerId) ??
      players.find((p) => p.status === 'available') ??
      players[0] ??
      null;

    const counts = computeLiveCounts(players);
    const teams = profiles
      .filter((u) => u.role === 'user')
      .map((u) => ({
        id: u.id,
        teamName: u.teamName,
        teamCode: u.teamCode,
        teamColor: u.teamColor,
        captainName: u.displayName,
        totalPurse: u.totalPurse,
        remainingPurse: u.remainingPurse,
        squadCount: players.filter((pl) => pl.status === 'sold' && pl.soldToUserId === u.id).length,
      }));

    return {
      settings,
      stage: {
        activePlayerId: active?.id ?? null,
        status: stage.activePlayerId ? stage.status : active ? 'live' : 'waiting',
        currentBid: stage.activePlayerId ? stage.currentBid : active?.basePrice ?? 0,
        bidCount: stage.bidCount,
        roundStartedAt: stage.roundStartedAt,
        roundEndsAt: stage.roundEndsAt,
        pausedRemainingSeconds: stage.pausedRemainingSeconds,
      },
      activePlayer: active,
      counts,
      teams,
      players,
    };
  }, [players, profiles, settings, stage]);

  const applyAuctionTheme = async (themeId: AuctionThemeId) => {
    setSaving(true);
    try {
      await auctionBackend.updateSettings({ ...settings, auctionTheme: themeId });
      await onRefresh();
      showToast(`Applied ${themeId.toUpperCase()} Projector Theme!`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed saving Projector theme.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="glass-card rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl kpfs-gradient text-white shadow-glowKpfs">
            <Palette className="h-4.5 w-4.5" />
          </div>
          <div>
            <h3 className="font-geo text-base sm:text-lg font-extrabold uppercase text-white">
              Auction / Projector Screen Themes
            </h3>
            <p className="text-xs text-slate-400">
              Select any of the 5 live big-screen templates • Active:{' '}
              <strong className="text-amber-300 uppercase">{settings.auctionTheme}</strong>
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => void applyAuctionTheme(previewTheme)}
          className="h-9 inline-flex items-center gap-1.5 rounded-xl kpfs-gradient px-4 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110 disabled:opacity-60"
        >
          <Check className="h-4 w-4" />
          Apply {previewTheme.toUpperCase()} Theme
        </button>
      </div>

      <div className="grid gap-5 lg:grid-cols-12 items-start">
        <div className="lg:col-span-4 space-y-2">
          {AUCTION_THEMES.map((t) => {
            const selected = previewTheme === t.id;
            const isApplied = settings.auctionTheme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setPreviewTheme(t.id)}
                className={`w-full rounded-xl border p-3 text-left transition ${
                  selected
                    ? 'border-[#0DC0E8] bg-[#0DC0E8]/15 shadow-sm'
                    : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex items-center overflow-hidden rounded-md border border-white/20 shadow-sm">
                      {t.swatches.map((hex, i) => (
                        <span
                          key={`${t.id}_${i}`}
                          className="h-4 w-2.5"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </span>
                    <span className="font-geo text-sm font-extrabold text-white">{t.label}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {isApplied && (
                      <span className="rounded-full bg-emerald-500/20 border border-emerald-500/35 px-2 py-0.5 text-[10px] font-extrabold text-emerald-300">
                        Active
                      </span>
                    )}
                    {selected && !isApplied && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#0DC0E8]">
                        <Sparkles className="h-3 w-3" /> Preview
                      </span>
                    )}
                  </div>
                </div>
                <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">{t.desc}</p>
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-8">
          <ProjectorStageView
            key={previewTheme}
            theme={previewTheme}
            snapshot={{
              ...previewSnapshot,
              settings: { ...previewSnapshot.settings, auctionTheme: previewTheme },
            }}
            isPreview
          />
        </div>
      </div>
    </div>
  );
};

interface RouletteThemePanelProps {
  snapshot: AdminSnapshot;
  onRefresh: () => Promise<void>;
}

/**
 * Interactive selector & live wheel preview for switching between KPFS Color Code and Classic Casino roulette themes.
 */
export const RouletteThemePanel: React.FC<RouletteThemePanelProps> = ({
  snapshot,
  onRefresh,
}) => {
  const { showToast } = useToast();
  const { settings, players } = snapshot;

  const currentProfile = createEventProfile(settings.eventProfile, settings.auctionName);
  const savedTheme: RouletteThemeId = currentProfile.rouletteTheme ?? DEFAULT_ROULETTE_THEME;

  const [previewTheme, setPreviewTheme] = useState<RouletteThemeId>(savedTheme);
  const [saving, setSaving] = useState(false);

  const rotorRef = useRef<HTMLDivElement | null>(null);
  const ballRef = useRef<HTMLDivElement | null>(null);
  const ballTranslateRef = useRef<SVGGElement | null>(null);

  useEffect(() => {
    setPreviewTheme(savedTheme);
  }, [savedTheme]);

  useEffect(() => {
    if (ballTranslateRef.current) {
      ballTranslateRef.current.setAttribute('transform', 'translate(0, -183)');
    }
    let wheelDeg = 0;
    let ballDeg = 180;
    let last = performance.now();
    let rafId = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      wheelDeg = (wheelDeg + 16 * dt) % 360;
      ballDeg = (ballDeg - 26 * dt) % 360;
      if (rotorRef.current) rotorRef.current.style.transform = `rotate(${wheelDeg}deg)`;
      if (ballRef.current) ballRef.current.style.transform = `rotate(${ballDeg}deg)`;
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [previewTheme]);

  const previewSlots = useMemo(
    () => buildPreviewRouletteSlots(players, 'all', 'All', 7),
    [players]
  );

  const applyRouletteTheme = async (themeId: RouletteThemeId) => {
    setSaving(true);
    try {
      const updatedProfile = createEventProfile(
        { ...currentProfile, rouletteTheme: themeId },
        settings.auctionName
      );
      await auctionBackend.updateSettings({
        ...settings,
        auctionName: updatedProfile.eventName,
        eventProfile: updatedProfile,
      });
      await onRefresh();
      showToast(
        `Applied ${themeId === 'kpfs' ? 'KPFS Color Code' : 'Classic Casino'} Roulette Wheel Theme!`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed saving Roulette wheel theme.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="glass-card rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl kpfs-gradient text-white shadow-glowKpfs">
            <Disc3 className="h-4.5 w-4.5" />
          </div>
          <div>
            <h3 className="font-geo text-base sm:text-lg font-extrabold uppercase text-white">
              Roulette Wheel Themes
            </h3>
            <p className="text-xs text-slate-400">
              Switch between KPFS Colour Code &amp; Classic Casino • Active:{' '}
              <strong className="text-[#0DC0E8] uppercase">
                {savedTheme === 'kpfs' ? 'KPFS Color Code' : 'Classic Casino'}
              </strong>
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => void applyRouletteTheme(previewTheme)}
          className="h-9 inline-flex items-center gap-1.5 rounded-xl kpfs-gradient px-4 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110 disabled:opacity-60"
        >
          <Check className="h-4 w-4" />
          {saving
            ? 'Applying...'
            : `Apply ${previewTheme === 'kpfs' ? 'KPFS Color' : 'Classic'} Wheel`}
        </button>
      </div>

      <div className="grid gap-5 lg:grid-cols-12 items-center">
        <div className="lg:col-span-5 space-y-3">
          {ROULETTE_THEMES.map((t) => {
            const selected = previewTheme === t.id;
            const isApplied = savedTheme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setPreviewTheme(t.id)}
                className={`w-full rounded-xl border p-4 text-left transition ${
                  selected
                    ? 'border-[#0DC0E8] bg-[#0DC0E8]/15 shadow-sm'
                    : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex items-center overflow-hidden rounded-md border border-white/20 shadow-sm">
                      {t.swatches.map((hex, i) => (
                        <span
                          key={`${t.id}_${i}`}
                          className="h-4 w-3"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </span>
                    <span className="font-geo text-sm font-extrabold text-white">{t.label}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-md border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-300">
                      {t.tag}
                    </span>
                    {isApplied && (
                      <span className="rounded-full bg-emerald-500/20 border border-emerald-500/35 px-2 py-0.5 text-[10px] font-extrabold text-emerald-300">
                        Active
                      </span>
                    )}
                    {selected && !isApplied && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#0DC0E8]">
                        <Sparkles className="h-3 w-3" /> Preview
                      </span>
                    )}
                  </div>
                </div>
                <p className="text-xs text-slate-400 mt-2 leading-relaxed">{t.desc}</p>
              </button>
            );
          })}

          <p className="text-[11px] text-slate-400 px-1">
            Updates live across Roulette Handler, Projector, Admin, and Captain screens.
          </p>
        </div>

        <div
          data-keep-dark="true"
          className="lg:col-span-7 flex flex-col items-center justify-center rounded-2xl border border-white/10 p-6 shadow-inner"
          style={{
            background:
              previewTheme === 'kpfs'
                ? 'radial-gradient(circle at 50% 45%, rgba(56, 81, 161, 0.38) 0%, #071126 55%, #040812 100%)'
                : 'radial-gradient(circle at 50% 45%, rgba(220, 38, 38, 0.16) 0%, #090D16 60%, #04070E 100%)',
          }}
        >
          <CasinoRouletteWheelDisc
            slots={previewSlots}
            rotorRef={rotorRef}
            ballRef={ballRef}
            ballTranslateRef={ballTranslateRef}
            winnerIndex={0}
            highlightWinner={false}
            wheelTheme={previewTheme}
            sizeClass="w-[260px] h-[260px] sm:w-[305px] sm:h-[305px]"
          />
        </div>
      </div>
    </div>
  );
};
