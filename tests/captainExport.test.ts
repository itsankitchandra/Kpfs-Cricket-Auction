import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCaptainSquadReportModel,
  generateCaptainBoughtCsv,
  sanitizeExportFilename,
} from '../src/utils/captainExport.ts';
import type { AuctionSettings, Player, Profile } from '../src/types/auction.ts';

const MOCK_PROFILE: Profile = {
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
  remainingPurse: 216000,
};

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

const mkWonPlayer = (
  id: string,
  name: string,
  category: 'Boys' | 'Girls',
  role: Player['role'],
  basePrice: number,
  soldPrice: number
): Player => ({
  id,
  name,
  category,
  role,
  tier: 'Set 1',
  basePrice,
  soldPrice,
  status: 'sold',
  soldToUserId: MOCK_PROFILE.id,
  stats: { matches: 5, runs: 120, wickets: 3, strikeRate: 132.5, economy: 7.2 },
});

test('sanitizeExportFilename normalizes team names into clean file slugs', () => {
  assert.equal(sanitizeExportFilename('KPFS Challengers! #1'), 'kpfs-challengers-1');
  assert.equal(sanitizeExportFilename('   '), 'captain-squad');
});

test('buildCaptainSquadReportModel sorts bought players by sold price and computes exact purse & quota totals', () => {
  const wonPlayers = [
    mkWonPlayer('p1', 'Priya Singh', 'Girls', 'Bowler', 2500, 6000),
    mkWonPlayer('p2', 'Rohan Sharma', 'Boys', 'Batter', 5000, 50000),
    mkWonPlayer('p3', 'Amit Patel', 'Boys', 'All-Rounder', 5000, 28000),
  ];

  const model = buildCaptainSquadReportModel({
    profile: MOCK_PROFILE,
    settings: MOCK_SETTINGS,
    wonPlayers,
    boysCount: 2,
    girlsCount: 1,
    boysTarget: 7,
    girlsTarget: 4,
    reserveBalance: 32500,
    availableBalance: 183500,
  });

  assert.equal(model.sortedPlayers[0].name, 'Rohan Sharma');
  assert.equal(model.sortedPlayers[1].name, 'Amit Patel');
  assert.equal(model.sortedPlayers[2].name, 'Priya Singh');
  assert.equal(model.usedAmount, 84000);
  assert.equal(model.totalBasePrice, 12500);
  assert.equal(model.boysLeft, 5);
  assert.equal(model.girlsLeft, 3);
  assert.equal(model.squadStatus, 'In Progress');
});

test('generateCaptainBoughtCsv produces executive team summary, full player details, and TOTAL row', () => {
  const wonPlayers = [
    mkWonPlayer('p1', 'Rohan, Jr', 'Boys', 'Batter', 5000, 35000),
    mkWonPlayer('p2', 'Priya Sharma', 'Girls', 'All-Rounder', 2500, 12000),
  ];

  const csv = generateCaptainBoughtCsv({
    profile: MOCK_PROFILE,
    settings: MOCK_SETTINGS,
    wonPlayers,
    boysCount: 1,
    girlsCount: 1,
    boysTarget: 7,
    girlsTarget: 4,
    reserveBalance: 37500,
    availableBalance: 178500,
  });

  assert.match(csv, /KPFS - PREMIERE LEAGUE - SEASON 2/);
  assert.match(csv, /KPFS Challengers \(KC\)/);
  assert.match(csv, /"Rohan, Jr",Boys,Batter,Set 1,5000,35000/);
  assert.match(csv, /TOTAL \(2 Bought\),Boys: 1\/7,Girls: 1\/4,,7500,47000/);
});
