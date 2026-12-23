import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  MonitorPlay,
  Palette,
  QrCode,
  Radio,
  RotateCcw,
  Sliders,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import {
  AdminSnapshot,
  AuctionThemeId,
  PublicBroadcastSnapshot,
  WelcomeAnimationStyle,
} from '../../types/auction';
import { auctionBackend } from '../../services/backend';
import { useToast } from '../../context/ToastContext';
import { ProjectorStageView } from '../../components/ProjectorThemes';
import { WelcomeStageView } from '../../components/WelcomeStageView';
import { QrCodeBox } from '../../components/QrCodeBox';
import { createEventProfile } from '../../utils/auctionLogic';

interface AdminBroadcastTabProps {
  snapshot: AdminSnapshot;
  onRefresh: () => Promise<void>;
  onOpenEventProfile?: () => void;
}

const WELCOME_STYLES: {
  id: WelcomeAnimationStyle;
  label: string;
  badge?: string;
  desc: string;
}[] = [
  {
    id: 'stadium',
    label: 'Stadium Glow',
    badge: 'Default',
    desc: 'Drifting aurora orbs + subtle sparks + stadium arc rings.',
  },
  {
    id: 'minimal',
    label: 'Clean Minimal',
    desc: 'Ultra-clean soft light sweep + floating trophy + crisp shimmer.',
  },
  {
    id: 'broadcast',
    label: 'Broadcast Pulse',
    desc: 'Sharper radiating pulse rings + energetic sparks + fast flow.',
  },
];

const AUCTION_THEMES: {
  id: AuctionThemeId;
  label: string;
  desc: string;
  swatches: [string, string, string];
}[] = [
  {
    id: 'classic',
    label: 'CLASSIC',
    desc: 'Stadium night navy, angled gold ribbons & spotlight bid coin',
    swatches: ['#0A1633', '#FFC800', '#072A18'],
  },
  {
    id: 'royal',
    label: 'ROYAL',
    desc: 'Regal violet gradient broadcast stage with gold hierarchy',
    swatches: ['#2E1065', '#FBBF24', '#1E1B4B'],
  },
  {
    id: 'premier',
    label: 'PREMIER',
    desc: 'Magenta prime-time arena with crisp white Player Profile card',
    swatches: ['#701A75', '#FFFFFF', '#A21CAF'],
  },
  {
    id: 'neon',
    label: 'NEON',
    desc: 'Obsidian esports cyber frame with electric KPFS cyan telemetry',
    swatches: ['#04070E', '#0DC0E8', '#FFD21F'],
  },
  {
    id: 'elite',
    label: 'ELITE',
    desc: 'Executive deep-navy & high-contrast clean tabular board',
    swatches: ['#0B132B', '#FFFFFF', '#38BDF8'],
  },
];

