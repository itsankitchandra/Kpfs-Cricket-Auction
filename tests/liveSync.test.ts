import test from 'node:test';
import assert from 'node:assert/strict';
import { compareStage, isTeamUnchanged, nextPollAction } from '../src/utils/liveSync.ts';
import type { AuctionPublicState, Profile, PublicTeamSummary } from '../src/types/auction.ts';

const stage = (patch: Partial<AuctionPublicState> = {}): AuctionPublicState => ({
  activePlayerId: 'p1',
  status: 'live',
  currentBid: 5000,
  bidCount: 0,
  roundStartedAt: '2026-12-24T07:00:00.123456+00:00',
  roundEndsAt: null,
  pausedRemainingSeconds: null,
  rouletteSpinId: null,
  roulettePlayerId: null,
  roulettePocketColor: null,
  rouletteSlots: [],
  rouletteStartedAt: null,
  rouletteOpen: false,
  rouletteCueAt: null,
  highestBidderId: null,
  highestBidderName: null,
  highestBidderTeam: null,
  highestBidderColor: null,
  ...patch,
});

const slot = (id: string, pocketColor: 'red' | 'black' = 'red') => ({
  id,
  name: id,
  role: 'Batter' as const,
  tier: 'Set 1',
  basePrice: 5000,
  matches: 0,
  runs: 0,
  wickets: 0,
  pocketNumber: 1,
  pocketColor,
});

test('compareStage treats a new or undone bid as a bid, not a stage change', () => {
  const before = stage();
  assert.equal(compareStage(before, stage()), 'none');
  assert.equal(
    compareStage(before, stage({ currentBid: 6000, bidCount: 1, highestBidderId: 'c1', highestBidderName: 'Asha' })),
    'bid'
  );
  assert.equal(compareStage(stage({ currentBid: 6000, bidCount: 1 }), before), 'bid');
  assert.equal(compareStage(before, stage({ roundEndsAt: '2026-12-24T07:00:30+00:00' })), 'bid');
});

test('compareStage reports a new player, verdict, pause or spin as a stage change', () => {
  const before = stage();
  assert.equal(compareStage(before, stage({ activePlayerId: 'p2' })), 'stage');
  assert.equal(compareStage(before, stage({ status: 'sold' })), 'stage');
  assert.equal(compareStage(before, stage({ status: 'paused', pausedRemainingSeconds: 12 })), 'stage');
  assert.equal(compareStage(before, stage({ rouletteOpen: true })), 'stage');
  assert.equal(compareStage(before, stage({ rouletteSpinId: 'spin-1' })), 'stage');
  assert.equal(compareStage(before, stage({ rouletteCueAt: '2026-12-24T07:01:00+00:00' })), 'stage');
  assert.equal(compareStage(before, stage({ rouletteSlots: [slot('p1')] })), 'stage');
  assert.equal(
    compareStage(stage({ rouletteSlots: [slot('p1')] }), stage({ rouletteSlots: [slot('p1', 'black')] })),
    'stage'
  );
});

test('compareStage ignores the different timestamp formats of Realtime and REST', () => {
  const rest = stage({
    roundStartedAt: '2026-12-24T07:00:00.123456+00:00',
    rouletteStartedAt: '2026-12-24T06:59:00+00:00',
  });
  const realtime = stage({
    roundStartedAt: '2026-12-24 07:00:00.123456+00',
    rouletteStartedAt: '2026-12-24T12:29:00+05:30',
  });
  assert.equal(compareStage(rest, realtime), 'none');
  // A missing optional flag is the same as false.
  assert.equal(compareStage(stage({ rouletteOpen: undefined }), stage({ rouletteOpen: false })), 'none');
});

test('nextPollAction polls lightly while Realtime is connected and faster when it is not', () => {
  const run = (connected: boolean, fullEvery?: number) =>
    Array.from({ length: 30 }, (_, i) => nextPollAction(i + 1, connected, fullEvery));

  const online = run(true);
  assert.equal(online.filter((a) => a === 'full').length, 2);
  assert.equal(online.filter((a) => a === 'live').length, 14);
  assert.equal(online[14], 'full');
  assert.equal(online[0], null);
  assert.equal(online[1], 'live');

  const offline = run(false);
  assert.equal(offline.filter((a) => a === 'full').length, 6);
  assert.equal(offline.filter((a) => a === 'live').length, 24);

  assert.equal(run(true, 5).filter((a) => a === 'full').length, 6);
  assert.deepEqual(run(false, 2).slice(0, 4), ['live', 'full', 'live', 'full']);
});

test('isTeamUnchanged skips presence heartbeats but not real team changes', () => {
  const teams: PublicTeamSummary[] = [
    {
      id: 'c1',
      teamName: 'FinTech Falcons',
      teamCode: 'FINT',
      teamColor: '#0EA5E9',
      teamLogoUrl: 'data:image/png;base64,AAAA',
      captainName: 'Mahesh',
      totalPurse: 300000,
      remainingPurse: 250000,
      squadCount: 2,
    },
  ];
  const profile = (patch: Partial<Profile> = {}): Profile => ({
    id: 'c1',
    email: 'mahesh@example.com',
    displayName: 'Mahesh',
    teamName: 'FinTech Falcons',
    teamCode: 'FINT',
    teamColor: '#0EA5E9',
    role: 'user',
    approved: true,
    totalPurse: 300000,
    remainingPurse: 250000,
    ...patch,
  });

  // A heartbeat arrives without the logo and with nothing else changed.
  assert.equal(isTeamUnchanged(teams, profile()), true);
  assert.equal(isTeamUnchanged(teams, profile({ remainingPurse: 240000 })), false);
  assert.equal(isTeamUnchanged(teams, profile({ teamName: 'Falcons' })), false);
  assert.equal(isTeamUnchanged(teams, profile({ approved: false })), false);
  // A newly approved captain is not listed yet; an admin never is.
  assert.equal(isTeamUnchanged(teams, profile({ id: 'c2' })), false);
  assert.equal(isTeamUnchanged(teams, profile({ id: 'a1', role: 'admin' })), true);
  // Snapshots use an empty code where profiles fall back to TEAM.
  assert.equal(isTeamUnchanged([{ ...teams[0], teamCode: '' }], profile({ teamCode: 'TEAM' })), true);
});
