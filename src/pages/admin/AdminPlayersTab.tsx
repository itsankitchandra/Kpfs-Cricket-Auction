import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Check,
  Copy,
  Edit3,
  FileSpreadsheet,
  Lock,
  Mail,
  Plus,
  RotateCcw,
  Search,
  Send,
  Trash2,
  Unlock,
  UserPlus,
  X,
} from 'lucide-react';
import {
  AdminSnapshot,
  Player,
  PlayerCategory,
  PlayerRegistration,
  PlayerRole,
  PlayerStats,
  PlayerStatus,
} from '../../types/auction';
import { auctionBackend } from '../../services/backend';
import { useToast } from '../../context/ToastContext';
import { PlayerAvatar } from '../../components/PlayerAvatar';
import { PlayerDuplicatesModal } from '../../components/PlayerDuplicatesModal';
import { ModalPortal } from '../../components/ModalPortal';
import {
  ROLE_META,
  compressImageFile,
  formatCurrency,
} from '../../utils/formatters';
import {
  buildDuplicateLookupMap,
  filterPlayersByQuery,
  findDuplicatePlayerGroups,
  normalizeEmployeeId,
} from '../../utils/duplicatePlayers';
import { createEventProfile } from '../../utils/auctionLogic';
import { useAdminPhotos } from './useAdminPhotos';

interface AdminPlayersTabProps {
  snapshot: AdminSnapshot;
  onRefresh: () => Promise<void>;
}

const ROLES: PlayerRole[] = ['Batter', 'Bowler', 'All-Rounder', 'Wicketkeeper', 'None of This'];

interface RegistrationQueueCardProps {
  reg: PlayerRegistration;
  isSelected: boolean;
  hasDuplicateEmpId: boolean;
  approving: boolean;
  busy: boolean;
  auctionName: string;
  onToggleSelect: (id: string) => void;
  onApprove: (reg: PlayerRegistration) => void;
  onReject: (reg: PlayerRegistration) => void;
  onDelete: (regId: string) => void;
}

const RegistrationQueueCard = memo<RegistrationQueueCardProps>(
  ({
    reg,
    isSelected,
    hasDuplicateEmpId,
    approving,
    busy,
    auctionName,
    onToggleSelect,
    onApprove,
    onReject,
    onDelete,
  }) => (
    <div
      className={`flex items-center justify-between gap-2.5 rounded-xl border p-3 transition ${
        isSelected ? 'border-[#0DC0E8] bg-[#0DC0E8]/10' : 'border-white/10 bg-white/[0.03]'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <input
          type="checkbox"
          checked={isSelected}
          onChange={() => onToggleSelect(reg.id)}
          aria-label={`Select ${reg.name}`}
          className="h-4 w-4 shrink-0 cursor-pointer accent-[#0DC0E8]"
        />
        <PlayerAvatar
          player={{
            name: reg.name,
            role: reg.role,
            photoUrl: reg.photoUrl ?? undefined,
          }}
          size="sm"
        />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-xs font-extrabold text-white">{reg.name}</span>
            {reg.employeeId && (
              <span className="inline-flex items-center gap-0.5 rounded bg-[#0DC0E8]/15 border border-[#0DC0E8]/35 px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#0DC0E8]">
                <BadgeCheck className="h-2.5 w-2.5" />
                {reg.employeeId}
              </span>
            )}
            {hasDuplicateEmpId && (
              <span className="rounded bg-amber-500/20 border border-amber-500/40 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-amber-300">
                Dup ID
              </span>
            )}
            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-300">
              {reg.source === 'invite' ? 'Invited' : 'Portal'}
            </span>
          </div>
          <div className="truncate text-[11px] text-slate-400">
            {reg.email || 'No email'} {reg.phone ? `• ${reg.phone}` : ''}
          </div>
          <div className="text-[10px] text-[#0DC0E8] font-semibold">
            {reg.role} • {reg.tier}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {reg.status === 'pending' ? (
          <>
            <button
              type="button"
              disabled={approving || busy}
              onClick={() => onApprove(reg)}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1.5 text-[10px] font-extrabold uppercase text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
              title={`Approve & Enter into ${auctionName}`}
            >
              <Check className="h-3 w-3" />
              {approving ? '...' : 'Enter'}
            </button>
            <button
              type="button"
              disabled={approving || busy}
              onClick={() => onReject(reg)}
              className="rounded-lg border border-white/15 p-1.5 text-slate-400 hover:border-rose-400/40 hover:text-rose-300 disabled:opacity-50"
              title="Reject"
            >
              <X className="h-3 w-3" />
            </button>
          </>
        ) : (
          <span
            className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase ${
              reg.status === 'approved'
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'bg-rose-500/20 text-rose-300'
            }`}
          >
            {reg.status === 'approved' ? 'Entered' : 'Rejected'}
          </span>
        )}
        <button
          type="button"
          disabled={busy || approving}
          onClick={() => onDelete(reg.id)}
          className="rounded-lg border border-rose-500/25 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/25 disabled:opacity-50"
          title={`Delete ${reg.name}`}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  )
);

interface PlayerPoolRowProps {
  player: Player;
  winnerTeamName?: string;
  isSelected: boolean;
  duplicateKind?: 'employee_id' | 'name';
  currencyLabel: string;
  onToggleSelect: (id: string) => void;
  onEdit: (player: Player) => void;
  onDelete: (id: string) => void;
}

