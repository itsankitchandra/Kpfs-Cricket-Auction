import React, { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  CheckCircle2,
  Clock,
  Download,
  History,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { ActivityLogCategory, ActivityLogEntry, AdminSnapshot } from '../../types/auction';
import { auctionBackend } from '../../services/backend';
import { useToast } from '../../context/ToastContext';
import { filterActivityLogs } from '../../utils/activityLogs';

interface AdminLogsTabProps {
  snapshot: AdminSnapshot;
}

const CATEGORY_META: Record<
  ActivityLogCategory,
  { label: string; badgeClass: string; icon: React.ComponentType<{ className?: string }> }
> = {
  player: {
    label: 'Player Pool',
    badgeClass: 'border-[#0DC0E8]/40 bg-[#0DC0E8]/15 text-[#0DC0E8]',
    icon: Users,
  },
  registration: {
    label: 'Registration',
    badgeClass: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
    icon: UserPlus,
  },
  captain: {
    label: 'Team / Captain',
    badgeClass: 'border-indigo-400/40 bg-indigo-500/15 text-indigo-300',
    icon: ShieldCheck,
  },
  system: {
    label: 'Rules / System',
    badgeClass: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
    icon: Settings,
  },
};

function formatLogTimestamp(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

function getActionTone(actionType: string): 'delete' | 'rewind' | 'approve' | 'default' {
  if (/DELETE|REJECT/i.test(actionType)) return 'delete';
  if (/REWIND|REVERT/i.test(actionType)) return 'rewind';
  if (/APPROVED|REGISTERED/i.test(actionType)) return 'approve';
  return 'default';
}

export const AdminLogsTab: React.FC<AdminLogsTabProps> = ({ snapshot }) => {
  const { showToast } = useToast();
  const [logs, setLogs] = useState<ActivityLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [category, setCategory] = useState<'all' | ActivityLogCategory>('all');
  const [query, setQuery] = useState('');
  const [renderLimit, setRenderLimit] = useState(120);

  const loadLogs = useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true);
      try {
        const list = await auctionBackend.fetchActivityLogs();
        setLogs(list);
      } catch (err) {
        if (!silent) {
          showToast(err instanceof Error ? err.message : 'Failed loading activity logs.', 'error');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    void loadLogs(true);
  }, [loadLogs, snapshot.players.length, snapshot.registrations.length, snapshot.profiles.length]);

  useEffect(() => {
    setRenderLimit(120);
  }, [category, query]);

  const counts = useMemo(() => {
    let player = 0;
    let registration = 0;
    let captain = 0;
    let system = 0;
    for (const item of logs) {
      if (item.category === 'player') player += 1;
      else if (item.category === 'registration') registration += 1;
      else if (item.category === 'captain') captain += 1;
      else system += 1;
    }
    return { all: logs.length, player, registration, captain, system };
  }, [logs]);

  const filtered = useMemo(() => filterActivityLogs(logs, category, query), [logs, category, query]);
  const visibleLogs = useMemo(() => filtered.slice(0, renderLimit), [filtered, renderLimit]);

  const handleExportLogs = () => {
    if (filtered.length === 0) {
      showToast('No log entries match the current filter.', 'info');
      return;
    }
    const rows = filtered.map((l) => ({
      Timestamp: formatLogTimestamp(l.createdAt),
      Category: CATEGORY_META[l.category].label,
      Action: l.title,
      Details: l.details,
      Target: l.targetName || '',
      Actor: l.actorName || 'Admin Host',
      Source: l.source === 'history' ? 'Previous DB History' : 'Recorded Audit',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Activity Logs');
    const dateStamp = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `kpfs-activity-logs-${dateStamp}.xlsx`);
    showToast(`Exported ${filtered.length} log entries to Excel!`, 'success');
  };

  return (
    <div className="flex-1 flex flex-col gap-5 min-h-0">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-geo text-2xl font-extrabold uppercase text-white flex items-center gap-2">
            <History className="h-6 w-6 text-[#0DC0E8]" />
            Activity &amp; Audit Logs
          </h2>
          <p className="text-xs text-slate-400">
            Tracks Player Registrations, Deletions, Pool Edits, Captain Changes, Rewinds &amp; Rules — live auction bidding is excluded.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadLogs(false)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-bold text-slate-200 hover:bg-white/10 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#0DC0E8] ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Refreshing...' : 'Refresh Logs'}
          </button>

          <button
            type="button"
            onClick={handleExportLogs}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-extrabold uppercase text-emerald-300 hover:bg-emerald-500/25"
          >
            <Download className="h-3.5 w-3.5" />
            Export Excel
          </button>
        </div>
      </div>

      {/* Category Filter Pills & Search */}
      <div className="glass-card rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `All (${counts.all})` },
              { id: 'player', label: `Players (${counts.player})` },
              { id: 'registration', label: `Registrations (${counts.registration})` },
              { id: 'captain', label: `Teams (${counts.captain})` },
              { id: 'system', label: `System (${counts.system})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategory(tab.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                category === tab.id
                  ? 'kpfs-gradient text-white shadow-sm'
                  : 'border border-white/10 bg-white/5 text-slate-300 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search player, Emp ID, delete, team..."
            className="w-full rounded-xl border border-white/15 bg-slate-900/90 py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-[#0DC0E8] focus:outline-none"
          />
        </div>
      </div>

      {/* Timeline List */}
      <div className="glass-card flex-1 flex flex-col min-h-0 overflow-hidden rounded-2xl">
        {loading ? (
          <div className="py-16 text-center text-sm text-slate-400">
            Loading audit logs and previous history...
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-16 text-center text-sm text-slate-400">
            No matching activity logs recorded yet.
          </div>
        ) : (
          <div className="overflow-y-auto flex-1 divide-y divide-white/[0.06]">
            {visibleLogs.map((entry) => {
              const catMeta = CATEGORY_META[entry.category];
              const CatIcon = catMeta.icon;
              const tone = getActionTone(entry.actionType);
              return (
                <div
                  key={entry.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 hover:bg-white/[0.02]"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                        tone === 'delete'
                          ? 'border-rose-500/45 bg-rose-500/15 text-rose-300'
                          : tone === 'rewind'
                            ? 'border-amber-500/45 bg-amber-500/15 text-amber-300'
                            : tone === 'approve'
                              ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                              : catMeta.badgeClass
                      }`}
                    >
                      {tone === 'delete' ? (
                        <Trash2 className="h-4 w-4" />
                      ) : tone === 'rewind' ? (
                        <RotateCcw className="h-4 w-4" />
                      ) : tone === 'approve' ? (
                        <CheckCircle2 className="h-4 w-4" />
                      ) : (
                        <CatIcon className="h-4 w-4" />
                      )}
                    </div>

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-geo text-sm font-extrabold text-white">
                          {entry.title}
                        </span>
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${catMeta.badgeClass}`}
                        >
                          {catMeta.label}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                            entry.source === 'history'
                              ? 'bg-white/10 text-slate-300'
                              : 'bg-[#0DC0E8]/15 text-[#0DC0E8]'
                          }`}
                        >
                          {entry.source === 'history' ? 'Previous History' : 'Live Audit'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed break-words">
                        {entry.details}
                      </p>
                    </div>
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1 shrink-0 text-[11px] text-slate-400">
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums-strict">
                      <Clock className="h-3 w-3 text-slate-500" />
                      {formatLogTimestamp(entry.createdAt)}
                    </span>
                    {entry.actorName && (
                      <span className="text-[10px] font-semibold text-slate-500">
                        By {entry.actorName}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {filtered.length > visibleLogs.length && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-slate-950/60 px-4 py-2.5 text-xs">
            <span className="font-semibold text-slate-400">
              Showing {visibleLogs.length} of {filtered.length} logs
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setRenderLimit((prev) => prev + 120)}
                className="rounded-lg border border-[#0DC0E8]/40 bg-[#0DC0E8]/15 px-3 py-1 font-extrabold uppercase text-[#0DC0E8] hover:bg-[#0DC0E8]/25"
              >
                Load +120 More
              </button>
              <button
                type="button"
                onClick={() => setRenderLimit(filtered.length)}
                className="rounded-lg border border-white/15 bg-white/5 px-3 py-1 font-bold uppercase text-slate-200 hover:bg-white/10"
              >
                Show All ({filtered.length})
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
