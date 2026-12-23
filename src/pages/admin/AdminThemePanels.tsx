import React, { useEffect, useMemo, useState } from 'react';
import { Check, Palette, RotateCcw, Sparkles } from 'lucide-react';
import {
  AdminSnapshot,
  AuctionThemeId,
  EventProfile,
  PublicBroadcastSnapshot,
  WelcomeAnimationStyle,
} from '../../types/auction';
import { auctionBackend } from '../../services/backend';
import { useToast } from '../../context/ToastContext';
import { ProjectorStageView } from '../../components/ProjectorThemes';
import { WelcomeStageView } from '../../components/WelcomeStageView';
import { createEventProfile } from '../../utils/auctionLogic';

export const WELCOME_STYLES: {
  id: WelcomeAnimationStyle;
  label: string;
  badge?: string;
  desc: string;
}[] = [
  {
    id: 'stadium',
    label: 'Stadium Glow',
    badge: 'Default',
    desc: 'Drifting aurora orbs, sparks canvas & stadium arc rings.',
  },
  {
    id: 'minimal',
    label: 'Clean Minimal',
    desc: 'Soft diagonal light sweep, floating trophy & subtle shimmer.',
  },
  {
    id: 'broadcast',
    label: 'Broadcast Pulse',
    desc: 'Fast radiating radar pulses, higher sparks & dynamic sweep.',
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
    desc: 'Stadium night navy, angled gold ribbons & spotlight bid coin.',
    swatches: ['#0A1633', '#FFC800', '#072A18'],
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

export const WelcomeThemePanel: React.FC<WelcomeThemePanelProps> = ({
  snapshot,
  livePreviewEventProfile,
  onRefresh,
}) => {
  const { showToast } = useToast();
  const { settings, stage, players, profiles } = snapshot;

  const savedStyle: WelcomeAnimationStyle =
    createEventProfile(settings.eventProfile, settings.auctionName).welcomeStyle ?? 'stadium';

  const [previewStyle, setPreviewStyle] = useState<WelcomeAnimationStyle>(savedStyle);
  const [replayKey, setReplayKey] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPreviewStyle(savedStyle);
  }, [savedStyle]);

  const counts = useMemo(() => computeLiveCounts(players), [players]);
  const teamsCount = useMemo(
    () => profiles.filter((u) => u.role === 'user').length,
    [profiles]
  );

  const applyWelcomeStyle = async (styleId: WelcomeAnimationStyle) => {
    setSaving(true);
    try {
      const merged = createEventProfile(
        { ...livePreviewEventProfile, welcomeStyle: styleId },
        settings.auctionName
      );
      await auctionBackend.updateSettings({
        ...settings,
        auctionName: merged.eventName,
        eventProfile: merged,
      });
      await onRefresh();
      const label = WELCOME_STYLES.find((s) => s.id === styleId)?.label ?? styleId;
      showToast(`Applied ${label} Welcome Stage style live!`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed saving Welcome Stage style.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const activeLabel = WELCOME_STYLES.find((s) => s.id === previewStyle)?.label ?? previewStyle;

  return (
    <div className="glass-card rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl kpfs-gradient text-white shadow-glowKpfs">
            <Sparkles className="h-4.5 w-4.5" />
          </div>
          <div>
            <h3 className="font-geo text-base sm:text-lg font-extrabold uppercase text-white">
              Welcome Stage Animation
            </h3>
            <p className="text-xs text-slate-400">
              Live `/projector` welcome screen • Active:{' '}
              <strong className="text-emerald-300 uppercase">
                {WELCOME_STYLES.find((s) => s.id === savedStyle)?.label ?? savedStyle}
              </strong>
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
            onClick={() => void applyWelcomeStyle(previewStyle)}
            className="h-9 inline-flex items-center gap-1.5 rounded-xl kpfs-gradient px-4 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110 disabled:opacity-60"
          >
            <Check className="h-4 w-4" />
            Apply {activeLabel}
          </button>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-4 flex flex-col justify-between gap-2.5">
          {WELCOME_STYLES.map((opt) => {
            const selected = previewStyle === opt.id;
            const isApplied = savedStyle === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setPreviewStyle(opt.id);
                  setReplayKey((k) => k + 1);
                }}
                className={`flex-1 rounded-xl border p-3.5 text-left transition flex flex-col justify-center ${
                  selected
                    ? 'border-[#0DC0E8] bg-[#0DC0E8]/15 shadow-sm'
                    : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-geo text-sm font-extrabold text-white">{opt.label}</span>
                    {opt.badge && (
                      <span className="rounded-full bg-white/10 border border-white/15 px-2 py-0.5 text-[10px] font-bold text-slate-300 uppercase">
                        {opt.badge}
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
                <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">{opt.desc}</p>
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-8 flex flex-col">
          <WelcomeStageView
            eventProfile={livePreviewEventProfile}
            welcomeStyle={previewStyle}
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
