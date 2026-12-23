import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  buildPlayersPoolWorkbook,
  buildPlayersPoolWorkbookModel,
} from '../src/utils/playersExport.ts';
import type { AuctionSettings, Player, Profile } from '../src/types/auction.ts';

const MOCK_SETTINGS: AuctionSettings = {
  id: 1,
  auctionName: 'KPFS - PREMIERE LEAGUE - SEASON 2',
  currencyLabel: '₹',
  basePurse: 300000,
  minBidIncrement: 500,
  timerSeconds: 30,
  isPaused: false,
  sponsors: [],
  slabs: [],
  auctionOrderMode: 'random',
};

const MOCK_PROFILES: Profile[] = [
  {
    id: 'cap-1',
    email: 'vikas@kpfs.co.in',
    username: 'vikas',
    displayName: 'Vikas Yadav',
    teamName: 'KPFS Challengers',
    teamCode: 'KC',
    teamColor: '#0DC0E8',
    role: 'user',
    approved: true,
    totalPurse: 300000,
    remainingPurse: 265000,
  },
  {
    id: 'admin-1',
    email: 'admin@kpfs.co.in',
    displayName: 'Admin Host',
    teamName: 'Admin',
    teamCode: 'ADM',
    teamColor: '#FFFFFF',
    role: 'admin',
    approved: true,
    totalPurse: 0,
    remainingPurse: 0,
  },
];

const MOCK_PLAYERS: Player[] = [
  {
    id: 'p-1',
    name: 'Mahesh Waje',
    employeeId: 'KPFS-101',
    role: 'All-Rounder',
    category: 'Boys',
    tier: 'Set 1',
    basePrice: 5000,
    status: 'available',
    stats: { matches: 10, runs: 240, wickets: 8, strikeRate: 142.5, economy: 6.8 },
  },
  {
    id: 'p-2',
    name: 'Nidhi Sah',
    employeeId: 'KPFS-102',
    role: 'All-Rounder',
    category: 'Girls',
    tier: 'Set 1',
    basePrice: 2500,
    soldPrice: 12000,
    soldToUserId: 'cap-1',
    status: 'sold',
    stats: { matches: 8, runs: 190, wickets: 6, strikeRate: 128, economy: 6.4 },
  },
  {
    id: 'p-3',
    name: 'Rishabh Shah',
    role: 'Batter',
    category: 'Boys',
    tier: 'Set 2',
    basePrice: 5000,
    status: 'unsold',
    stats: { matches: 4, runs: 85, wickets: 0, strikeRate: 118, economy: 0 },
  },
];

test('buildPlayersPoolWorkbookModel summarizes counts, sold winners, and totals', () => {
  const model = buildPlayersPoolWorkbookModel({
    players: MOCK_PLAYERS,
    profiles: MOCK_PROFILES,
    settings: MOCK_SETTINGS,
    exportDateIso: '2026-12-23',
  });

  assert.equal(model.totalCount, 3);
  assert.equal(model.availableCount, 1);
  assert.equal(model.soldCount, 1);
  assert.equal(model.unsoldCount, 1);
  assert.equal(model.boysCount, 2);
  assert.equal(model.girlsCount, 1);
  assert.equal(model.totalBasePrice, 12500);
  assert.equal(model.totalSoldValue, 12000);
  assert.equal(model.fileName, 'kpfs-premiere-league-season-2-players-pool.xlsx');

  assert.equal(model.rows[0]?.employeeId, 'KPFS-101');
  assert.equal(model.rows[1]?.status, 'Sold');
  assert.equal(model.rows[1]?.winningTeam, 'KPFS Challengers');
  assert.equal(model.rows[1]?.captainName, 'Vikas Yadav');
  assert.equal(model.rows[2]?.employeeId, '-');
  assert.equal(model.rows[2]?.status, 'Unsold');

  assert.equal(model.teamSummaries.length, 1);
  assert.equal(model.teamSummaries[0]?.playersBought, 1);
  assert.equal(model.teamSummaries[0]?.girlsBought, 1);
  assert.equal(model.teamSummaries[0]?.totalSpent, 12000);
});

test('buildPlayersPoolWorkbook generates Players Pool and Summary sheets with formulas', () => {
  const { workbook, model } = buildPlayersPoolWorkbook({
    players: MOCK_PLAYERS,
    profiles: MOCK_PROFILES,
    settings: MOCK_SETTINGS,
    scopeLabel: 'Selected Players (3)',
    fileSuffix: 'selected',
    exportDateIso: '2026-12-23',
  });

  assert.equal(model.fileName, 'kpfs-premiere-league-season-2-players-pool-selected.xlsx');
  assert.deepEqual(workbook.SheetNames, ['Players Pool', 'Summary']);

  const poolSheet = workbook.Sheets['Players Pool'];
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(poolSheet, { header: 1 });
  assert.equal(aoa[0]?.[0], 'KPFS - PREMIERE LEAGUE - SEASON 2 — Players Pool Export');
  assert.equal(aoa[3]?.[1], 'Player Name');
  assert.equal(aoa[3]?.[2], 'KPFS Employee ID');
  assert.equal(aoa[4]?.[1], 'Mahesh Waje');
  assert.equal(aoa[5]?.[9], 'KPFS Challengers');
  assert.equal(poolSheet['G8']?.f, 'SUM(G5:G7)');
  assert.equal(poolSheet['I8']?.f, 'SUM(I5:I7)');
});

test('buildPlayersPoolWorkbook handles empty player selection gracefully', () => {
  const { workbook } = buildPlayersPoolWorkbook({
    players: [],
    profiles: MOCK_PROFILES,
    settings: MOCK_SETTINGS,
    exportDateIso: '2026-12-23',
  });

  const poolSheet = workbook.Sheets['Players Pool'];
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(poolSheet, { header: 1 });
  assert.equal(aoa[4]?.[1], 'No players match export selection');
});
