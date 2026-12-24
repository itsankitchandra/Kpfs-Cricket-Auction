import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Eye,
  LayoutGrid,
  List,
  Maximize2,
  Minimize2,
  QrCode,
  RotateCcw,
  Search,
  Shield,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { auctionBackend } from '../services/backend';
import {
  AuctionPublicState,
  AuctionThemeId,
  DEFAULT_ROULETTE_THEME,
  PlayerRole,
  PlayerStatus,
  PublicBroadcastSnapshot,
  PublicTeamSummary,
  RouletteThemeId,
} from '../types/auction';
import { KpfsLogo } from '../components/KpfsLogo';
import { ThemeToggleButton } from '../components/ThemeToggleButton';
import { useTheme } from '../context/ThemeContext';
import { ProjectorStageView } from '../components/ProjectorThemes';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { TeamLogoBadge } from '../components/TeamLogoBadge';
import { QrCodeBox } from '../components/QrCodeBox';
import { CenterCasinoRouletteStage } from '../components/CenterCasinoRouletteStage';
import { WelcomeStageView } from '../components/WelcomeStageView';
import { ROLE_META, formatCurrency } from '../utils/formatters';
import { compareStage, isTeamUnchanged, nextPollAction } from '../utils/liveSync';
import {
  calculatePurseReservation,
  clampWelcomeIntervalMinutes,
  createEventProfile,
  resolveConcreteWelcomeStyle,
  syncDocumentTitle,
} from '../utils/auctionLogic';

type LiveTab = 'welcome' | 'auction' | 'teams' | 'players';

