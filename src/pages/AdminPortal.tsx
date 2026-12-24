import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Award,
  BarChart3,
  ClipboardList,
  Disc3,
  Gavel,
  History,
  LogOut,
  MonitorPlay,
  Settings,
  ShieldCheck,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { auctionBackend } from '../services/backend';
import { AdminSnapshot, AdminTab, LobbyReadiness } from '../types/auction';
import { createEventProfile, syncDocumentTitle } from '../utils/auctionLogic';
import { KpfsLogo } from '../components/KpfsLogo';
import { ThemeToggleButton } from '../components/ThemeToggleButton';
import { CenterCasinoRouletteStage } from '../components/CenterCasinoRouletteStage';
import { AdminStageTab } from './admin/AdminStageTab';
import { AdminDraftMatrixTab } from './admin/AdminDraftMatrixTab';
import { AdminPlayersTab } from './admin/AdminPlayersTab';
import { AdminBiddersTab } from './admin/AdminBiddersTab';
import { AdminRulesResultsTab } from './admin/AdminRulesResultsTab';
import { AdminEventProfileTab } from './admin/AdminEventProfileTab';
import { AdminLogsTab } from './admin/AdminLogsTab';
import { AdminAccountControlPanel } from '../components/AdminAccountControlPanel';

const ADMIN_TABS: { id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'stage', label: 'Stage', icon: Gavel },
  { id: 'dashboards', label: 'Boards', icon: ClipboardList },
  { id: 'players', label: 'Players', icon: Users },
  { id: 'bidders', label: 'Teams', icon: ShieldCheck },
  { id: 'settings', label: 'Rules', icon: BarChart3 },
  { id: 'event', label: 'Event Profile', icon: Award },
  { id: 'logs', label: 'Logs', icon: History },
];

const EMPTY_READINESS: LobbyReadiness = {
  totalCaptains: 0,
  activeCaptains: 0,
  pendingCaptains: 0,
  allReady: false,
  captains: [],
};

