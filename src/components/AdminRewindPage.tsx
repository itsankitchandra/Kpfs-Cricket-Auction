import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckSquare,
  RotateCcw,
  Search,
  ShieldCheck,
  Square,
  Users,
} from 'lucide-react';
import { AdminSnapshot, Player } from '../types/auction';
import { auctionBackend } from '../services/backend';
import { useToast } from '../context/ToastContext';
import { PlayerAvatar } from './PlayerAvatar';
import { ROLE_META, formatCurrency } from '../utils/formatters';

interface AdminRewindPageProps {
  snapshot: AdminSnapshot;
  onBack: () => void;
  onRefresh: () => Promise<void>;
}

type RewindFilter = 'all' | 'sold' | 'unsold';

export const AdminRewindPage: React.FC<AdminRewindPageProps> = ({
  snapshot,
  onBack,
  onRefresh,
}) => {
  const { showToast } = useToast();
  const { players, profiles, settings, stage } = snapshot;

  const [filter, setFilter] = useState<RewindFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmMode, setConfirmMode] = useState<'whole' | 'selected' | null>(null);
  const [confirmInput, setConfirmInput] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const profileMap = useMemo(() => new Map(profiles.map((u) => [u.id, u])), [profiles]);

  const finishedPlayers = useMemo(
    () =>
      players
        .filter((p) => p.status === 'sold' || p.status === 'unsold')
        .sort((a, b) => {
          if (a.status !== b.status) return a.status === 'sold' ? -1 : 1;
          return a.name.localeCompare(b.name);
        }),
    [players]
  );

  const soldCount = useMemo(
    () => finishedPlayers.filter((p) => p.status === 'sold').length,
    [finishedPlayers]
  );
  const unsoldCount = useMemo(
    () => finishedPlayers.filter((p) => p.status === 'unsold').length,
    [finishedPlayers]
  );
  const availableCount = useMemo(
    () => players.filter((p) => p.status === 'available').length,
    [players]
  );

  const validSelectedIds = useMemo(() => {
    const validSet = new Set(finishedPlayers.map((p) => p.id));
    return selectedIds.filter((id) => validSet.has(id));
  }, [finishedPlayers, selectedIds]);

  const selectedSet = useMemo(() => new Set(validSelectedIds), [validSelectedIds]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return finishedPlayers.filter((p) => {
      if (filter !== 'all' && p.status !== filter) return false;
      if (!q) return true;
      const buyer = p.soldToUserId ? profileMap.get(p.soldToUserId) : undefined;
      return (
        p.name.toLowerCase().includes(q) ||
        p.role.toLowerCase().includes(q) ||
        (buyer?.displayName.toLowerCase().includes(q) ?? false) ||
        (buyer?.teamName.toLowerCase().includes(q) ?? false)
      );
    });
  }, [finishedPlayers, filter, search, profileMap]);

  const allFinishedSelected =
    finishedPlayers.length > 0 && validSelectedIds.length === finishedPlayers.length;

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((p) => selectedSet.has(p.id));

  const toggleRow = (id: string) => {
    setConfirmInput('');
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAllFinished = () => {
    setConfirmInput('');
    if (allFinishedSelected) {
      setSelectedIds([]);
      setConfirmMode(null);
    } else {
      setSelectedIds(finishedPlayers.map((p) => p.id));
    }
  };

  const handleToggleFiltered = () => {
    setConfirmInput('');
    if (allFilteredSelected) {
      const visible = new Set(filtered.map((p) => p.id));
      setSelectedIds((prev) => prev.filter((id) => !visible.has(id)));
    } else {
      const merged = new Set(validSelectedIds);
      for (const p of filtered) merged.add(p.id);
      setSelectedIds(Array.from(merged));
    }
  };

  const selectedPlayers: Player[] = useMemo(
    () => finishedPlayers.filter((p) => selectedSet.has(p.id)),
    [finishedPlayers, selectedSet]
  );

  const selectedSoldPlayers = useMemo(
    () => selectedPlayers.filter((p) => p.status === 'sold'),
    [selectedPlayers]
  );

  const selectedRefundTotal = useMemo(
    () =>
      selectedSoldPlayers.reduce(
        (sum, p) => sum + Math.max(0, Number(p.soldPrice ?? 0)),
        0
      ),
    [selectedSoldPlayers]
  );

  const wholeRefundTotal = useMemo(
    () =>
      finishedPlayers
        .filter((p) => p.status === 'sold')
        .reduce((sum, p) => sum + Math.max(0, Number(p.soldPrice ?? 0)), 0),
    [finishedPlayers]
  );

  const openConfirmForSelected = () => {
    if (validSelectedIds.length === 0) {
      showToast('Select at least one Sold or Unsold player first.', 'warning');
      return;
    }
    setConfirmInput('');
    setConfirmMode(allFinishedSelected ? 'whole' : 'selected');
  };

  const openConfirmForWholeAuction = () => {
    setSelectedIds(finishedPlayers.map((p) => p.id));
    setConfirmInput('');
    setConfirmMode('whole');
  };

  const handleExecuteRewind = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmMode) return;
    if (confirmInput.trim() !== 'CONFIRM') {
      showToast('Please type CONFIRM in uppercase to proceed.', 'warning');
      return;
    }

    setSubmitting(true);
    try {
      const res = await auctionBackend.rewindAuction({
        mode: confirmMode,
        playerIds: confirmMode === 'selected' ? validSelectedIds : undefined,
        confirmText: confirmInput.trim(),
      });
      await onRefresh();
      setSelectedIds([]);
      setConfirmMode(null);
      setConfirmInput('');
      showToast(
        confirmMode === 'whole'
          ? `Whole auction restarted! Returned ${res.rewoundSold} Sold & ${res.rewoundUnsold} Unsold player(s) back to the Lobby.`
          : `Returned ${res.rewoundSold} Sold & ${res.rewoundUnsold} Unsold player(s) back to the Lobby.`,
        'success'
      );
      onBack();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Auction rewind failed.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const canRestartWhole =
    finishedPlayers.length > 0 ||
    Boolean(stage.activePlayerId) ||
    stage.bidCount > 0 ||
    stage.status !== 'waiting';

  return (
    <div className="flex-1 flex flex-col gap-5 min-h-0">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-bold text-slate-200 hover:bg-white/10"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Stage
          </button>
          <div>
            <h2 className="font-geo text-xl sm:text-2xl font-extrabold uppercase text-white flex items-center gap-2">
              <RotateCcw className="h-5 w-5 text-amber-400" />
              Auction Rewind &amp; Lobby Reset
            </h2>
            <p className="text-xs text-slate-400">
              Select Sold &amp; Unsold players to return to the Roulette Lobby, or restart the whole auction cleanly.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-xl border border-[#0DC0E8]/35 bg-[#0DC0E8]/10 px-3 py-1.5 font-bold text-[#0DC0E8] tabular-nums-strict">
            Lobby Pool: {availableCount}
          </span>
          <span className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 font-bold text-emerald-300 tabular-nums-strict">
            Sold: {soldCount}
          </span>
          <span className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 font-bold text-rose-300 tabular-nums-strict">
            Unsold: {unsoldCount}
          </span>
        </div>
      </div>

      {/* Primary Action Strip: One-Click Select All & Restart Whole Auction */}
      <div className="glass-card rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 border border-amber-500/30">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-extrabold uppercase text-white">
            <Users className="h-4 w-4 text-amber-400" />
            Return Players to Lobby &amp; Restart Auction
          </div>
          <p className="text-xs text-slate-400">
            Rewinding Sold players automatically refunds their bid amount back to each Captain&apos;s purse and clears previous bids so bidding can start fresh.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {finishedPlayers.length > 0 && (
            <button
              type="button"
              onClick={handleSelectAllFinished}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-4 py-2.5 text-xs font-extrabold uppercase transition ${
                allFinishedSelected
                  ? 'border-[#0DC0E8] bg-[#0DC0E8]/20 text-white'
                  : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
              }`}
            >
              {allFinishedSelected ? (
                <CheckSquare className="h-4 w-4 text-[#0DC0E8]" />
              ) : (
                <Square className="h-4 w-4 text-slate-400" />
              )}
              {allFinishedSelected
                ? `All ${finishedPlayers.length} Selected`
                : `Select All Sold & Unsold (${finishedPlayers.length})`}
            </button>
          )}

          {validSelectedIds.length > 0 && !allFinishedSelected && (
            <button
              type="button"
              onClick={openConfirmForSelected}
              className="inline-flex items-center gap-1.5 rounded-xl kpfs-gradient px-4 py-2.5 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110"
            >
              <RotateCcw className="h-4 w-4" />
              Rewind Selected ({validSelectedIds.length})
            </button>
          )}

          <button
            type="button"
            disabled={!canRestartWhole}
            onClick={openConfirmForWholeAuction}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/60 bg-amber-500/20 px-4 py-2.5 text-xs font-extrabold uppercase text-amber-200 hover:bg-amber-500/30 disabled:opacity-40 transition"
          >
            <RotateCcw className="h-4 w-4" />
            Restart Whole Auction
          </button>
        </div>
      </div>

      {/* Confirmation Gate via Exact CONFIRM Text */}
      {confirmMode && (
        <form
          onSubmit={handleExecuteRewind}
          className="glass-card rounded-2xl border-2 border-amber-500/60 bg-amber-500/[0.08] p-5 space-y-4 shadow-xl"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-400/45 bg-amber-500/20 text-amber-300">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-geo text-base font-extrabold uppercase text-white">
                  {confirmMode === 'whole'
                    ? 'Confirm Whole Auction Restart'
                    : `Confirm Rewind of ${validSelectedIds.length} Selected Player(s)`}
                </h3>
                <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
                  {confirmMode === 'whole' ? (
                    <>
                      This will return all <strong className="text-white">{soldCount} Sold</strong> and{' '}
                      <strong className="text-white">{unsoldCount} Unsold</strong> player(s) to the{' '}
                      <strong className="text-[#0DC0E8]">Available Lobby Pool</strong>, refund{' '}
                      <strong className="text-emerald-300">
                        {formatCurrency(wholeRefundTotal, settings.currencyLabel)}
                      </strong>{' '}
                      across Captains&apos; purses, clear live bids, and reopen the Roulette wheel from scratch.
                    </>
                  ) : (
                    <>
                      This will return{' '}
                      <strong className="text-white">{selectedSoldPlayers.length} Sold</strong> and{' '}
                      <strong className="text-white">
                        {validSelectedIds.length - selectedSoldPlayers.length} Unsold
                      </strong>{' '}
                      selected player(s) back to the{' '}
                      <strong className="text-[#0DC0E8]">Available Lobby Pool</strong>
                      {selectedRefundTotal > 0 ? (
                        <>
                          {' '}
                          and refund{' '}
                          <strong className="text-emerald-300">
                            {formatCurrency(selectedRefundTotal, settings.currencyLabel)}
                          </strong>{' '}
                          back to winning Captains
                        </>
                      ) : null}
                      .
                    </>
                  )}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setConfirmMode(null);
                setConfirmInput('');
              }}
              className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-slate-300 hover:bg-white/10"
            >
              Cancel
            </button>
          </div>

          <div className="flex flex-wrap items-end gap-3 pt-1">
            <div className="flex-1 min-w-[240px]">
              <label className="mb-1.5 block text-[11px] font-extrabold uppercase tracking-wider text-amber-300">
                Type <span className="rounded bg-black/35 px-1.5 py-0.5 font-mono text-white">CONFIRM</span> to proceed
              </label>
              <input
                type="text"
                autoFocus
                value={confirmInput}
                onChange={(e) => setConfirmInput(e.target.value)}
                placeholder="Type CONFIRM here"
                className="h-11 w-full rounded-xl border border-amber-400/50 bg-slate-950/90 px-3.5 font-mono text-sm font-bold text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || confirmInput.trim() !== 'CONFIRM'}
              className="h-11 inline-flex items-center gap-2 rounded-xl kpfs-gradient px-6 text-xs font-extrabold uppercase tracking-wider text-white shadow-glowKpfs hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed transition"
            >
              <ShieldCheck className="h-4 w-4" />
              {submitting
                ? 'Rewinding...'
                : confirmMode === 'whole'
                ? 'Confirm & Start Auction Again'
                : `Confirm & Rewind (${validSelectedIds.length})`}
            </button>
          </div>
        </form>
      )}

      {/* Filter & Search Bar */}
      <div className="glass-card rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all' as RewindFilter, label: `All Sold & Unsold (${finishedPlayers.length})` },
            { id: 'sold' as RewindFilter, label: `Sold Only (${soldCount})` },
            { id: 'unsold' as RewindFilter, label: `Unsold Only (${unsoldCount})` },
          ].map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setFilter(pill.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                filter === pill.id
                  ? 'kpfs-gradient text-white shadow-sm'
                  : 'border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {filtered.length > 0 && (
            <button
              type="button"
              onClick={handleToggleFiltered}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/10"
            >
              {allFilteredSelected ? (
                <Check className="h-3.5 w-3.5 text-[#0DC0E8]" />
              ) : (
                <Square className="h-3.5 w-3.5 text-slate-400" />
              )}
              {allFilteredSelected ? 'Deselect View' : `Select View (${filtered.length})`}
            </button>
          )}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search player or captain..."
              className="h-9 w-52 sm:w-64 rounded-xl border border-white/15 bg-slate-950/75 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-[#0DC0E8] focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Sold & Unsold Selection List */}
      <div className="glass-card flex-1 rounded-2xl overflow-hidden flex flex-col min-h-0">
        {filtered.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-12 text-center space-y-2">
            <RotateCcw className="h-9 w-9 text-slate-500 opacity-60" />
            <div className="font-geo text-base font-extrabold uppercase text-slate-300">
              No Sold or Unsold Players to Rewind
            </div>
            <p className="text-xs text-slate-400 max-w-md">
              All {availableCount} player(s) are already in the Available Roulette Lobby ready for live auction spins.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/10 bg-slate-950/60 text-[11px] font-bold uppercase text-slate-400">
                <tr>
                  <th className="py-3 px-4 w-10">
                    <button
                      type="button"
                      onClick={handleToggleFiltered}
                      aria-label="Toggle all visible players"
                      className="text-slate-300 hover:text-white"
                    >
                      {allFilteredSelected ? (
                        <CheckSquare className="h-4 w-4 text-[#0DC0E8]" />
                      ) : (
                        <Square className="h-4 w-4" />
                      )}
                    </button>
                  </th>
                  <th className="py-3 px-4">Player</th>
                  <th className="py-3 px-4">Role / Category</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Assigned Under Captain</th>
                  <th className="py-3 px-4 text-right">Purse Refund</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {filtered.map((p) => {
                  const checked = selectedSet.has(p.id);
                  const owner = p.soldToUserId ? profileMap.get(p.soldToUserId) : undefined;
                  return (
                    <tr
                      key={p.id}
                      onClick={() => toggleRow(p.id)}
                      className={`cursor-pointer transition ${
                        checked ? 'bg-[#0DC0E8]/10' : 'hover:bg-white/[0.03]'
                      }`}
                    >
                      <td className="py-2.5 px-4">
                        {checked ? (
                          <CheckSquare className="h-4 w-4 text-[#0DC0E8]" />
                        ) : (
                          <Square className="h-4 w-4 text-slate-500" />
                        )}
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
                        </span>
                        <span className="ml-1.5 text-slate-400">{p.category ?? 'Boys'}</span>
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                            p.status === 'sold'
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                              : 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                          }`}
                        >
                          {p.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-4">
                        {owner ? (
                          <div className="flex items-center gap-2">
                            <span
                              data-keep-dark="true"
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md font-display text-[10px] font-extrabold text-white"
                              style={{ backgroundColor: owner.teamColor }}
                            >
                              {owner.teamCode}
                            </span>
                            <div>
                              <div className="text-xs font-bold text-white">{owner.displayName}</div>
                              <div className="text-[10px] text-slate-400">{owner.teamName}</div>
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-500">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-display text-base font-extrabold tabular-nums-strict">
                        {p.status === 'sold' && p.soldPrice ? (
                          <span className="text-emerald-300">
                            +{formatCurrency(p.soldPrice, settings.currencyLabel)}
                          </span>
                        ) : (
                          <span className="text-xs font-normal text-slate-500">Lobby only</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
