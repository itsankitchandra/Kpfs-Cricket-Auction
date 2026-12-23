import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { PlayerRole } from '../types/auction';

export interface ParsedCaptainGroup {
  captainName: string;
  email: string;
  username: string;
  password: string;
  teamName: string;
  startingPurse: number;
  playerNames: string[];
  errors: string[];
}

export interface ParsedInvitedPlayer {
  playerName: string;
  email: string;
  role: PlayerRole;
  tier: string;
  errors: string[];
}

export interface ParsedRosterWorkbook {
  captains: ParsedCaptainGroup[];
  players: ParsedInvitedPlayer[];
}

function makeUsername(captainName: string, email: string): string {
  const fromName = captainName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
  if (fromName.length >= 3) return fromName;
  return (email.split('@')[0] || 'captain').toLowerCase().replace(/[^a-z0-9._-]/g, '');
}

function makePassword(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `Kpfs@${num}`;
}

function splitPlayersCell(raw: unknown): string[] {
  const text = String(raw ?? '').trim();
  if (!text) return [];
  return text
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function normalizeRole(raw: unknown): PlayerRole {
  const val = String(raw ?? '').trim().toLowerCase();
  if (val.includes('none')) return 'None of This';
  if (val.includes('bowl')) return 'Bowler';
  if (val.includes('all')) return 'All-Rounder';
  if (val.includes('keep') || val === 'wk') return 'Wicketkeeper';
  return 'Batter';
}

function extractCaptainSheetRows(
  rowsMatrix: unknown[][],
  defaultPurse = 300000
): ParsedCaptainGroup[] {
  if (rowsMatrix.length === 0) return [];

  const firstRow = rowsMatrix[0].map((c) => String(c ?? '').trim().toLowerCase());
  const looksLikeHeader =
    firstRow.some((c) => c.includes('captain') || c.includes('name')) &&
    firstRow.some((c) => c.includes('email') || c.includes('mail'));

  const dataRows = looksLikeHeader ? rowsMatrix.slice(1) : rowsMatrix;

  let colCaptain = 0;
  let colEmail = 1;
  let colPlayer = 2;

  if (looksLikeHeader) {
    const idxCap = firstRow.findIndex((c) => c.includes('captain') || c === 'name');
    const idxMail = firstRow.findIndex((c) => c.includes('email') || c.includes('mail'));
    const idxPly = firstRow.findIndex((c) => c.includes('player') && !c.includes('email'));
    if (idxCap !== -1) colCaptain = idxCap;
    if (idxMail !== -1) colEmail = idxMail;
    if (idxPly !== -1) colPlayer = idxPly;
  }

  const grouped = new Map<string, ParsedCaptainGroup>();

  for (const row of dataRows) {
    const captainRaw = String(row[colCaptain] ?? '').trim();
    const emailRaw = String(row[colEmail] ?? '').trim().toLowerCase();
    const playersList = colPlayer < row.length ? splitPlayersCell(row[colPlayer]) : [];

    if (!captainRaw && !emailRaw && playersList.length === 0) continue;

    const key = emailRaw || captainRaw.toLowerCase();
    const existing = grouped.get(key);

    if (existing) {
      for (const p of playersList) {
        if (!existing.playerNames.some((x) => x.toLowerCase() === p.toLowerCase())) {
          existing.playerNames.push(p);
        }
      }
      continue;
    }

    const errors: string[] = [];
    if (!captainRaw) errors.push('Missing Captain Name');
    if (!emailRaw || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
      errors.push('Invalid Email');
    }

    grouped.set(key, {
      captainName: captainRaw || emailRaw.split('@')[0],
      email: emailRaw,
      username: makeUsername(captainRaw, emailRaw),
      password: makePassword(),
      teamName: captainRaw ? `${captainRaw} XI` : 'Captain XI',
      startingPurse: defaultPurse,
      playerNames: playersList,
      errors,
    });
  }

  return Array.from(grouped.values());
}

function extractPlayerSheetRows(rowsMatrix: unknown[][]): ParsedInvitedPlayer[] {
  if (rowsMatrix.length === 0) return [];

  const firstRow = rowsMatrix[0].map((c) => String(c ?? '').trim().toLowerCase());
  const looksLikeHeader =
    firstRow.some((c) => c.includes('player') || c.includes('name')) &&
    firstRow.some((c) => c.includes('email') || c.includes('mail'));

  const dataRows = looksLikeHeader ? rowsMatrix.slice(1) : rowsMatrix;

  let colName = 0;
  let colEmail = 1;
  let colRole = -1;
  let colTier = -1;

  if (looksLikeHeader) {
    const idxName = firstRow.findIndex(
      (c) => (c.includes('player') && !c.includes('email') && !c.includes('mail')) || c === 'name'
    );
    const idxMail = firstRow.findIndex((c) => c.includes('email') || c.includes('mail'));
    const idxRole = firstRow.findIndex((c) => c.includes('role'));
    const idxTier = firstRow.findIndex((c) => c.includes('tier') || c.includes('set'));
    if (idxName !== -1) colName = idxName;
    if (idxMail !== -1) colEmail = idxMail;
    colRole = idxRole;
    colTier = idxTier;
  }

  const seenEmail = new Set<string>();
  const players: ParsedInvitedPlayer[] = [];

  for (const row of dataRows) {
    const nameRaw = String(row[colName] ?? '').trim();
    const emailRaw = String(row[colEmail] ?? '').trim().toLowerCase();
    if (!nameRaw && !emailRaw) continue;

    if (emailRaw && seenEmail.has(emailRaw)) continue;
    if (emailRaw) seenEmail.add(emailRaw);

    const errors: string[] = [];
    if (!nameRaw) errors.push('Missing Player Name');
    if (!emailRaw || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
      errors.push('Invalid Player Email');
    }

    players.push({
      playerName: nameRaw || emailRaw.split('@')[0],
      email: emailRaw,
      role: colRole !== -1 ? normalizeRole(row[colRole]) : 'Batter',
      tier: colTier !== -1 && String(row[colTier] ?? '').trim() ? String(row[colTier]).trim() : 'Set 1',
      errors,
    });
  }

  return players;
}

export async function parseRosterExcelFile(
  file: File,
  defaultPurse = 300000
): Promise<ParsedRosterWorkbook> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';

  if (ext === 'xlsx' || ext === 'xls') {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });

    const captainSheetName =
      workbook.SheetNames.find((n) => /captain/i.test(n)) || workbook.SheetNames[0];
    const playerSheetName =
      workbook.SheetNames.find((n) => /player/i.test(n) && n !== captainSheetName) ||
      (workbook.SheetNames.length >= 2 ? workbook.SheetNames[1] : undefined);

    const captains = captainSheetName
      ? extractCaptainSheetRows(
          XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[captainSheetName], {
            header: 1,
            defval: '',
          }),
          defaultPurse
        )
      : [];

    const players = playerSheetName
      ? extractPlayerSheetRows(
          XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[playerSheetName], {
            header: 1,
            defval: '',
          })
        )
      : [];

    return { captains, players };
  }

  const text = await file.text();
  const parsed = Papa.parse<unknown[]>(text, {
    header: false,
    skipEmptyLines: true,
  });
  return {
    captains: extractCaptainSheetRows(parsed.data, defaultPurse),
    players: [],
  };
}