export const AdminPortal: React.FC = () => {
  const { profile, signOut } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>('stage');
  const [snapshot, setSnapshot] = useState<AdminSnapshot | null>(null);
  const [readiness, setReadiness] = useState<LobbyReadiness>(EMPTY_READINESS);
  const [realtimeOnlineIds, setRealtimeOnlineIds] = useState<string[]>([]);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [accountControlOpen, setAccountControlOpen] = useState(false);

  const refreshInFlightRef = useRef(false);
  const queuedRefreshRef = useRef(false);
  const liveInFlightRef = useRef(false);
  const activeTabRef = useRef<AdminTab>(activeTab);
  activeTabRef.current = activeTab;
  const realtimeSyncTimerRef = useRef<number | null>(null);

  const refresh = useCallback(async () => {
    if (refreshInFlightRef.current) {
      queuedRefreshRef.current = true;
      return;
    }
    refreshInFlightRef.current = true;
    try {
      const [data, ready] = await Promise.all([
        auctionBackend.fetchAdminSnapshot(),
        auctionBackend.fetchLobbyReadiness().catch(() => EMPTY_READINESS),
      ]);
      setSnapshot(data);
      setReadiness(ready);
    } finally {
      refreshInFlightRef.current = false;
      if (queuedRefreshRef.current) {
        queuedRefreshRef.current = false;
        void refresh();
      }
    }
  }, []);

  const refreshLiveFeed = useCallback(async () => {
    if (liveInFlightRef.current) return;
    liveInFlightRef.current = true;
    try {
      const tick = await auctionBackend.fetchAdminLiveFeed();
      setSnapshot((prev) => {
        if (!prev) return prev;
        const s0 = prev.stage;
        const s1 = tick.stage;
        const stageSame =
          s0.activePlayerId === s1.activePlayerId &&
          s0.status === s1.status &&
          s0.currentBid === s1.currentBid &&
          s0.bidCount === s1.bidCount &&
          s0.highestBidderId === s1.highestBidderId &&
          s0.rouletteOpen === s1.rouletteOpen &&
          s0.rouletteSpinId === s1.rouletteSpinId;
        const bidsSame =
          prev.bids.length === tick.bids.length &&
          prev.bids[0]?.id === tick.bids[0]?.id &&
          prev.bids[0]?.amount === tick.bids[0]?.amount;
        if (stageSame && bidsSame) return prev;
        return {
          ...prev,
          stage: tick.stage,
          bids: tick.bids,
        };
      });
    } catch {
      // ignore transient poll hiccups
    } finally {
      liveInFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!profile || !profile.approved || profile.role !== 'admin') return undefined;
    void refresh();

    const scheduleRealtimeRefresh = () => {
      if (realtimeSyncTimerRef.current !== null) {
        window.clearTimeout(realtimeSyncTimerRef.current);
      }
      realtimeSyncTimerRef.current = window.setTimeout(() => {
        realtimeSyncTimerRef.current = null;
        if (activeTabRef.current === 'stage') {
          void refreshLiveFeed();
        }
        void refresh();
      }, 160);
    };

    const unsub = auctionBackend.subscribeAdmin(
      scheduleRealtimeRefresh,
      {
        onBidInsert: (bid) => {
          setSnapshot((prev) => {
            if (!prev) return prev;
            const exists = prev.bids.some((b) => b.id === bid.id);
            const nextBids = exists ? prev.bids : [bid, ...prev.bids].slice(0, 120);
            const shouldBumpStage =
              prev.stage.activePlayerId === bid.playerId &&
              bid.amount >= prev.stage.currentBid;
            return {
              ...prev,
              bids: nextBids,
              stage: shouldBumpStage
                ? {
                    ...prev.stage,
                    currentBid: bid.amount,
                    highestBidderId: bid.userId,
                    bidCount: exists ? prev.stage.bidCount : prev.stage.bidCount + 1,
                  }
                : prev.stage,
            };
          });
        },
        onStageChange: (nextStage) => {
          setSnapshot((prev) => (prev ? { ...prev, stage: nextStage } : prev));
        },
      }
    );
    const unsubPresence = auctionBackend.subscribeLobbyPresence(profile, (ids) => {
      setRealtimeOnlineIds(ids);
    });
    const liveInterval = window.setInterval(() => {
      if (activeTabRef.current === 'stage') {
        void refreshLiveFeed();
      }
    }, 500);
    const fullInterval = window.setInterval(() => {
      if (activeTabRef.current === 'stage' || !refreshInFlightRef.current) {
        void refresh();
      }
    }, 2000);
    return () => {
      if (realtimeSyncTimerRef.current !== null) {
        window.clearTimeout(realtimeSyncTimerRef.current);
        realtimeSyncTimerRef.current = null;
      }
      unsub();
      unsubPresence();
      window.clearInterval(liveInterval);
      window.clearInterval(fullInterval);
    };
  }, [profile, refresh, refreshLiveFeed]);

  useEffect(() => {
    if (activeTab === 'stage' && profile?.role === 'admin') {
      void refreshLiveFeed();
    }
  }, [activeTab, profile?.role, refreshLiveFeed]);

  // Auto-return stage & projector back to centered Roulette Wheel ~3.1s after SOLD / UNSOLD verdict
  useEffect(() => {
    if (!profile || profile.role !== 'admin' || !snapshot) return undefined;
    const status = snapshot.stage.status;
    const playerId = snapshot.stage.activePlayerId;
    if ((status !== 'sold' && status !== 'unsold') || !playerId) return undefined;

    const timer = window.setTimeout(async () => {
      try {
        const returned = await auctionBackend.returnToRouletteAfterVerdict(playerId);
        if (returned) {
          await refresh();
        }
      } catch {
        // Already returned or next spin started
      }
    }, 3100);

    return () => window.clearTimeout(timer);
  }, [profile, snapshot?.stage.status, snapshot?.stage.activePlayerId, refresh]);

  useEffect(() => {
    if (!snapshot) return;
    syncDocumentTitle(snapshot.settings.eventProfile, snapshot.settings.auctionName);
  }, [snapshot?.settings.auctionName, snapshot?.settings.eventProfile]);

  if (!profile || !profile.approved || profile.role !== 'admin') {
    return null;
  }

  if (!snapshot) {
    return (
      <div className="min-h-screen stadium-bg flex items-center justify-center text-slate-400 text-sm">
        Loading Admin Command Center...
      </div>
    );
  }

  const soldCount = snapshot.players.filter((p) => p.status === 'sold').length;
  const bidderCount = snapshot.profiles.filter((p) => p.role === 'user').length;
  const pendingRegistrationCount = Array.isArray(snapshot.registrations)
    ? snapshot.registrations.filter((r) => r.status === 'pending').length
    : 0;

  return (
    <div className="min-h-screen stadium-bg text-slate-100 flex flex-col">
      <header className="no-print sticky top-0 z-40 border-b border-white/10 bg-[#060A14]/95 backdrop-blur-md">
        <div className="h-[2px] w-full kpfs-gradient" />
        <div className="flex w-full flex-wrap lg:flex-nowrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => setActiveTab('event')}
            title="Edit Event Profile"
            className="flex items-center gap-3 min-w-0 text-left group"
          >
            <div className="flex flex-col items-center gap-1 shrink-0">
              <div className="h-9 flex items-center rounded-xl border border-white/10 bg-white/[0.03] px-2.5 group-hover:border-[#0DC0E8]/45 transition">
                <KpfsLogo
                  logoUrl={snapshot.settings.eventProfile?.logoUrl}
                  alt={snapshot.settings.auctionName}
                  heightClass="h-6"
                />
              </div>
              <span className="rounded-md bg-amber-400 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-slate-950 leading-none">
                Admin
              </span>
            </div>
            <div className="min-w-0">
              <h1 className="max-w-[240px] sm:max-w-[300px] xl:max-w-[340px] line-clamp-2 font-geo text-xs sm:text-sm font-extrabold uppercase text-white leading-tight group-hover:text-[#0DC0E8] transition-colors">
                {snapshot.settings.auctionName}
              </h1>
              <p className="text-[11px] text-slate-400 mt-1 tabular-nums-strict">
                {bidderCount} Captains • {soldCount} Sold • {snapshot.players.length} Players
              </p>
            </div>
          </button>

          <nav className="order-3 w-full lg:order-2 lg:w-auto flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-slate-950/80 px-1.5 py-1.5 overflow-x-auto">
            {ADMIN_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              const showPendingBadge = tab.id === 'players' && pendingRegistrationCount > 0;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative h-8 flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold transition ${
                    showPendingBadge ? 'mr-1' : ''
                  } ${
                    active
                      ? 'kpfs-gradient text-white shadow-sm'
                      : 'text-slate-400 hover:bg-white/5 hover:text-white border border-transparent'
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#0DC0E8]' : ''}`} />
                  {tab.label}
                  {showPendingBadge && (
                    <span
                      title={`${pendingRegistrationCount} new player registration(s)`}
                      aria-label={`${pendingRegistrationCount} pending player registrations`}
                      className="players-reg-badge absolute -top-1 -right-1 z-10 min-w-[17px] h-[17px] px-1 rounded-full bg-yellow-400 text-slate-950 text-[10px] font-black leading-none flex items-center justify-center ring-2 ring-white dark:ring-[#060A14] shadow-sm tabular-nums-strict"
                    >
                      {pendingRegistrationCount > 99 ? '99+' : pendingRegistrationCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="order-2 lg:order-3 flex items-center gap-2 shrink-0">
            <a
              href="/projector"
              target="_blank"
              rel="noreferrer"
              className="h-9 inline-flex items-center gap-1.5 rounded-xl kpfs-gradient px-3.5 text-xs font-bold uppercase text-white shadow-glowKpfs hover:brightness-110"
              title="Open Big-Screen Projector View"
            >
              <MonitorPlay className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">Live Projector</span>
            </a>

            <ThemeToggleButton />

            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              className="h-9 w-9 inline-flex items-center justify-center rounded-xl border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10"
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
              onClick={() => setAccountControlOpen(true)}
              className="h-9 w-9 inline-flex items-center justify-center rounded-xl border border-white/15 bg-white/5 text-slate-200 hover:border-[#0DC0E8]/50 hover:text-[#0DC0E8] hover:bg-white/10"
              title="Account Control, Devices & System Logics"
              aria-label="Open Account Control & Device Security Settings"
            >
              <Settings className="h-4 w-4" />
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

      <main className="w-full flex-1 flex flex-col min-h-0 px-4 py-4 sm:px-6 lg:px-8">
        {activeTab === 'stage' && (
          <AdminStageTab
            snapshot={snapshot}
            readiness={readiness}
            realtimeOnlineIds={realtimeOnlineIds}
            soundEnabled={soundEnabled}
            onRefresh={refresh}
          />
        )}
        {activeTab === 'dashboards' && (
          <AdminDraftMatrixTab
            snapshot={snapshot}
            readiness={readiness}
            realtimeOnlineIds={realtimeOnlineIds}
            onRefresh={refresh}
          />
        )}
        {activeTab === 'players' && (
          <AdminPlayersTab
            snapshot={snapshot}
            onRefresh={refresh}
          />
        )}
        {activeTab === 'bidders' && (
          <AdminBiddersTab snapshot={snapshot} onRefresh={refresh} />
        )}
        {activeTab === 'settings' && (
          <AdminRulesResultsTab snapshot={snapshot} onRefresh={refresh} />
        )}
        {activeTab === 'event' && (
          <AdminEventProfileTab snapshot={snapshot} onRefresh={refresh} />
        )}
        {activeTab === 'logs' && <AdminLogsTab snapshot={snapshot} onRefresh={refresh} />}
      </main>

      <AdminAccountControlPanel
        open={accountControlOpen}
        onClose={() => setAccountControlOpen(false)}
        snapshot={snapshot}
        readiness={readiness}
        onRefreshSnapshot={refresh}
      />

      {snapshot.stage.rouletteOpen && snapshot.stage.rouletteSpinId && (() => {
        const wheelTheme = createEventProfile(
          snapshot.settings.eventProfile,
          snapshot.settings.auctionName
        ).rouletteTheme;
        const isKpfs = wheelTheme === 'kpfs';
        return (
          <div
            data-keep-dark="true"
            className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[3px]"
          >
            <div
              className={`mb-2 inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-extrabold uppercase tracking-[0.18em] ${
                isKpfs
                  ? 'border-[#0DC0E8]/45 bg-[#3851A1]/25 text-[#0DC0E8]'
                  : 'border-amber-400/35 bg-amber-500/15 text-amber-300'
              }`}
            >
              <Disc3 className="h-4 w-4 animate-spin" />
              {isKpfs ? 'KPFS Roulette • KPFS Edition Live Cast' : 'KPFS Roulette • Black & Red Live Cast'}
            </div>
            <CenterCasinoRouletteStage
              mode="spectator"
              stage={snapshot.stage}
              players={snapshot.players}
              currency={snapshot.settings.currencyLabel}
              soundEnabled={soundEnabled}
              wheelTheme={wheelTheme}
              canFinalizeOpen
              finalizeDelayOffsetMs={900}
              onAfterOpen={() => void refresh()}
            />
          </div>
        );
      })()}
    </div>
  );
};
