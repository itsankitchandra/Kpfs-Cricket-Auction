import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  Plus,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  BudgetConfig,
  calculateTeamBudget,
  CATEGORIES,
  formatINR,
  getTeamPurchases,
  PlayerCategory,
  Purchase,
  Team,
  validatePurchaseInput,
} from '../utils/calc';
import {
  exportBudgetToExcel,
  generateBudgetCsv,
  importPurchasesFromCsvFile,
} from '../utils/budgetCsvExcel';
import { downloadTextFile } from '../utils/formatters';
import { auctionBackend } from '../services/backend';
import { Player, Profile } from '../types/auction';
import { useToast } from '../context/ToastContext';

export interface BudgetCalculatorPanelProps {
  config: BudgetConfig;
  profiles: Profile[];
  players: Player[];
  onRefresh: () => Promise<void>;
}

export const BudgetCalculatorPanel: React.FC<BudgetCalculatorPanelProps> = ({
  config,
  profiles,
  players,
  onRefresh,
}) => {
  const { showToast } = useToast();

  // Derive LIVE teams & purchases directly from Supabase profiles + sold players
  const liveCaptains = useMemo(
    () => profiles.filter((p) => p.role === 'user'),
    [profiles]
  );

  const liveTeams: Team[] = useMemo(() => {
    if (liveCaptains.length === 0) {
      return [
        {
          id: '__preview_team__',
          name: 'Preview Team (Invite Captains in Teams Tab)',
          budget: config.teamBudget,
        },
      ];
    }
    return liveCaptains.map((c) => {
      const captainSold = players.filter(
        (p) => p.status === 'sold' && p.soldToUserId === c.id
      );
      const spent = captainSold.reduce((sum, p) => sum + Number(p.soldPrice ?? p.basePrice ?? 0), 0);
      // Preserves custom totalPurse AND any Admin purse boosters/penalties
      const effectiveBudget = Number(c.remainingPurse ?? 0) + spent;
      return {
        id: c.id,
        name: c.teamName || c.displayName || 'Captain Team',
        budget: effectiveBudget,
      };
    });
  }, [liveCaptains, players, config.teamBudget]);

  // Keep map from (teamId, sr) -> real Supabase player.id for live edits & reverts
  const { livePurchases, purchasePlayerIdMap } = useMemo(() => {
    const purchases: Purchase[] = [];
    const srToPlayerId = new Map<string, string>();
    const srCounters = new Map<string, number>();

    const soldPlayers = players
      .filter((p) => p.status === 'sold' && p.soldToUserId)
      .sort((a, b) => {
        const ta = a.soldAt ? new Date(a.soldAt).getTime() : 0;
        const tb = b.soldAt ? new Date(b.soldAt).getTime() : 0;
        return ta - tb;
      });

    for (const p of soldPlayers) {
      const teamId = String(p.soldToUserId);
      const nextSr = (srCounters.get(teamId) ?? 0) + 1;
      srCounters.set(teamId, nextSr);
      const category: PlayerCategory = p.category === 'Girls' ? 'Girls' : 'Boys';
      purchases.push({
        sr: nextSr,
        teamId,
        type: category,
        playerName: p.name,
        price: Number(p.soldPrice ?? p.basePrice ?? 0),
      });
      srToPlayerId.set(`${teamId}:${nextSr}`, p.id);
    }

    return { livePurchases: purchases, purchasePlayerIdMap: srToPlayerId };
  }, [players]);

  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [formType, setFormType] = useState<PlayerCategory>('Boys');
  const [formName, setFormName] = useState('');
  const [formPrice, setFormPrice] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Inline edit row state
  const [editingSr, setEditingSr] = useState<number | null>(null);
  const [editType, setEditType] = useState<PlayerCategory>('Boys');
  const [editName, setEditName] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const [importErrors, setImportErrors] = useState<string[]>([]);
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const activeTeam = useMemo(
    () => liveTeams.find((t) => t.id === selectedTeamId) ?? liveTeams[0],
    [liveTeams, selectedTeamId]
  );

  const hasRealTeams = liveCaptains.length > 0 && activeTeam.id !== '__preview_team__';

  const summary = useMemo(
    () => calculateTeamBudget(activeTeam, livePurchases, config),
    [activeTeam, livePurchases, config]
  );

  const activePurchases = useMemo(
    () => getTeamPurchases(activeTeam.id, livePurchases),
    [activeTeam.id, livePurchases]
  );

  const handleAddPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!hasRealTeams) {
      setFormError('Invite at least one Captain in the Teams tab first to assign live purchases.');
      return;
    }

    const parsedPrice = Number(formPrice);
    const check = validatePurchaseInput({
      team: activeTeam,
      allPurchases: livePurchases,
      input: {
        type: formType,
        playerName: formName,
        price: parsedPrice,
      },
      config,
    });

    if (!check.valid) {
      setFormError(check.error ?? 'Blocked by Auction Category Reserve rules.');
      return;
    }

    setBusy(true);
    try {
      await auctionBackend.assignManualPurchase({
        teamId: activeTeam.id,
        playerName: formName.trim(),
        category: formType,
        price: parsedPrice,
      });
      await onRefresh();
      setFormName('');
      setFormPrice('');
      showToast(
        `Assigned ${formName.trim()} (${formType}) to ${activeTeam.name} for ${formatINR(parsedPrice)}.`,
        'success'
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed saving live purchase.');
    } finally {
      setBusy(false);
    }
  };

  const startEditRow = (row: Purchase) => {
    setEditingSr(row.sr);
    setEditType(row.type);
    setEditName(row.playerName);
    setEditPrice(String(row.price));
    setEditError(null);
  };

  const handleSaveEditRow = async (sr: number) => {
    setEditError(null);
    const realPlayerId = purchasePlayerIdMap.get(`${activeTeam.id}:${sr}`);
    if (!realPlayerId) return;

    const check = validatePurchaseInput({
      team: activeTeam,
      allPurchases: livePurchases,
      input: {
        type: editType,
        playerName: editName,
        price: Number(editPrice),
      },
      config,
      excludeSr: sr,
    });

    if (!check.valid) {
      setEditError(check.error ?? 'Invalid update under Category Reserve rules.');
      return;
    }

    setBusy(true);
    try {
      await auctionBackend.updateSoldPurchase(realPlayerId, {
        playerName: editName.trim(),
        category: editType,
        price: Number(editPrice),
      });
      await onRefresh();
      setEditingSr(null);
      showToast('Live purchase updated & Captain purse recalculated.', 'success');
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Failed updating sold player.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRow = async (sr: number) => {
    const realPlayerId = purchasePlayerIdMap.get(`${activeTeam.id}:${sr}`);
    if (!realPlayerId) return;
    setBusy(true);
    try {
      await auctionBackend.revertSoldPlayer(realPlayerId);
      await onRefresh();
      if (editingSr === sr) {
        setEditingSr(null);
        setEditError(null);
      }
      showToast('Player returned to pool & purse refunded.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed reverting player.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    const csv = generateBudgetCsv(liveTeams, livePurchases, config);
    downloadTextFile('kpfs-live-team-ledgers.csv', csv);
    showToast('Exported live team CSV ledger.', 'success');
  };

  const handleExportExcel = () => {
    exportBudgetToExcel(liveTeams, livePurchases, config, 'kpfs-live-purse-calculator.xlsx');
    showToast('Exported Excel workbook with live SUM formulas.', 'success');
  };

  const handleImportCsvChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!hasRealTeams) {
      showToast('Invite Captains in Teams tab before importing purchases.', 'warning');
      return;
    }

    const result = await importPurchasesFromCsvFile({
      file,
      activeTeam,
      teams: liveTeams,
      existingPurchases: livePurchases,
      config,
    });

    const newRows = result.nextPurchases.slice(livePurchases.length);
    const errors = [...result.errors];

    if (newRows.length > 0) {
      setBusy(true);
      try {
        for (const row of newRows) {
          const targetRealTeam = liveTeams.find((t) => t.id === row.teamId);
          if (!targetRealTeam || targetRealTeam.id === '__preview_team__') {
            errors.push(`Skipped "${row.playerName}": team not found in live auction.`);
            continue;
          }
          await auctionBackend.assignManualPurchase({
            teamId: row.teamId,
            playerName: row.playerName,
            category: row.type,
            price: row.price,
          });
        }
        await onRefresh();
      } catch (err) {
        errors.push(err instanceof Error ? err.message : 'Error writing imported row.');
      } finally {
        setBusy(false);
      }
    }

    setImportErrors(errors);
    if (newRows.length > 0) {
      showToast(`Imported ${newRows.length} validated purchase(s) into live auction.`, 'success');
    } else {
      showToast('No valid rows imported from CSV.', 'warning');
    }
  };

  const activeCategoryConfig = config.categories[formType];
  const activeCategoryFull = summary.categories[formType].isFull;
  const activeCategoryMax = summary.maxBidNextPlayer[formType];

  return (
    <div className="no-print space-y-5">
      {/* Live Calculator Header & Exports */}
      <div className="glass-card rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-[#0DC0E8]" />
            <h3 className="font-geo text-lg font-extrabold uppercase text-white">
              Live Purse &amp; Category Reserve Ledger
            </h3>
            <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-emerald-300">
              Live Auction Synced
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Calculates live reserves, max allowed bids, and Boys/Girls limits directly from Supabase teams &amp; sold players using the Rules configured above.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleImportCsvChange}
            className="hidden"
          />
          <button
            type="button"
            disabled={busy || !hasRealTeams}
            onClick={() => csvInputRef.current?.click()}
            className="h-9 inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 text-xs font-bold text-amber-300 hover:bg-amber-500/25 disabled:opacity-45"
          >
            <Upload className="h-3.5 w-3.5" />
            Import CSV
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="h-9 inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            className="h-9 inline-flex items-center gap-1.5 rounded-xl kpfs-gradient px-3.5 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Export Excel
          </button>
        </div>
      </div>

      {importErrors.length > 0 && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-extrabold uppercase text-rose-300">
              <AlertTriangle className="h-4 w-4" />
              CSV Import Warnings ({importErrors.length})
            </div>
            <button
              type="button"
              onClick={() => setImportErrors([])}
              className="text-xs text-rose-300 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <ul className="max-h-32 overflow-y-auto space-y-1 text-xs text-rose-200 list-disc pl-5">
            {importErrors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Team Switcher Tabs */}
      {liveTeams.length > 1 && (
        <div className="glass-card rounded-2xl p-3 flex flex-wrap items-center gap-2">
          {liveTeams.map((team) => {
            const s = calculateTeamBudget(team, livePurchases, config);
            const isActive = team.id === activeTeam.id;
            return (
              <button
                key={team.id}
                type="button"
                onClick={() => {
                  setSelectedTeamId(team.id);
                  setEditingSr(null);
                  setFormError(null);
                  setEditError(null);
                }}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left transition ${
                  isActive
                    ? 'border-[#0DC0E8]/60 bg-[#0DC0E8]/15 text-white shadow-sm'
                    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                }`}
              >
                <span className="text-xs font-extrabold">{team.name}</span>
                <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-bold tabular-nums-strict">
                  {s.totalBought}/{s.squadSize}
                </span>
                <span
                  className={`text-[10px] font-bold tabular-nums-strict ${
                    s.hasNegativeBalance
                      ? 'text-rose-400'
                      : s.isSquadComplete
                        ? 'text-emerald-400'
                        : 'text-[#0DC0E8]'
                  }`}
                >
                  {formatINR(s.balance)}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Red Balance/Rule Warning OR Green Squad Complete Banner */}
      {(summary.hasNegativeBalance || summary.violations.length > 0) && (
        <div className="rounded-2xl border border-rose-500/50 bg-rose-500/15 p-4 flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="text-xs font-extrabold uppercase text-rose-300">
              Budget / Rule Warning ({activeTeam.name})
            </p>
            <ul className="space-y-0.5 text-xs text-rose-200">
              {summary.violations.map((v, idx) => (
                <li key={idx}>{v}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {summary.isSquadComplete && (
        <div className="rounded-2xl border border-emerald-500/50 bg-emerald-500/15 p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
            <div>
              <p className="text-xs font-extrabold uppercase text-emerald-300">
                Squad Complete ({summary.boughtCount.Boys} Boys + {summary.boughtCount.Girls} Girls)
              </p>
              <p className="text-xs text-emerald-200/90">
                {activeTeam.name} has filled all {summary.squadSize} squad slots with{' '}
                {formatINR(summary.balance)} remaining purse.
              </p>
            </div>
          </div>
          <span className="rounded-full bg-emerald-500/25 border border-emerald-400/40 px-3 py-1 text-[11px] font-extrabold uppercase text-emerald-200">
            Ready
          </span>
        </div>
      )}

      {/* 8 Summary Cards per Team */}
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-4 xl:grid-cols-8">
        <div className="glass-card rounded-2xl p-3.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Budget</p>
          <p className="mt-1 font-display text-xl font-extrabold text-white tabular-nums-strict">
            {formatINR(summary.teamBudget)}
          </p>
        </div>

        <div className="glass-card rounded-2xl p-3.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Used Amount
          </p>
          <p className="mt-1 font-display text-xl font-extrabold text-amber-300 tabular-nums-strict">
            {formatINR(summary.usedAmount)}
          </p>
        </div>

        <div className="glass-card rounded-2xl p-3.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Required Reserve
          </p>
          <p className="mt-1 font-display text-xl font-extrabold text-sky-300 tabular-nums-strict">
            {formatINR(summary.requiredReserve)}
          </p>
        </div>

        <div
          className={`glass-card rounded-2xl p-3.5 border ${
            summary.hasNegativeBalance
              ? 'border-rose-500/60 bg-rose-500/10'
              : 'border-emerald-500/35'
          }`}
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Balance</p>
          <p
            className={`mt-1 font-display text-xl font-extrabold tabular-nums-strict ${
              summary.hasNegativeBalance ? 'text-rose-400' : 'text-emerald-400'
            }`}
          >
            {formatINR(summary.balance)}
          </p>
        </div>

        <div className="glass-card rounded-2xl p-3.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Boys Filled
          </p>
          <p className="mt-1 font-display text-xl font-extrabold text-white tabular-nums-strict">
            {summary.boughtCount.Boys}/{summary.categories.Boys.slots}
          </p>
        </div>

        <div className="glass-card rounded-2xl p-3.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Girls Filled
          </p>
          <p className="mt-1 font-display text-xl font-extrabold text-white tabular-nums-strict">
            {summary.boughtCount.Girls}/{summary.categories.Girls.slots}
          </p>
        </div>

        <div className="glass-card rounded-2xl p-3.5 border border-[#0DC0E8]/30">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Max Bid Next Boy
          </p>
          <p
            className={`mt-1 font-display font-extrabold tabular-nums-strict ${
              summary.categories.Boys.isFull
                ? 'text-rose-400 text-base mt-2'
                : 'text-[#0DC0E8] text-xl'
            }`}
          >
            {summary.categories.Boys.isFull
              ? 'Not allowed'
              : formatINR(summary.maxBidNextPlayer.Boys)}
          </p>
        </div>

        <div className="glass-card rounded-2xl p-3.5 border border-fuchsia-400/30">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Max Bid Next Girl
          </p>
          <p
            className={`mt-1 font-display font-extrabold tabular-nums-strict ${
              summary.categories.Girls.isFull
                ? 'text-rose-400 text-base mt-2'
                : 'text-fuchsia-300 text-xl'
            }`}
          >
            {summary.categories.Girls.isFull
              ? 'Not allowed'
              : formatINR(summary.maxBidNextPlayer.Girls)}
          </p>
        </div>
      </div>

      {/* Category Breakdown Table */}
      <div className="glass-card rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-300">
            Category Reserve Breakdown — {activeTeam.name}
          </h4>
          <span className="text-[11px] text-slate-400 tabular-nums-strict">
            Total Filled: {summary.totalBought}/{summary.squadSize}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-white/10 text-[11px] font-bold uppercase text-slate-400">
                <th className="py-2.5 px-3">Category</th>
                <th className="py-2.5 px-3 text-right">Slots</th>
                <th className="py-2.5 px-3 text-right">Base Price</th>
                <th className="py-2.5 px-3 text-right">Initial Reserve</th>
                <th className="py-2.5 px-3 text-right">Bought</th>
                <th className="py-2.5 px-3 text-right">Released Reserve</th>
                <th className="py-2.5 px-3 text-right">Remaining Reserve</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] tabular-nums-strict">
              {CATEGORIES.map((cat) => {
                const row = summary.categories[cat];
                return (
                  <tr key={cat}>
                    <td className="py-2.5 px-3 font-extrabold text-white">
                      <span
                        className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-bold ${
                          cat === 'Boys'
                            ? 'bg-[#0DC0E8]/15 text-[#0DC0E8]'
                            : 'bg-fuchsia-500/15 text-fuchsia-300'
                        }`}
                      >
                        {cat}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-200 font-semibold">
                      {row.slots}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-300">
                      {formatINR(row.basePrice)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-300">
                      {formatINR(row.initialReserve)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold text-white">
                      {row.boughtCount}
                    </td>
                    <td className="py-2.5 px-3 text-right text-emerald-300">
                      {formatINR(row.releasedReserve)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold text-sky-300">
                      {formatINR(row.remainingReserve)}
                    </td>
                  </tr>
                );
              })}
              <tr className="bg-white/[0.03] font-extrabold text-white">
                <td className="py-2.5 px-3 uppercase text-xs">Total</td>
                <td className="py-2.5 px-3 text-right">{summary.squadSize}</td>
                <td className="py-2.5 px-3 text-right text-slate-500">—</td>
                <td className="py-2.5 px-3 text-right">
                  {formatINR(summary.initialReserve.Boys + summary.initialReserve.Girls)}
                </td>
                <td className="py-2.5 px-3 text-right">{summary.totalBought}</td>
                <td className="py-2.5 px-3 text-right text-emerald-400">
                  {formatINR(summary.releasedReserve.Boys + summary.releasedReserve.Girls)}
                </td>
                <td className="py-2.5 px-3 text-right text-sky-300">
                  {formatINR(summary.requiredReserve)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Live Purchase Assignment Form + Purchase Ledger */}
      <div className="glass-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-300">
            Assign / Adjust Player Purchase — {activeTeam.name}
          </h4>
          <span className="text-[11px] font-semibold text-slate-400 tabular-nums-strict">
            {activeCategoryFull
              ? `${formType} slots / squad full (Not allowed)`
              : `Allowed ${formType} range: ${formatINR(activeCategoryConfig.basePrice)} – ${formatINR(
                  activeCategoryMax
                )}`}
          </span>
        </div>

        <form onSubmit={handleAddPurchase} className="grid gap-3 sm:grid-cols-12 items-end">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-[11px] font-bold uppercase text-slate-400">
              Type
            </label>
            <select
              value={formType}
              onChange={(e) => {
                setFormType(e.target.value as PlayerCategory);
                setFormError(null);
              }}
              className="w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2.5 text-sm font-bold text-white"
            >
              <option value="Boys">Boys</option>
              <option value="Girls">Girls</option>
            </select>
          </div>

          <div className="sm:col-span-5">
            <label className="mb-1 block text-[11px] font-bold uppercase text-slate-400">
              Player Name
            </label>
            <input
              type="text"
              value={formName}
              onChange={(e) => {
                setFormName(e.target.value);
                setFormError(null);
              }}
              placeholder="e.g. Raju, Priya, Amit..."
              className="w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2.5 text-sm text-white placeholder:text-slate-500"
            />
          </div>

          <div className="sm:col-span-3">
            <label className="mb-1 block text-[11px] font-bold uppercase text-slate-400">
              Price (₹)
            </label>
            <input
              type="number"
              value={formPrice}
              onChange={(e) => {
                setFormPrice(e.target.value);
                setFormError(null);
              }}
              placeholder={String(activeCategoryConfig.basePrice)}
              className="w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2.5 text-sm font-bold text-white tabular-nums-strict placeholder:text-slate-500"
            />
          </div>

          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={busy}
              className="w-full h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl kpfs-gradient px-4 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110 disabled:opacity-45"
            >
              <Plus className="h-4 w-4" />
              Add
            </button>
          </div>
        </form>

        {formError && (
          <div className="rounded-xl border border-rose-500/50 bg-rose-500/15 px-3.5 py-2.5 text-xs font-semibold text-rose-200 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        <div className="border-t border-white/10 pt-4 space-y-2">
          <div className="flex items-center justify-between">
            <h5 className="text-xs font-extrabold uppercase tracking-wider text-slate-300">
              Live Squad Purchase Ledger ({activePurchases.length} players)
            </h5>
            {editError && (
              <span className="text-xs font-semibold text-rose-300">{editError}</span>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-white/10 text-[11px] font-bold uppercase text-slate-400">
                  <th className="py-2.5 px-3 w-16">Sr</th>
                  <th className="py-2.5 px-3 w-28">Type</th>
                  <th className="py-2.5 px-3">Name</th>
                  <th className="py-2.5 px-3 text-right w-40">Price</th>
                  <th className="py-2.5 px-3 text-right w-32">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] tabular-nums-strict">
                {activePurchases.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-slate-400">
                      No players sold to {activeTeam.name} yet. Sold auction buys appear here live automatically.
                    </td>
                  </tr>
                ) : (
                  activePurchases.map((row) => {
                    const isEditing = editingSr === row.sr;
                    if (isEditing) {
                      return (
                        <tr key={row.sr} className="bg-white/[0.04]">
                          <td className="py-2 px-3 font-mono text-xs text-slate-300">#{row.sr}</td>
                          <td className="py-2 px-3">
                            <select
                              value={editType}
                              onChange={(e) => setEditType(e.target.value as PlayerCategory)}
                              className="w-full rounded-lg border border-white/20 bg-slate-900 px-2 py-1 text-xs font-bold text-white"
                            >
                              <option value="Boys">Boys</option>
                              <option value="Girls">Girls</option>
                            </select>
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              className="w-full rounded-lg border border-white/20 bg-slate-900 px-2.5 py-1 text-xs text-white"
                            />
                          </td>
                          <td className="py-2 px-3 text-right">
                            <input
                              type="number"
                              value={editPrice}
                              onChange={(e) => setEditPrice(e.target.value)}
                              className="w-full rounded-lg border border-white/20 bg-slate-900 px-2.5 py-1 text-right text-xs font-bold text-white"
                            />
                          </td>
                          <td className="py-2 px-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleSaveEditRow(row.sr)}
                                className="rounded-lg bg-emerald-500/20 border border-emerald-500/40 px-2 py-1 text-xs font-bold text-emerald-300 hover:bg-emerald-500/30"
                                title="Save"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingSr(null);
                                  setEditError(null);
                                }}
                                className="rounded-lg bg-white/5 border border-white/15 px-2 py-1 text-xs font-bold text-slate-300 hover:bg-white/10"
                                title="Cancel"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    }

                    return (
                      <tr key={row.sr} className="hover:bg-white/[0.02]">
                        <td className="py-2.5 px-3 font-mono text-xs text-slate-400">#{row.sr}</td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-bold ${
                              row.type === 'Boys'
                                ? 'bg-[#0DC0E8]/15 text-[#0DC0E8]'
                                : 'bg-fuchsia-500/15 text-fuchsia-300'
                            }`}
                          >
                            {row.type}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-bold text-white">{row.playerName}</td>
                        <td className="py-2.5 px-3 text-right font-display text-base font-extrabold text-emerald-300">
                          {formatINR(row.price)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => startEditRow(row)}
                              className="rounded-lg border border-white/15 bg-white/5 p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
                              title="Edit purchase"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDeleteRow(row.sr)}
                              className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
                              title="Revert player back to pool & refund purse"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-white/15 bg-white/[0.04]">
                  <td colSpan={3} className="py-3 px-3 text-xs font-extrabold uppercase text-white">
                    TOTAL ({activePurchases.length} Players — Live Sum of All Rows)
                  </td>
                  <td className="py-3 px-3 text-right font-display text-xl font-extrabold text-amber-300 tabular-nums-strict">
                    {formatINR(summary.usedAmount)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
