import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Crop,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  LayoutGrid,
  List,
  Plus,
  RotateCcw,
  Share2,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Wallet,
} from 'lucide-react';
import {
  AdminSnapshot,
  InvitedPlayerResult,
  Player,
  Profile,
  ProvisionedCaptainResult,
} from '../../types/auction';
import { auctionBackend } from '../../services/backend';
import type { UpdateCaptainInput } from '../../services/auctionBackend';
import { useToast } from '../../context/ToastContext';
import { PlayerAvatar } from '../../components/PlayerAvatar';
import { TeamLogoBadge } from '../../components/TeamLogoBadge';
import { ImageCropModal } from '../../components/ImageCropModal';
import { CaptainInviteModal } from '../../components/CaptainInviteModal';
import { ModalPortal } from '../../components/ModalPortal';
import { compressImageSrc, formatCurrency } from '../../utils/formatters';
import { generatePassword } from '../../utils/password';
import { calculateBidderMaxBid } from '../../utils/auctionLogic';
import { pickDistinctCaptainColor } from '../../utils/batching';
import type { ParsedCaptainGroup, ParsedInvitedPlayer } from '../../utils/captainImport';
import { useAdminPhotos } from './useAdminPhotos';

interface AdminBiddersTabProps {
  snapshot: AdminSnapshot;
  onRefresh: () => Promise<void>;
}

