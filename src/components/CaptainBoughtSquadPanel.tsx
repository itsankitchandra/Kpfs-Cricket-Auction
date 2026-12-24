import React from 'react';
import { CheckCircle2, Download, FileSpreadsheet, Printer, X } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { AuctionSettings, Player, Profile } from '../types/auction';
import {
  buildCaptainSquadReportModel,
  exportCaptainSquadExcel,
  generateCaptainBoughtCsv,
  sanitizeExportFilename,
} from '../utils/captainExport';
import { downloadTextFile, formatCurrency, ROLE_META } from '../utils/formatters';
import { KpfsLogo } from './KpfsLogo';
import { PlayerAvatar } from './PlayerAvatar';

export interface CaptainBoughtSquadProps {
  profile: Profile;
  settings: AuctionSettings;
  wonPlayers: Player[];
  boysCount: number;
  girlsCount: number;
  boysTarget: number;
  girlsTarget: number;
  reserveBalance: number;
  availableBalance: number;
  onHide?: () => void;
}

export const CaptainBoughtSquadPanel: React.FC<CaptainBoughtSquadProps> = ({
  profile,
  settings,
  wonPlayers,
  boysCount,
  girlsCount,
  boysTarget,
  girlsTarget,
  reserveBalance,
  availableBalance,
  onHide,
}) => {
  const { showToast } = useToast();

  const exportInput = {
    profile,
    settings,
    wonPlayers,
    boysCount,
    girlsCount,
    boysTarget,
    girlsTarget,
    reserveBalance,
    availableBalance,
  };
  const m = buildCaptainSquadReportModel(exportInput);

  const handleExportCsv = () => {
    const file = `${sanitizeExportFilename(m.teamName)}-final-bought-players.csv`;
    downloadTextFile(file, generateCaptainBoughtCsv(exportInput));
    showToast(`Exported ${file}`, 'success');
  };

  const handleExportExcel = async () => {
    try {
      const file = await exportCaptainSquadExcel(exportInput);
      showToast(`Exported Excel workbook (${file})`, 'success');
    } catch {
      showToast('Could not export the squad. Please retry.', 'error');
    }
  };

  const handlePrintPdf = () => {
    window.print();
  };

  return (
    <div className="no-print glass-card rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-geo text-lg font-extrabold uppercase text-white">
              Final Bought Players ({m.sortedPlayers.length})
            </h2>
            {m.squadStatus === 'Squad Complete' && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                Squad Complete
              </span>
            )}
          </div>
          <p className="mt-0.5 font-mono text-xs font-semibold text-emerald-300 tabular-nums-strict">
            Boys: {m.boysCount}/{m.boysTarget} ({m.boysLeft} Left) • Girls: {m.girlsCount}/{m.girlsTarget} ({m.girlsLeft} Left) • Spent: {formatCurrency(m.usedAmount, m.currencyLabel)} • Balance Left: {formatCurrency(m.remainingPurse, m.currencyLabel)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-extrabold uppercase text-emerald-300 hover:bg-emerald-500/25 transition"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Export Excel
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#0DC0E8]/40 bg-[#0DC0E8]/15 px-3 py-1.5 text-xs font-extrabold uppercase text-[#0DC0E8] hover:bg-[#0DC0E8]/25 transition"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={handlePrintPdf}
            className="inline-flex items-center gap-1.5 rounded-xl kpfs-gradient px-3.5 py-1.5 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110 transition"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / PDF
          </button>
          {onHide && (
            <button
              type="button"
              onClick={onHide}
              aria-label="Hide My Squad panel"
              className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-bold text-slate-300 hover:text-white transition"
            >
              <X className="h-3.5 w-3.5" />
              Hide
            </button>
          )}
        </div>
      </div>

      {m.sortedPlayers.length === 0 ? (
        <p className="py-5 text-center text-xs text-slate-400">
          You haven&apos;t bought any players yet. Once bought, they appear here ready for Excel, CSV, or PDF export.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-white/10 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <th className="py-2.5 px-3">#</th>
                <th className="py-2.5 px-3">Player</th>
                <th className="py-2.5 px-3">Category</th>
                <th className="py-2.5 px-3">Role</th>
                <th className="py-2.5 px-3">Set / Tier</th>
                <th className="py-2.5 px-3 text-right">Base Price</th>
                <th className="py-2.5 px-3 text-right">Sold Price</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {m.sortedPlayers.map((player, idx) => {
                const cat = player.category ?? 'Boys';
                return (
                  <tr key={player.id} className="hover:bg-white/[0.03] transition-colors">
                    <td className="py-2.5 px-3 font-mono text-xs text-slate-400 tabular-nums-strict">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <PlayerAvatar player={player} size="sm" />
                        <span className="font-bold text-white truncate">{player.name}</span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                          cat === 'Girls'
                            ? 'border-fuchsia-400/35 bg-fuchsia-500/15 text-fuchsia-300'
                            : 'border-[#0DC0E8]/35 bg-[#0DC0E8]/15 text-[#0DC0E8]'
                        }`}
                      >
                        {cat}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                          ROLE_META[player.role]?.badgeClass || 'border-white/15 text-slate-200'
                        }`}
                      >
                        {player.role}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-300">{player.tier}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-xs text-slate-400 tabular-nums-strict">
                      {formatCurrency(player.basePrice ?? 0, m.currencyLabel)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-display text-base font-extrabold text-emerald-300 tabular-nums-strict">
                      {formatCurrency(player.soldPrice ?? 0, m.currencyLabel)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-white/15 bg-white/[0.03] text-xs font-extrabold uppercase text-white">
                <td className="py-3 px-3" colSpan={5}>
                  Total ({m.sortedPlayers.length} Bought) • Balance Left:{' '}
                  <span className="text-[#0DC0E8]">
                    {formatCurrency(m.remainingPurse, m.currencyLabel)}
                  </span>
                </td>
                <td className="py-3 px-3 text-right font-mono text-slate-300 tabular-nums-strict">
                  {formatCurrency(m.totalBasePrice, m.currencyLabel)}
                </td>
                <td className="py-3 px-3 text-right font-display text-lg text-emerald-300 tabular-nums-strict">
                  {formatCurrency(m.usedAmount, m.currencyLabel)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
};

export const CaptainPrintableSquadReport: React.FC<
  Omit<CaptainBoughtSquadProps, 'onHide'>
> = ({
  profile,
  settings,
  wonPlayers,
  boysCount,
  girlsCount,
  boysTarget,
  girlsTarget,
  reserveBalance,
  availableBalance,
}) => {
  const m = buildCaptainSquadReportModel({
    profile,
    settings,
    wonPlayers,
    boysCount,
    girlsCount,
    boysTarget,
    girlsTarget,
    reserveBalance,
    availableBalance,
  });

  return (
    <section
      id="kpfs-captain-print-report"
      className="print-only print-card rounded-2xl p-6 text-slate-900 space-y-5"
    >
      {/* Print Header */}
      <div className="flex items-center justify-between gap-4 border-b border-slate-300 pb-4">
        <div className="flex items-center gap-3.5">
          <div className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5">
            <KpfsLogo
              logoUrl={settings.eventProfile?.logoUrl}
              alt={m.eventName}
              heightClass="h-9"
            />
          </div>
          <div>
            <h1 className="font-geo text-xl font-extrabold uppercase text-slate-900">
              {m.eventName}
            </h1>
            <p className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Final Bought Players &amp; Team Squad Report
            </p>
          </div>
        </div>
        <div className="text-right text-xs text-slate-600">
          <div className="font-bold text-slate-900">
            {m.teamName} ({m.teamCode})
          </div>
          <div>Captain: {m.captainName}</div>
          <div>Generated: {new Date().toLocaleDateString()}</div>
        </div>
      </div>

      {/* Team & Purse Summary Grid */}
      <div className="grid grid-cols-4 gap-3 text-xs">
        <div className="rounded-xl border border-slate-300 p-3">
          <div className="text-[10px] font-bold uppercase text-slate-500">Total Purse</div>
          <div className="mt-1 font-display text-lg font-extrabold text-slate-900 tabular-nums-strict">
            {formatCurrency(m.totalPurse, m.currencyLabel)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-300 p-3">
          <div className="text-[10px] font-bold uppercase text-slate-500">Amount Spent</div>
          <div className="mt-1 font-display text-lg font-extrabold text-emerald-700 tabular-nums-strict">
            {formatCurrency(m.usedAmount, m.currencyLabel)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-300 p-3">
          <div className="text-[10px] font-bold uppercase text-slate-500">Purse Balance</div>
          <div className="mt-1 font-display text-lg font-extrabold text-slate-900 tabular-nums-strict">
            {formatCurrency(m.remainingPurse, m.currencyLabel)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-300 p-3">
          <div className="text-[10px] font-bold uppercase text-slate-500">Squad Quota</div>
          <div className="mt-1 font-bold text-slate-900 tabular-nums-strict">
            Boys: {m.boysCount}/{m.boysTarget} • Girls: {m.girlsCount}/{m.girlsTarget}
          </div>
          <div className="text-[10px] text-slate-600">{m.squadStatus}</div>
        </div>
      </div>

      {/* Bought Players Table */}
      {m.sortedPlayers.length === 0 ? (
        <div className="rounded-xl border border-slate-200 py-8 text-center text-sm text-slate-600">
          No players bought yet for {m.teamName}.
        </div>
      ) : (
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b-2 border-slate-300 bg-slate-100 text-[10px] font-extrabold uppercase tracking-wider text-slate-700">
              <th className="py-2.5 px-2.5">#</th>
              <th className="py-2.5 px-2.5">Player Name</th>
              <th className="py-2.5 px-2.5">Category</th>
              <th className="py-2.5 px-2.5">Role</th>
              <th className="py-2.5 px-2.5">Set / Tier</th>
              <th className="py-2.5 px-2.5 text-right">Base Price</th>
              <th className="py-2.5 px-2.5 text-right">Sold Price</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {m.sortedPlayers.map((player, idx) => (
              <tr key={player.id}>
                <td className="py-2 px-2.5 font-mono text-slate-600 tabular-nums-strict">
                  {idx + 1}
                </td>
                <td className="py-2 px-2.5 font-bold text-slate-900">{player.name}</td>
                <td className="py-2 px-2.5 text-slate-700">{player.category ?? 'Boys'}</td>
                <td className="py-2 px-2.5 text-slate-700">{player.role}</td>
                <td className="py-2 px-2.5 text-slate-600">{player.tier}</td>
                <td className="py-2 px-2.5 text-right font-mono text-slate-600 tabular-nums-strict">
                  {formatCurrency(player.basePrice ?? 0, m.currencyLabel)}
                </td>
                <td className="py-2 px-2.5 text-right font-display text-sm font-extrabold text-emerald-700 tabular-nums-strict">
                  {formatCurrency(player.soldPrice ?? 0, m.currencyLabel)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-300 bg-slate-50 font-extrabold text-slate-900">
              <td className="py-2.5 px-2.5" colSpan={5}>
                TOTAL ({m.sortedPlayers.length} Bought Players) • Reserve Held:{' '}
                {formatCurrency(m.reserveBalance, m.currencyLabel)}
              </td>
              <td className="py-2.5 px-2.5 text-right font-mono tabular-nums-strict">
                {formatCurrency(m.totalBasePrice, m.currencyLabel)}
              </td>
              <td className="py-2.5 px-2.5 text-right font-display text-base text-emerald-700 tabular-nums-strict">
                {formatCurrency(m.usedAmount, m.currencyLabel)}
              </td>
            </tr>
          </tfoot>
        </table>
      )}

      {/* Official Sign-Off Row */}
      <div className="grid grid-cols-2 gap-8 pt-6 text-[11px] text-slate-600">
        <div className="border-t border-slate-300 pt-1.5">
          Captain Verification ({m.captainName})
        </div>
        <div className="border-t border-slate-300 pt-1.5 text-right">
          KPFS Auction Host / Admin Sign-Off
        </div>
      </div>
    </section>
  );
};
