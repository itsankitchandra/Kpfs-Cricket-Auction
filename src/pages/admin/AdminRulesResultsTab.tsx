import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Crown,
  Download,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import { AdminSnapshot, AuctionSettings, BidIncrementSlab } from '../../types/auction';
import { auctionBackend } from '../../services/backend';
import { useToast } from '../../context/ToastContext';
import { KpfsLogo } from '../../components/KpfsLogo';
import { BudgetCalculatorPanel } from '../../components/BudgetCalculatorPanel';
import {
  createBudgetConfig,
  DEFAULT_BUDGET_CONFIG,
  PlayerCategory,
} from '../../utils/calc';
import {
  downloadTextFile,
  formatCurrency,
  generateAdminResultsCsv,
  generateId,
  generateTeamSquadsCsv,
} from '../../utils/formatters';

interface AdminRulesResultsTabProps {
  snapshot: AdminSnapshot;
  onRefresh: () => Promise<void>;
}

export const AdminRulesResultsTab: React.FC<AdminRulesResultsTabProps> = ({
  snapshot,
  onRefresh,
}) => {
  const { showToast } = useToast();
  const { settings, players, profiles } = snapshot;

  const [form, setForm] = useState<AuctionSettings>(settings);
  const [syncBudgetToCaptains, setSyncBudgetToCaptains] = useState<boolean>(true);
  const [syncPoolBasePrices, setSyncPoolBasePrices] = useState<boolean>(true);
  const [savingRules, setSavingRules] = useState(false);
  const [resettingStage, setResettingStage] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const lastSyncedSigRef = useRef<string>(JSON.stringify(settings));

  useEffect(() => {
    const incomingSig = JSON.stringify(settings);
    if (!isDirty && incomingSig !== lastSyncedSigRef.current) {
      lastSyncedSigRef.current = incomingSig;
      setForm(settings);
    }
  }, [settings, isDirty]);

  const activeCategoryRules = useMemo(
    () => createBudgetConfig(form.categoryRules ?? DEFAULT_BUDGET_CONFIG),
    [form.categoryRules]
  );

  const updateCategoryRule = (
    cat: PlayerCategory,
    field: 'slots' | 'basePrice',
    val: number
  ) => {
    const clean = Math.max(0, Math.floor(Number.isFinite(val) ? val : 0));
    setIsDirty(true);
    setForm((prev) => {
      const cur = createBudgetConfig(prev.categoryRules ?? DEFAULT_BUDGET_CONFIG);
      const nextCats = {
        ...cur.categories,
        [cat]: { ...cur.categories[cat], [field]: clean },
      };
      const nextSquad = nextCats.Boys.slots + nextCats.Girls.slots;
      return {
        ...prev,
        maxSquadSize: nextSquad,
        defaultBasePrice: nextCats.Boys.basePrice,
        categoryRules: {
          ...cur,
          squadSize: nextSquad,
          categories: nextCats,
        },
      };
    });
  };

  const updateTeamBudgetRule = (val: number) => {
    const clean = Math.max(0, Number.isFinite(val) ? val : 0);
    setIsDirty(true);
    setForm((prev) => {
      const cur = createBudgetConfig(prev.categoryRules ?? DEFAULT_BUDGET_CONFIG);
      return {
        ...prev,
        categoryRules: { ...cur, teamBudget: clean },
      };
    });
  };

  const profileMap = useMemo(() => new Map(profiles.map((u) => [u.id, u])), [profiles]);
  const soldPlayers = useMemo(
    () => players.filter((p) => p.status === 'sold').sort((a, b) => (b.soldPrice ?? 0) - (a.soldPrice ?? 0)),
    [players]
  );

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRules(true);
    try {
      const cleanedSlabs: BidIncrementSlab[] = form.slabs
        .map((s) => ({
          ...s,
          upTo: s.upTo === null ? null : Math.max(1, Number(s.upTo) || 1000),
          increment: Math.max(1, Number(s.increment) || 100),
        }))
        .sort((a, b) => {
          if (a.upTo === null && b.upTo === null) return 0;
          if (a.upTo === null) return 1;
          if (b.upTo === null) return -1;
          return a.upTo - b.upTo;
        });

      const normalizedRules = createBudgetConfig(activeCategoryRules);
      const nextSettings: AuctionSettings = {
        ...form,
        currencyLabel: '₹',
        auctionName: settings.auctionName,
        eventProfile: settings.eventProfile,
        defaultBasePrice: normalizedRules.categories.Boys.basePrice,
        minSquadSize: Math.max(1, Number(form.minSquadSize) || 5),
        maxSquadSize: normalizedRules.squadSize,
        categoryRules: normalizedRules,
        slabs:
          cleanedSlabs.length > 0
            ? cleanedSlabs
            : [{ id: generateId('slab'), upTo: null, increment: 100 }],
      };

      await auctionBackend.updateSettings(
        nextSettings,
        syncBudgetToCaptains,
        syncPoolBasePrices
      );
      lastSyncedSigRef.current = JSON.stringify(nextSettings);
      setIsDirty(false);
      setForm(nextSettings);
      await onRefresh();
      showToast(
        'Rules saved (Rupees ₹, Category Base Prices & Dynamic Slabs) and synced across all portals!',
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save rules.', 'error');
    } finally {
      setSavingRules(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Rules Configuration (Hidden on Print) */}
      <form onSubmit={handleSaveRules} className="no-print glass-card rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div>
            <h2 className="font-geo text-xl font-extrabold uppercase text-white">
              Tournament Rules & Bid Slabs
            </h2>
            <p className="text-xs text-slate-400">
              Changes sync live across all Admin and Bidder screens.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isDirty && (
              <button
                type="button"
                onClick={() => {
                  setForm(settings);
                  lastSyncedSigRef.current = JSON.stringify(settings);
                  setIsDirty(false);
                }}
                className="h-10 inline-flex items-center gap-1.5 rounded-xl border border-[#0DC0E8]/40 bg-[#0DC0E8]/10 px-3 text-xs font-bold text-[#0DC0E8] hover:bg-[#0DC0E8]/20"
              >
                Discard Unsaved Changes
              </button>
            )}
            <button
              type="button"
              disabled={resettingStage || savingRules}
              onClick={async () => {
                setResettingStage(true);
                try {
                  await auctionBackend.resetStageAndBids();
                  await onRefresh();
                  showToast('Auction stage & bids reset. Captains and player pool preserved.', 'info');
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Failed to reset stage.', 'error');
                } finally {
                  setResettingStage(false);
                }
              }}
              className="h-10 inline-flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 text-xs font-bold text-amber-300 hover:bg-amber-500/20 disabled:opacity-45"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${resettingStage ? 'animate-spin' : ''}`} />
              {resettingStage ? 'Resetting...' : 'Reset Stage & Bids'}
            </button>
            <button
              type="submit"
              disabled={savingRules}
              className="h-10 inline-flex items-center gap-1.5 rounded-xl kpfs-gradient px-4 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110 disabled:opacity-45"
            >
              <Save className="h-4 w-4" />
              {savingRules ? 'Saving...' : 'Save Rules'}
            </button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Active Event Profile
              </div>
              <div className="truncate font-geo text-sm font-extrabold uppercase text-white">
                {settings.auctionName}
              </div>
            </div>
            <span className="shrink-0 rounded-full border border-[#0DC0E8]/35 bg-[#0DC0E8]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#0DC0E8]">
              Edit in Event Profile Tab
            </span>
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-slate-400">
              Min Squad Size
            </label>
            <input
              type="number"
              min={1}
              max={25}
              value={form.minSquadSize || ''}
              onChange={(e) => {
                setIsDirty(true);
                setForm({ ...form, minSquadSize: Number(e.target.value) });
              }}
              className="w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-slate-400">
              Max Squad Size (Auto)
            </label>
            <input
              type="number"
              readOnly
              value={activeCategoryRules.squadSize}
              className="w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm font-bold text-slate-300 tabular-nums-strict cursor-not-allowed"
            />
          </div>
        </div>

        {/* Live Category Purse & Slot Reserve Rules (Drives Whole Auction) */}
        <div className="border-t border-white/10 pt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-200">
                Live Category Purse &amp; Reserve Rules (Active Across Entire Auction)
              </h3>
              <p className="text-[11px] text-slate-400">
                Enforced live on all Captain portals, Stage quick-bids, and Reserve calculations (never hard-coded).
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setIsDirty(true);
                setForm((prev) => ({
                  ...prev,
                  maxSquadSize: DEFAULT_BUDGET_CONFIG.squadSize,
                  defaultBasePrice: DEFAULT_BUDGET_CONFIG.categories.Boys.basePrice,
                  categoryRules: DEFAULT_BUDGET_CONFIG,
                }));
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-bold text-slate-300 hover:bg-white/10"
            >
              <RotateCcw className="h-3 w-3" />
              Reset ₹3L / 7 Boys / 4 Girls
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-slate-400">
                Team Budget (₹)
              </label>
              <input
                type="number"
                min={0}
                step={5000}
                value={activeCategoryRules.teamBudget}
                onChange={(e) => updateTeamBudgetRule(Number(e.target.value))}
                className="w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm font-bold text-white tabular-nums-strict"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-[#0DC0E8]">
                Boys Slots
              </label>
              <input
                type="number"
                min={0}
                max={30}
                value={activeCategoryRules.categories.Boys.slots}
                onChange={(e) => updateCategoryRule('Boys', 'slots', Number(e.target.value))}
                className="w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm font-bold text-white tabular-nums-strict"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-[#0DC0E8]">
                Boys Base Price (₹)
              </label>
              <input
                type="number"
                min={0}
                step={500}
                value={activeCategoryRules.categories.Boys.basePrice}
                onChange={(e) => updateCategoryRule('Boys', 'basePrice', Number(e.target.value))}
                className="w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm font-bold text-white tabular-nums-strict"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-fuchsia-300">
                Girls Slots
              </label>
              <input
                type="number"
                min={0}
                max={30}
                value={activeCategoryRules.categories.Girls.slots}
                onChange={(e) => updateCategoryRule('Girls', 'slots', Number(e.target.value))}
                className="w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm font-bold text-white tabular-nums-strict"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-fuchsia-300">
                Girls Base Price (₹)
              </label>
              <input
                type="number"
                min={0}
                step={500}
                value={activeCategoryRules.categories.Girls.basePrice}
                onChange={(e) => updateCategoryRule('Girls', 'basePrice', Number(e.target.value))}
                className="w-full rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm font-bold text-white tabular-nums-strict"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={syncBudgetToCaptains}
                onChange={(e) => setSyncBudgetToCaptains(e.target.checked)}
                className="h-4 w-4 rounded border-white/25 bg-slate-900 accent-[#0DC0E8]"
              />
              Sync <strong className="text-white">{formatCurrency(activeCategoryRules.teamBudget, '₹')}</strong> Team Budget across all Captains on Save
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={syncPoolBasePrices}
                onChange={(e) => setSyncPoolBasePrices(e.target.checked)}
                className="h-4 w-4 rounded border-white/25 bg-slate-900 accent-[#0DC0E8]"
              />
              Update Base Price on Available &amp; Unsold Pool Players (Boys {formatCurrency(activeCategoryRules.categories.Boys.basePrice, '₹')} / Girls {formatCurrency(activeCategoryRules.categories.Girls.basePrice, '₹')})
            </label>
          </div>
        </div>

        {/* Dynamic Slabs */}
        <div className="border-t border-white/10 pt-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Dynamic Bid Increment Slabs
            </h3>
            <button
              type="button"
              onClick={() => {
                setIsDirty(true);
                setForm((prev) => ({
                  ...prev,
                  slabs: [...prev.slabs, { id: generateId('slab'), upTo: 25000, increment: 1000 }],
                }));
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs font-bold text-slate-200"
            >
              <Plus className="h-3.5 w-3.5 text-[#0DC0E8]" /> Add Slab
            </button>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            {form.slabs.map((slab) => (
              <div
                key={slab.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/60 p-3 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="text-slate-400">Up to:</span>
                  {slab.upTo === null ? (
                    <span className="rounded bg-[#0DC0E8]/15 px-2 py-1 font-bold text-[#0DC0E8]">
                      Above
                    </span>
                  ) : (
                    <input
                      type="number"
                      min={1}
                      value={slab.upTo || ''}
                      onChange={(e) => {
                        setIsDirty(true);
                        const val = e.target.value === '' ? 0 : Math.max(0, Number(e.target.value));
                        setForm((prev) => ({
                          ...prev,
                          slabs: prev.slabs.map((s) =>
                            s.id === slab.id ? { ...s, upTo: val } : s
                          ),
                        }));
                      }}
                      className="w-24 rounded border border-white/15 bg-slate-900 px-2 py-1 font-bold text-white"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setIsDirty(true);
                      setForm((prev) => ({
                        ...prev,
                        slabs: prev.slabs.map((s) =>
                          s.id === slab.id ? { ...s, upTo: s.upTo === null ? 10000 : null } : s
                        ),
                      }));
                    }}
                    className="text-[10px] text-[#0DC0E8] hover:underline"
                  >
                    {slab.upTo === null ? 'Cap' : 'Unbounded'}
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-slate-400">+</span>
                  <input
                    type="number"
                    min={1}
                    value={slab.increment || ''}
                    onChange={(e) => {
                      setIsDirty(true);
                      const val = e.target.value === '' ? 0 : Math.max(0, Number(e.target.value));
                      setForm((prev) => ({
                        ...prev,
                        slabs: prev.slabs.map((s) =>
                          s.id === slab.id ? { ...s, increment: val } : s
                        ),
                      }));
                    }}
                    className="w-20 rounded border border-white/15 bg-slate-900 px-2 py-1 font-bold text-emerald-300"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (form.slabs.length > 1) {
                        setIsDirty(true);
                        setForm((prev) => ({
                          ...prev,
                          slabs: prev.slabs.filter((s) => s.id !== slab.id),
                        }));
                      }
                    }}
                    className="text-rose-300 hover:text-rose-200"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </form>

      {/* Live Purse & Category Reserve Calculator (Driven directly by live Auction data & Rules) */}
      <BudgetCalculatorPanel
        config={activeCategoryRules}
        profiles={profiles}
        players={players}
        onRefresh={onRefresh}
      />

      {/* Results & Export Section (Print-Ready!) */}
      <div className="glass-card print-card rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3.5">
            <div className="rounded-xl border border-white/10 bg-white/[0.04] print:bg-slate-900 px-3 py-1.5">
              <KpfsLogo
                logoUrl={settings.eventProfile?.logoUrl}
                alt={settings.auctionName}
                heightClass="h-8"
              />
            </div>
            <div>
              <h3 className="font-geo text-xl font-extrabold uppercase text-white print:text-slate-900">
                Final Auction Results & Export
              </h3>
              <p className="text-xs text-slate-400 print-muted">
                {settings.auctionName} • {soldPlayers.length} Players Sold
              </p>
            </div>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  'kpfs-auction-results.csv',
                  generateAdminResultsCsv(players, profiles, settings.currencyLabel)
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 text-xs font-extrabold uppercase text-emerald-300 hover:bg-emerald-500/25"
            >
              <Download className="h-4 w-4" />
              Export Results CSV
            </button>
            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  'kpfs-team-squads.csv',
                  generateTeamSquadsCsv(players, profiles, settings.currencyLabel)
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#0DC0E8]/40 bg-[#0DC0E8]/15 px-4 py-2 text-xs font-extrabold uppercase text-[#0DC0E8] hover:bg-[#0DC0E8]/25"
            >
              <Download className="h-4 w-4" />
              Team Squads CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl kpfs-gradient px-4 py-2 text-xs font-extrabold uppercase text-white shadow-glowKpfs"
            >
              <Printer className="h-4 w-4" />
              Print / PDF
            </button>
          </div>
        </div>

        {soldPlayers.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-400 print-muted">
            No completed player sales yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-white/10 print:border-slate-300 text-[11px] font-bold uppercase text-slate-400 print-muted">
                  <th className="py-2.5 px-3">#</th>
                  <th className="py-2.5 px-3">Player</th>
                  <th className="py-2.5 px-3">Role / Tier</th>
                  <th className="py-2.5 px-3">Winning Bidder</th>
                  <th className="py-2.5 px-3 text-right">Sold Price</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] print:divide-slate-200">
                {soldPlayers.map((player, i) => {
                  const winner = player.soldToUserId ? profileMap.get(player.soldToUserId) : undefined;
                  return (
                    <tr key={player.id}>
                      <td className="py-2.5 px-3 font-mono text-xs text-slate-400 print-muted">
                        {i === 0 ? <Crown className="h-4 w-4 text-amber-400 inline" /> : i + 1}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-white print:text-slate-900">
                        {player.name}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-300 print-muted">
                        {player.role} • {player.tier}
                      </td>
                      <td className="py-2.5 px-3 text-xs font-semibold text-[#0DC0E8] print:text-slate-800">
                        {winner ? `${winner.teamName} (${winner.displayName})` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-display text-lg font-extrabold text-emerald-300 print:text-emerald-700 tabular-nums-strict">
                        {formatCurrency(player.soldPrice ?? 0, settings.currencyLabel)}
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
