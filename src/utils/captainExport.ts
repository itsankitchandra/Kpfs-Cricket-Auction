import type { AuctionSettings, Player, Profile } from '../types/auction.ts';

export interface CaptainSquadExportInput {
  profile: Profile;
  settings: AuctionSettings;
  wonPlayers: Player[];
  boysCount: number;
  girlsCount: number;
  boysTarget: number;
  girlsTarget: number;
  reserveBalance: number;
  availableBalance: number;
}

export interface CaptainSquadReportModel {
  eventName: string;
  teamName: string;
  teamCode: string;
  captainName: string;
  captainEmail: string;
  currencyLabel: string;
  totalPurse: number;
  usedAmount: number;
  remainingPurse: number;
  reserveBalance: number;
  availableBalance: number;
  boysCount: number;
  boysTarget: number;
  boysLeft: number;
  girlsCount: number;
  girlsTarget: number;
  girlsLeft: number;
  squadStatus: 'Squad Complete' | 'In Progress';
  sortedPlayers: Player[];
  totalBasePrice: number;
}

function csvEscape(val: string | number | undefined | null): string {
  const str = String(val ?? '');
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

export function sanitizeExportFilename(name: string): string {
  const slug = String(name || 'captain-squad')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'captain-squad';
}

export function buildCaptainSquadReportModel(
  input: CaptainSquadExportInput
): CaptainSquadReportModel {
  const {
    profile,
    settings,
    wonPlayers,
    boysCount,
    girlsCount,
    boysTarget,
    girlsTarget,
    reserveBalance,
    availableBalance,
  } = input;

  const sortedPlayers = [...wonPlayers].sort((a, b) => (b.soldPrice ?? 0) - (a.soldPrice ?? 0));
  const usedAmount = sortedPlayers.reduce((sum, p) => sum + (p.soldPrice ?? 0), 0);
  const totalBasePrice = sortedPlayers.reduce((sum, p) => sum + (p.basePrice ?? 0), 0);
  const boysLeft = Math.max(0, boysTarget - boysCount);
  const girlsLeft = Math.max(0, girlsTarget - girlsCount);
  const totalSlots = boysTarget + girlsTarget;
  const squadComplete =
    totalSlots > 0 && boysLeft === 0 && girlsLeft === 0 && sortedPlayers.length >= totalSlots;

  return {
    eventName: settings.eventProfile?.eventName || settings.auctionName || 'KPFS Auction',
    teamName: profile.teamName || 'Team',
    teamCode: profile.teamCode || 'TEAM',
    captainName: profile.displayName || 'Captain',
    captainEmail: profile.email || '',
    currencyLabel: settings.currencyLabel || 'INR',
    totalPurse: profile.totalPurse,
    usedAmount,
    remainingPurse: profile.remainingPurse,
    reserveBalance,
    availableBalance,
    boysCount,
    boysTarget,
    boysLeft,
    girlsCount,
    girlsTarget,
    girlsLeft,
    squadStatus: squadComplete ? 'Squad Complete' : 'In Progress',
    sortedPlayers,
    totalBasePrice,
  };
}

export function generateCaptainBoughtCsv(input: CaptainSquadExportInput): string {
  const m = buildCaptainSquadReportModel(input);
  const rows: string[] = [
    ['Event', csvEscape(m.eventName)].join(','),
    ['Team', csvEscape(`${m.teamName} (${m.teamCode})`), 'Captain', csvEscape(m.captainName)].join(','),
    [
      `Total Budget (${m.currencyLabel})`,
      m.totalPurse,
      `Amount Spent (${m.currencyLabel})`,
      m.usedAmount,
      `Balance Left (${m.currencyLabel})`,
      m.remainingPurse,
    ].join(','),
    [
      'Boys Squad',
      `${m.boysCount}/${m.boysTarget} (${m.boysLeft} Left)`,
      'Girls Squad',
      `${m.girlsCount}/${m.girlsTarget} (${m.girlsLeft} Left)`,
      'Status',
      m.squadStatus,
    ].join(','),
    '',
    [
      'Sr',
      'Player Name',
      'Category',
      'Role',
      'Set / Tier',
      `Base Price (${m.currencyLabel})`,
      `Sold Price (${m.currencyLabel})`,
      'Matches',
      'Runs',
      'Wickets',
      'Strike Rate',
      'Economy',
    ]
      .map(csvEscape)
      .join(','),
  ];

  if (m.sortedPlayers.length === 0) {
    rows.push(['-', 'No players bought yet', '-', '-', '-', 0, 0, 0, 0, 0, 0, 0].join(','));
  } else {
    m.sortedPlayers.forEach((player, idx) => {
      rows.push(
        [
          idx + 1,
          csvEscape(player.name),
          csvEscape(player.category ?? 'Boys'),
          csvEscape(player.role),
          csvEscape(player.tier),
          player.basePrice ?? 0,
          player.soldPrice ?? 0,
          player.stats?.matches ?? 0,
          player.stats?.runs ?? 0,
          player.stats?.wickets ?? 0,
          player.stats?.strikeRate ?? 0,
          player.stats?.economy ?? 0,
        ].join(',')
      );
    });
  }

  rows.push(
    [
      '',
      csvEscape(`TOTAL (${m.sortedPlayers.length} Bought)`),
      csvEscape(`Boys: ${m.boysCount}/${m.boysTarget}`),
      csvEscape(`Girls: ${m.girlsCount}/${m.girlsTarget}`),
      '',
      m.totalBasePrice,
      m.usedAmount,
      '',
      '',
      '',
      '',
      '',
    ].join(',')
  );

  return rows.join('\r\n');
}

export async function exportCaptainSquadExcel(input: CaptainSquadExportInput): Promise<string> {
  const XLSX = await import('xlsx');
  const m = buildCaptainSquadReportModel(input);
  const wb = XLSX.utils.book_new();

  const headerRows: unknown[][] = [
    [`${m.eventName} — Final Bought Players Report`],
    [`Team: ${m.teamName} (${m.teamCode})`, `Captain: ${m.captainName}`, `Status: ${m.squadStatus}`],
    [
      'Total Budget:',
      m.totalPurse,
      'Total Spent:',
      m.usedAmount,
      'Remaining Purse:',
      m.remainingPurse,
      'Required Reserve:',
      m.reserveBalance,
    ],
    [],
    [
      'Sr',
      'Player Name',
      'Category',
      'Role',
      'Set / Tier',
      `Base Price (${m.currencyLabel})`,
      `Sold Price (${m.currencyLabel})`,
      'Matches',
      'Runs',
      'Wickets',
      'Strike Rate',
      'Economy',
    ],
  ];

  const firstDataRow = headerRows.length + 1;
  if (m.sortedPlayers.length === 0) {
    headerRows.push(['-', 'No players bought yet', '-', '-', '-', 0, 0, 0, 0, 0, 0, 0]);
  } else {
    m.sortedPlayers.forEach((p, idx) => {
      headerRows.push([
        idx + 1,
        p.name,
        p.category ?? 'Boys',
        p.role,
        p.tier,
        p.basePrice ?? 0,
        p.soldPrice ?? 0,
        p.stats?.matches ?? 0,
        p.stats?.runs ?? 0,
        p.stats?.wickets ?? 0,
        p.stats?.strikeRate ?? 0,
        p.stats?.economy ?? 0,
      ]);
    });
  }
  const lastDataRow = headerRows.length;
  const soldSumFormula =
    m.sortedPlayers.length > 0
      ? { t: 'n', f: `SUM(G${firstDataRow}:G${lastDataRow})`, v: m.usedAmount }
      : 0;
  const baseSumFormula =
    m.sortedPlayers.length > 0
      ? { t: 'n', f: `SUM(F${firstDataRow}:F${lastDataRow})`, v: m.totalBasePrice }
      : 0;

  headerRows.push([
    '',
    `TOTAL (${m.sortedPlayers.length} Bought Players)`,
    `Boys: ${m.boysCount}/${m.boysTarget}`,
    `Girls: ${m.girlsCount}/${m.girlsTarget}`,
    '',
    baseSumFormula,
    soldSumFormula,
  ]);

  const wsSquad = XLSX.utils.aoa_to_sheet(headerRows);
  wsSquad['!cols'] = [
    { wch: 6 },
    { wch: 24 },
    { wch: 11 },
    { wch: 14 },
    { wch: 12 },
    { wch: 16 },
    { wch: 16 },
    { wch: 9 },
    { wch: 9 },
    { wch: 9 },
    { wch: 12 },
    { wch: 10 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSquad, 'Final Bought Players');

  const summaryRows: unknown[][] = [
    ['KPFS Team Purse & Squad Quota Summary'],
    ['Team Name', m.teamName],
    ['Team Code', m.teamCode],
    ['Captain', m.captainName],
    ['Email', m.captainEmail],
    ['Squad Status', m.squadStatus],
    [],
    ['Purse Ledger', `Amount (${m.currencyLabel})`],
    ['Total Budget', m.totalPurse],
    ['Total Spent', m.usedAmount],
    ['Remaining Purse', m.remainingPurse],
    ['Required Slot Reserve', m.reserveBalance],
    ['Spendable Balance Above Reserve', m.availableBalance],
    [],
    ['Category Quota', 'Bought', 'Target Slots', 'Remaining Slots'],
    ['Boys', m.boysCount, m.boysTarget, m.boysLeft],
    ['Girls', m.girlsCount, m.girlsTarget, m.girlsLeft],
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [{ wch: 30 }, { wch: 18 }, { wch: 14 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Team Summary');

  const fileName = `${sanitizeExportFilename(m.teamName)}-final-bought-players.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}
