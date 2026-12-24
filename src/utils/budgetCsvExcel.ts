import {
  addPurchase,
  BudgetConfig,
  calculateTeamBudget,
  PlayerCategory,
  Purchase,
  Team,
} from './calc';

function csvEscape(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generateBudgetCsv(teams: Team[], purchases: Purchase[], config: BudgetConfig): string {
  const lines: string[] = ['Team,Sr,Type,Player Name,Price'];
  for (const team of teams) {
    const teamPurchases = purchases.filter((p) => p.teamId === team.id);
    for (const row of teamPurchases) {
      lines.push(
        [
          csvEscape(team.name),
          row.sr,
          row.type,
          csvEscape(row.playerName),
          row.price,
        ].join(',')
      );
    }
    const summary = calculateTeamBudget(team, purchases, config);
    lines.push([csvEscape(team.name), '', 'TOTAL', `${summary.totalBought} Players`, summary.usedAmount].join(','));
  }
  return lines.join('\r\n');
}

export async function exportBudgetToExcel(
  teams: Team[],
  purchases: Purchase[],
  config: BudgetConfig,
  fileName = 'kpfs-budget-calculator.xlsx'
): Promise<void> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();

  // Sheet 1: Overview of all teams
  const overviewRows: (string | number | Record<string, unknown>)[][] = [
    ['KPFS Auction Budget & Category Reserve Overview'],
    [
      'Team',
      'Budget',
      'Used Amount',
      'Required Reserve',
      'Balance',
      `Boys (${config.categories.Boys.slots})`,
      `Girls (${config.categories.Girls.slots})`,
      'Max Bid Boy',
      'Max Bid Girl',
      'Status',
    ],
  ];

  for (const team of teams) {
    const s = calculateTeamBudget(team, purchases, config);
    const status = s.hasNegativeBalance
      ? 'OVER BUDGET WARNING'
      : s.isSquadComplete
        ? 'SQUAD COMPLETE'
        : 'IN PROGRESS';
    overviewRows.push([
      team.name,
      s.teamBudget,
      s.usedAmount,
      s.requiredReserve,
      s.balance,
      `${s.boughtCount.Boys}/${s.categories.Boys.slots}`,
      `${s.boughtCount.Girls}/${s.categories.Girls.slots}`,
      s.categories.Boys.isFull ? 'Not allowed' : s.maxBidNextPlayer.Boys,
      s.categories.Girls.isFull ? 'Not allowed' : s.maxBidNextPlayer.Girls,
      status,
    ]);
  }

  const overviewSheet = XLSX.utils.aoa_to_sheet(overviewRows as unknown[][]);
  overviewSheet['!cols'] = [
    { wch: 22 },
    { wch: 14 },
    { wch: 14 },
    { wch: 16 },
    { wch: 14 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 14 },
    { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(wb, overviewSheet, 'All Teams Summary');

  // Individual sheet per team with Category Table + All-Row Purchases + Dynamic SUM formula
  const usedSheetNames = new Set<string>(['All Teams Summary']);
  for (const team of teams) {
    const s = calculateTeamBudget(team, purchases, config);
    const teamPurchases = purchases.filter((p) => p.teamId === team.id);

    const rows: unknown[][] = [
      [`Team: ${team.name}`, 'Budget:', s.teamBudget, 'Balance:', s.balance],
      ['Used Amount:', s.usedAmount, 'Required Reserve:', s.requiredReserve, s.isSquadComplete ? 'Squad Complete' : ''],
      [],
      ['Category', 'Slots', 'Base Price', 'Initial Reserve', 'Bought', 'Released Reserve', 'Remaining Reserve'],
      [
        'Boys',
        s.categories.Boys.slots,
        s.categories.Boys.basePrice,
        s.categories.Boys.initialReserve,
        s.categories.Boys.boughtCount,
        s.categories.Boys.releasedReserve,
        s.categories.Boys.remainingReserve,
      ],
      [
        'Girls',
        s.categories.Girls.slots,
        s.categories.Girls.basePrice,
        s.categories.Girls.initialReserve,
        s.categories.Girls.boughtCount,
        s.categories.Girls.releasedReserve,
        s.categories.Girls.remainingReserve,
      ],
      [],
      ['Sr', 'Type', 'Player Name', 'Price'],
    ];

    const firstDataRowIdx = rows.length + 1; // 1-indexed Excel row for first purchase
    for (const p of teamPurchases) {
      rows.push([p.sr, p.type, p.playerName, p.price]);
    }
    const lastDataRowIdx = rows.length;

    const totalFormula =
      teamPurchases.length > 0 ? { t: 'n', f: `SUM(D${firstDataRowIdx}:D${lastDataRowIdx})`, v: s.usedAmount } : 0;
    rows.push(['', '', 'TOTAL (All Rows)', totalFormula]);

    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [
      { wch: 16 },
      { wch: 14 },
      { wch: 26 },
      { wch: 16 },
      { wch: 14 },
      { wch: 18 },
      { wch: 18 },
    ];

    let baseName = (team.name || 'Team').replace(/[\\/?*[\]:]/g, '').slice(0, 28) || 'Team';
    let finalName = baseName;
    let counter = 2;
    while (usedSheetNames.has(finalName)) {
      finalName = `${baseName.slice(0, 25)}_${counter}`;
      counter += 1;
    }
    usedSheetNames.add(finalName);
    XLSX.utils.book_append_sheet(wb, ws, finalName);
  }

  XLSX.writeFile(wb, fileName);
}

export interface CsvImportSummary {
  addedCount: number;
  createdTeams: Team[];
  nextTeams: Team[];
  nextPurchases: Purchase[];
  errors: string[];
}

export async function importPurchasesFromCsvFile(params: {
  file: File;
  activeTeam: Team;
  teams: Team[];
  existingPurchases: Purchase[];
  config: BudgetConfig;
}): Promise<CsvImportSummary> {
  const { file, activeTeam, teams, existingPurchases, config } = params;
  const [{ default: Papa }, text] = await Promise.all([import('papaparse'), file.text()]);
  const parsed = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: true,
  });

  if (parsed.errors.length > 0 && parsed.data.length === 0) {
    return {
      addedCount: 0,
      createdTeams: [],
      nextTeams: teams,
      nextPurchases: existingPurchases,
      errors: [parsed.errors[0]?.message || 'Unable to parse CSV file.'],
    };
  }

  let workingTeams = [...teams];
  const createdTeams: Team[] = [];
  let workingPurchases = [...existingPurchases];
  const errors: string[] = [];
  let addedCount = 0;

  const getField = (row: Record<string, string>, keys: string[]): string => {
    const entries = Object.entries(row);
    for (const key of keys) {
      const match = entries.find(([k]) => k.trim().toLowerCase() === key.toLowerCase());
      if (match && match[1] !== undefined) return String(match[1]).trim();
    }
    return '';
  };

  parsed.data.forEach((row, index) => {
    const rowNum = index + 2;
    const typeRaw = getField(row, ['Type', 'Category', 'Gender']);
    const nameRaw = getField(row, ['Player Name', 'Name', 'Player', 'PlayerName']);
    const priceRaw = getField(row, ['Price', 'Amount', 'Sold Price', 'Bid']);
    const teamRaw = getField(row, ['Team', 'Team Name', 'Captain']);

    // Ignore exported TOTAL summary rows gracefully
    if (
      typeRaw.toUpperCase() === 'TOTAL' ||
      nameRaw.toUpperCase() === 'TOTAL' ||
      nameRaw.toUpperCase().startsWith('TOTAL ')
    ) {
      return;
    }

    const normalizedType: PlayerCategory | null =
      /^boys?$/i.test(typeRaw) || /^m(ale)?$/i.test(typeRaw)
        ? 'Boys'
        : /^girls?$/i.test(typeRaw) || /^f(emale)?$/i.test(typeRaw)
          ? 'Girls'
          : null;

    if (!normalizedType) {
      errors.push(`Row ${rowNum}: invalid Type "${typeRaw}" (must be Boys or Girls).`);
      return;
    }

    const cleanPrice = Number(priceRaw.replace(/[₹,\s]/g, ''));
    let targetTeam = activeTeam;

    if (teamRaw) {
      const existingTeam = workingTeams.find(
        (t) => t.name.trim().toLowerCase() === teamRaw.toLowerCase()
      );
      if (existingTeam) {
        targetTeam = existingTeam;
      } else {
        const newTeam: Team = {
          id: `team_${Date.now()}_${workingTeams.length + 1}`,
          name: teamRaw,
          budget: config.teamBudget,
        };
        workingTeams = [...workingTeams, newTeam];
        createdTeams.push(newTeam);
        targetTeam = newTeam;
      }
    }

    const res = addPurchase(
      targetTeam,
      workingPurchases,
      {
        type: normalizedType,
        playerName: nameRaw,
        price: cleanPrice,
      },
      config
    );

    if (!res.ok) {
      errors.push(`Row ${rowNum} (${nameRaw || 'Unnamed'}): ${res.error}`);
      return;
    }

    workingPurchases = res.purchases;
    addedCount += 1;
  });

  return {
    addedCount,
    createdTeams,
    nextTeams: workingTeams,
    nextPurchases: workingPurchases,
    errors,
  };
}