export const AdminBiddersTab: React.FC<AdminBiddersTabProps> = ({ snapshot, onRefresh }) => {
  const { showToast } = useToast();
  const { profiles, players, settings } = snapshot;

  const bidders = useMemo(() => profiles.filter((p) => p.role === 'user'), [profiles]);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [shrinkingLogos, setShrinkingLogos] = useState(false);
  // Logos are downloaded by every screen, so large ones slow the whole auction down.
  const heavyLogos = bidders.filter((b) => b.teamLogoUrl && /^data:image\/(png|jpeg);/i.test(b.teamLogoUrl) && b.teamLogoUrl.length > 40_000);

  const handleShrinkLogos = async () => {
    if (!window.confirm('Replace large team logos with smaller WebP copies? Image quality may change.')) return;
    setShrinkingLogos(true);
    let done = 0;
    try {
      // One at a time: every logo is stored in the same settings record.
      for (const b of heavyLogos) {
        const small = await compressImageSrc(b.teamLogoUrl!, 220, 0.85);
        if (small.length >= b.teamLogoUrl!.length) continue;
        await auctionBackend.updateCaptainLogo(b.id, small);
        done++;
      }
      showToast(`Optimised ${done} team logo(s).`, 'success');
    } catch (err) {
      showToast(
        `Optimised ${done} logo(s), then stopped: ${err instanceof Error ? err.message : 'save failed'}. Click again to continue.`,
        'error'
      );
    } finally {
      setShrinkingLogos(false);
      void onRefresh().catch(() => {});
    }
  };

  // 2-Sheet Roster Excel Import State (Sheet 1: Captains, Sheet 2: Players)
  const [captainPreview, setCaptainPreview] = useState<ParsedCaptainGroup[] | null>(null);
  const [playerPreview, setPlayerPreview] = useState<ParsedInvitedPlayer[] | null>(null);
  const [assignmentMode, setAssignmentMode] = useState<'pool' | 'assign'>('pool');
  const [provisioning, setProvisioning] = useState(false);
  const [inviteModalCaptains, setInviteModalCaptains] = useState<ProvisionedCaptainResult[] | null>(
    null
  );
  const [invitePlayersResults, setInvitePlayersResults] = useState<InvitedPlayerResult[] | null>(
    null
  );
  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const [isDraggingExcel, setIsDraggingExcel] = useState(false);

  const soldPlayers = useMemo(() => players.filter((p) => p.status === 'sold'), [players]);
  const rosterPlayers = useAdminPhotos('players', soldPlayers);
  const playersByBidder = useMemo(() => {
    const map = new Map<string, Player[]>();
    for (const u of bidders) map.set(u.id, []);
    for (const p of rosterPlayers) {
      if (p.soldToUserId) {
        const list = map.get(p.soldToUserId) ?? [];
        list.push(p);
        map.set(p.soldToUserId, list);
      }
    }
    return map;
  }, [bidders, rosterPlayers]);

  const [editingBidder, setEditingBidder] = useState<Profile | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [editTeamName, setEditTeamName] = useState('');
  const [editTeamCode, setEditTeamCode] = useState('');
  const [editTeamColor, setEditTeamColor] = useState('#0DC0E8');
  const [editTeamLogoUrl, setEditTeamLogoUrl] = useState<string | null>(null);
  const [editTotalPurse, setEditTotalPurse] = useState<number>(300000);
  const [editApproved, setEditApproved] = useState<boolean>(true);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [boosterBidder, setBoosterBidder] = useState<Profile | null>(null);
  const [boosterDelta, setBoosterDelta] = useState<number>(50000);
  const [deletingBidder, setDeletingBidder] = useState<Profile | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Add Single Captain Modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newDisplay, setNewDisplay] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState(generatePassword);
  const [newTeam, setNewTeam] = useState('');
  const [newColor, setNewColor] = useState(() => pickDistinctCaptainColor(bidders.length));
  const [newPurse, setNewPurse] = useState(settings.categoryRules?.teamBudget ?? 300000);
  const [newTeamLogoUrl, setNewTeamLogoUrl] = useState<string | null>(null);
  const [inviteLogoError, setInviteLogoError] = useState(false);

  const [logoCropState, setLogoCropState] = useState<{ mode: 'edit' | 'add'; src: string } | null>(
    null
  );

  const handleTeamLogoFileSelect =
    (mode: 'edit' | 'add') => (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setLogoCropState({ mode, src: reader.result });
        }
      };
      reader.onerror = () => {
        showToast('Failed to read team logo image.', 'error');
      };
      reader.readAsDataURL(file);
    };

  const handleCaptainExcelSelect = async (file: File) => {
    try {
      const { parseRosterExcelFile } = await import('../../utils/captainImport');
      const ruleBudget = settings.categoryRules?.teamBudget ?? 300000;
      const { captains, players: sheetPlayers } = await parseRosterExcelFile(file, ruleBudget);
      if (captains.length === 0 && sheetPlayers.length === 0) {
        showToast('No Captain or Player rows found in the uploaded file.', 'warning');
        return;
      }
      setCaptainPreview(captains);
      setPlayerPreview(sheetPlayers);
      showToast(
        `Parsed ${captains.length} Captain(s) & ${sheetPlayers.length} Player(s). Click One-Click Invite Everyone!`,
        'info'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to parse Excel/CSV.', 'error');
    }
  };

  const validCaptainRows = useMemo(
    () => (captainPreview ?? []).filter((c) => c.errors.length === 0),
    [captainPreview]
  );

  const validPlayerRows = useMemo(
    () => (playerPreview ?? []).filter((p) => p.errors.length === 0),
    [playerPreview]
  );

  const handleProvisionCaptains = async () => {
    if (validCaptainRows.length === 0 && validPlayerRows.length === 0) {
      showToast('No valid Captain or Player rows to invite.', 'warning');
      return;
    }
    setProvisioning(true);
    try {
      let createdCaptains: ProvisionedCaptainResult[] = [];
      let invitedPlayers: InvitedPlayerResult[] = [];

      if (validCaptainRows.length > 0) {
        createdCaptains = await auctionBackend.provisionCaptains({
          captains: validCaptainRows.map((c) => ({
            captainName: c.captainName,
            email: c.email,
            username: c.username,
            password: c.password,
            teamName: c.teamName,
            startingPurse: settings.categoryRules?.teamBudget ?? c.startingPurse,
            playerNames: c.playerNames,
          })),
          playerAssignmentMode: assignmentMode,
          defaultBasePrice: settings.defaultBasePrice,
        });
      }

      if (validPlayerRows.length > 0) {
        invitedPlayers = await auctionBackend.invitePlayers(
          validPlayerRows.map((p) => ({
            name: p.playerName,
            email: p.email,
            role: p.role,
            tier: p.tier,
          }))
        );
      }

      await onRefresh();
      setCaptainPreview(null);
      setPlayerPreview(null);
      if (createdCaptains.length > 0) setInviteModalCaptains(createdCaptains);
      if (invitedPlayers.length > 0) setInvitePlayersResults(invitedPlayers);

      const capSent = createdCaptains.filter((c) => c.emailStatus === 'sent').length;
      const plySent = invitedPlayers.filter((p) => p.emailStatus === 'sent').length;
      showToast(
        `Invited ${createdCaptains.length} Captain(s) (${capSent} emailed) & ${invitedPlayers.length} Player(s) (${plySent} emailed)!`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to invite everyone.', 'error');
    } finally {
      setProvisioning(false);
    }
  };

  const openEditCaptainModal = (b: Profile) => {
    setEditingBidder(b);
    setEditDisplayName(b.displayName);
    setEditEmail(b.email);
    setEditUsername(b.username || b.email.split('@')[0]);
    setEditPassword('');
    setShowEditPassword(false);
    setEditTeamName(b.teamName);
    setEditTeamCode(b.teamCode);
    setEditTeamColor(b.teamColor || '#0DC0E8');
    setEditTeamLogoUrl(b.teamLogoUrl ?? null);
    setEditTotalPurse(b.totalPurse);
    setEditApproved(b.approved);
    setEditError(null);
  };

  const handleSaveCaptainEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBidder || editSaving) return;

    const cleanPassword = editPassword.trim();
    if (cleanPassword.length > 0 && cleanPassword.length < 6) {
      setEditError('Password must be at least 6 characters (or leave blank to keep unchanged).');
      return;
    }

    const spent = Math.max(0, editingBidder.totalPurse - editingBidder.remainingPurse);
    const parsedPurse = Number(editTotalPurse);
    if (!Number.isFinite(parsedPurse) || parsedPurse < spent) {
      setEditError(
        `Total Purse cannot be lower than spent amount (${formatCurrency(spent, settings.currencyLabel)}).`
      );
      return;
    }

    const original = editingBidder;
    const changes: UpdateCaptainInput = { userId: original.id };
    if (editDisplayName.trim() !== original.displayName.trim()) changes.displayName = editDisplayName.trim();
    if (editEmail.trim().toLowerCase() !== original.email.trim().toLowerCase()) changes.email = editEmail.trim().toLowerCase();
    if (editUsername.trim() !== (original.username || original.email.split('@')[0])) changes.username = editUsername.trim();
    if (editTeamName.trim() !== original.teamName.trim()) changes.teamName = editTeamName.trim();
    if (editTeamCode.trim().toUpperCase() !== original.teamCode.toUpperCase()) changes.teamCode = editTeamCode.trim().toUpperCase();
    if (editTeamColor !== (original.teamColor || '#0DC0E8')) changes.teamColor = editTeamColor;
    if (editTeamLogoUrl !== (original.teamLogoUrl ?? null)) changes.teamLogoUrl = editTeamLogoUrl;
    if (parsedPurse !== original.totalPurse) changes.totalPurse = parsedPurse;
    if (editApproved !== original.approved) changes.approved = editApproved;
    const profileChanged = Object.keys(changes).length > 1;
    if (cleanPassword) changes.password = cleanPassword;
    if (!profileChanged && !cleanPassword) {
      setEditingBidder(null);
      showToast('No changes to save.', 'success');
      return;
    }

    setEditSaving(true);
    setEditError(null);
    try {
      await auctionBackend.updateCaptain(changes);
      setEditPassword('');
      if (profileChanged) void onRefresh().catch(() => {});
      showToast(
        `Updated ${editDisplayName.trim()} (${editTeamName.trim()})${cleanPassword ? ' & password reset' : ''}!`,
        'success'
      );
      setEditingBidder(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed updating Captain account.';
      setEditError(msg);
      showToast(msg, 'error');
    } finally {
      setEditSaving(false);
    }
  };

  const handleApplyBooster = async (sign: 1 | -1) => {
    if (!boosterBidder) return;
    const delta = Math.abs(Number(boosterDelta) || 0) * sign;
    if (delta === 0) return;
    await auctionBackend.applyBoosterPenalty(boosterBidder.id, delta);
    await onRefresh();
    showToast(
      `${sign > 0 ? 'Booster' : 'Penalty'} ${formatCurrency(Math.abs(delta), settings.currencyLabel)} applied to ${boosterBidder.teamName}.`,
      sign > 0 ? 'success' : 'warning'
    );
    setBoosterBidder(null);
  };

  const handleCreateSingleCaptain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTeamLogoUrl) {
      setInviteLogoError(true);
      showToast('Please upload & crop a Team Logo before inviting a new Captain.', 'warning');
      return;
    }
    setInviteLogoError(false);
    setProvisioning(true);
    try {
      const normalizedUser =
        (newUsername.trim() || newEmail.trim().split('@')[0])
          .toLowerCase()
          .replace(/\s+/g, '.')
          .replace(/[^a-z0-9._-]/g, '') || newEmail.trim().split('@')[0].toLowerCase();

      const created = await auctionBackend.provisionCaptains({
        captains: [
          {
            captainName: newDisplay.trim(),
            email: newEmail.trim(),
            username: normalizedUser,
            password: newPassword.trim() || generatePassword(),
            teamName: newTeam.trim(),
            teamColor: newColor,
            teamLogoUrl: newTeamLogoUrl,
            startingPurse: Number(newPurse) || 1000000,
            playerNames: [],
          },
        ],
        playerAssignmentMode: 'pool',
      });
      await onRefresh();
      setAddModalOpen(false);
      setNewEmail('');
      setNewDisplay('');
      setNewUsername('');
      setNewTeam('');
      setNewTeamLogoUrl(null);
      setInviteLogoError(false);
      setNewColor(pickDistinctCaptainColor(bidders.length + 1));
      setNewPassword(generatePassword());
      setInviteModalCaptains(created);
      const first = created[0];
      if (first?.emailStatus === 'sent') {
        showToast(`Direct invite email sent to ${first.email}!`, 'success');
      } else if (first?.emailStatus === 'rate_limited') {
        showToast(
          `Account ready, but Supabase 2/hr email limit reached — share ${first.captainName}'s Link/QR.`,
          'warning'
        );
      } else {
        showToast(
          first?.emailError ? `Account ready (Email error: ${first.emailError})` : 'Invited Captain account created!',
          'warning'
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create Captain.', 'error');
    } finally {
      setProvisioning(false);
    }
  };

  const handleConfirmDeleteCaptain = async () => {
    if (!deletingBidder || deleting) return;
    setDeleting(true);
    try {
      await auctionBackend.deleteCaptain(deletingBidder.id);
      await onRefresh();
      showToast(`Removed Captain ${deletingBidder.displayName} (${deletingBidder.teamName}).`, 'info');
      setDeletingBidder(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed deleting Captain.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const openSingleInvite = (b: Profile) => {
    setInviteModalCaptains([
      {
        id: b.id,
        captainName: b.displayName,
        teamName: b.teamName,
        email: b.email,
        username: b.username || b.email.split('@')[0],
        password: '(Set during invite or reset via Excel/Add)',
        inviteToken: b.inviteToken || '',
        playerNames: (playersByBidder.get(b.id) ?? []).map((p) => p.name),
      },
    ]);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-geo text-2xl font-extrabold uppercase text-white">
            Captains &amp; Invites
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-white/15 bg-slate-900 p-1">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`rounded-lg p-1.5 ${viewMode === 'grid' ? 'bg-[#0DC0E8] text-slate-950' : 'text-slate-400'}`}
              title="Grid View"
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`rounded-lg p-1.5 ${viewMode === 'list' ? 'bg-[#0DC0E8] text-slate-950' : 'text-slate-400'}`}
              title="List View"
            >
              <List className="h-4 w-4" />
            </button>
          </div>

          {heavyLogos.length > 0 && (
            <button
              type="button"
              disabled={shrinkingLogos}
              onClick={() => void handleShrinkLogos()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-60"
            >
              {shrinkingLogos ? 'Optimising logos…' : `Speed up: optimise ${heavyLogos.length} logo(s)`}
            </button>
          )}

          <button
            type="button"
            onClick={() => void import('../../utils/captainImport')
              .then(({ downloadSampleRosterWorkbook }) => downloadSampleRosterWorkbook())
              .catch(() => showToast('Could not download the sample workbook. Please retry.', 'error'))}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10"
          >
            <Download className="h-3.5 w-3.5 text-[#0DC0E8]" />
            Download Sample Excel
          </button>

          <button
            type="button"
            onClick={() => {
              setNewColor(pickDistinctCaptainColor(bidders.length));
              setNewPurse(settings.categoryRules?.teamBudget ?? 300000);
              setNewTeamLogoUrl(null);
              setInviteLogoError(false);
              setAddModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl kpfs-gradient px-4 py-2 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110"
          >
            <Plus className="h-4 w-4" />
            Invite Captain
          </button>
        </div>
      </div>

      {/* Full-Width Click & Drag-and-Drop Roster Excel Uploader */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => excelInputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            excelInputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!isDraggingExcel) setIsDraggingExcel(true);
        }}
        onDragEnter={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDraggingExcel(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (e.currentTarget.contains(e.relatedTarget as Node)) return;
          setIsDraggingExcel(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDraggingExcel(false);
          const file = e.dataTransfer.files?.[0];
          if (file) void handleCaptainExcelSelect(file);
        }}
        className={`w-full cursor-pointer select-none rounded-2xl border-2 border-dashed px-6 py-6 kpfs-gradient text-white shadow-glowKpfs transition-all flex items-center justify-center gap-3.5 hover:brightness-110 ${
          isDraggingExcel ? 'border-white scale-[1.01] ring-4 ring-[#0DC0E8]/40' : 'border-white/35'
        }`}
      >
        <input
          ref={excelInputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void handleCaptainExcelSelect(f);
          }}
          className="hidden"
        />
        <FileSpreadsheet className="h-6 w-6 shrink-0" />
        <Upload className="h-5 w-5 shrink-0" />
        <span className="font-geo text-base sm:text-lg font-extrabold uppercase tracking-wider">
          {isDraggingExcel ? 'Drop Excel File to Upload' : 'Upload Excel'}
        </span>
        <span className="hidden sm:inline-block rounded-full bg-black/20 px-3 py-0.5 text-[11px] font-bold tracking-wide text-white/95">
          Click or Drag &amp; Drop (.xlsx, .xls, .csv)
        </span>
      </div>

      {/* 2-Sheet Roster Excel Preview (Captains + Players) */}
      {(captainPreview || playerPreview) && (
        <div className="glass-card rounded-2xl border border-amber-500/40 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
            <div>
              <h3 className="font-geo text-lg font-extrabold uppercase text-white">
                Workbook Preview • {validCaptainRows.length} Captain(s) &amp; {validPlayerRows.length} Player(s)
              </h3>
              <p className="text-xs text-slate-400">
                Review Sheet 1 (Captains) &amp; Sheet 2 (Players), then click One-Click Invite Everyone.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {validCaptainRows.some((c) => c.playerNames.length > 0) && (
                <select
                  value={assignmentMode}
                  onChange={(e) => setAssignmentMode(e.target.value as 'pool' | 'assign')}
                  className="rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
                >
                  <option value="pool">Col 3 Players → Add to Live Bidding Pool</option>
                  <option value="assign">Col 3 Players → Pre-Assign Directly to Captain</option>
                </select>
              )}

              <button
                type="button"
                onClick={() => {
                  setCaptainPreview(null);
                  setPlayerPreview(null);
                }}
                className="rounded-xl border border-white/15 px-3.5 py-2 text-xs font-bold text-slate-300"
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={(validCaptainRows.length === 0 && validPlayerRows.length === 0) || provisioning}
                onClick={() => void handleProvisionCaptains()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold uppercase text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
              >
                <Share2 className="h-4 w-4" />
                {provisioning
                  ? 'Inviting Everyone...'
                  : `One-Click Invite Everyone (${validCaptainRows.length} Captains & ${validPlayerRows.length} Players)`}
              </button>
            </div>
          </div>

          {captainPreview && captainPreview.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-extrabold uppercase tracking-wider text-[#0DC0E8]">
                Sheet 1 — Captain Details ({captainPreview.length})
              </div>
              <div className="overflow-x-auto rounded-xl border border-white/10">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-950 text-slate-400 uppercase">
                    <tr>
                      <th className="p-2.5">Captain &amp; Email</th>
                      <th className="p-2.5">Team Name</th>
                      <th className="p-2.5">Username</th>
                      <th className="p-2.5">Password</th>
                      <th className="p-2.5">Starting Purse</th>
                      <th className="p-2.5">Players (Col 3)</th>
                      <th className="p-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {captainPreview.map((row, idx) => (
                      <tr
                        key={`${row.email}_${idx}`}
                        className={row.errors.length > 0 ? 'bg-rose-500/10' : ''}
                      >
                        <td className="p-2.5">
                          <div className="font-bold text-white">{row.captainName || '—'}</div>
                          <div className="text-[11px] text-slate-400">{row.email || '—'}</div>
                        </td>
                        <td className="p-2.5">
                          <input
                            value={row.teamName}
                            onChange={(e) =>
                              setCaptainPreview((prev) =>
                                prev
                                  ? prev.map((r, i) => (i === idx ? { ...r, teamName: e.target.value } : r))
                                  : null
                              )
                            }
                            className="w-36 rounded border border-white/15 bg-slate-900 px-2 py-1 text-white"
                          />
                        </td>
                        <td className="p-2.5">
                          <input
                            value={row.username}
                            onChange={(e) =>
                              setCaptainPreview((prev) =>
                                prev
                                  ? prev.map((r, i) => (i === idx ? { ...r, username: e.target.value } : r))
                                  : null
                              )
                            }
                            className="w-28 rounded border border-white/15 bg-slate-900 px-2 py-1 font-mono text-white"
                          />
                        </td>
                        <td className="p-2.5">
                          <input
                            value={row.password}
                            onChange={(e) =>
                              setCaptainPreview((prev) =>
                                prev
                                  ? prev.map((r, i) => (i === idx ? { ...r, password: e.target.value } : r))
                                  : null
                              )
                            }
                            className="w-28 rounded border border-white/15 bg-slate-900 px-2 py-1 font-mono text-amber-300"
                          />
                        </td>
                        <td className="p-2.5">
                          <input
                            type="number"
                            value={row.startingPurse}
                            onChange={(e) =>
                              setCaptainPreview((prev) =>
                                prev
                                  ? prev.map((r, i) =>
                                      i === idx ? { ...r, startingPurse: Number(e.target.value) } : r
                                    )
                                  : null
                              )
                            }
                            className="w-28 rounded border border-white/15 bg-slate-900 px-2 py-1 text-emerald-300 font-bold"
                          />
                        </td>
                        <td className="p-2.5 text-slate-300 max-w-[200px]">
                          {row.playerNames.length > 0 ? row.playerNames.join(', ') : '—'}
                        </td>
                        <td className="p-2.5">
                          {row.errors.length > 0 ? (
                            <span className="inline-flex items-center gap-1 text-rose-300 font-semibold">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              {row.errors.join(', ')}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Ready
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {playerPreview && playerPreview.length > 0 && (
            <div className="space-y-2 pt-2">
              <div className="text-xs font-extrabold uppercase tracking-wider text-emerald-300">
                Sheet 2 — Player Invitations ({playerPreview.length})
              </div>
              <div className="overflow-x-auto rounded-xl border border-white/10">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-950 text-slate-400 uppercase">
                    <tr>
                      <th className="p-2.5">Player Name</th>
                      <th className="p-2.5">Player Email</th>
                      <th className="p-2.5">Role / Tier</th>
                      <th className="p-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {playerPreview.map((row, idx) => (
                      <tr
                        key={`${row.email}_${idx}`}
                        className={row.errors.length > 0 ? 'bg-rose-500/10' : ''}
                      >
                        <td className="p-2.5 font-bold text-white">{row.playerName || '—'}</td>
                        <td className="p-2.5 text-slate-300">{row.email || '—'}</td>
                        <td className="p-2.5 text-slate-400">
                          {row.role} • {row.tier}
                        </td>
                        <td className="p-2.5">
                          {row.errors.length > 0 ? (
                            <span className="inline-flex items-center gap-1 text-rose-300 font-semibold">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              {row.errors.join(', ')}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Will Send Player Invite Email
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {invitePlayersResults && invitePlayersResults.length > 0 && (
        <div className="glass-card rounded-2xl border border-emerald-500/40 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-geo text-base font-extrabold uppercase text-emerald-300">
                Player Portal Invitation Emails ({invitePlayersResults.length})
              </h3>
              <p className="text-xs text-slate-400">
                Invited players can register on the Player Portal and wait for your manual approval in the Players tab.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setInvitePlayersResults(null)}
              className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-bold text-slate-300 hover:text-white"
            >
              Close
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {invitePlayersResults.map((p) => (
              <div
                key={p.email}
                className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-bold text-white truncate">{p.name}</div>
                  <div className="text-[11px] text-slate-400 truncate">{p.email}</div>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                    p.emailStatus === 'sent'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-amber-500/20 text-amber-300'
                  }`}
                >
                  {p.emailStatus === 'sent' ? 'Emailed' : 'Saved'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {bidders.length === 0 ? (
        <div className="glass-card rounded-2xl p-12 text-center text-slate-400">
          No Captain accounts invited yet. Upload your Captain Excel sheet or click <strong>Invite Captain</strong>.
        </div>
      ) : viewMode === 'list' ? (
        <div className="glass-card overflow-hidden rounded-2xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="border-b border-white/10 bg-slate-950/60 text-[11px] font-bold uppercase text-slate-400">
                  <th className="py-3 px-4">Captain / Team</th>
                  <th className="py-3 px-3">Username</th>
                  <th className="py-3 px-3">Squad Size</th>
                  <th className="py-3 px-3">Balance / Total</th>
                  <th className="py-3 px-3">Max Bid</th>
                  <th className="py-3 px-4 text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {bidders.map((b) => {
                  const { squadCount, maxBidAllowed } = calculateBidderMaxBid(
                    b,
                    players,
                    settings
                  );
                  return (
                    <tr key={b.id} className="hover:bg-white/[0.03]">
                      <td className="py-3 px-4 font-bold text-white">
                        <div className="flex items-center gap-2.5">
                          <TeamLogoBadge
                            teamCode={b.teamCode}
                            teamColor={b.teamColor}
                            teamLogoUrl={b.teamLogoUrl}
                            teamName={b.teamName}
                            size="md"
                          />
                          <div>
                            <div>{b.teamName}</div>
                            <div className="text-[11px] text-slate-400 font-normal">
                              {b.displayName} • {b.email}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono text-xs text-[#0DC0E8]">
                        {b.username || b.email.split('@')[0]}
                      </td>
                      <td className="py-3 px-3 font-bold tabular-nums-strict">
                        {squadCount} / {settings.maxSquadSize}
                      </td>
                      <td className="py-3 px-3 font-bold text-emerald-300 tabular-nums-strict">
                        {formatCurrency(b.remainingPurse, settings.currencyLabel)}
                      </td>
                      <td className="py-3 px-3 font-bold text-[#0DC0E8] tabular-nums-strict">
                        {formatCurrency(maxBidAllowed, settings.currencyLabel)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => openSingleInvite(b)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#0DC0E8]/40 bg-[#0DC0E8]/15 px-2.5 py-1 text-xs font-bold text-[#0DC0E8] mr-1.5"
                        >
                          <Share2 className="h-3 w-3" /> Invite
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setBoosterBidder(b);
                            setBoosterDelta(50000);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-300 mr-1.5"
                        >
                          <Sparkles className="h-3 w-3" /> Booster
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditCaptainModal(b)}
                          className="rounded-lg border border-white/15 bg-white/5 p-1.5 text-slate-300 hover:text-white mr-1.5"
                          title="Edit Captain Profile, Credentials & Purse"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingBidder(b)}
                          className="rounded-lg border border-rose-500/35 bg-rose-500/15 p-1.5 text-rose-300 hover:bg-rose-500/25"
                          title="Delete Captain"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {bidders.map((bidder) => {
            const roster = playersByBidder.get(bidder.id) ?? [];
            const spent = Math.max(0, bidder.totalPurse - bidder.remainingPurse);
            const {
              summary: catSummary,
              squadCount,
              balancePlayers,
              reserveBalance,
            } = calculateBidderMaxBid(bidder, players, settings);
            const pctLeft =
              bidder.totalPurse > 0
                ? Math.min(100, Math.round((bidder.remainingPurse / bidder.totalPurse) * 100))
                : 0;

            return (
              <div
                key={bidder.id}
                className="glass-card rounded-2xl p-5 flex flex-col gap-4 relative overflow-hidden"
              >
                <div
                  className="absolute inset-x-0 top-0 h-1.5"
                  style={{ backgroundColor: bidder.teamColor }}
                />

                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <TeamLogoBadge
                      teamCode={bidder.teamCode}
                      teamColor={bidder.teamColor}
                      teamLogoUrl={bidder.teamLogoUrl}
                      teamName={bidder.teamName}
                      size="xl"
                    />
                    <div className="min-w-0">
                      <div className="truncate font-geo text-lg font-extrabold text-white">
                        {bidder.teamName}
                      </div>
                      <div className="truncate text-xs text-slate-400">
                        {bidder.displayName} • <span className="font-mono text-[#0DC0E8]">@{bidder.username || bidder.email.split('@')[0]}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openSingleInvite(bidder)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#0DC0E8]/40 bg-[#0DC0E8]/15 px-2.5 py-1 text-[10px] font-bold text-[#0DC0E8] hover:bg-[#0DC0E8]/25"
                      title="Share Captain Invite Link"
                    >
                      <Share2 className="h-3 w-3" />
                      Invite
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setBoosterBidder(bidder);
                        setBoosterDelta(50000);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2 py-1 text-[10px] font-bold text-amber-300 hover:bg-amber-500/25"
                    >
                      <Sparkles className="h-3 w-3" />
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        await auctionBackend.updateBidderProfile(bidder.id, {
                          approved: !bidder.approved,
                        });
                        await onRefresh();
                        showToast(
                          `${bidder.teamName} ${!bidder.approved ? 'approved' : 'suspended'}.`,
                          'info'
                        );
                      }}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[10px] font-bold uppercase ${
                        bidder.approved
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                          : 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                      }`}
                    >
                      {bidder.approved ? <CheckCircle2 className="h-3 w-3" /> : <ShieldAlert className="h-3 w-3" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditCaptainModal(bidder)}
                      className="rounded-lg border border-white/15 bg-white/5 p-1.5 text-slate-300 hover:text-white"
                      title="Edit Captain Profile, Credentials & Purse"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeletingBidder(bidder)}
                      className="rounded-lg border border-rose-500/35 bg-rose-500/15 p-1.5 text-rose-300 hover:bg-rose-500/25"
                      title="Delete Captain"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <div className="rounded-xl bg-white/[0.04] p-2.5">
                    <div className="text-[10px] uppercase text-slate-400">Boys / Girls</div>
                    <div className="font-display text-sm font-extrabold text-white tabular-nums-strict mt-0.5 leading-tight">
                      B: {catSummary.boughtCount.Boys}/{catSummary.categories.Boys.slots} (
                      {Math.max(0, catSummary.categories.Boys.slots - catSummary.boughtCount.Boys)} left)
                      <br />
                      G: {catSummary.boughtCount.Girls}/{catSummary.categories.Girls.slots} (
                      {Math.max(0, catSummary.categories.Girls.slots - catSummary.boughtCount.Girls)} left)
                    </div>
                  </div>
                  <div className="rounded-xl bg-white/[0.04] p-2.5">
                    <div className="text-[10px] uppercase text-slate-400">Balance</div>
                    <div className="font-display text-lg font-extrabold text-emerald-300 tabular-nums-strict">
                      {formatCurrency(bidder.remainingPurse, settings.currencyLabel)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-white/[0.04] p-2.5">
                    <div className="text-[10px] uppercase text-slate-400">Req Reserve</div>
                    <div className="font-display text-lg font-extrabold text-amber-300 tabular-nums-strict">
                      {formatCurrency(reserveBalance, settings.currencyLabel)}
                    </div>
                    <div className="text-[10px] text-slate-400 tabular-nums-strict">
                      Squad {squadCount}/{catSummary.squadSize} • {balancePlayers} left
                    </div>
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400 tabular-nums-strict">
                    <span className="inline-flex items-center gap-1">
                      <Wallet className="h-3 w-3 text-emerald-400" />
                      Spent: {formatCurrency(spent, settings.currencyLabel)}
                    </span>
                    <span>Total: {formatCurrency(bidder.totalPurse, settings.currencyLabel)}</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${pctLeft}%`,
                        backgroundColor: bidder.teamColor,
                      }}
                    />
                  </div>
                </div>

                <div className="border-t border-white/10 pt-3">
                  <div className="mb-2 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3.5 w-3.5" />
                      Players Bought / Assigned ({roster.length})
                    </span>
                  </div>

                  {roster.length === 0 ? (
                    <p className="text-xs text-slate-500 py-1">No players won yet.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                      {roster.map((player) => (
                        <div
                          key={player.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <PlayerAvatar player={player} size="sm" />
                            <div className="min-w-0">
                              <div className="truncate text-xs font-bold text-white">{player.name}</div>
                              <div className="text-[10px] text-slate-400">{player.role}</div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-display text-base font-bold text-emerald-300 tabular-nums-strict">
                              {formatCurrency(player.soldPrice ?? 0, settings.currencyLabel)}
                            </span>
                            <button
                              type="button"
                              onClick={async () => {
                                await auctionBackend.revertSoldPlayer(player.id);
                                await onRefresh();
                                showToast(`Reverted ${player.name} and refunded ${bidder.teamName}.`, 'info');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/15 px-2 py-1 text-[10px] font-bold text-rose-300 hover:bg-rose-500/25"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Refund
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full Edit Captain Profile, Login Credentials & Purse Modal */}
      <ModalPortal
        open={Boolean(editingBidder)}
        onClose={() => {
          if (!editSaving) setEditingBidder(null);
        }}
        title={editingBidder ? `Edit Captain — ${editingBidder.teamName}` : 'Edit Captain'}
        subtitle="Update profile, login email, password, username, team & purse"
        icon={
          editingBidder ? (
            <TeamLogoBadge
              teamCode={editTeamCode || editingBidder.teamCode}
              teamColor={editTeamColor}
              teamLogoUrl={editTeamLogoUrl}
              teamName={editTeamName}
              size="md"
            />
          ) : undefined
        }
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <button
              type="button"
              disabled={editSaving}
              onClick={() => setEditingBidder(null)}
              className="rounded-xl border border-slate-300 dark:border-white/15 px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="edit-captain-form"
              disabled={editSaving}
              className="rounded-xl kpfs-gradient px-5 py-2 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110 disabled:opacity-50"
            >
              {editSaving ? 'Saving Changes...' : 'Save All Changes'}
            </button>
          </>
        }
      >
        {editingBidder && (
          <form id="edit-captain-form" onSubmit={handleSaveCaptainEdit} autoComplete="off">
            <fieldset disabled={editSaving} className="min-w-0 space-y-3.5">
            {editError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-500 dark:text-rose-400 mt-0.5" />
                <span>{editError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">
                  Captain Name *
                </label>
                <input
                  required
                  value={editDisplayName}
                  onChange={(e) => setEditDisplayName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">
                  Team Name *
                </label>
                <input
                  required
                  value={editTeamName}
                  onChange={(e) => setEditTeamName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">
                  Email Address *
                </label>
                <input
                  type="email"
                  required
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">
                  Username
                </label>
                <input
                  value={editUsername}
                  onChange={(e) => setEditUsername(e.target.value)}
                  placeholder="captain.username"
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 font-mono text-sm text-sky-700 dark:text-[#0DC0E8]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">
                    New Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setEditPassword(generatePassword());
                      setShowEditPassword(true);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-600 dark:text-[#0DC0E8] hover:underline"
                  >
                    <KeyRound className="h-3 w-3" />
                    Generate
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showEditPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={editPassword}
                    onChange={(e) => setEditPassword(e.target.value)}
                    placeholder="Blank to keep existing"
                    className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 pr-9 font-mono text-sm text-amber-700 dark:text-amber-300 placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEditPassword((v) => !v)}
                    aria-label={showEditPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  >
                    {showEditPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">
                    Total Purse ({settings.currencyLabel})
                  </label>
                  <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums-strict">
                    Bal:{' '}
                    <strong
                      className={
                        Number(editTotalPurse) >=
                        Math.max(0, editingBidder.totalPurse - editingBidder.remainingPurse)
                          ? 'text-emerald-600 dark:text-emerald-300'
                          : 'text-rose-600 dark:text-rose-400'
                      }
                    >
                      {formatCurrency(
                        Math.max(
                          0,
                          (Number(editTotalPurse) || 0) -
                            Math.max(0, editingBidder.totalPurse - editingBidder.remainingPurse)
                        ),
                        settings.currencyLabel
                      )}
                    </strong>
                  </span>
                </div>
                <input
                  type="number"
                  min={Math.max(0, editingBidder.totalPurse - editingBidder.remainingPurse)}
                  step={1000}
                  value={editTotalPurse}
                  onChange={(e) => setEditTotalPurse(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm font-bold text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">
                  Team Code
                </label>
                <input
                  maxLength={6}
                  value={editTeamCode}
                  onChange={(e) =>
                    setEditTeamCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 font-mono text-sm uppercase text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">
                  Team Color
                </label>
                <input
                  type="color"
                  value={editTeamColor}
                  onChange={(e) => setEditTeamColor(e.target.value)}
                  className="h-10 w-full cursor-pointer rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">
                  Portal Status
                </label>
                <button
                  type="button"
                  onClick={() => setEditApproved((v) => !v)}
                  className={`h-10 w-full inline-flex items-center justify-center gap-1.5 rounded-xl border text-xs font-extrabold uppercase transition ${
                    editApproved
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {editApproved ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" /> Approved
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="h-3.5 w-3.5" /> Suspended
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Compact Team Logo Upload & Crop Strip */}
            <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] px-3 py-2.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <TeamLogoBadge
                  teamCode={editTeamCode || editingBidder.teamCode}
                  teamColor={editTeamColor}
                  teamLogoUrl={editTeamLogoUrl}
                  teamName={editTeamName}
                  size="lg"
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold uppercase text-slate-800 dark:text-slate-200">
                    Team Logo
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {editTeamLogoUrl ? 'Custom team logo active' : 'Upload & crop emblem (PNG / JPG)'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-[#0DC0E8]/40 bg-[#0DC0E8]/15 px-3 py-1.5 text-xs font-bold text-sky-700 dark:text-[#0DC0E8] hover:bg-[#0DC0E8]/25">
                  <Upload className="h-3.5 w-3.5" />
                  {editTeamLogoUrl ? 'Change' : 'Upload'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleTeamLogoFileSelect('edit')}
                    className="hidden"
                  />
                </label>
                {editTeamLogoUrl && (
                  <>
                    <button
                      type="button"
                      onClick={() => setLogoCropState({ mode: 'edit', src: editTeamLogoUrl })}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-white/5 px-2.5 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10"
                      title="Crop & Align Team Logo"
                    >
                      <Crop className="h-3.5 w-3.5 text-[#0DC0E8]" />
                      Crop
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditTeamLogoUrl(null)}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-xs font-bold text-rose-600 dark:text-rose-300 hover:bg-rose-500/20"
                      title="Remove Team Logo"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
            </fieldset>
          </form>
        )}
      </ModalPortal>

      {/* Booster & Penalty Modal */}
      <ModalPortal
        open={Boolean(boosterBidder)}
        onClose={() => setBoosterBidder(null)}
        title={boosterBidder ? `Booster & Penalty — ${boosterBidder.teamName}` : 'Booster & Penalty'}
        subtitle="Credit bonus purse or apply a deduction"
        borderClass="border-amber-500/35"
        maxWidthClass="max-w-md"
        footer={
          <div className="flex w-full items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleApplyBooster(1)}
              className="flex-1 rounded-xl bg-emerald-500 py-2.5 text-xs font-extrabold uppercase text-slate-950 hover:bg-emerald-400"
            >
              + Add Booster
            </button>
            <button
              type="button"
              onClick={() => void handleApplyBooster(-1)}
              className="flex-1 rounded-xl bg-rose-500 py-2.5 text-xs font-extrabold uppercase text-white hover:bg-rose-400"
            >
              - Apply Penalty
            </button>
          </div>
        }
      >
        <div>
          <label className="mb-1 block text-xs font-bold uppercase text-slate-600 dark:text-slate-400">
            Amount ({settings.currencyLabel})
          </label>
          <input
            type="number"
            min={100}
            step={1000}
            value={boosterDelta}
            onChange={(e) => setBoosterDelta(Number(e.target.value))}
            className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2.5 text-sm font-bold text-slate-900 dark:text-white"
          />
        </div>
      </ModalPortal>

      {/* Invite Single Captain Modal */}
      <ModalPortal
        open={addModalOpen}
        onClose={() => {
          if (!provisioning) setAddModalOpen(false);
        }}
        title="Invite New Captain"
        subtitle="Provision Captain portal credentials, purse & team logo"
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <button
              type="button"
              disabled={provisioning}
              onClick={() => setAddModalOpen(false)}
              className="rounded-xl border border-slate-300 dark:border-white/15 px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="invite-captain-form"
              disabled={provisioning}
              className="rounded-xl kpfs-gradient px-5 py-2 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110 disabled:opacity-50"
            >
              {provisioning ? 'Sending Invite...' : 'Send Invite Email'}
            </button>
          </>
        }
      >
        <form id="invite-captain-form" onSubmit={handleCreateSingleCaptain} autoComplete="off" className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">
                Captain Email *
              </label>
              <input
                type="email"
                name="captain_invite_email"
                autoComplete="new-email"
                required
                placeholder="captain@example.com"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">
                Username
              </label>
              <input
                value={newUsername}
                placeholder="auto from email"
                onChange={(e) => setNewUsername(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 font-mono text-sm text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">
                Captain Name *
              </label>
              <input
                required
                value={newDisplay}
                onChange={(e) => setNewDisplay(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">
                Team Name *
              </label>
              <input
                required
                value={newTeam}
                onChange={(e) => setNewTeam(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">
                Password *
              </label>
              <input
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 font-mono text-sm text-amber-700 dark:text-amber-300"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">
                Starting Purse
              </label>
              <input
                type="number"
                min={0}
                step={1000}
                value={newPurse}
                onChange={(e) => setNewPurse(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400">
                Team Color
              </label>
              <input
                type="color"
                value={newColor}
                onChange={(e) => setNewColor(e.target.value)}
                className="h-10 w-full cursor-pointer rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900"
              />
            </div>
          </div>

          {/* Mandatory Team Logo for New Captain Invite */}
          <div
            className={`rounded-xl border px-3 py-2.5 transition ${
              inviteLogoError && !newTeamLogoUrl
                ? 'border-rose-500/70 bg-rose-500/10'
                : 'border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/[0.03]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <TeamLogoBadge
                  teamCode={
                    newTeam.trim().replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 4) ||
                    'TEAM'
                  }
                  teamColor={newColor}
                  teamLogoUrl={newTeamLogoUrl}
                  teamName={newTeam}
                  size="lg"
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold uppercase text-slate-800 dark:text-slate-200">
                    Team Logo *
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {newTeamLogoUrl ? 'Logo cropped & set' : 'Required — upload & crop team logo'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-[#0DC0E8]/40 bg-[#0DC0E8]/15 px-3 py-1.5 text-xs font-bold text-sky-700 dark:text-[#0DC0E8] hover:bg-[#0DC0E8]/25">
                  <Upload className="h-3.5 w-3.5" />
                  {newTeamLogoUrl ? 'Change' : 'Upload'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleTeamLogoFileSelect('add')}
                    className="hidden"
                  />
                </label>
                {newTeamLogoUrl && (
                  <button
                    type="button"
                    onClick={() => setLogoCropState({ mode: 'add', src: newTeamLogoUrl })}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-white/5 px-2.5 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10"
                    title="Re-crop Team Logo"
                  >
                    <Crop className="h-3.5 w-3.5 text-[#0DC0E8]" />
                    Crop
                  </button>
                )}
              </div>
            </div>
            {inviteLogoError && !newTeamLogoUrl && (
              <p className="mt-2 text-[11px] font-semibold text-rose-600 dark:text-rose-300">
                Please upload &amp; crop a Team Logo to invite a new Captain.
              </p>
            )}
          </div>
        </form>
      </ModalPortal>

      {/* Delete Captain Confirmation Modal */}
      <ModalPortal
        open={Boolean(deletingBidder)}
        onClose={() => {
          if (!deleting) setDeletingBidder(null);
        }}
        title="Delete Captain?"
        icon={<AlertTriangle className="h-5 w-5 text-rose-500 dark:text-rose-400" />}
        borderClass="border-rose-500/40"
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              disabled={deleting}
              onClick={() => setDeletingBidder(null)}
              className="rounded-xl border border-slate-300 dark:border-white/15 px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleConfirmDeleteCaptain()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-extrabold uppercase text-white hover:bg-red-500 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {deleting ? 'Deleting...' : 'Delete Captain'}
            </button>
          </>
        }
      >
        {deletingBidder && (
          <div className="space-y-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            <p>
              Remove <strong className="text-slate-900 dark:text-white">{deletingBidder.displayName}</strong> (
              <strong className="text-sky-600 dark:text-[#0DC0E8]">{deletingBidder.teamName}</strong> •{' '}
              {deletingBidder.email}) from the auction?
            </p>
            <p className="text-slate-500 dark:text-slate-400">
              Their portal access &amp; login will be deleted, and any players won by this team will return to the Available pool.
            </p>
          </div>
        )}
      </ModalPortal>

      {/* Share Captain Invites Popup Modal */}
      {inviteModalCaptains && (
        <CaptainInviteModal
          captains={inviteModalCaptains}
          auctionName={settings.auctionName}
          onClose={() => setInviteModalCaptains(null)}
        />
      )}

      <ImageCropModal
        open={Boolean(logoCropState)}
        imageSrc={logoCropState?.src ?? null}
        title="Crop & Align Team Logo"
        subtitle="Drag to center your team logo, zoom or rotate, then confirm."
        transparent
        fitMode="contain"
        outputSize={220}
        onCancel={() => setLogoCropState(null)}
        onConfirm={(croppedUrl) => {
          if (logoCropState?.mode === 'edit') {
            setEditTeamLogoUrl(croppedUrl);
          } else if (logoCropState?.mode === 'add') {
            setNewTeamLogoUrl(croppedUrl);
            setInviteLogoError(false);
          }
          setLogoCropState(null);
          showToast('Team logo cropped & set!', 'success');
        }}
      />
    </div>
  );
};
