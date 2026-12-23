import React, { useMemo, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Crown,
  RotateCcw,
  Search,
  Shield,
  Users,
  Wallet,
} from 'lucide-react';
import { LobbyReadiness, Player, PublicTeamSummary } from '../types/auction';
import { PlayerAvatar } from './PlayerAvatar';
import { ROLE_META, formatCurrency } from '../utils/formatters';

interface AuctionDashboardsViewProps {
  players: Player[];
  teams: PublicTeamSummary[];
  currency: string;
  maxSquadSize: number;
  readiness?: LobbyReadiness;
  realtimeOnlineIds?: string[];
  canReopenUnsold?: boolean;
  onReopenUnsold?: (playerIds?: string[]) => Promise<void>;
}

/**
 * Clean 3-part Live Auction Dashboard:
 * 1. Sold Players Board (with Assigned Captain)
 * 2. Unsold Players Board (with quick Return-to-Roulette actions)
 * 3. Captains & Squads ("Who Is Under Whom") Matrix
 */
export const AuctionDashboardsView: React.FC<AuctionDashboardsViewProps> = ({
  players,
  teams,
  currency,
  maxSquadSize,
  readiness,
  realtimeOnlineIds = [],
  canReopenUnsold = false,
  onReopenUnsold,
}) => {
  const [subTab, setSubTab] = useState<'rosters' | 'sold' | 'unsold'>('rosters');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const teamMap = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);
  const onlineSet = useMemo(() => {
    const s = new Set(realtimeOnlineIds);
    for (const c of readiness?.captains ?? []) {
      if (c.isOnline) s.add(c.id);
    }
    return s;
  }, [readiness?.captains, realtimeOnlineIds]);

  const soldPlayers = useMemo(
    () =>
      players
        .filter((p) => p.status === 'sold')
        .sort((a, b) => (b.soldPrice ?? 0) - (a.soldPrice ?? 0)),
    [players]
  );

  const unsoldPlayers = useMemo(
    () => players.filter((p) => p.status === 'unsold'),
    [players]
  );

  const availablePlayers = useMemo(
    () => players.filter((p) => p.status === 'available'),
    [players]
  );

  const q = search.trim().toLowerCase();

  const filteredSold = useMemo(
    () =>
      soldPlayers.filter((p) => {
        if (!q) return true;
        const t = p.soldToUserId ? teamMap.get(p.soldToUserId) : undefined;
        return (
          p.name.toLowerCase().includes(q) ||
          p.role.toLowerCase().includes(q) ||
          (t?.captainName.toLowerCase().includes(q) ?? false) ||
          (t?.teamName.toLowerCase().includes(q) ?? false)
        );
      }),
    [soldPlayers, q, teamMap]
  );

  const filteredUnsold = useMemo(
    () =>
      unsoldPlayers.filter(
        (p) => !q || p.name.toLowerCase().includes(q) || p.role.toLowerCase().includes(q) || p.tier.toLowerCase().includes(q)
      ),
    [unsoldPlayers, q]
  );

  const filteredTeams = useMemo(
    () =>
      teams.filter((t) => {
        if (!q) return true;
        if (
          t.captainName.toLowerCase().includes(q) ||
          t.teamName.toLowerCase().includes(q) ||
          t.teamCode.toLowerCase().includes(q)
        ) {
          return true;
        }
        return soldPlayers.some(
          (p) => p.soldToUserId === t.id && p.name.toLowerCase().includes(q)
        );
      }),
    [teams, q, soldPlayers]
  );

  const totalSpent = soldPlayers.reduce((sum, p) => sum + (p.soldPrice ?? 0), 0);

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="glass-card rounded-2xl p-4">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Total Pool
          </div>
          <div className="mt-1 font-display text-3xl font-extrabold text-white tabular-nums-strict">
            {players.length}
          </div>
        </div>
        <div className="glass-card rounded-2xl p-4 border-emerald-500/25">
          <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
            Sold Players
          </div>
          <div className="mt-1 font-display text-3xl font-extrabold text-emerald-300 tabular-nums-strict">
            {soldPlayers.length}
          </div>
        </div>
        <div className="glass-card rounded-2xl p-4 border-red-500/25">
          <div className="text-[10px] font-bold uppercase tracking-wider text-red-300">
            Unsold Players
          </div>
          <div className="mt-1 font-display text-3xl font-extrabold text-red-300 tabular-nums-strict">
            {unsoldPlayers.length}
          </div>
        </div>
        <div className="glass-card rounded-2xl p-4 border-sky-500/25">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#0DC0E8]">
            Remaining In Pool
          </div>
          <div className="mt-1 font-display text-3xl font-extrabold text-white tabular-nums-strict">
            {availablePlayers.length}
          </div>
        </div>
        <div className="col-span-2 sm:col-span-1 glass-card rounded-2xl p-4 border-amber-500/25">
          <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
            Total Auction Spend
          </div>
          <div className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-amber-300 tabular-nums-strict">
            {formatCurrency(totalSpent, currency)}
          </div>
        </div>
      </div>

      {/* Sub-navigation + Search Bar */}
      <div className="glass-card rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-white/10 bg-slate-950/70 p-1">
          <button
            type="button"
            onClick={() => setSubTab('rosters')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-extrabold uppercase transition ${
              subTab === 'rosters'
                ? 'kpfs-gradient text-white shadow'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Captain &amp; Players ({teams.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('sold')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-extrabold uppercase transition ${
              subTab === 'sold'
                ? 'bg-emerald-500 text-slate-950 shadow'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Sold Players ({soldPlayers.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('unsold')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-extrabold uppercase transition ${
              subTab === 'unsold'
                ? 'bg-red-500 text-white shadow'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Ban className="h-3.5 w-3.5" />
            Unsold Players ({unsoldPlayers.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search player or captain..."
              className="w-56 sm:w-64 rounded-xl border border-white/15 bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-[#0DC0E8] focus:outline-none"
            />
          </div>

          {canReopenUnsold && onReopenUnsold && unsoldPlayers.length > 0 && subTab === 'unsold' && (
            <button
              type="button"
              disabled={busyId === 'ALL'}
              onClick={async () => {
                setBusyId('ALL');
                try {
                  await onReopenUnsold();
                } finally {
                  setBusyId(null);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/45 bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-300 hover:bg-amber-500/25 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Return All Unsold to Pool
            </button>
          )}
        </div>
      </div>

      {/* 1. WHO IS UNDER WHOM — CAPTAINS & ASSIGNED PLAYERS MATRIX */}
      {subTab === 'rosters' && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredTeams.length === 0 ? (
            <div className="md:col-span-2 xl:col-span-3 glass-card rounded-2xl p-12 text-center text-sm text-slate-400">
              No Captains invited yet. Invite Captains from Teams &amp; Purses to build squads.
            </div>
          ) : (
            filteredTeams.map((team) => {
              const squad = soldPlayers.filter((p) => p.soldToUserId === team.id);
              const spent = team.totalPurse - team.remainingPurse;
              const isOnline = onlineSet.has(team.id);

              return (
                <div
                  key={team.id}
                  className="glass-card rounded-2xl overflow-hidden flex flex-col border border-white/10"
                >
                  <div className="h-1.5 w-full" style={{ backgroundColor: team.teamColor }} />
                  <div className="p-4 border-b border-white/10 bg-slate-950/60">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-display text-sm font-extrabold text-white shadow"
                          style={{ backgroundColor: team.teamColor }}
                        >
                          {team.teamCode}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <h4 className="truncate font-geo text-base font-extrabold text-white">
                              {team.captainName}
                            </h4>
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                isOnline
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-slate-800 text-slate-400'
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  isOnline ? 'bg-emerald-400' : 'bg-slate-500'
                                }`}
                              />
                              {isOnline ? 'Online' : 'Offline'}
                            </span>
                          </div>
                          <div className="text-xs text-slate-400 flex items-center gap-1">
                            <Shield className="h-3 w-3 text-[#0DC0E8]" />
                            {team.teamName}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-[10px] font-bold uppercase text-slate-400">Squad</div>
                        <div className="font-display text-lg font-extrabold text-white">
                          {squad.length} / {maxSquadSize}
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-xl bg-white/[0.04] px-2.5 py-1.5">
                        <div className="text-[9px] uppercase text-slate-400 flex items-center gap-1">
                          <Wallet className="h-2.5 w-2.5 text-emerald-300" /> Left Purse
                        </div>
                        <div className="font-bold text-emerald-300 tabular-nums-strict">
                          {formatCurrency(team.remainingPurse, currency)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-white/[0.04] px-2.5 py-1.5 text-right">
                        <div className="text-[9px] uppercase text-slate-400">Total Spent</div>
                        <div className="font-bold text-amber-300 tabular-nums-strict">
                          {formatCurrency(spent, currency)}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Assigned Players List */}
                  <div className="p-3.5 flex-1 space-y-1.5 max-h-64 overflow-y-auto">
                    {squad.length === 0 ? (
                      <div className="py-6 text-center text-xs text-slate-500">
                        No players assigned under {team.captainName} yet.
                      </div>
                    ) : (
                      squad.map((p, idx) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="font-mono text-[10px] text-slate-400 w-4">
                              {idx + 1}.
                            </span>
                            <PlayerAvatar player={p} size="sm" />
                            <div className="min-w-0">
                              <div className="truncate text-xs font-bold text-white">{p.name}</div>
                              <div className="text-[10px] text-slate-400">
                                {p.role} • {p.tier}
                              </div>
                            </div>
                          </div>
                          <span className="font-display text-sm font-extrabold text-emerald-300 tabular-nums-strict shrink-0">
                            {formatCurrency(p.soldPrice ?? 0, currency)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* 2. SOLD PLAYERS DASHBOARD */}
      {subTab === 'sold' && (
        <div className="glass-card rounded-2xl overflow-hidden">
          {filteredSold.length === 0 ? (
            <div className="p-12 text-center text-sm text-slate-400">
              No players sold yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-white/10 bg-slate-950/60 text-[11px] font-bold uppercase text-slate-400">
                  <tr>
                    <th className="py-3 px-4">#</th>
                    <th className="py-3 px-4">Player</th>
                    <th className="py-3 px-4">Role / Tier</th>
                    <th className="py-3 px-4">Assigned Under Captain</th>
                    <th className="py-3 px-4 text-right">Base Price</th>
                    <th className="py-3 px-4 text-right">Sold Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {filteredSold.map((p, idx) => {
                    const owner = p.soldToUserId ? teamMap.get(p.soldToUserId) : undefined;
                    return (
                      <tr key={p.id} className="hover:bg-white/[0.03]">
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-400">
                          {idx === 0 ? <Crown className="h-4 w-4 text-amber-400 inline" /> : idx + 1}
                        </td>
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
                          <span className="text-slate-400 ml-1">{p.tier}</span>
                        </td>
                        <td className="py-2.5 px-4">
                          {owner ? (
                            <div className="flex items-center gap-2">
                              <span
                                className="inline-flex h-6 w-6 items-center justify-center rounded-md font-display text-[10px] font-extrabold text-white"
                                style={{ backgroundColor: owner.teamColor }}
                              >
                                {owner.teamCode}
                              </span>
                              <div>
                                <div className="text-xs font-bold text-white">{owner.captainName}</div>
                                <div className="text-[10px] text-slate-400">{owner.teamName}</div>
                              </div>
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right text-xs text-slate-400 tabular-nums-strict">
                          {formatCurrency(p.basePrice, currency)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-display text-lg font-extrabold text-emerald-300 tabular-nums-strict">
                          {formatCurrency(p.soldPrice ?? 0, currency)}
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

      {/* 3. UNSOLD PLAYERS DASHBOARD */}
      {subTab === 'unsold' && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filteredUnsold.length === 0 ? (
            <div className="sm:col-span-2 lg:col-span-3 glass-card rounded-2xl p-12 text-center text-sm text-slate-400">
              No Unsold players!
            </div>
          ) : (
            filteredUnsold.map((p) => (
              <div
                key={p.id}
                className="glass-card rounded-2xl border border-red-500/25 p-4 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <PlayerAvatar player={p} size="sm" />
                  <div className="min-w-0">
                    <div className="truncate font-bold text-sm text-white">{p.name}</div>
                    <div className="text-xs text-slate-400">
                      {p.role} • {p.tier} • Base {formatCurrency(p.basePrice, currency)}
                    </div>
                  </div>
                </div>

                {canReopenUnsold && onReopenUnsold && (
                  <button
                    type="button"
                    disabled={busyId === p.id}
                    onClick={async () => {
                      setBusyId(p.id);
                      try {
                        await onReopenUnsold([p.id]);
                      } finally {
                        setBusyId(null);
                      }
                    }}
                    className="shrink-0 inline-flex items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-[11px] font-bold text-amber-300 hover:bg-amber-500/25 disabled:opacity-50"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Re-Open
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
