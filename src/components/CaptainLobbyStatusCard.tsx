import React from 'react';
import { CheckCircle2, Clock, Radio, RotateCcw, Users } from 'lucide-react';
import { LobbyReadiness } from '../types/auction';

interface CaptainLobbyStatusCardProps {
  readiness: LobbyReadiness;
  realtimeOnlineIds?: string[];
  compact?: boolean;
  onOpenRewind?: () => void;
}

export const CaptainLobbyStatusCard: React.FC<CaptainLobbyStatusCardProps> = ({
  readiness,
  realtimeOnlineIds = [],
  compact = false,
  onOpenRewind,
}) => {
  const onlineSet = new Set(realtimeOnlineIds);
  const enriched = readiness.captains.map((c) => ({
    ...c,
    liveOnline: c.isOnline || onlineSet.has(c.id),
  }));

  const activeList = enriched.filter((c) => c.liveOnline);
  const pendingList = enriched.filter((c) => !c.liveOnline);
  const total = enriched.length;
  const allReady = total > 0 && pendingList.length === 0;

  return (
    <div
      className={`rounded-2xl border p-4 transition-colors ${
        allReady
          ? 'border-emerald-500/40 bg-emerald-950/20'
          : 'border-amber-500/35 bg-slate-950/80'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div
            className={`flex h-9 w-9 items-center justify-center rounded-xl border ${
              allReady
                ? 'border-emerald-400/40 bg-emerald-500/20 text-emerald-300'
                : 'border-amber-400/40 bg-amber-500/15 text-amber-300'
            }`}
          >
            <Users className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-geo text-sm font-extrabold uppercase text-white">
                Captains Bidding Readiness
              </h3>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                  allReady
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                    : 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                }`}
              >
                <Radio className={`h-3 w-3 ${allReady ? 'animate-pulse' : ''}`} />
                {total === 0
                  ? 'No Captains Invited'
                  : allReady
                    ? 'All Ready • Start Allowed'
                    : `Waiting (${activeList.length}/${total} Online)`}
              </span>
            </div>
          </div>
        </div>

        {/* Counters */}
        <div className="flex items-center gap-2 text-xs">
          {onOpenRewind && (
            <button
              type="button"
              onClick={onOpenRewind}
              title="Open Auction Rewind & Lobby Reset"
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/45 bg-amber-500/15 px-3.5 py-2 text-xs font-extrabold uppercase tracking-wider text-amber-300 hover:bg-amber-500/25 transition shadow-sm"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Rewind
            </button>
          )}
          <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-center">
            <div className="text-[9px] font-bold uppercase text-emerald-300">Active</div>
            <div className="font-display text-lg font-extrabold text-white leading-tight">
              {activeList.length}
            </div>
          </div>
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-center">
            <div className="text-[9px] font-bold uppercase text-amber-300">Yet to Come</div>
            <div className="font-display text-lg font-extrabold text-white leading-tight">
              {pendingList.length}
            </div>
          </div>
        </div>
      </div>

      {!compact && total > 0 && (
        <div className="mt-3.5 grid gap-3 sm:grid-cols-2 pt-3 border-t border-white/10">
          <div>
            <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Active on Portal ({activeList.length})
            </div>
            {activeList.length === 0 ? (
              <p className="text-[11px] text-slate-500">No captains online yet.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {activeList.map((c) => (
                  <span
                    key={c.id}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold text-white"
                  >
                    <span
                      className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse"
                    />
                    <span>{c.displayName}</span>
                    <span className="text-[10px] text-emerald-300">({c.teamCode})</span>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div>
            <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-300">
              <Clock className="h-3.5 w-3.5" />
              Yet to Come ({pendingList.length})
            </div>
            {pendingList.length === 0 ? (
              <p className="text-[11px] text-emerald-300 font-semibold">
                All Captains have checked in!
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {pendingList.map((c) => (
                  <span
                    key={c.id}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-slate-300"
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: c.teamColor }}
                    />
                    <span>{c.displayName}</span>
                    <span className="text-[10px] text-slate-400">({c.teamCode})</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
