import * as XLSX from 'xlsx';
import type { AuctionSettings, Player, Profile } from '../types/auction.ts';
import { sanitizeExportFilename } from './captainExport.ts';

export interface PlayersPoolExportInput {
  players: Player[];
  profiles: Profile[];
  settings: AuctionSettings;
  scopeLabel?: string;
  fileSuffix?: string;
  exportDateIso?: string;
}

export interface PlayersPoolRowModel {
  sr: number;
  name: string;
  employeeId: string;
  category: 'Boys' | 'Girls';
  role: string;
  tier: string;
  basePrice: number;
  status: 'Available' | 'Sold' | 'Unsold';
  soldPrice: number;
  winningTeam: string;
  captainName: string;
  matches: number;
  runs: number;
  wickets: number;
  strikeRate: number;
  economy: number;
}

export interface PlayersPoolTeamSummaryRow {
  teamName: string;
  teamCode: string;
  captainName: string;
  playersBought: number;
  boysBought: number;
  girlsBought: number;
  totalSpent: number;
}

export interface PlayersPoolWorkbookModel {
  eventName: string;
  currencyLabel: string;
  scopeLabel: string;
  exportDate: string;
  fileName: string;
  totalCount: number;
  availableCount: number;
  soldCount: number;
  unsoldCount: number;
  boysCount: number;
  girlsCount: number;
  totalBasePrice: number;
  totalSoldValue: number;
  rows: PlayersPoolRowModel[];
  teamSummaries: PlayersPoolTeamSummaryRow[];
}

function formatPlayerStatus(status: Player['status']): PlayersPoolRowModel['status'] {
  if (status === 'sold') return 'Sold';
  if (status === 'unsold') return 'Unsold';
  return 'Available';
}

/**
 * Builds the structured table and summary data used when exporting the Players Pool to Excel.
 */
export function buildPlayersPoolWorkbookModel(
  input: PlayersPoolExportInput
): PlayersPoolWorkbookModel {
  const { players, profiles, settings } = input;
  const eventName = settings.auctionName?.trim() || 'KPFS Premiere League';
  const currencyLabel = settings.currencyLabel?.trim() || '₹';
  const scopeLabel = input.scopeLabel?.trim() || 'All Players';
  const exportDate = input.exportDateIso?.trim() || new Date().toISOString().slice(0, 10);

  const profileMap = new Map(profiles.map((p) => [p.id, p]));
  const teamAgg = new Map<string, PlayersPoolTeamSummaryRow>();

  for (const profile of profiles) {
    if (profile.role !== 'user') continue;
    teamAgg.set(profile.id, {
      teamName: profile.teamName || profile.displayName,
      teamCode: profile.teamCode || '-',
      captainName: profile.displayName,
      playersBought: 0,
      boysBought: 0,
      girlsBought: 0,
      totalSpent: 0,
    });
  }

  let availableCount = 0;
  let soldCount = 0;
  let unsoldCount = 0;
  let boysCount = 0;
  let girlsCount = 0;
  let totalBasePrice = 0;
  let totalSoldValue = 0;

  const rows: PlayersPoolRowModel[] = players.map((player, idx) => {
    const category: 'Boys' | 'Girls' = player.category === 'Girls' ? 'Girls' : 'Boys';
    const basePrice = Math.max(0, Number(player.basePrice) || 0);
    const isSold = player.status === 'sold';
    const soldPrice = isSold ? Math.max(0, Number(player.soldPrice) || 0) : 0;

    if (player.status === 'sold') soldCount += 1;
    else if (player.status === 'unsold') unsoldCount += 1;
    else availableCount += 1;

    if (category === 'Girls') girlsCount += 1;
    else boysCount += 1;

    totalBasePrice += basePrice;
    totalSoldValue += soldPrice;

    const winner = player.soldToUserId ? profileMap.get(player.soldToUserId) : undefined;
    if (isSold && winner) {
      const existingTeam = teamAgg.get(winner.id) ?? {
        teamName: winner.teamName || winner.displayName,
        teamCode: winner.teamCode || '-',
        captainName: winner.displayName,
        playersBought: 0,
        boysBought: 0,
        girlsBought: 0,
        totalSpent: 0,
      };
      existingTeam.playersBought += 1;
      if (category === 'Girls') existingTeam.girlsBought += 1;
      else existingTeam.boysBought += 1;
      existingTeam.totalSpent += soldPrice;
      teamAgg.set(winner.id, existingTeam);
    }

    return {
      sr: idx + 1,
      name: player.name,
      employeeId: player.employeeId?.trim() || '-',
      category,
      role: player.role,
      tier: player.tier?.trim() || 'Set 1',
      basePrice,
      status: formatPlayerStatus(player.status),
      soldPrice,
      winningTeam: winner ? winner.teamName || winner.displayName : '-',
      captainName: winner ? winner.displayName : '-',
      matches: Math.max(0, Number(player.stats?.matches) || 0),
      runs: Math.max(0, Number(player.stats?.runs) || 0),
      wickets: Math.max(0, Number(player.stats?.wickets) || 0),
      strikeRate: Math.max(0, Number(player.stats?.strikeRate) || 0),
      economy: Math.max(0, Number(player.stats?.economy) || 0),
    };
  });

  const slug = sanitizeExportFilename(eventName);
  const suffixSlug = input.fileSuffix ? `-${sanitizeExportFilename(input.fileSuffix)}` : '';
  const fileName = `${slug}-players-pool${suffixSlug}.xlsx`;

  return {
    eventName,
    currencyLabel,
    scopeLabel,
    exportDate,
    fileName,
    totalCount: players.length,
    availableCount,
    soldCount,
    unsoldCount,
    boysCount,
    girlsCount,
    totalBasePrice,
    totalSoldValue,
    rows,
    teamSummaries: Array.from(teamAgg.values()).sort((a, b) => b.totalSpent - a.totalSpent),
  };
}

