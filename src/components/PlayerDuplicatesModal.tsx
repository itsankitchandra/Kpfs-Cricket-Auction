import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  BadgeCheck,
  CheckSquare,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { Player, Profile } from '../types/auction';
import { DuplicatePlayerGroup, normalizeEmployeeId } from '../utils/duplicatePlayers';
import { formatCurrency } from '../utils/formatters';
import { PlayerAvatar } from './PlayerAvatar';

interface PlayerDuplicatesModalProps {
  open: boolean;
  groups: DuplicatePlayerGroup[];
  allPlayers: Player[];
  profileMap: Map<string, Profile>;
  currencyLabel: string;
  onClose: () => void;
  onDeleteIds: (ids: string[]) => Promise<void>;
}

export const PlayerDuplicatesModal: React.FC<PlayerDuplicatesModalProps> = ({
  open,
  groups,
  allPlayers,
  profileMap,
  currencyLabel,
  onClose,
  onDeleteIds,
}) => {
  const [empLookup, setEmpLookup] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  const playerIdsSet = useMemo(() => new Set(allPlayers.map((p) => p.id)), [allPlayers]);
  const validSelected = useMemo(
    () => selectedIds.filter((id) => playerIdsSet.has(id)),
    [selectedIds, playerIdsSet]
  );
  const selectedSet = useMemo(() => new Set(validSelected), [validSelected]);

  const queryNorm = empLookup.trim().toUpperCase();

  const filteredGroups = useMemo(() => {
    if (!queryNorm) return groups;
    return groups.filter(
      (g) =>
        (g.employeeId && g.employeeId.includes(queryNorm)) ||
        g.players.some(
          (p) =>
            normalizeEmployeeId(p.employeeId).includes(queryNorm) ||
            p.name.toUpperCase().includes(queryNorm)
        )
    );
  }, [groups, queryNorm]);

  const directPoolMatches = useMemo(() => {
    if (!queryNorm) return [];
    return allPlayers.filter(
      (p) =>
        normalizeEmployeeId(p.employeeId).includes(queryNorm) ||
        p.name.toUpperCase().includes(queryNorm)
    );
  }, [allPlayers, queryNorm]);

  if (!open) return null;

  const extraIdsInView = filteredGroups.flatMap((g) => g.extraIds);

  const toggleId = (id: string) => {
    setConfirmDelete(false);
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const selectAllExtras = () => {
    setConfirmDelete(false);
    const merged = new Set(validSelected);
    for (const id of extraIdsInView) merged.add(id);
    setSelectedIds(Array.from(merged));
  };

  const handleConfirmDelete = async () => {
    if (validSelected.length === 0 || busy) return;
    setBusy(true);
    try {
      await onDeleteIds(validSelected);
      setSelectedIds([]);
      setConfirmDelete(false);
    } finally {
      setBusy(false);
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-3 sm:p-4 backdrop-blur-sm">
      <div
        data-keep-dark="true"
        className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-2xl border border-white/15 bg-[#0C1222] overflow-hidden shadow-2xl text-white"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15 text-amber-300">
              <AlertTriangle className="h-4.5 w-4.5" />
            </div>
            <div>
              <h3 className="font-geo text-lg font-extrabold uppercase text-white">
                Duplicate Players &amp; Employee ID Lookup
              </h3>
              <p className="text-xs text-slate-400">
                {groups.length === 0
                  ? 'No duplicate Employee IDs or names detected in Players Pool.'
                  : `${groups.length} duplicate group(s) found. Select unwanted duplicates and delete cleanly.`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Lookup Bar & Bulk Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-white/10 px-6 py-3 bg-white/[0.02]">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={empLookup}
              onChange={(e) => setEmpLookup(e.target.value)}
              placeholder="Lookup by KPFS Employee ID (e.g. KPFS-104) or Name..."
              className="w-full rounded-xl border border-white/15 bg-slate-900 py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-[#0DC0E8] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {extraIdsInView.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={selectAllExtras}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#0DC0E8]/45 bg-[#0DC0E8]/15 px-3 py-2 text-xs font-extrabold uppercase text-[#0DC0E8] hover:bg-[#0DC0E8]/25 disabled:opacity-50"
              >
                <CheckSquare className="h-3.5 w-3.5" />
                Select Extra Duplicates ({extraIdsInView.length})
              </button>
            )}

            {validSelected.length > 0 && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setSelectedIds([]);
                    setConfirmDelete(false);
                  }}
                  className="text-xs font-bold text-slate-400 hover:text-white underline px-1"
                >
                  Clear ({validSelected.length})
                </button>
                {confirmDelete ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleConfirmDelete()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-extrabold uppercase text-white hover:bg-red-500 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {busy ? 'Deleting...' : `Confirm Delete (${validSelected.length})`}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmDelete(false)}
                      className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-slate-300"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/45 bg-rose-500/15 px-3.5 py-2 text-xs font-extrabold uppercase text-rose-300 hover:bg-rose-500/25 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Selected ({validSelected.length})
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {filteredGroups.length === 0 ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.06] py-8 px-4 text-center space-y-2">
                <ShieldCheck className="mx-auto h-9 w-9 text-emerald-400" />
                <div className="text-sm font-bold text-white">
                  {queryNorm
                    ? `No duplicate groups match "${empLookup.trim()}".`
                    : 'All clean — zero duplicate players found in Players Pool.'}
                </div>
                <p className="text-xs text-slate-400">
                  Current registered employees without duplicates remain completely untouched.
                </p>
              </div>

              {queryNorm && directPoolMatches.length > 0 && (
                <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 space-y-2.5">
                  <div className="text-xs font-extrabold uppercase text-[#0DC0E8]">
                    Matching Players in Pool ({directPoolMatches.length})
                  </div>
                  <div className="space-y-2">
                    {directPoolMatches.map((p) => {
                      const checked = selectedSet.has(p.id);
                      const owner = p.soldToUserId ? profileMap.get(p.soldToUserId) : undefined;
                      return (
                        <label
                          key={p.id}
                          className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 cursor-pointer ${
                            checked
                              ? 'border-rose-500/50 bg-rose-500/10'
                              : 'border-white/10 bg-white/[0.02]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleId(p.id)}
                              className="h-4 w-4 accent-rose-500 shrink-0"
                            />
                            <PlayerAvatar player={p} size="sm" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-sm text-white truncate">
                                  {p.name}
                                </span>
                                {p.employeeId && (
                                  <span className="inline-flex items-center gap-1 rounded-md border border-[#0DC0E8]/40 bg-[#0DC0E8]/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#0DC0E8]">
                                    <BadgeCheck className="h-3 w-3" />
                                    {p.employeeId}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {p.role} • {p.category === 'Girls' ? 'Girls' : 'Boys'} • {p.tier}
                              </div>
                            </div>
                          </div>
                          <div className="text-right shrink-0 text-xs font-bold">
                            {p.status === 'sold' ? (
                              <span className="text-emerald-300">
                                Sold → {owner?.teamName || 'Team'} ({formatCurrency(p.soldPrice ?? 0, currencyLabel)})
                              </span>
                            ) : (
                              <span className="text-slate-300 uppercase">{p.status}</span>
                            )}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            filteredGroups.map((group) => (
              <div
                key={group.key}
                className="rounded-2xl border border-amber-500/35 bg-white/[0.02] overflow-hidden"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-amber-500/10 px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                        group.kind === 'employee_id'
                          ? 'bg-[#0DC0E8]/20 text-[#0DC0E8] border border-[#0DC0E8]/40'
                          : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                      }`}
                    >
                      {group.kind === 'employee_id' ? 'Employee ID Match' : 'Name Match'}
                    </span>
                    <span className="font-geo text-sm font-extrabold text-white">
                      {group.label}
                    </span>
                  </div>
                  <span className="text-[11px] font-bold text-amber-300">
                    {group.players.length} Entries
                  </span>
                </div>

                <div className="divide-y divide-white/[0.06]">
                  {group.players.map((p) => {
                    const checked = selectedSet.has(p.id);
                    const isKeep = p.id === group.suggestedKeepId;
                    const owner = p.soldToUserId ? profileMap.get(p.soldToUserId) : undefined;
                    return (
                      <div
                        key={p.id}
                        className={`flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 transition ${
                          checked ? 'bg-rose-500/10' : 'hover:bg-white/[0.02]'
                        }`}
                      >
                        <label className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleId(p.id)}
                            aria-label={`Select duplicate ${p.name}`}
                            className="h-4 w-4 shrink-0 cursor-pointer accent-rose-500"
                          />
                          <PlayerAvatar player={p} size="sm" />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-sm text-white truncate">
                                {p.name}
                              </span>
                              {p.employeeId ? (
                                <span className="inline-flex items-center gap-1 rounded-md border border-[#0DC0E8]/40 bg-[#0DC0E8]/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#0DC0E8]">
                                  <BadgeCheck className="h-3 w-3" />
                                  {p.employeeId}
                                </span>
                              ) : (
                                <span className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] text-slate-400">
                                  No ID
                                </span>
                              )}
                              {isKeep && (
                                <span className="rounded-full bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 text-[9px] font-extrabold uppercase text-emerald-300">
                                  Suggested Keep
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {p.role} • {p.category === 'Girls' ? 'Girls' : 'Boys'} • {p.tier} • Base{' '}
                              {formatCurrency(p.basePrice, currencyLabel)}
                            </div>
                          </div>
                        </label>

                        <div className="flex items-center gap-2 shrink-0">
                          {p.status === 'sold' ? (
                            <span className="rounded-full bg-emerald-500/20 border border-emerald-500/35 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-emerald-300">
                              Sold → {owner?.teamName || 'Team'}
                            </span>
                          ) : p.status === 'unsold' ? (
                            <span className="rounded-full bg-rose-500/15 border border-rose-500/30 px-2.5 py-0.5 text-[10px] font-bold uppercase text-rose-300">
                              Unsold
                            </span>
                          ) : (
                            <span className="rounded-full bg-[#0DC0E8]/15 border border-[#0DC0E8]/30 px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#0DC0E8]">
                              Available
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