const PlayerPoolRow = memo<PlayerPoolRowProps>(
  ({
    player: p,
    winnerTeamName,
    isSelected,
    duplicateKind,
    currencyLabel,
    onToggleSelect,
    onEdit,
    onDelete,
  }) => (
    <tr
      className={
        isSelected ? 'bg-[#0DC0E8]/[0.08] hover:bg-[#0DC0E8]/[0.12]' : 'hover:bg-white/[0.03]'
      }
    >
      <td className="py-2.5 pl-4 pr-2">
        <input
          type="checkbox"
          checked={isSelected}
          onChange={() => onToggleSelect(p.id)}
          aria-label={`Select ${p.name}`}
          className="h-4 w-4 cursor-pointer rounded border-white/25 accent-[#0DC0E8]"
        />
      </td>
      <td className="py-2.5 px-3">
        <div className="flex items-center gap-3">
          <PlayerAvatar player={p} size="sm" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-bold text-white">{p.name}</span>
              {duplicateKind && (
                <span className="inline-flex items-center gap-0.5 rounded-md border border-amber-500/45 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-amber-300">
                  <AlertTriangle className="h-2.5 w-2.5" />
                  {duplicateKind === 'employee_id' ? 'Dup ID' : 'Dup Name'}
                </span>
              )}
            </div>
            {p.employeeId && (
              <div className="mt-0.5 inline-flex items-center gap-1 font-mono text-[10px] font-bold text-[#0DC0E8]">
                <BadgeCheck className="h-3 w-3" />
                {p.employeeId}
              </div>
            )}
          </div>
        </div>
      </td>
      <td className="py-2.5 px-3">
        <span
          className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-bold ${ROLE_META[p.role].badgeClass}`}
        >
          {p.role}
        </span>{' '}
        <span
          className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${
            p.category === 'Girls'
              ? 'bg-fuchsia-500/15 text-fuchsia-300'
              : 'bg-[#0DC0E8]/15 text-[#0DC0E8]'
          }`}
        >
          {p.category === 'Girls' ? 'Girls' : 'Boys'}
        </span>{' '}
        <span className="rounded bg-white/5 px-2 py-0.5 text-[11px] text-slate-300">{p.tier}</span>
      </td>
      <td className="py-2.5 px-3 font-display text-lg font-bold text-amber-300 tabular-nums-strict">
        {formatCurrency(p.basePrice, currencyLabel)}
      </td>
      <td className="py-2.5 px-3">
        {p.status === 'sold' ? (
          <div className="text-xs">
            <span className="font-bold text-emerald-300">
              {formatCurrency(p.soldPrice ?? 0, currencyLabel)}
            </span>{' '}
            <span className="text-slate-400">→ {winnerTeamName || 'Sold'}</span>
          </div>
        ) : p.status === 'unsold' ? (
          <span className="rounded-full bg-red-500/15 border border-red-500/30 px-2.5 py-0.5 text-[11px] font-bold uppercase text-red-300">
            Unsold
          </span>
        ) : (
          <span className="rounded-full bg-[#0DC0E8]/15 border border-[#0DC0E8]/30 px-2.5 py-0.5 text-[11px] font-bold uppercase text-[#0DC0E8]">
            Available
          </span>
        )}
      </td>
      <td className="py-2.5 px-4 text-right">
        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onEdit(p)}
            className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:text-white"
          >
            <Edit3 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(p.id)}
            className="rounded-lg border border-rose-500/25 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/25"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </td>
    </tr>
  )
);