export const ProjectorPage: React.FC = () => {
  const { theme } = useTheme();
  const [snapshot, setSnapshot] = useState<PublicBroadcastSnapshot | null>(null);
  const [tab, setTab] = useState<LiveTab>('welcome');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isFs, setIsFs] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [verdictReturnedToWheel, setVerdictReturnedToWheel] = useState(false);
  const [welcomeReplayKey, setWelcomeReplayKey] = useState(0);

  // Teams tab state
  const [teamsLayout, setTeamsLayout] = useState<'grid' | 'list'>('grid');
  const [selectedTeam, setSelectedTeam] = useState<PublicTeamSummary | null>(null);

  // Players tab state
  const [playersLayout, setPlayersLayout] = useState<'grid' | 'list'>('grid');
  const [playerStatusFilter, setPlayerStatusFilter] = useState<'all' | PlayerStatus>('all');
  const [playerRoleFilter, setPlayerRoleFilter] = useState<'all' | PlayerRole>('all');
  const [playerSearch, setPlayerSearch] = useState('');
  const [playersRenderLimit, setPlayersRenderLimit] = useState(120);

  useEffect(() => {
    setPlayersRenderLimit(120);
  }, [playerStatusFilter, playerRoleFilter, playerSearch, playersLayout]);

  const searchParams = new URLSearchParams(window.location.search);
  const queryTheme = searchParams.get('theme') as AuctionThemeId | null;
  const rawQueryRoulette = searchParams.get('rouletteTheme');
  const queryRouletteTheme: RouletteThemeId | null =
    rawQueryRoulette === 'classic' || rawQueryRoulette === 'kpfs'
      ? rawQueryRoulette
      : null;

  const refreshInFlightRef = useRef(false);
  const queuedRefreshRef = useRef(false);
  const bootedRef = useRef(false);
  const tabRef = useRef<LiveTab>(tab);
  tabRef.current = tab;
  const prevTabRef = useRef<LiveTab>('welcome');
  const serverOffsetMsRef = useRef(0);

  const stagePollInFlightRef = useRef(false);
  const refreshStartedAtRef = useRef(0);
  const liveRevisionRef = useRef(0);
  const stageRef = useRef<AuctionPublicState | null>(null);
  const teamsRef = useRef<PublicTeamSummary[]>([]);
  teamsRef.current = snapshot?.teams ?? [];

  const refresh = useCallback(async () => {
    if (refreshInFlightRef.current) {
      queuedRefreshRef.current = true;
      return;
    }
    refreshInFlightRef.current = true;
    refreshStartedAtRef.current = Date.now();
    const revision = ++liveRevisionRef.current;
    try {
      const data = await auctionBackend.fetchPublicBroadcastSnapshot();
      // Keep a stage that arrived over Realtime while this was loading; it is newer.
      const newer = revision !== liveRevisionRef.current;
      if (!newer) stageRef.current = data.stage;
      bootedRef.current = true;
      setSnapshot((prev) => (newer && prev ? { ...data, stage: prev.stage } : data));
    } catch {
      // ignore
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
    let cancelled = false;
    let timer: number | undefined;
    let refreshTimer: number | undefined;
    let unsub = () => {};
    let connected = false;
    let dropped = false;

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
    const onVisible = () => {
      if (!document.hidden) void refresh();
    };

    const boot = async () => {
      try {
        const data = await auctionBackend.fetchPublicBroadcastSnapshot();
        const ep = createEventProfile(data.settings.eventProfile, data.settings.auctionName);
        if (ep.welcomeStyle === 'auto' && tabRef.current === 'welcome') {
          try {
            const cycle = await auctionBackend.advanceWelcomeAutoTheme('enter');
            serverOffsetMsRef.current = cycle.serverNowMs - Date.now();
            data.settings = {
              ...data.settings,
              eventProfile: {
                ...ep,
                welcomeAutoIndex: cycle.activeIndex,
                welcomeAutoUpdatedAt: cycle.welcomeAutoUpdatedAt,
              },
            };
          } catch {
            // Keep initial DB snapshot fallback
          }
        }
        if (!cancelled) {
          bootedRef.current = true;
          stageRef.current = data.stage;
          setSnapshot(data);
        }
      } catch {
        // Retry via poll loop
      }
      if (!cancelled) {
        unsub = auctionBackend.subscribePublicBroadcast({
          onUpdate: scheduleRefresh,
          onStageChange: applyStage,
          // Captain presence heartbeats update profiles every few seconds without changing a team.
          onProfileChange: (profile) => {
            if (!isTeamUnchanged(teamsRef.current, profile)) scheduleRefresh();
          },
          onConnectionChange: (online) => {
            // After a dropped connection, reload once to pick up anything missed.
            if (online && dropped) void refresh();
            dropped = !online;
            connected = online;
          },
        });
        let seconds = 0;
        timer = window.setInterval(() => {
          seconds++;
          if (document.hidden) return;
          // Realtime delivers changes at once. This covers a dropped connection or a missed event.
          const action = stageRef.current ? nextPollAction(seconds, connected) : 'full';
          if (action === 'full') void refresh();
          else if (action === 'live') void pollStage();
        }, 1000);
        document.addEventListener('visibilitychange', onVisible);
      }
    };

    void boot();
    return () => {
      cancelled = true;
      unsub();
      if (timer) window.clearInterval(timer);
      window.clearTimeout(refreshTimer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh, applyStage, pollStage]);

  // Rotate to next sequential Welcome theme on server whenever user returns from another tab to WELCOME
  useEffect(() => {
    const prev = prevTabRef.current;
    prevTabRef.current = tab;
    if (!bootedRef.current || prev === tab || tab !== 'welcome' || !snapshot) return;
    const ep = createEventProfile(snapshot.settings.eventProfile, snapshot.settings.auctionName);
    if (ep.welcomeStyle !== 'auto') return;

    void auctionBackend
      .advanceWelcomeAutoTheme('enter')
      .then((cycle) => {
        serverOffsetMsRef.current = cycle.serverNowMs - Date.now();
        setSnapshot((prevSnap) =>
          prevSnap
            ? {
                ...prevSnap,
                settings: {
                  ...prevSnap.settings,
                  eventProfile: {
                    ...createEventProfile(prevSnap.settings.eventProfile, prevSnap.settings.auctionName),
                    welcomeAutoIndex: cycle.activeIndex,
                    welcomeAutoUpdatedAt: cycle.welcomeAutoUpdatedAt,
                  },
                },
              }
            : prevSnap
        );
        setWelcomeReplayKey((k) => k + 1);
      })
      .catch(() => {});
  }, [tab]);

  // Rotate to next sequential Welcome theme automatically if staying steadily on WELCOME beyond interval (default 10m)
  useEffect(() => {
    if (!bootedRef.current || tab !== 'welcome' || !snapshot) return undefined;
    const ep = createEventProfile(snapshot.settings.eventProfile, snapshot.settings.auctionName);
    if (ep.welcomeStyle !== 'auto') return undefined;

    const intervalMs = clampWelcomeIntervalMinutes(ep.welcomeAutoIntervalMinutes) * 60_000;
    const lastMs = ep.welcomeAutoUpdatedAt ? Date.parse(ep.welcomeAutoUpdatedAt) : 0;
    const estNow = Date.now() + serverOffsetMsRef.current;
    const elapsed = lastMs > 0 && Number.isFinite(lastMs) ? estNow - lastMs : 0;
    const waitMs = Math.max(1500, intervalMs - elapsed);

    const timer = window.setTimeout(() => {
      void auctionBackend
        .advanceWelcomeAutoTheme('interval')
        .then((cycle) => {
          serverOffsetMsRef.current = cycle.serverNowMs - Date.now();
          setSnapshot((prevSnap) =>
            prevSnap
              ? {
                  ...prevSnap,
                  settings: {
                    ...prevSnap.settings,
                    eventProfile: {
                      ...createEventProfile(prevSnap.settings.eventProfile, prevSnap.settings.auctionName),
                      welcomeAutoIndex: cycle.activeIndex,
                      welcomeAutoUpdatedAt: cycle.welcomeAutoUpdatedAt,
                    },
                  },
                }
              : prevSnap
          );
          if (cycle.advanced) {
            setWelcomeReplayKey((k) => k + 1);
          }
        })
        .catch(() => {});
    }, waitMs);

    return () => window.clearTimeout(timer);
  }, [
    tab,
    snapshot?.settings.eventProfile?.welcomeStyle,
    snapshot?.settings.eventProfile?.welcomeAutoIndex,
    snapshot?.settings.eventProfile?.welcomeAutoUpdatedAt,
    snapshot?.settings.eventProfile?.welcomeAutoIntervalMinutes,
  ]);

  useEffect(() => {
    const status = snapshot?.stage.status;
    if (status === 'sold' || status === 'unsold') {
      setVerdictReturnedToWheel(false);
      const timer = window.setTimeout(() => {
        setVerdictReturnedToWheel(true);
      }, 3150);
      return () => window.clearTimeout(timer);
    }
    setVerdictReturnedToWheel(false);
    return undefined;
  }, [snapshot?.stage.status, snapshot?.activePlayer?.id]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.().then(() => setIsFs(true)).catch(() => {});
    } else {
      void document.exitFullscreen?.().then(() => setIsFs(false)).catch(() => {});
    }
  };

  const teamsMap = useMemo(
    () => new Map((snapshot?.teams ?? []).map((t) => [t.id, t])),
    [snapshot?.teams]
  );

  const filteredPlayers = useMemo(() => {
    const list = snapshot?.players ?? [];
    const q = playerSearch.trim().toLowerCase();
    return list.filter((p) => {
      if (playerStatusFilter !== 'all' && p.status !== playerStatusFilter) return false;
      if (playerRoleFilter !== 'all' && p.role !== playerRoleFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.tier.toLowerCase().includes(q) ||
        p.role.toLowerCase().includes(q)
      );
    });
  }, [snapshot?.players, playerSearch, playerStatusFilter, playerRoleFilter]);

  useEffect(() => {
    if (!snapshot) return;
    syncDocumentTitle(snapshot.settings.eventProfile, snapshot.settings.auctionName);
  }, [snapshot?.settings.auctionName, snapshot?.settings.eventProfile]);

  if (!snapshot) {
    return (
      <div className="min-h-screen bg-[#060E24] flex items-center justify-center text-slate-300 text-sm">
        Loading Stadium Projector View...
      </div>
    );
  }

  const { settings, counts, teams, players } = snapshot;
  const resolvedEventProfile = createEventProfile(settings.eventProfile, settings.auctionName);
  const activeWelcomeStyle = resolveConcreteWelcomeStyle(resolvedEventProfile);
  const activeTheme = queryTheme ?? settings.auctionTheme;
  const activeRouletteTheme =
    queryRouletteTheme ?? resolvedEventProfile.rouletteTheme ?? DEFAULT_ROULETTE_THEME;
  const liveViewUrl = typeof window !== 'undefined' ? `${window.location.origin}/projector` : '';

  const NAV_TABS: Array<{ id: LiveTab; label: string }> = [
    { id: 'welcome', label: 'WELCOME' },
    { id: 'auction', label: 'AUCTION' },
    { id: 'teams', label: `TEAMS (${teams.length})` },
    { id: 'players', label: `PLAYERS (${counts.total})` },
  ];

  return (
    <div
      className={`min-h-screen flex flex-col ${
        theme === 'light' ? 'bg-[#EDF2F7] text-slate-900' : 'text-white'
      }`}
      style={
        theme === 'dark'
          ? {
              background:
                'radial-gradient(ellipse at 50% 0%, #172554 0%, #050914 65%, #030712 100%)',
            }
          : undefined
      }
    >
      {/* Flush Single-Row Broadcast Header */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#060A14]/95 backdrop-blur-md">
        <div className="h-[2px] w-full kpfs-gradient" />
        <div className="flex w-full flex-wrap lg:flex-nowrap items-center justify-between gap-2.5 px-4 sm:px-6 lg:px-8 py-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 shrink-0 flex items-center rounded-xl border border-white/10 bg-white/[0.04] px-2.5">
              <KpfsLogo
                logoUrl={settings.eventProfile?.logoUrl}
                alt={settings.auctionName}
                heightClass="h-6"
              />
            </div>
            <div className="rounded-xl kpfs-gradient px-3.5 py-1.5 shadow-glowKpfs min-w-0 max-w-[230px] sm:max-w-[340px] lg:max-w-[420px]">
              <div className="font-geo text-xs sm:text-sm font-extrabold uppercase tracking-wide text-white leading-tight line-clamp-2">
                {settings.auctionName}
              </div>
            </div>
            <span className="hidden sm:inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 px-2.5 py-1 text-[10px] font-bold uppercase text-emerald-300 whitespace-nowrap">
              <Eye className="h-3 w-3" />
              Live
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-white/15 bg-slate-950/70 p-1 text-[11px] font-bold">
            {NAV_TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`rounded-lg px-2.5 py-1 whitespace-nowrap transition ${
                  tab === item.id
                    ? 'bg-amber-400 text-slate-950 shadow'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="rounded-xl border border-white/15 bg-white/5 p-2 hover:bg-white/10"
              title="Show Venue Spectator QR Code"
            >
              <QrCode className="h-4 w-4 text-emerald-300" />
            </button>

            {tab === 'welcome' && (
              <button
                type="button"
                onClick={() => setWelcomeReplayKey((k) => k + 1)}
                className="rounded-xl border border-white/15 bg-white/5 p-2 hover:bg-white/10 active:scale-95 transition"
                title="Replay Welcome Animation"
              >
                <RotateCcw className="h-4 w-4 text-emerald-300" />
              </button>
            )}

            <ThemeToggleButton />

            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              className="rounded-xl border border-white/15 bg-white/5 p-2 hover:bg-white/10"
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
              onClick={toggleFullscreen}
              className="rounded-xl border border-white/15 bg-white/5 p-2 hover:bg-white/10"
              title="Fullscreen"
            >
              {isFs ? (
                <Minimize2 className="h-4 w-4 text-amber-400" />
              ) : (
                <Maximize2 className="h-4 w-4 text-amber-400" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Projector Canvas */}
      <main className="w-full flex-1 flex flex-col px-4 sm:px-6 lg:px-8 py-4 min-h-0">
        {tab === 'welcome' && (
          <WelcomeStageView
            eventProfile={resolvedEventProfile}
            welcomeStyle={activeWelcomeStyle}
            players={players}
            intensity={resolvedEventProfile.welcomeIntensity ?? 'balanced'}
            speed={resolvedEventProfile.welcomeSpeed ?? 1.0}
            soundEnabled={soundEnabled}
            stageStatus={snapshot.stage.status}
            rouletteOpen={snapshot.stage.rouletteOpen}
            teamsCount={teams.length}
            counts={counts}
            replayKey={welcomeReplayKey}
            onEnterStage={() => setTab('auction')}
          />
        )}

        {tab === 'auction' && (
          <AnimatePresence mode="wait">
            {!snapshot.activePlayer ||
            snapshot.stage.rouletteOpen ||
            ((snapshot.stage.status === 'sold' || snapshot.stage.status === 'unsold') &&
              verdictReturnedToWheel) ? (
              <motion.div
                key="projector-roulette-wheel"
                initial={{ opacity: 0, scale: 0.985 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.985 }}
                transition={{ duration: 0.25 }}
                className="relative flex flex-1 min-h-[420px] w-full items-center justify-center overflow-hidden"
              >
                {/* Softly faded visible Projector stage behind unboxed Spinning Wheel */}
                <div className="pointer-events-none select-none absolute inset-0 opacity-25 blur-[2px]">
                  <ProjectorStageView
                    theme={activeTheme}
                    snapshot={snapshot}
                    soundEnabled={false}
                  />
                </div>
                <div className="relative z-10 w-full">
                  <CenterCasinoRouletteStage
                    mode="projector"
                    stage={snapshot.stage}
                    players={snapshot.players}
                    currency={settings.currencyLabel}
                    soundEnabled={soundEnabled}
                    wheelTheme={activeRouletteTheme}
                  />
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="projector-live-bidding"
                initial={{ opacity: 0, scale: 0.985 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.985 }}
                transition={{ duration: 0.25 }}
                className="flex-1 flex flex-col min-h-0"
              >
                <ProjectorStageView
                  theme={activeTheme}
                  snapshot={snapshot}
                  soundEnabled={soundEnabled}
                />
              </motion.div>
            )}
          </AnimatePresence>
        )}

        {tab === 'teams' && (
          <div className="flex-1 flex flex-col gap-4 min-h-0">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/15 bg-[#0A1633]/85 px-4 py-3">
              <div className="flex items-center gap-2">
                <Users className="h-5 w-5 text-[#0DC0E8]" />
                <h2 className="font-geo text-xl font-extrabold uppercase text-white">
                  Franchise Teams &amp; Live Purse Tracker
                </h2>
              </div>
              <div className="flex items-center gap-1 rounded-xl border border-white/15 bg-slate-950/70 p-1">
                <button
                  type="button"
                  onClick={() => setTeamsLayout('grid')}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold inline-flex items-center gap-1 ${
                    teamsLayout === 'grid' ? 'bg-amber-400 text-slate-950' : 'text-slate-300'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" /> Grid
                </button>
                <button
                  type="button"
                  onClick={() => setTeamsLayout('list')}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold inline-flex items-center gap-1 ${
                    teamsLayout === 'list' ? 'bg-amber-400 text-slate-950' : 'text-slate-300'
                  }`}
                >
                  <List className="h-3.5 w-3.5" /> List
                </button>
              </div>
            </div>

            {teams.length === 0 ? (
              <div className="rounded-3xl border border-white/10 bg-[#0A1633]/80 p-12 text-center text-sm text-slate-400">
                No teams registered yet.
              </div>
            ) : teamsLayout === 'grid' ? (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {teams.map((team) => {
                  const teamPlayers = players.filter(
                    (p) => p.status === 'sold' && p.soldToUserId === team.id
                  );
                  const { reserveBalance: reserveBal, maxBidAllowed: maxBid } = calculatePurseReservation(
                    team.remainingPurse,
                    teamPlayers,
                    settings,
                    snapshot.activePlayer?.category ?? 'Boys'
                  );
                  return (
                    <button
                      key={team.id}
                      type="button"
                      onClick={() => setSelectedTeam(team)}
                      className="text-left rounded-2xl border border-white/15 bg-white text-slate-900 shadow-2xl overflow-hidden flex items-stretch hover:ring-2 hover:ring-amber-400 transition"
                    >
                      <div
                        data-keep-dark="true"
                        className="w-28 sm:w-32 shrink-0 flex flex-col items-center justify-center p-4 text-white"
                        style={{ backgroundColor: team.teamColor }}
                      >
                        {team.teamLogoUrl ? (
                          <div className="mb-1.5 flex h-12 w-12 items-center justify-center overflow-hidden rounded-xl border border-white/25 bg-slate-950/70 p-1 shadow">
                            <img
                              src={team.teamLogoUrl}
                              alt={`${team.teamName} logo`}
                              className="h-full w-full object-contain"
                            />
                          </div>
                        ) : (
                          <Shield className="h-9 w-9 mb-1 opacity-90" />
                        )}
                        <div className="font-display text-2xl font-extrabold">{team.teamCode}</div>
                        <div className="text-[10px] font-bold uppercase opacity-80 truncate max-w-full">
                          {team.captainName}
                        </div>
                      </div>
                      <div className="flex-1 divide-y divide-slate-200 text-xs sm:text-sm">
                        <div className="flex items-center justify-between px-4 py-2 bg-blue-900 text-white font-extrabold uppercase">
                          <span>TEAM</span>
                          <span>{team.teamName}</span>
                        </div>
                        <div className="flex items-center justify-between px-4 py-2">
                          <span className="font-bold text-slate-500 uppercase">Squad Size</span>
                          <span className="font-extrabold text-slate-900">
                            {team.squadCount} / {settings.maxSquadSize}
                          </span>
                        </div>
                        <div className="flex items-center justify-between px-4 py-2 bg-slate-50">
                          <span className="font-bold text-slate-500 uppercase">Balance</span>
                          <span className="font-extrabold text-emerald-700 tabular-nums-strict">
                            {formatCurrency(team.remainingPurse, settings.currencyLabel)} /{' '}
                            {formatCurrency(team.totalPurse, settings.currencyLabel)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between px-4 py-2">
                          <span className="font-bold text-slate-500 uppercase">Max Bid</span>
                          <span className="font-extrabold text-blue-700 tabular-nums-strict">
                            {formatCurrency(maxBid, settings.currencyLabel)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between px-4 py-2 bg-slate-50">
                          <span className="font-bold text-slate-500 uppercase">Reserve Bal.</span>
                          <span className="font-bold text-slate-700 tabular-nums-strict">
                            {formatCurrency(reserveBal, settings.currencyLabel)}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-white/15 bg-[#0A1633]/90">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-white/10 text-[11px] uppercase text-slate-400">
                    <tr>
                      <th className="py-3 px-4">Team</th>
                      <th className="py-3 px-4">Captain</th>
                      <th className="py-3 px-4">Squad Size</th>
                      <th className="py-3 px-4 text-right">Balance</th>
                      <th className="py-3 px-4 text-right">Max Bid</th>
                      <th className="py-3 px-4 text-right">Reserve Bal.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {teams.map((team) => {
                      const teamPlayers = players.filter(
                        (p) => p.status === 'sold' && p.soldToUserId === team.id
                      );
                      const { reserveBalance: reserveBal, maxBidAllowed: maxBid } = calculatePurseReservation(
                        team.remainingPurse,
                        teamPlayers,
                        settings,
                        snapshot.activePlayer?.category ?? 'Boys'
                      );
                      return (
                        <tr
                          key={team.id}
                          onClick={() => setSelectedTeam(team)}
                          className="hover:bg-white/5 cursor-pointer"
                        >
                          <td className="py-3 px-4 font-bold text-white flex items-center gap-2.5">
                            <TeamLogoBadge
                              teamCode={team.teamCode}
                              teamColor={team.teamColor}
                              teamLogoUrl={team.teamLogoUrl}
                              teamName={team.teamName}
                              size="sm"
                            />
                            {team.teamName}
                          </td>
                          <td className="py-3 px-4 text-slate-300">{team.captainName}</td>
                          <td className="py-3 px-4 font-bold text-white">
                            {team.squadCount} / {settings.maxSquadSize}
                          </td>
                          <td className="py-3 px-4 text-right font-bold text-emerald-300 tabular-nums-strict">
                            {formatCurrency(team.remainingPurse, settings.currencyLabel)}
                          </td>
                          <td className="py-3 px-4 text-right font-bold text-[#0DC0E8] tabular-nums-strict">
                            {formatCurrency(maxBid, settings.currencyLabel)}
                          </td>
                          <td className="py-3 px-4 text-right text-slate-300 tabular-nums-strict">
                            {formatCurrency(reserveBal, settings.currencyLabel)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'players' && (
          <div className="flex-1 flex flex-col gap-5 min-h-0">
            {/* Sleek KPFS Filter & View Bar */}
            <div className="glass-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3.5">
              <div className="flex flex-wrap items-center gap-2">
                {[
                  { id: 'all' as const, label: `All (${counts.total})` },
                  { id: 'available' as const, label: `Available (${counts.available})` },
                  { id: 'sold' as const, label: `Sold (${counts.sold})` },
                  { id: 'unsold' as const, label: `Unsold (${counts.unsold})` },
                ].map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setPlayerStatusFilter(pill.id)}
                    className={`rounded-xl px-3.5 py-1.5 text-xs font-extrabold uppercase tracking-wide transition ${
                      playerStatusFilter === pill.id
                        ? 'kpfs-gradient text-white shadow-glowKpfs'
                        : 'border border-white/15 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    value={playerSearch}
                    onChange={(e) => setPlayerSearch(e.target.value)}
                    placeholder="Search player..."
                    className="w-44 sm:w-56 rounded-xl border border-white/15 bg-slate-950/75 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-[#0DC0E8] focus:outline-none"
                  />
                </div>

                <select
                  value={playerRoleFilter}
                  onChange={(e) => setPlayerRoleFilter(e.target.value as 'all' | PlayerRole)}
                  className="rounded-xl border border-white/15 bg-slate-950/75 px-3 py-1.5 text-xs font-bold text-white"
                >
                  <option value="all">All Roles</option>
                  <option value="Batter">Batter</option>
                  <option value="Bowler">Bowler</option>
                  <option value="All-Rounder">All-Rounder</option>
                  <option value="Wicketkeeper">Wicketkeeper</option>
                  <option value="None of This">None of This</option>
                </select>

                <div className="flex items-center gap-1 rounded-xl border border-white/15 bg-slate-950/70 p-1">
                  <button
                    type="button"
                    onClick={() => setPlayersLayout('grid')}
                    className={`rounded-lg px-2 py-1 text-xs font-bold transition ${
                      playersLayout === 'grid' ? 'bg-[#0DC0E8] text-slate-950' : 'text-slate-300'
                    }`}
                    title="Grid View"
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlayersLayout('list')}
                    className={`rounded-lg px-2 py-1 text-xs font-bold transition ${
                      playersLayout === 'list' ? 'bg-[#0DC0E8] text-slate-950' : 'text-slate-300'
                    }`}
                    title="List View"
                  >
                    <List className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {filteredPlayers.length === 0 ? (
              <div className="glass-card rounded-3xl p-12 text-center text-sm text-slate-400">
                No players match the current filter.
              </div>
            ) : playersLayout === 'grid' ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {filteredPlayers.slice(0, playersRenderLimit).map((p, idx) => {
                  const winningTeam = p.soldToUserId ? teamsMap.get(p.soldToUserId) : undefined;
                  const topAccentColor =
                    p.status === 'sold'
                      ? winningTeam?.teamColor || '#10B981'
                      : p.status === 'unsold'
                        ? '#EF4444'
                        : '#0DC0E8';

                  return (
                    <div
                      key={p.id}
                      className="glass-card group relative overflow-hidden rounded-2xl transition hover:-translate-y-0.5 flex flex-col justify-between"
                    >
                      {/* Top Color Strip */}
                      <div className="h-1 w-full" style={{ backgroundColor: topAccentColor }} />

                      <div className="p-4 space-y-3.5">
                        {/* Lot # + Status Pill */}
                        <div className="flex items-center justify-between gap-2">
                          <span className="rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-400">
                            #{idx + 1}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                              p.status === 'sold'
                                ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                : p.status === 'unsold'
                                  ? 'border border-rose-500/40 bg-rose-500/15 text-rose-300'
                                  : 'border border-[#0DC0E8]/40 bg-[#0DC0E8]/15 text-[#0DC0E8]'
                            }`}
                          >
                            {p.status}
                          </span>
                        </div>

                        {/* Avatar + Name + Role/Tier */}
                        <div className="flex items-center gap-3.5">
                          <PlayerAvatar
                            player={p}
                            size="md"
                            className="ring-2 ring-white/10 shadow-lg shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <h3 className="truncate font-geo text-base font-extrabold uppercase text-white leading-snug">
                              {p.name}
                            </h3>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                                  ROLE_META[p.role].badgeClass
                                }`}
                              >
                                {p.role}
                              </span>
                              <span className="rounded-md bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                                {p.tier}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Footer Strip: Price + Sold Franchise */}
                      <div className="flex items-center justify-between gap-2 border-t border-white/10 bg-white/[0.02] px-4 py-2.5">
                        <div>
                          <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
                            {p.status === 'sold' ? 'Sold Price' : 'Base Price'}
                          </div>
                          <div
                            className={`font-display text-xl font-extrabold leading-none tabular-nums-strict ${
                              p.status === 'sold' ? 'text-emerald-300' : 'text-amber-300'
                            }`}
                          >
                            {formatCurrency(
                              p.status === 'sold' ? p.soldPrice ?? p.basePrice : p.basePrice,
                              settings.currencyLabel
                            )}
                          </div>
                        </div>

                        {winningTeam ? (
                          <div className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-bold text-white max-w-[140px]">
                            <span
                              className="h-2 w-2 rounded-full shrink-0"
                              style={{ backgroundColor: winningTeam.teamColor }}
                            />
                            <span className="truncate">{winningTeam.teamName}</span>
                          </div>
                        ) : (
                          <span className="text-[11px] font-semibold text-slate-400">
                            {p.status === 'unsold' ? 'Passed' : 'In Pool'}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="glass-card overflow-hidden rounded-2xl">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead className="border-b border-white/10 bg-slate-950/60 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      <tr>
                        <th className="py-3 px-4">#</th>
                        <th className="py-3 px-4">Player</th>
                        <th className="py-3 px-4">Role &amp; Tier</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Franchise</th>
                        <th className="py-3 px-4 text-right">Price</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06]">
                      {filteredPlayers.slice(0, playersRenderLimit).map((p, idx) => {
                        const winningTeam = p.soldToUserId ? teamsMap.get(p.soldToUserId) : undefined;
                        return (
                          <tr key={p.id} className="hover:bg-white/[0.03]">
                            <td className="py-2.5 px-4 font-mono text-xs text-slate-400">{idx + 1}</td>
                            <td className="py-2.5 px-4">
                              <div className="flex items-center gap-2.5">
                                <PlayerAvatar player={p} size="sm" />
                                <span className="font-bold text-white">{p.name}</span>
                              </div>
                            </td>
                            <td className="py-2.5 px-4 text-xs">
                              <span
                                className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                                  ROLE_META[p.role].badgeClass
                                }`}
                              >
                                {p.role}
                              </span>{' '}
                              <span className="ml-1 text-slate-300">{p.tier}</span>
                            </td>
                            <td className="py-2.5 px-4">
                              <span
                                className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                                  p.status === 'sold'
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : p.status === 'unsold'
                                      ? 'bg-rose-500/20 text-rose-300'
                                      : 'bg-[#0DC0E8]/20 text-[#0DC0E8]'
                                }`}
                              >
                                {p.status}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-xs">
                              {winningTeam ? (
                                <span className="inline-flex items-center gap-1.5 font-bold text-white">
                                  <span
                                    className="h-2 w-2 rounded-full"
                                    style={{ backgroundColor: winningTeam.teamColor }}
                                  />
                                  {winningTeam.teamName}
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-right font-display text-base font-extrabold text-emerald-300 tabular-nums-strict">
                              {formatCurrency(
                                p.status === 'sold' ? p.soldPrice ?? p.basePrice : p.basePrice,
                                settings.currencyLabel
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            {filteredPlayers.length > playersRenderLimit && (
              <div className="flex flex-wrap items-center justify-center gap-3 py-2">
                <span className="text-xs font-semibold text-slate-400">
                  Showing {Math.min(playersRenderLimit, filteredPlayers.length)} of {filteredPlayers.length} players
                </span>
                <button
                  type="button"
                  onClick={() => setPlayersRenderLimit((prev) => prev + 120)}
                  className="rounded-xl border border-[#0DC0E8]/40 bg-[#0DC0E8]/15 px-4 py-1.5 text-xs font-extrabold uppercase text-[#0DC0E8] hover:bg-[#0DC0E8]/25"
                >
                  Load +120 More
                </button>
                <button
                  type="button"
                  onClick={() => setPlayersRenderLimit(filteredPlayers.length)}
                  className="rounded-xl border border-white/15 bg-white/5 px-4 py-1.5 text-xs font-bold uppercase text-slate-200 hover:bg-white/10"
                >
                  Show All ({filteredPlayers.length})
                </button>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Team Bought Squad Modal */}
      {selectedTeam && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-3xl border border-white/20 bg-[#0A1633] p-6 shadow-2xl max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-white/10 pb-3 mb-4">
              <div className="flex items-center gap-3">
                <TeamLogoBadge
                  teamCode={selectedTeam.teamCode}
                  teamColor={selectedTeam.teamColor}
                  teamLogoUrl={selectedTeam.teamLogoUrl}
                  teamName={selectedTeam.teamName}
                  size="lg"
                />
                <div>
                  <h3 className="font-geo text-xl font-extrabold uppercase text-white">
                    {selectedTeam.teamName} Squad
                  </h3>
                  <p className="text-xs text-slate-300">
                    Captain: {selectedTeam.captainName} • Balance:{' '}
                    {formatCurrency(selectedTeam.remainingPurse, settings.currencyLabel)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTeam(null)}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2">
              {players.filter((p) => p.status === 'sold' && p.soldToUserId === selectedTeam.id)
                .length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-400">
                  No players bought by {selectedTeam.teamName} yet.
                </div>
              ) : (
                players
                  .filter((p) => p.status === 'sold' && p.soldToUserId === selectedTeam.id)
                  .map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-950/70 px-4 py-2.5"
                    >
                      <div className="flex items-center gap-3">
                        <PlayerAvatar player={p} size="sm" />
                        <div>
                          <div className="font-bold text-white text-sm">{p.name}</div>
                          <div className="text-xs text-slate-400">
                            {p.role} • {p.tier}
                          </div>
                        </div>
                      </div>
                      <div className="font-display text-lg font-extrabold text-emerald-300 tabular-nums-strict">
                        {formatCurrency(p.soldPrice ?? 0, settings.currencyLabel)}
                      </div>
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Venue Spectator QR Modal */}
      {qrOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl border border-white/20 bg-[#0A1633] p-6 text-center shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-geo text-lg font-extrabold uppercase text-white">
                Scan For Live View
              </h3>
              <button
                type="button"
                onClick={() => setQrOpen(false)}
                className="rounded-lg p-1 text-slate-300 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex justify-center">
              <QrCodeBox
                value={liveViewUrl}
                size={190}
                label="Live Spectator View"
                downloadName="kpfs-live-view-qr.png"
              />
            </div>
            <p className="text-xs text-slate-300">
              Spectators &amp; Captains can scan to follow live bids, team purses, and player pools on mobile.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