export const AdminBroadcastTab: React.FC<AdminBroadcastTabProps> = ({
  snapshot,
  onRefresh,
  onOpenEventProfile,
}) => {
  const { showToast } = useToast();
  const { settings, stage, players, profiles } = snapshot;

  const resolvedEventProfile = createEventProfile(settings.eventProfile, settings.auctionName);
  const activeWelcomeStyle: WelcomeAnimationStyle = resolvedEventProfile.welcomeStyle ?? 'stadium';

  const [previewAuctionTheme, setPreviewAuctionTheme] = useState<AuctionThemeId>(settings.auctionTheme);
  const [previewWelcomeStyle, setPreviewWelcomeStyle] = useState<WelcomeAnimationStyle>(activeWelcomeStyle);
  const [welcomeReplayKey, setWelcomeReplayKey] = useState(0);
  const [savingWelcome, setSavingWelcome] = useState(false);
  const [openQrLabel, setOpenQrLabel] = useState<string | null>(null);

  useEffect(() => {
    setPreviewAuctionTheme(settings.auctionTheme);
  }, [settings.auctionTheme]);

  useEffect(() => {
    setPreviewWelcomeStyle(activeWelcomeStyle);
  }, [activeWelcomeStyle]);

  const previewSnapshot: PublicBroadcastSnapshot = useMemo(() => {
    const active =
      players.find((p) => p.id === stage.activePlayerId) ??
      players.find((p) => p.status === 'available') ??
      players[0] ??
      null;
    let available = 0;
    let sold = 0;
    let unsold = 0;
    for (const p of players) {
      if (p.status === 'available') available += 1;
      else if (p.status === 'sold') sold += 1;
      else unsold += 1;
    }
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
      counts: { total: players.length, available, sold, unsold },
      teams,
      players,
    };
  }, [players, profiles, settings, stage]);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const projectorUrl = `${origin}/projector`;
  const registerUrl = `${origin}/player-registration`;

  const copyLink = async (label: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      showToast(`Copied ${label} link!`, 'success');
    } catch {
      showToast(url, 'info');
    }
  };

  const applyAuctionTheme = async (themeId: AuctionThemeId) => {
    await auctionBackend.updateSettings({ ...settings, auctionTheme: themeId });
    await onRefresh();
    showToast(`Applied ${themeId.toUpperCase()} Projector Theme!`, 'success');
  };

  const applyWelcomeStyle = async (styleId: WelcomeAnimationStyle) => {
    setSavingWelcome(true);
    try {
      const nextEventProfile = createEventProfile(
        { ...resolvedEventProfile, welcomeStyle: styleId },
        settings.auctionName
      );
      await auctionBackend.updateSettings({
        ...settings,
        auctionName: nextEventProfile.eventName,
        eventProfile: nextEventProfile,
      });
      await onRefresh();
      const meta = WELCOME_STYLES.find((s) => s.id === styleId);
      showToast(`Applied ${meta?.label ?? styleId} Welcome Stage animation live!`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed saving welcome stage style.', 'error');
    } finally {
      setSavingWelcome(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Quick Shareable Links Bar */}
      <div className="glass-card rounded-2xl p-5">
        <div className="mb-3 flex items-center gap-2">
          <Radio className="h-4 w-4 text-[#0DC0E8]" />
          <h2 className="font-geo text-lg font-extrabold uppercase text-white">
            Shareable Live Links
          </h2>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {[
            { label: 'Projector Big-Screen', url: projectorUrl, icon: MonitorPlay, color: 'text-amber-300' },
            { label: 'Player Registration Portal', url: registerUrl, icon: UserPlus, color: 'text-[#0DC0E8]' },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.label}
                className="rounded-xl border border-white/10 bg-slate-950/70 p-3 flex flex-col justify-between gap-2.5"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <Icon className={`h-4 w-4 ${item.color}`} />
                  {item.label}
                </div>
                <div className="truncate font-mono text-[10px] text-slate-400">{item.url}</div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void copyLink(item.label, item.url)}
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-white/15 bg-white/5 py-1.5 text-[11px] font-bold text-slate-200 hover:bg-white/10"
                  >
                    <Copy className="h-3 w-3" />
                    Copy
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpenQrLabel((prev) => (prev === item.label ? null : item.label))}
                    className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold ${
                      openQrLabel === item.label
                        ? 'border-amber-400 bg-amber-400/20 text-amber-300'
                        : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
                    }`}
                    title="Toggle QR Code"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    QR
                  </button>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center rounded-lg border border-[#0DC0E8]/40 bg-[#0DC0E8]/15 px-3 py-1.5 text-[11px] font-bold text-[#0DC0E8] hover:bg-[#0DC0E8]/25"
                  >
                    Open
                  </a>
                </div>
                {openQrLabel === item.label && (
                  <div className="pt-2 border-t border-white/10 flex justify-center">
                    <QrCodeBox
                      value={item.url}
                      size={128}
                      label={item.label}
                      downloadName={`kpfs-${item.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-qr.png`}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Welcome Stage Animation Style Control & Live Preview */}
      <div className="glass-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl kpfs-gradient text-white shadow-glowKpfs">
              <Sparkles className="h-4.5 w-4.5" />
            </div>
            <div>
              <h3 className="font-geo text-lg font-extrabold uppercase text-white">
                Live Welcome Stage Animation
              </h3>
              <p className="text-xs text-slate-400">
                Controls live `/projector` entrance effect using real event & match counts • Active:{' '}
                <strong className="text-emerald-300 uppercase">
                  {WELCOME_STYLES.find((s) => s.id === activeWelcomeStyle)?.label ?? activeWelcomeStyle}
                </strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenEventProfile && (
              <button
                type="button"
                onClick={onOpenEventProfile}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-white/10"
              >
                <Sliders className="h-3.5 w-3.5 text-[#0DC0E8]" />
                Edit Event Profile
              </button>
            )}
            <button
              type="button"
              onClick={() => setWelcomeReplayKey((k) => k + 1)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-white/10"
            >
              <RotateCcw className="h-3.5 w-3.5 text-emerald-300" />
              Replay Entrance
            </button>
            <button
              type="button"
              disabled={savingWelcome}
              onClick={() => void applyWelcomeStyle(previewWelcomeStyle)}
              className="inline-flex items-center gap-1.5 rounded-xl kpfs-gradient px-4 py-2 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110 disabled:opacity-60"
            >
              <Check className="h-4 w-4" />
              Apply {WELCOME_STYLES.find((s) => s.id === previewWelcomeStyle)?.label ?? previewWelcomeStyle}
            </button>
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-12 items-start">
          <div className="lg:col-span-4 space-y-2.5">
            {WELCOME_STYLES.map((styleOpt) => {
              const selected = previewWelcomeStyle === styleOpt.id;
              const isApplied = activeWelcomeStyle === styleOpt.id;
              return (
                <button
                  key={styleOpt.id}
                  type="button"
                  onClick={() => {
                    setPreviewWelcomeStyle(styleOpt.id);
                    setWelcomeReplayKey((k) => k + 1);
                  }}
                  className={`w-full rounded-xl border p-3.5 text-left transition ${
                    selected
                      ? 'border-[#0DC0E8] bg-[#0DC0E8]/15 shadow-sm'
                      : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-geo text-sm font-extrabold text-white">
                        {styleOpt.label}
                      </span>
                      {styleOpt.badge && (
                        <span className="rounded-full bg-white/10 border border-white/15 px-2 py-0.5 text-[10px] font-bold text-slate-300 uppercase">
                          {styleOpt.badge}
                        </span>
                      )}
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
                  <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">{styleOpt.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-8">
            <WelcomeStageView
              eventProfile={resolvedEventProfile}
              welcomeStyle={previewWelcomeStyle}
              stageStatus={stage.status}
              rouletteOpen={stage.rouletteOpen}
              teamsCount={previewSnapshot.teams.length}
              counts={previewSnapshot.counts}
              replayKey={welcomeReplayKey}
              isPreview
            />
          </div>
        </div>
      </div>

      {/* 5 Auction / Projector Themes */}
      <div className="glass-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl kpfs-gradient text-white shadow-glowKpfs">
              <Palette className="h-4.5 w-4.5" />
            </div>
            <div>
              <h3 className="font-geo text-lg font-extrabold uppercase text-white">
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
            onClick={() => void applyAuctionTheme(previewAuctionTheme)}
            className="inline-flex items-center gap-1.5 rounded-xl kpfs-gradient px-4 py-2 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110"
          >
            <Check className="h-4 w-4" />
            Apply {previewAuctionTheme.toUpperCase()} Theme
          </button>
        </div>

        <div className="grid gap-5 lg:grid-cols-12 items-start">
          <div className="lg:col-span-4 space-y-2.5">
            {AUCTION_THEMES.map((t) => {
              const selected = previewAuctionTheme === t.id;
              const isApplied = settings.auctionTheme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setPreviewAuctionTheme(t.id)}
                  className={`w-full rounded-xl border p-3.5 text-left transition ${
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
                      <span className="font-geo text-sm font-extrabold text-white">
                        {t.label}
                      </span>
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
                  <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">{t.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-8">
            <ProjectorStageView
              key={previewAuctionTheme}
              theme={previewAuctionTheme}
              snapshot={{
                ...previewSnapshot,
                settings: { ...previewSnapshot.settings, auctionTheme: previewAuctionTheme },
              }}
              isPreview
            />
          </div>
        </div>
      </div>
    </div>
  );
};