export const AdminPlayersTab: React.FC<AdminPlayersTabProps> = ({
  snapshot,
  onRefresh,
}) => {
  const { showToast } = useToast();
  const { players, profiles, settings, registrations } = snapshot;

  const [showApprovalPage, setShowApprovalPage] = useState(false);
  const [regFilter, setRegFilter] = useState<'pending' | 'approved' | 'all'>('pending');
  const [regSearch, setRegSearch] = useState('');
  const [regRenderLimit, setRegRenderLimit] = useState(100);

  useEffect(() => {
    setRegRenderLimit(100);
  }, [regFilter, regSearch]);
  const [selectedRegIds, setSelectedRegIds] = useState<string[]>([]);
  const [regBulkDeleteConfirm, setRegBulkDeleteConfirm] = useState(false);
  const [regBulkBusy, setRegBulkBusy] = useState(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [approvingAll, setApprovingAll] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invName, setInvName] = useState('');
  const [invEmail, setInvEmail] = useState('');
  const [inviting, setInviting] = useState(false);
  const [togglingCutoff, setTogglingCutoff] = useState(false);

  const resolvedEventProfile = createEventProfile(settings.eventProfile, settings.auctionName);
  const registrationsOpen = resolvedEventProfile.registrationsOpen !== false;

  const handleToggleRegistrationsCutoff = async () => {
    if (togglingCutoff) return;
    setTogglingCutoff(true);
    const nextOpen = !registrationsOpen;
    try {
      await auctionBackend.updateSettings({
        ...settings,
        eventProfile: {
          ...resolvedEventProfile,
          registrationsOpen: nextOpen,
        },
      });
      await onRefresh();
      showToast(
        nextOpen
          ? 'Player Registration Portal is now OPEN for new registrations.'
          : 'Player Registration Portal is now CLOSED (cutoff active).',
        nextOpen ? 'success' : 'warning'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed updating registration status.', 'error');
    } finally {
      setTogglingCutoff(false);
    }
  };

  const playerPortalUrl = `${window.location.origin}/player-registration`;
  const pendingRegs = useMemo(
    () => registrations.filter((r) => r.status === 'pending'),
    [registrations]
  );
  const poolEmpIds = useMemo(() => {
    const s = new Set<string>();
    for (const p of players) {
      const n = normalizeEmployeeId(p.employeeId);
      if (n) s.add(n);
    }
    return s;
  }, [players]);
  const pendingEmpIdCounts = useMemo(() => {
    const countsMap = new Map<string, number>();
    for (const r of pendingRegs) {
      const n = normalizeEmployeeId(r.employeeId);
      if (n) countsMap.set(n, (countsMap.get(n) ?? 0) + 1);
    }
    return countsMap;
  }, [pendingRegs]);
  const visibleRegs = useMemo(() => {
    const base = regFilter === 'all' ? registrations : registrations.filter((r) => r.status === regFilter);
    const q = regSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        (r.employeeId ? r.employeeId.toLowerCase().includes(q) : false) ||
        (r.email ? r.email.toLowerCase().includes(q) : false) ||
        (r.phone ? r.phone.toLowerCase().includes(q) : false)
    );
  }, [registrations, regFilter, regSearch]);
  const displayedRegs = useMemo(
    () => showApprovalPage ? visibleRegs.slice(0, regRenderLimit) : [],
    [showApprovalPage, visibleRegs, regRenderLimit]
  );
  const registrationCards = useAdminPhotos('registrations', displayedRegs);

  const validSelectedRegIds = useMemo(() => {
    const existing = new Set(registrations.map((r) => r.id));
    return selectedRegIds.filter((id) => existing.has(id));
  }, [registrations, selectedRegIds]);

  const selectedRegSet = useMemo(() => new Set(validSelectedRegIds), [validSelectedRegIds]);
  const regMap = useMemo(() => new Map(registrations.map((r) => [r.id, r])), [registrations]);
  const selectedPendingRegIds = useMemo(
    () => validSelectedRegIds.filter((id) => regMap.get(id)?.status === 'pending'),
    [validSelectedRegIds, regMap]
  );
  const allVisibleRegsSelected =
    visibleRegs.length > 0 && visibleRegs.every((r) => selectedRegSet.has(r.id));

  const toggleSelectReg = useCallback((id: string) => {
    setRegBulkDeleteConfirm(false);
    setSelectedRegIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const toggleSelectAllVisibleRegs = useCallback(() => {
    setRegBulkDeleteConfirm(false);
    if (allVisibleRegsSelected) {
      const vis = new Set(visibleRegs.map((r) => r.id));
      setSelectedRegIds((prev) => prev.filter((id) => !vis.has(id)));
    } else {
      const merged = new Set(validSelectedRegIds);
      for (const r of visibleRegs) merged.add(r.id);
      setSelectedRegIds(Array.from(merged));
    }
  }, [allVisibleRegsSelected, visibleRegs, validSelectedRegIds]);

  const handleApproveSelected = useCallback(
    async (targetIds: string[]) => {
      if (targetIds.length === 0 || approvingAll || regBulkBusy) return;
      setApprovingAll(true);
      setRegBulkDeleteConfirm(false);
      try {
        const count = await auctionBackend.approveSelectedPlayerRegistrations(targetIds);
        const approvedSet = new Set(targetIds);
        setSelectedRegIds((prev) => prev.filter((id) => !approvedSet.has(id)));
        await onRefresh();
        showToast(
          `Entered ${count} selected player(s) into ${settings.auctionName}!`,
          'success'
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Batch approval failed.', 'error');
      } finally {
        setApprovingAll(false);
      }
    },
    [approvingAll, regBulkBusy, onRefresh, settings.auctionName, showToast]
  );

  const handleApproveAllPending = useCallback(async () => {
    if (pendingRegs.length === 0 || approvingAll || regBulkBusy) return;
    setApprovingAll(true);
    setRegBulkDeleteConfirm(false);
    try {
      const count = await auctionBackend.approveAllPlayerRegistrations();
      setSelectedRegIds([]);
      await onRefresh();
      showToast(`Entered ${count} player(s) into ${settings.auctionName}!`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Approval failed.', 'error');
    } finally {
      setApprovingAll(false);
    }
  }, [pendingRegs.length, approvingAll, regBulkBusy, onRefresh, settings.auctionName, showToast]);

  const handleApproveSingleReg = useCallback(
    async (reg: PlayerRegistration) => {
      setApprovingId(reg.id);
      try {
        await auctionBackend.approvePlayerRegistration(reg.id);
        setSelectedRegIds((prev) => prev.filter((id) => id !== reg.id));
        await onRefresh();
        showToast(`${reg.name} entered into ${settings.auctionName}!`, 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Approval failed.', 'error');
      } finally {
        setApprovingId(null);
      }
    },
    [onRefresh, settings.auctionName, showToast]
  );

  const handleRejectSingleReg = useCallback(
    async (reg: PlayerRegistration) => {
      try {
        await auctionBackend.rejectPlayerRegistration(reg.id);
        setSelectedRegIds((prev) => prev.filter((id) => id !== reg.id));
        await onRefresh();
        showToast(`Dismissed registration for ${reg.name}.`, 'info');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to reject registration.', 'error');
      }
    },
    [onRefresh, showToast]
  );

  const handleDeleteRegistrations = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      setRegBulkBusy(true);
      try {
        await auctionBackend.deletePlayerRegistrations(ids);
        const delSet = new Set(ids);
        setSelectedRegIds((prev) => prev.filter((id) => !delSet.has(id)));
        setRegBulkDeleteConfirm(false);
        await onRefresh();
        showToast(`Deleted ${ids.length} player registration(s).`, 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to delete registration(s).', 'error');
      } finally {
        setRegBulkBusy(false);
      }
    },
    [onRefresh, showToast]
  );

  const handleDeleteSingleReg = useCallback(
    (regId: string) => {
      void handleDeleteRegistrations([regId]);
    },
    [handleDeleteRegistrations]
  );

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | PlayerStatus>('all');
  const [roleFilter, setRoleFilter] = useState<'all' | PlayerRole>('all');
  const [poolRenderLimit, setPoolRenderLimit] = useState(150);

  useEffect(() => {
    setPoolRenderLimit(150);
  }, [search, statusFilter, roleFilter]);

  // Multi-select & Bulk Actions State
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkApplyRole, setBulkApplyRole] = useState(false);
  const [bulkRole, setBulkRole] = useState<PlayerRole>('Batter');
  const [bulkApplyCategory, setBulkApplyCategory] = useState(false);
  const [bulkCategory, setBulkCategory] = useState<PlayerCategory>('Boys');
  const [bulkApplyTier, setBulkApplyTier] = useState(false);
  const [bulkTier, setBulkTier] = useState('Set 1');
  const [bulkApplyBasePrice, setBulkApplyBasePrice] = useState(false);
  const defaultRuleBasePrice =
    settings.categoryRules?.categories.Boys.basePrice ?? settings.defaultBasePrice;
  const [bulkBasePrice, setBulkBasePrice] = useState(defaultRuleBasePrice);

  useEffect(() => {
    if (!bulkApplyBasePrice) {
      setBulkBasePrice(defaultRuleBasePrice);
    }
  }, [defaultRuleBasePrice, bulkApplyBasePrice]);

  // Add/Edit Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [role, setRole] = useState<PlayerRole>('Batter');
  const [category, setCategory] = useState<PlayerCategory>('Boys');
  const [tier, setTier] = useState('Set 1');
  const [basePrice, setBasePrice] = useState(settings.defaultBasePrice);
  const [photoUrl, setPhotoUrl] = useState('');
  const [editingStats, setEditingStats] = useState<PlayerStats | null>(null);
  const [savingPlayer, setSavingPlayer] = useState(false);
  const [duplicatesModalOpen, setDuplicatesModalOpen] = useState(false);

  const profileMap = useMemo(() => new Map(profiles.map((u) => [u.id, u])), [profiles]);

  const counts = useMemo(() => {
    let available = 0;
    let sold = 0;
    let unsold = 0;
    for (const p of players) {
      if (p.status === 'available') available += 1;
      else if (p.status === 'sold') sold += 1;
      else unsold += 1;
    }
    return { available, sold, unsold, total: players.length };
  }, [players]);

  const filtered = useMemo(() => {
    const queryFiltered = filterPlayersByQuery(players, search);
    return queryFiltered.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (roleFilter !== 'all' && p.role !== roleFilter) return false;
      return true;
    });
  }, [players, search, statusFilter, roleFilter]);
  const displayedPlayers = useMemo(
    () => showApprovalPage ? [] : duplicatesModalOpen ? players : filtered.slice(0, poolRenderLimit),
    [showApprovalPage, duplicatesModalOpen, players, filtered, poolRenderLimit]
  );
  const playerCards = useAdminPhotos('players', players, displayedPlayers);
  const duplicateGroups = useMemo(() => findDuplicatePlayerGroups(playerCards), [playerCards]);
  const duplicateLookup = useMemo(
    () => buildDuplicateLookupMap(duplicateGroups),
    [duplicateGroups]
  );
  const playerRows = useMemo(() => {
    const byId = new Map(playerCards.map((player) => [player.id, player]));
    return filtered.slice(0, poolRenderLimit).map((player) => byId.get(player.id) ?? player);
  }, [playerCards, filtered, poolRenderLimit]);

  const validSelectedIds = useMemo(() => {
    const existing = new Set(players.map((p) => p.id));
    return selectedIds.filter((id) => existing.has(id));
  }, [players, selectedIds]);

  const selectedSet = useMemo(() => new Set(validSelectedIds), [validSelectedIds]);

  const handleExportExcel = useCallback(
    async (targetPlayers: Player[], scopeLabel: string, fileSuffix?: string) => {
      if (targetPlayers.length === 0) {
        showToast('No players available to export.', 'warning');
        return;
      }
      try {
        const { exportPlayersPoolExcel } = await import('../../utils/playersExport');
        const fileName = exportPlayersPoolExcel({
          players: targetPlayers,
          profiles,
          settings,
          scopeLabel,
          fileSuffix,
        });
        showToast(`Exported ${targetPlayers.length} player(s) to ${fileName}`, 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Excel export failed.', 'error');
      }
    },
    [profiles, settings, showToast]
  );

  const isPoolFiltered =
    search.trim().length > 0 || statusFilter !== 'all' || roleFilter !== 'all';

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((p) => selectedSet.has(p.id));

  const toggleSelectRow = useCallback((id: string) => {
    setBulkDeleteConfirm(false);
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const handleDeleteSinglePoolPlayer = useCallback(
    async (playerId: string) => {
      try {
        await auctionBackend.deletePlayer(playerId);
        setSelectedIds((prev) => prev.filter((id) => id !== playerId));
        await onRefresh();
        showToast('Player deleted.', 'info');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to delete player.', 'error');
      }
    },
    [onRefresh, showToast]
  );

  const toggleSelectAllFiltered = () => {
    setBulkDeleteConfirm(false);
    if (allFilteredSelected) {
      const visibleIds = new Set(filtered.map((p) => p.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.has(id)));
    } else {
      const merged = new Set(validSelectedIds);
      for (const p of filtered) merged.add(p.id);
      setSelectedIds(Array.from(merged));
    }
  };

  const handleBulkDelete = async () => {
    if (validSelectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      const playerMap = new Map(players.map((p) => [p.id, p]));
      const soldIds = validSelectedIds.filter((id) => playerMap.get(id)?.status === 'sold');
      await auctionBackend.bulkDeletePlayers(validSelectedIds, soldIds);
      setSelectedIds([]);
      setBulkDeleteConfirm(false);
      await onRefresh();
      showToast(`Deleted ${validSelectedIds.length} player(s).`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Bulk delete failed.', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (validSelectedIds.length === 0) return;
    const updates: Partial<Player> = {};
    if (bulkApplyRole) updates.role = bulkRole;
    if (bulkApplyCategory) updates.category = bulkCategory;
    if (bulkApplyTier) updates.tier = bulkTier.trim() || 'Set 1';
    if (bulkApplyBasePrice) {
      updates.basePrice = Math.max(10, Number(bulkBasePrice) || settings.defaultBasePrice);
    }

    if (Object.keys(updates).length === 0) {
      showToast('Select at least one field to update.', 'warning');
      return;
    }

    setBulkBusy(true);
    try {
      await auctionBackend.bulkUpdatePlayers(validSelectedIds, updates);
      setBulkEditOpen(false);
      setSelectedIds([]);
      await onRefresh();
      showToast(`Updated ${validSelectedIds.length} player(s)!`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Bulk edit failed.', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const openAdd = () => {
    setEditingId(null);
    setName('');
    setEmployeeId('');
    setRole('Batter');
    setCategory('Boys');
    setTier('Set 1');
    setBasePrice(settings.categoryRules?.categories.Boys.basePrice ?? settings.defaultBasePrice);
    setPhotoUrl('');
    setEditingStats(null);
    setModalOpen(true);
  };

  const openEdit = useCallback((p: Player) => {
    setEditingId(p.id);
    setName(p.name);
    setEmployeeId(p.employeeId ?? '');
    setRole(p.role);
    setCategory(p.category === 'Girls' ? 'Girls' : 'Boys');
    setTier(p.tier);
    setBasePrice(p.basePrice);
    setPhotoUrl(p.photoUrl ?? '');
    setEditingStats(p.stats);
    setModalOpen(true);
  }, []);

  const handleSavePlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || savingPlayer) return;
    setSavingPlayer(true);
    try {
      const payload = {
        name: name.trim(),
        employeeId: employeeId.trim().toUpperCase() || undefined,
        role,
        category,
        tier: tier.trim() || 'Set 1',
        country: 'India',
        basePrice: Math.max(10, Number(basePrice) || settings.defaultBasePrice),
        photoUrl: photoUrl.trim() || undefined,
        stats: editingStats ?? {
          matches: 0,
          runs: 0,
          wickets: 0,
          strikeRate: 0,
          economy: 0,
        },
      };
      if (editingId) {
        await auctionBackend.updatePlayer(editingId, payload);
        showToast('Player updated.', 'success');
      } else {
        await auctionBackend.addPlayer(payload);
        showToast('Player added.', 'success');
      }
      await onRefresh();
      setModalOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save player.', 'error');
    } finally {
      setSavingPlayer(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 280, 0.78);
      setPhotoUrl(compressed);
      showToast('Photo compressed & attached.', 'success');
    } catch {
      showToast('Failed to process image.', 'error');
    }
  };

  if (showApprovalPage) {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setShowApprovalPage(false)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-bold text-slate-200 hover:bg-white/10"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Players Pool
            </button>
            <div>
              <h2 className="font-geo text-2xl font-extrabold uppercase text-white">
                Player Approval
              </h2>
              <p className="text-xs text-slate-400">
                {pendingRegs.length} Pending • {registrations.filter((r) => r.status === 'approved').length} Entered • {registrations.length} Total Registrations
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={togglingCutoff}
              onClick={() => void handleToggleRegistrationsCutoff()}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-extrabold uppercase transition disabled:opacity-50 ${
                registrationsOpen
                  ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                  : 'border-rose-500/45 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
              }`}
              title={
                registrationsOpen
                  ? 'Click to Close /player-registration'
                  : 'Click to Re-open /player-registration'
              }
            >
              {registrationsOpen ? (
                <>
                  <Unlock className="h-3.5 w-3.5" />
                  Registrations: Open
                </>
              ) : (
                <>
                  <Lock className="h-3.5 w-3.5" />
                  Registrations: Closed
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setInviteOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-extrabold uppercase text-emerald-300 hover:bg-emerald-500/25"
            >
              <Mail className="h-3.5 w-3.5" />
              Invite Player
            </button>
          </div>
        </div>

        <div className="glass-card rounded-2xl border border-[#0DC0E8]/35 p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-3">
            <div>
              <div className="flex items-center gap-2">
                <UserPlus className="h-5 w-5 text-[#0DC0E8]" />
                <h3 className="font-geo text-lg font-extrabold uppercase text-white">
                  Player Registration Portal &amp; Approval Queue
                </h3>
                {pendingRegs.length > 0 && (
                  <span className="rounded-full bg-amber-500 px-2.5 py-0.5 text-[11px] font-black text-slate-950">
                    {pendingRegs.length} Pending
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Share this public link so any player can register; manually click <strong>Enter in {settings.auctionName}</strong> to approve them into the auction pool.
              </p>
            </div>

            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(playerPortalUrl);
                  showToast('Player Registration Portal link copied!', 'success');
                } catch {
                  showToast('Copy failed — please allow clipboard access.', 'info');
                }
              }}
              className="ml-auto shrink-0 inline-flex items-center gap-1.5 rounded-xl border border-[#0DC0E8]/45 bg-[#0DC0E8]/15 px-3.5 py-2 text-xs font-extrabold text-[#0DC0E8] hover:bg-[#0DC0E8]/25"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy Portal Link
            </button>
          </div>

          {inviteOpen && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!invName.trim() || !invEmail.trim()) return;
                setInviting(true);
                try {
                  const res = await auctionBackend.invitePlayers([
                    { name: invName.trim(), email: invEmail.trim() },
                  ]);
                  await onRefresh();
                  const first = res[0];
                  showToast(
                    first?.emailStatus === 'sent'
                      ? `Player invitation email sent to ${invEmail.trim()}!`
                      : `Player invited (Email status: ${first?.emailError || 'saved'}).`,
                    first?.emailStatus === 'sent' ? 'success' : 'warning'
                  );
                  setInvName('');
                  setInvEmail('');
                  setInviteOpen(false);
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Invite failed.', 'error');
                } finally {
                  setInviting(false);
                }
              }}
              className="flex flex-wrap items-end gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/[0.06] p-3.5"
            >
              <div className="flex-1 min-w-[180px]">
                <label className="mb-1 block text-[10px] font-bold uppercase text-slate-400">
                  Player Name *
                </label>
                <input
                  required
                  value={invName}
                  onChange={(e) => setInvName(e.target.value)}
                  placeholder="e.g. Aarav Verma"
                  className="w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-xs text-white"
                />
              </div>
              <div className="flex-1 min-w-[200px]">
                <label className="mb-1 block text-[10px] font-bold uppercase text-slate-400">
                  Player Email *
                </label>
                <input
                  required
                  type="email"
                  value={invEmail}
                  onChange={(e) => setInvEmail(e.target.value)}
                  placeholder="player@email.com"
                  className="w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-xs text-white"
                />
              </div>
              <button
                type="submit"
                disabled={inviting}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold uppercase text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {inviting ? 'Sending...' : 'Send Invite Email'}
              </button>
            </form>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'pending', label: `Pending (${pendingRegs.length})` },
                  { id: 'approved', label: `Entered (${registrations.filter((r) => r.status === 'approved').length})` },
                  { id: 'all', label: `All (${registrations.length})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setRegFilter(t.id)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    regFilter === t.id
                      ? 'bg-[#0DC0E8] text-slate-950'
                      : 'border border-white/10 bg-white/5 text-slate-300 hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}

              <div className="relative ml-1 min-w-[200px]">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={regSearch}
                  onChange={(e) => setRegSearch(e.target.value)}
                  placeholder="Lookup Name or Employee ID..."
                  className="w-full rounded-xl border border-white/15 bg-slate-900/90 py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-[#0DC0E8] focus:outline-none"
                />
              </div>

              {visibleRegs.length > 0 && (
                <button
                  type="button"
                  onClick={toggleSelectAllVisibleRegs}
                  className="ml-1 inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/10"
                >
                  <input
                    type="checkbox"
                    checked={allVisibleRegsSelected}
                    readOnly
                    className="h-3.5 w-3.5 pointer-events-none accent-[#0DC0E8]"
                  />
                  {allVisibleRegsSelected ? 'Deselect All' : 'Select All'}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedPendingRegIds.length > 0 && (
                <button
                  type="button"
                  disabled={approvingAll || regBulkBusy}
                  onClick={() => void handleApproveSelected(selectedPendingRegIds)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-extrabold uppercase text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  {approvingAll ? 'Entering...' : `Enter Selected (${selectedPendingRegIds.length})`}
                </button>
              )}

              {validSelectedRegIds.length > 0 && (
                regBulkDeleteConfirm ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={regBulkBusy || approvingAll}
                      onClick={() => void handleDeleteRegistrations(validSelectedRegIds)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-1.5 text-xs font-extrabold uppercase text-white hover:bg-red-500 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {regBulkBusy ? 'Deleting...' : `Confirm Delete (${validSelectedRegIds.length})`}
                    </button>
                    <button
                      type="button"
                      disabled={regBulkBusy || approvingAll}
                      onClick={() => setRegBulkDeleteConfirm(false)}
                      className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-slate-300"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={regBulkBusy || approvingAll}
                    onClick={() => setRegBulkDeleteConfirm(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/45 bg-rose-500/15 px-3.5 py-1.5 text-xs font-extrabold uppercase text-rose-300 hover:bg-rose-500/25 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Selected ({validSelectedRegIds.length})
                  </button>
                )
              )}

              {pendingRegs.length > 0 && selectedPendingRegIds.length < pendingRegs.length && (
                <button
                  type="button"
                  disabled={approvingAll || regBulkBusy}
                  onClick={() => void handleApproveAllPending()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-extrabold uppercase text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  {approvingAll ? 'Entering...' : `Enter All Pending (${pendingRegs.length})`}
                </button>
              )}
            </div>
          </div>

          {visibleRegs.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-white/[0.02] py-8 text-center text-xs text-slate-400">
              No {regFilter === 'all' ? '' : regFilter} player registrations yet. Copy the portal link above or send invites to collect registrations!
            </div>
          ) : (
            <>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {registrationCards.map((reg) => {
                  const empNorm = normalizeEmployeeId(reg.employeeId);
                  const hasDupId = Boolean(
                    empNorm &&
                      (poolEmpIds.has(empNorm) || (pendingEmpIdCounts.get(empNorm) ?? 0) > 1)
                  );
                  return (
                    <RegistrationQueueCard
                      key={reg.id}
                      reg={reg}
                      isSelected={selectedRegSet.has(reg.id)}
                      hasDuplicateEmpId={hasDupId}
                      approving={approvingId === reg.id}
                      busy={approvingAll || regBulkBusy}
                      auctionName={settings.auctionName}
                      onToggleSelect={toggleSelectReg}
                      onApprove={handleApproveSingleReg}
                      onReject={handleRejectSingleReg}
                      onDelete={handleDeleteSingleReg}
                    />
                  );
                })}
              </div>
              {visibleRegs.length > regRenderLimit && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/60 px-4 py-2.5 text-xs">
                  <span className="font-semibold text-slate-400">
                    Showing {Math.min(regRenderLimit, visibleRegs.length)} of {visibleRegs.length} registrations (Select All &amp; Enter All Pending handle all {visibleRegs.length})
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setRegRenderLimit((prev) => prev + 100)}
                      className="rounded-lg border border-[#0DC0E8]/40 bg-[#0DC0E8]/15 px-3 py-1 font-extrabold uppercase text-[#0DC0E8] hover:bg-[#0DC0E8]/25"
                    >
                      Load +100 More
                    </button>
                    <button
                      type="button"
                      onClick={() => setRegRenderLimit(visibleRegs.length)}
                      className="rounded-lg border border-white/15 bg-white/5 px-3 py-1 font-bold uppercase text-slate-200 hover:bg-white/10"
                    >
                      Show All ({visibleRegs.length})
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col gap-5 min-h-0">
      {/* Header & Top Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-geo text-2xl font-extrabold uppercase text-white">
            Players Pool
          </h2>
          <p className="text-xs text-slate-400">
            {counts.total} Total • <span className="text-[#0DC0E8]">{counts.available} Available</span> •{' '}
            <span className="text-emerald-300">{counts.sold} Sold</span> •{' '}
            <span className="text-rose-300">{counts.unsold} Unsold</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {counts.unsold > 0 && (
            <button
              type="button"
              disabled={bulkBusy}
              onClick={async () => {
                setBulkBusy(true);
                try {
                  await auctionBackend.reAuctionUnsold();
                  await onRefresh();
                  showToast(`Returned ${counts.unsold} unsold player(s) to Available pool.`, 'success');
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Failed to return unsold players.', 'error');
                } finally {
                  setBulkBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Re-Auction Unsold ({counts.unsold})
            </button>
          )}
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() =>
              handleExportExcel(
                filtered,
                isPoolFiltered ? `Filtered View (${filtered.length})` : `All Players (${players.length})`,
                isPoolFiltered ? 'filtered' : undefined
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/45 bg-emerald-500/15 px-3.5 py-2 text-xs font-extrabold uppercase text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            {isPoolFiltered ? `Export Excel (${filtered.length})` : 'Export Excel'}
          </button>
          <button
            type="button"
            onClick={() => setDuplicatesModalOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-extrabold uppercase transition ${
              duplicateGroups.length > 0
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                : 'border-white/15 bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            View Duplicates
            {duplicateGroups.length > 0 && (
              <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-black text-slate-950">
                {duplicateGroups.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setShowApprovalPage(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#0DC0E8]/45 bg-[#0DC0E8]/15 px-3.5 py-2 text-xs font-extrabold uppercase text-[#0DC0E8] hover:bg-[#0DC0E8]/25"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Player Approval
            {pendingRegs.length > 0 && (
              <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-black text-slate-950">
                {pendingRegs.length}
              </span>
            )}
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={togglingCutoff}
              onClick={() => void handleToggleRegistrationsCutoff()}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-extrabold uppercase transition disabled:opacity-50 ${
                registrationsOpen
                  ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                  : 'border-rose-500/45 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
              }`}
              title={
                registrationsOpen
                  ? 'Click to Close /player-registration'
                  : 'Click to Re-open /player-registration'
              }
            >
              {registrationsOpen ? (
                <>
                  <Unlock className="h-3.5 w-3.5" />
                  Registrations: Open
                </>
              ) : (
                <>
                  <Lock className="h-3.5 w-3.5" />
                  Registrations: Closed
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setInviteOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-extrabold uppercase text-emerald-300 hover:bg-emerald-500/25"
            >
              <Mail className="h-3.5 w-3.5" />
              Invite Player
            </button>
          </div>
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-1.5 rounded-xl kpfs-gradient px-4 py-2 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110"
          >
            <Plus className="h-4 w-4" />
            Add Player
          </button>
        </div>
      </div>

      {inviteOpen && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!invName.trim() || !invEmail.trim()) return;
            setInviting(true);
            try {
              const res = await auctionBackend.invitePlayers([
                { name: invName.trim(), email: invEmail.trim() },
              ]);
              await onRefresh();
              const first = res[0];
              showToast(
                first?.emailStatus === 'sent'
                  ? `Player invitation email sent to ${invEmail.trim()}!`
                  : `Player invited (Email status: ${first?.emailError || 'saved'}).`,
                first?.emailStatus === 'sent' ? 'success' : 'warning'
              );
              setInvName('');
              setInvEmail('');
              setInviteOpen(false);
            } catch (err) {
              showToast(err instanceof Error ? err.message : 'Invite failed.', 'error');
            } finally {
              setInviting(false);
            }
          }}
          className="glass-card flex flex-wrap items-end gap-3 rounded-2xl border border-emerald-500/35 bg-emerald-500/[0.06] p-4"
        >
          <div className="flex-1 min-w-[180px]">
            <label className="mb-1 block text-[10px] font-bold uppercase text-slate-400">
              Player Name *
            </label>
            <input
              required
              value={invName}
              onChange={(e) => setInvName(e.target.value)}
              placeholder="e.g. Aarav Verma"
              className="w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-xs text-white"
            />
          </div>
          <div className="flex-1 min-w-[200px]">
            <label className="mb-1 block text-[10px] font-bold uppercase text-slate-400">
              Player Email *
            </label>
            <input
              required
              type="email"
              value={invEmail}
              onChange={(e) => setInvEmail(e.target.value)}
              placeholder="player@email.com"
              className="w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-xs text-white"
            />
          </div>
          <button
            type="submit"
            disabled={inviting}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold uppercase text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {inviting ? 'Sending...' : 'Send Invite Email'}
          </button>
        </form>
      )}

      {/* Search & Filters */}
      <div className="glass-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Search player name, Employee ID, or tier..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-xl border border-white/10 bg-slate-950/70 py-2 pl-9 pr-4 text-sm text-white placeholder:text-slate-500 focus:border-[#0DC0E8] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'available', 'sold', 'unsold'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold uppercase transition ${
                statusFilter === st
                  ? 'kpfs-gradient text-white'
                  : 'border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value as 'all' | PlayerRole)}
          className="rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
        >
          <option value="all">All Roles</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </div>

      {/* Bulk Selection Action Bar */}
      {validSelectedIds.length > 0 && (
        <div className="glass-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#0DC0E8]/45 bg-[#0DC0E8]/10 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="rounded-lg bg-[#0DC0E8] px-2.5 py-1 text-xs font-extrabold text-slate-950">
              {validSelectedIds.length} Selected
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedIds([]);
                setBulkDeleteConfirm(false);
              }}
              className="text-xs font-bold text-slate-300 hover:text-white underline"
            >
              Clear selection
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => {
                const selectedPlayers = players.filter((p) => selectedSet.has(p.id));
                handleExportExcel(
                  selectedPlayers,
                  `Selected Players (${selectedPlayers.length})`,
                  'selected'
                );
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/45 bg-emerald-500/15 px-3.5 py-2 text-xs font-extrabold uppercase text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Export Selected ({validSelectedIds.length})
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => {
                setBulkDeleteConfirm(false);
                setBulkEditOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#0DC0E8]/45 bg-[#0DC0E8]/20 px-3.5 py-2 text-xs font-extrabold uppercase text-[#0DC0E8] hover:bg-[#0DC0E8]/30 disabled:opacity-50"
            >
              <Edit3 className="h-3.5 w-3.5" />
              Bulk Edit ({validSelectedIds.length})
            </button>

            {bulkDeleteConfirm ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkDelete()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-extrabold uppercase text-white hover:bg-red-500 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {bulkBusy ? 'Deleting...' : `Confirm Delete (${validSelectedIds.length})`}
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => setBulkDeleteConfirm(false)}
                  className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-slate-300"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => setBulkDeleteConfirm(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/45 bg-rose-500/15 px-3.5 py-2 text-xs font-extrabold uppercase text-rose-300 hover:bg-rose-500/25 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Selected ({validSelectedIds.length})
              </button>
            )}
          </div>
        </div>
      )}

      {/* Players Table */}
      <div className="glass-card flex-1 flex flex-col min-h-0 overflow-hidden rounded-2xl">
        <div className="overflow-auto flex-1">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-white/10 bg-slate-950/60 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <th className="py-3 pl-4 pr-2 w-10">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={toggleSelectAllFiltered}
                    aria-label="Select all visible players"
                    className="h-4 w-4 cursor-pointer rounded border-white/25 accent-[#0DC0E8]"
                  />
                </th>
                <th className="py-3 px-3">Player</th>
                <th className="py-3 px-3">Role & Set</th>
                <th className="py-3 px-3">Base Price</th>
                <th className="py-3 px-3">Status / Winner</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-sm text-slate-400">
                    No players in pool yet. Open <strong>Player Approval</strong> or click <strong>Add Player</strong>.
                  </td>
                </tr>
              ) : (
                playerRows.map((p) => {
                  const winner = p.soldToUserId ? profileMap.get(p.soldToUserId) : undefined;
                  return (
                    <PlayerPoolRow
                      key={p.id}
                      player={p}
                      winnerTeamName={winner?.teamName}
                      isSelected={selectedSet.has(p.id)}
                      duplicateKind={duplicateLookup.get(p.id)?.kind}
                      currencyLabel={settings.currencyLabel}
                      onToggleSelect={toggleSelectRow}
                      onEdit={openEdit}
                      onDelete={handleDeleteSinglePoolPlayer}
                    />
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {filtered.length > poolRenderLimit && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-slate-950/60 px-4 py-2.5 text-xs">
            <span className="font-semibold text-slate-400">
              Showing {Math.min(poolRenderLimit, filtered.length)} of {filtered.length} players (Select All &amp; Export work on all {filtered.length})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPoolRenderLimit((prev) => prev + 150)}
                className="rounded-lg border border-[#0DC0E8]/40 bg-[#0DC0E8]/15 px-3 py-1 font-extrabold uppercase text-[#0DC0E8] hover:bg-[#0DC0E8]/25"
              >
                Load +150 More
              </button>
              <button
                type="button"
                onClick={() => setPoolRenderLimit(filtered.length)}
                className="rounded-lg border border-white/15 bg-white/5 px-3 py-1 font-bold uppercase text-slate-200 hover:bg-white/10"
              >
                Show All ({filtered.length})
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bulk Edit Selected Players Modal */}
      <ModalPortal
        open={bulkEditOpen}
        onClose={() => {
          if (!bulkBusy) setBulkEditOpen(false);
        }}
        title="Bulk Edit Players"
        subtitle={`Check the fields below to apply across ${validSelectedIds.length} selected player(s).`}
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => setBulkEditOpen(false)}
              className="rounded-xl border border-slate-300 dark:border-white/15 px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="bulk-edit-players-form"
              disabled={bulkBusy}
              className="rounded-xl kpfs-gradient px-5 py-2 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110 disabled:opacity-50"
            >
              {bulkBusy ? 'Updating...' : `Apply to ${validSelectedIds.length} Players`}
            </button>
          </>
        }
      >
        <form id="bulk-edit-players-form" onSubmit={handleBulkEditSubmit} className="space-y-3">
          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] p-3 space-y-2">
            <label className="flex items-center gap-2 text-xs font-bold uppercase text-slate-800 dark:text-white cursor-pointer">
              <input
                type="checkbox"
                checked={bulkApplyCategory}
                onChange={(e) => setBulkApplyCategory(e.target.checked)}
                className="h-4 w-4 accent-[#0DC0E8]"
              />
              Update Category (Boys / Girls)
            </label>
            {bulkApplyCategory && (
              <select
                value={bulkCategory}
                onChange={(e) => setBulkCategory(e.target.value as PlayerCategory)}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
              >
                <option value="Boys">Boys</option>
                <option value="Girls">Girls</option>
              </select>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] p-3 space-y-2">
            <label className="flex items-center gap-2 text-xs font-bold uppercase text-slate-800 dark:text-white cursor-pointer">
              <input
                type="checkbox"
                checked={bulkApplyRole}
                onChange={(e) => setBulkApplyRole(e.target.checked)}
                className="h-4 w-4 accent-[#0DC0E8]"
              />
              Update Playing Role
            </label>
            {bulkApplyRole && (
              <select
                value={bulkRole}
                onChange={(e) => setBulkRole(e.target.value as PlayerRole)}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] p-3 space-y-2">
            <label className="flex items-center gap-2 text-xs font-bold uppercase text-slate-800 dark:text-white cursor-pointer">
              <input
                type="checkbox"
                checked={bulkApplyTier}
                onChange={(e) => setBulkApplyTier(e.target.checked)}
                className="h-4 w-4 accent-[#0DC0E8]"
              />
              Update Tier / Set
            </label>
            {bulkApplyTier && (
              <input
                value={bulkTier}
                onChange={(e) => setBulkTier(e.target.value)}
                placeholder="e.g. Set 1, Marquee"
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] p-3 space-y-2">
            <label className="flex items-center gap-2 text-xs font-bold uppercase text-slate-800 dark:text-white cursor-pointer">
              <input
                type="checkbox"
                checked={bulkApplyBasePrice}
                onChange={(e) => setBulkApplyBasePrice(e.target.checked)}
                className="h-4 w-4 accent-[#0DC0E8]"
              />
              Update Base Price ({settings.currencyLabel})
            </label>
            {bulkApplyBasePrice && (
              <input
                type="number"
                min={10}
                value={bulkBasePrice}
                onChange={(e) => setBulkBasePrice(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            )}
          </div>
        </form>
      </ModalPortal>

      {/* Add / Edit Player Modal */}
      <ModalPortal
        open={modalOpen}
        onClose={() => {
          if (!savingPlayer) setModalOpen(false);
        }}
        title={editingId ? 'Edit Player' : 'Add New Player'}
        subtitle="Player identity, playing role, category & base price"
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <button
              type="button"
              disabled={savingPlayer}
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-300 dark:border-white/15 px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="add-edit-player-form"
              disabled={savingPlayer}
              className="rounded-xl kpfs-gradient px-5 py-2 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110 disabled:opacity-50"
            >
              {savingPlayer ? 'Saving...' : 'Save Player'}
            </button>
          </>
        }
      >
        <form id="add-edit-player-form" onSubmit={handleSavePlayer} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">Name *</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">
                KPFS Employee ID
              </label>
              <input
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value.toUpperCase())}
                placeholder="e.g. KPFS-104"
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm uppercase text-slate-900 dark:text-white placeholder:normal-case"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">Role</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as PlayerRole)}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">Category</label>
              <select
                value={category}
                onChange={(e) => {
                  const nextCat = e.target.value as PlayerCategory;
                  setCategory(nextCat);
                  if (!editingId) {
                    const catBase = settings.categoryRules?.categories[nextCat].basePrice;
                    if (catBase) setBasePrice(catBase);
                  }
                }}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
              >
                <option value="Boys">Boys</option>
                <option value="Girls">Girls</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">Tier / Set</label>
              <input
                value={tier}
                onChange={(e) => setTier(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">
                Base Price ({settings.currencyLabel})
              </label>
              <input
                type="number"
                min={10}
                value={basePrice}
                onChange={(e) => setBasePrice(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">
                Photo URL or Upload
              </label>
              <div className="flex gap-2">
                <input
                  value={photoUrl}
                  onChange={(e) => setPhotoUrl(e.target.value)}
                  placeholder="https://..."
                  className="flex-1 rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
                <label className="cursor-pointer rounded-xl border border-[#0DC0E8]/40 bg-[#0DC0E8]/15 px-3.5 py-2 text-xs font-bold text-sky-700 dark:text-[#0DC0E8] hover:bg-[#0DC0E8]/25">
                  Upload
                  <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                </label>
              </div>
            </div>
          </div>
        </form>
      </ModalPortal>

      <PlayerDuplicatesModal
        open={duplicatesModalOpen}
        groups={duplicateGroups}
        allPlayers={playerCards}
        profileMap={profileMap}
        currencyLabel={settings.currencyLabel}
        onClose={() => setDuplicatesModalOpen(false)}
        onDeleteIds={async (ids) => {
          try {
            const pMap = new Map(players.map((p) => [p.id, p]));
            const soldIds = ids.filter((id) => pMap.get(id)?.status === 'sold');
            await auctionBackend.bulkDeletePlayers(ids, soldIds);
            setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
            await onRefresh();
            showToast(`Deleted ${ids.length} duplicate player(s).`, 'success');
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Failed deleting duplicates.', 'error');
          }
        }}
      />
    </div>
  );
};