/**
 * Builds the SheetJS workbook containing the Players Pool sheet and Summary sheet.
 */
export function buildPlayersPoolWorkbook(input: PlayersPoolExportInput): {
  workbook: XLSX.WorkBook;
  model: PlayersPoolWorkbookModel;
} {
  const m = buildPlayersPoolWorkbookModel(input);
  const wb = XLSX.utils.book_new();

  const sheetRows: unknown[][] = [
    [`${m.eventName} — Players Pool Export`],
    [
      `Scope: ${m.scopeLabel}`,
      `Date: ${m.exportDate}`,
      `Total: ${m.totalCount}`,
      `Available: ${m.availableCount}`,
      `Sold: ${m.soldCount}`,
      `Unsold: ${m.unsoldCount}`,
      `Boys: ${m.boysCount}`,
      `Girls: ${m.girlsCount}`,
    ],
    [],
    [
      'Sr',
      'Player Name',
      'KPFS Employee ID',
      'Category',
      'Role',
      'Set / Tier',
      `Base Price (${m.currencyLabel})`,
      'Status',
      `Sold Price (${m.currencyLabel})`,
      'Winning Team',
      'Captain',
      'Matches',
      'Runs',
      'Wickets',
      'Strike Rate',
      'Economy',
    ],
  ];

  const firstDataRow = sheetRows.length + 1;
  if (m.rows.length === 0) {
    sheetRows.push(['-', 'No players match export selection', '-', '-', '-', '-', 0, '-', 0, '-', '-', 0, 0, 0, 0, 0]);
  } else {
    for (const row of m.rows) {
      sheetRows.push([
        row.sr,
        row.name,
        row.employeeId,
        row.category,
        row.role,
        row.tier,
        row.basePrice,
        row.status,
        row.soldPrice,
        row.winningTeam,
        row.captainName,
        row.matches,
        row.runs,
        row.wickets,
        row.strikeRate,
        row.economy,
      ]);
    }
  }
  const lastDataRow = sheetRows.length;

  const baseSumCell =
    m.rows.length > 0 ? { t: 'n', f: `SUM(G${firstDataRow}:G${lastDataRow})`, v: m.totalBasePrice } : 0;
  const soldSumCell =
    m.rows.length > 0 ? { t: 'n', f: `SUM(I${firstDataRow}:I${lastDataRow})`, v: m.totalSoldValue } : 0;

  sheetRows.push([
    '',
    `TOTAL (${m.totalCount} Players)`,
    '',
    `Boys: ${m.boysCount} | Girls: ${m.girlsCount}`,
    '',
    '',
    baseSumCell,
    `Sold: ${m.soldCount}`,
    soldSumCell,
  ]);

  const wsPool = XLSX.utils.aoa_to_sheet(sheetRows);
  wsPool['!cols'] = [
    { wch: 6 },
    { wch: 28 },
    { wch: 18 },
    { wch: 12 },
    { wch: 15 },
    { wch: 12 },
    { wch: 16 },
    { wch: 12 },
    { wch: 16 },
    { wch: 24 },
    { wch: 22 },
    { wch: 10 },
    { wch: 9 },
    { wch: 9 },
    { wch: 12 },
    { wch: 10 },
  ];
  XLSX.utils.book_append_sheet(wb, wsPool, 'Players Pool');

  const summaryRows: unknown[][] = [
    [`${m.eventName} — Players Pool Summary`],
    ['Export Scope', m.scopeLabel],
    ['Export Date', m.exportDate],
    [],
    ['Pool Breakdown', 'Count'],
    ['Total Players', m.totalCount],
    ['Available', m.availableCount],
    ['Sold', m.soldCount],
    ['Unsold', m.unsoldCount],
    ['Boys', m.boysCount],
    ['Girls', m.girlsCount],
    [],
    ['Financial Summary', `Amount (${m.currencyLabel})`],
    ['Total Base Price', m.totalBasePrice],
    ['Total Sold Value', m.totalSoldValue],
    [],
    ['Team Name', 'Code', 'Captain', 'Players Bought', 'Boys', 'Girls', `Total Spend (${m.currencyLabel})`],
  ];

  if (m.teamSummaries.length === 0) {
    summaryRows.push(['No teams registered', '-', '-', 0, 0, 0, 0]);
  } else {
    for (const t of m.teamSummaries) {
      summaryRows.push([
        t.teamName,
        t.teamCode,
        t.captainName,
        t.playersBought,
        t.boysBought,
        t.girlsBought,
        t.totalSpent,
      ]);
    }
  }

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [
    { wch: 26 },
    { wch: 12 },
    { wch: 22 },
    { wch: 15 },
    { wch: 10 },
    { wch: 10 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

  return { workbook: wb, model: m };
}

/**
 * Exports the provided Players Pool rows as a formatted Excel (.xlsx) download and returns the filename.
 */
export function exportPlayersPoolExcel(input: PlayersPoolExportInput): string {
  const { workbook, model } = buildPlayersPoolWorkbook(input);
  XLSX.writeFile(workbook, model.fileName);
  return model.fileName;
}