// Keep backwards compatibility helper
export async function parseCaptainExcelFile(file: File): Promise<ParsedCaptainGroup[]> {
  const { captains } = await parseRosterExcelFile(file);
  return captains;
}

/** Downloads a 2-Sheet XLSX Sample Workbook: Sheet 1 = Captain Details, Sheet 2 = Player Details */
export function downloadSampleRosterWorkbook(): void {
  const captainSheetRows = [
    ['Captain Name', 'Email'],
    ['Rohit Sharma', 'rohit.captain@kpfs.co.in'],
    ['MS Dhoni', 'ms.dhoni@kpfs.co.in'],
  ];

  const playerSheetRows = [
    ['Player Name', 'Player Email'],
    ['Virat Kohli', 'virat.player@kpfs.co.in'],
    ['Jasprit Bumrah', 'jasprit.player@kpfs.co.in'],
    ['Ravindra Jadeja', 'ravindra.player@kpfs.co.in'],
  ];

  const wb = XLSX.utils.book_new();
  const ws1 = XLSX.utils.aoa_to_sheet(captainSheetRows);
  const ws2 = XLSX.utils.aoa_to_sheet(playerSheetRows);
  ws1['!cols'] = [{ wch: 24 }, { wch: 32 }];
  ws2['!cols'] = [{ wch: 24 }, { wch: 32 }];

  XLSX.utils.book_append_sheet(wb, ws1, 'Captain Details');
  XLSX.utils.book_append_sheet(wb, ws2, 'Player Details');

  XLSX.writeFile(wb, 'sample-kpfs-2027-roster.xlsx');
}

export const SAMPLE_CAPTAINS_CSV = `Captain Name,Email
Rohit Sharma,rohit.captain@kpfs.co.in
MS Dhoni,ms.dhoni@kpfs.co.in`;
