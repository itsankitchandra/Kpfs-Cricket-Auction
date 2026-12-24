import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
  X,
} from 'lucide-react';
import {
  ActivityLogCategory,
  ActivityLogEntry,
  AdminSnapshot,
  DeletedPlayerTrashItem,
} from '../../types/auction';
import { auctionBackend } from '../../services/backend';
import { useToast } from '../../context/ToastContext';
import { filterActivityLogs } from '../../utils/activityLogs';
import { PlayerAvatar } from '../../components/PlayerAvatar';
import { formatCurrency } from '../../utils/formatters';

interface AdminLogsTabProps {
  snapshot: AdminSnapshot;
  onRefresh?: () => Promise<void>;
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

const logDateFormat = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

function formatLogTimestamp(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return logDateFormat.format(ms);
}

function getActionTone(actionType: string): 'delete' | 'rewind' | 'approve' | 'default' {
  if (/DELETE|REJECT|REVOK/i.test(actionType)) return 'delete';
  if (/REWIND|REVERT/i.test(actionType)) return 'rewind';
  if (/APPROVED|REGISTERED|RESTOR/i.test(actionType)) return 'approve';
  return 'default';
}

export const AdminLogsTab: React.FC<AdminLogsTabProps> = ({ snapshot, onRefresh }) => {
  const { showToast } = useToast();
  const [logs, setLogs] = useState<ActivityLogEntry[]>([]);
  const [trashItems, setTrashItems] = useState<DeletedPlayerTrashItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [category, setCategory] = useState<'all' | ActivityLogCategory>('all');
  const [query, setQuery] = useState('');
  const [renderLimit, setRenderLimit] = useState(120);
  const [trashOpen, setTrashOpen] = useState(false);
  const [trashBusyId, setTrashBusyId] = useState<string | null>(null);
  const [emptyingTrash, setEmptyingTrash] = useState(false);

  const loadLogs = useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true);
      try {
        const [list, trash] = await Promise.all([
          auctionBackend.fetchActivityLogs(),
          auctionBackend.fetchDeletedPlayersTrash(),
        ]);
        setLogs(list);
        setTrashItems(trash);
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

  const handleRestoreTrashItem = async (item: DeletedPlayerTrashItem) => {
    if (trashBusyId) return;
    setTrashBusyId(item.id);
    try {
      await auctionBackend.restoreDeletedPlayer(item.id);
      await loadLogs(true);
      if (onRefresh) await onRefresh();
      showToast(`Restored ${item.name} back to Available Players Pool!`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed restoring player.', 'error');
    } finally {
      setTrashBusyId(null);
    }
  };

  const handlePurgeTrashItem = async (item: DeletedPlayerTrashItem) => {
    if (trashBusyId) return;
    setTrashBusyId(item.id);
    try {
      await auctionBackend.purgeDeletedPlayer(item.id);
      setTrashItems((prev) => prev.filter((t) => t.id !== item.id));
      showToast(`Permanently removed ${item.name} from Trash.`, 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed purging trash item.', 'error');
    } finally {
      setTrashBusyId(null);
    }
  };

  const handleEmptyTrash = async () => {
    if (emptyingTrash || trashItems.length === 0) return;
    setEmptyingTrash(true);
    try {
      await auctionBackend.emptyDeletedPlayersTrash();
      setTrashItems([]);
      await loadLogs(true);
      showToast('Deleted Players Trash emptied.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed emptying trash.', 'error');
    } finally {
      setEmptyingTrash(false);
    }
  };

  const handleExportLogs = async () => {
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
    try {
      const XLSX = await import('xlsx');
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Activity Logs');
      const dateStamp = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(wb, `kpfs-activity-logs-${dateStamp}.xlsx`);
      showToast(`Exported ${filtered.length} log entries to Excel!`, 'success');
    } catch {
      showToast('Could not export activity logs. Please retry.', 'error');
    }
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
            Tracks Player Registrations, Deletions, Restores, Pool Edits, Co-Admin Actions &amp; Settings — live auction bidding is excluded.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTrashOpen(true)}
            className="relative inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2 text-xs font-extrabold uppercase text-rose-200 hover:bg-rose-500/25"
          >
            <Trash2 className="h-3.5 w-3.5 text-rose-300" />
            Recently Deleted
            {trashItems.length > 0 && (
              <span className="ml-0.5 rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-black text-white tabular-nums-strict">
                {trashItems.length}
              </span>
            )}
          </button>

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
            placeholder="Search player, Emp ID, admin, delete..."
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
                      <span className="text-[10px] font-semibold text-slate-400">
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

      {/* Recently Deleted Players Trash / Restore Drawer */}
      {trashOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-xl h-full bg-[#0A1120] border-l border-white/15 p-5 sm:p-6 flex flex-col gap-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="font-geo text-xl font-extrabold uppercase text-white flex items-center gap-2">
                  <Trash2 className="h-5 w-5 text-rose-400" />
                  Recently Deleted Players
                </h3>
                <p className="text-xs text-slate-400">
                  1-click restore restores photo, Employee ID, role, category &amp; stats cleanly back to the pool.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTrashOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {trashItems.length > 0 && (
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-300">
                  {trashItems.length} player(s) in Trash
                </span>
                <button
                  type="button"
                  disabled={emptyingTrash}
                  onClick={() => void handleEmptyTrash()}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-[11px] font-extrabold uppercase text-rose-300 hover:bg-rose-500/25 disabled:opacity-50"
                >
                  <Trash2 className="h-3 w-3" />
                  {emptyingTrash ? 'Emptying...' : 'Empty Trash'}
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
              {trashItems.length === 0 ? (
                <div className="rounded-2xl border border-white/10 bg-white/[0.02] py-16 text-center text-xs text-slate-400">
                  Trash is empty. Any deleted player from the Players Pool will appear here for safe recovery.
                </div>
              ) : (
                trashItems.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <PlayerAvatar
                        player={{
                          name: item.name,
                          role: item.role,
                          photoUrl: item.photoUrl ?? undefined,
                        }}
                        size="md"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate font-bold text-sm text-white">
                            {item.name}
                          </span>
                          {item.employeeId && (
                            <span className="rounded bg-[#0DC0E8]/15 border border-[#0DC0E8]/35 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#0DC0E8]">
                              {item.employeeId}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {item.category} • {item.role} • {item.tier} •{' '}
                          {formatCurrency(item.basePrice, snapshot.settings.currencyLabel)}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          Deleted {formatLogTimestamp(item.deletedAt)}
                          {item.deletedBy ? ` • By ${item.deletedBy}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={trashBusyId === item.id}
                        onClick={() => void handleRestoreTrashItem(item)}
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-extrabold uppercase text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {trashBusyId === item.id ? '...' : 'Restore'}
                      </button>
                      <button
                        type="button"
                        disabled={trashBusyId === item.id}
                        onClick={() => void handlePurgeTrashItem(item)}
                        className="rounded-xl border border-rose-500/35 bg-rose-500/15 p-1.5 text-rose-300 hover:bg-rose-500/25 disabled:opacity-50"
                        title="Delete permanently"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
