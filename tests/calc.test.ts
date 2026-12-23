import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addPurchase,
  calculateTeamBudget,
  createBudgetConfig,
  DEFAULT_BUDGET_CONFIG,
  deletePurchase,
  editPurchase,
  type Purchase,
  type Team,
} from '../src/utils/calc.ts';

function makeTeam(id = 'team_1', name = 'Team Alpha', budget = DEFAULT_BUDGET_CONFIG.teamBudget): Team {
  return { id, name, budget };
}

test('empty team calculates initial reserves, balance = 300000 - 45000 = 255000, and max bids', () => {
  const team = makeTeam();
  const summary = calculateTeamBudget(team, [], DEFAULT_BUDGET_CONFIG);

  assert.equal(summary.teamBudget, 300000);
  assert.equal(summary.usedAmount, 0);
  assert.equal(summary.boughtCount.Boys, 0);
  assert.equal(summary.boughtCount.Girls, 0);
  assert.equal(summary.initialReserve.Boys, 35000);
  assert.equal(summary.initialReserve.Girls, 10000);
  assert.equal(summary.releasedReserve.Boys, 0);
  assert.equal(summary.releasedReserve.Girls, 0);
  assert.equal(summary.remainingReserve.Boys, 35000);
  assert.equal(summary.remainingReserve.Girls, 10000);
  assert.equal(summary.requiredReserve, 45000);
  assert.equal(summary.balance, 255000);
  assert.equal(summary.maxBidNextPlayer.Boys, 260000);
  assert.equal(summary.maxBidNextPlayer.Girls, 257500);
  assert.equal(summary.isSquadComplete, false);
  assert.equal(summary.hasNegativeBalance, false);
});

test('worked example: Raju 35k Boys, Priya 6k Girls, Amit 23k Boys, Vikas 20k Boys', () => {
  const team = makeTeam();
  let purchases: Purchase[] = [];

  const steps: Array<{ type: 'Boys' | 'Girls'; playerName: string; price: number }> = [
    { type: 'Boys', playerName: 'Raju', price: 35000 },
    { type: 'Girls', playerName: 'Priya', price: 6000 },
    { type: 'Boys', playerName: 'Amit', price: 23000 },
    { type: 'Boys', playerName: 'Vikas', price: 20000 },
  ];

  for (const step of steps) {
    const res = addPurchase(team, purchases, step, DEFAULT_BUDGET_CONFIG);
    assert.equal(res.ok, true, res.ok ? '' : res.error);
    if (res.ok) purchases = res.purchases;
  }

  const summary = calculateTeamBudget(team, purchases, DEFAULT_BUDGET_CONFIG);
  assert.equal(summary.usedAmount, 84000);
  assert.equal(summary.boughtCount.Boys, 3);
  assert.equal(summary.boughtCount.Girls, 1);
  assert.equal(summary.releasedReserve.Boys, 15000);
  assert.equal(summary.releasedReserve.Girls, 2500);
  assert.equal(summary.remainingReserve.Boys, 20000);
  assert.equal(summary.remainingReserve.Girls, 7500);
  assert.equal(summary.requiredReserve, 27500);
  assert.equal(summary.balance, 188500);
  assert.equal(summary.maxBidNextPlayer.Boys, 193500);
  assert.equal(summary.maxBidNextPlayer.Girls, 191000);
  assert.equal(summary.isSquadComplete, false);
});

test('full squad (7 Boys + 4 Girls) marks complete, sets max bid to 0, and blocks 12th player', () => {
  const team = makeTeam();
  let purchases: Purchase[] = [];

  for (let i = 1; i <= 7; i += 1) {
    const res = addPurchase(team, purchases, {
      type: 'Boys',
      playerName: `Boy ${i}`,
      price: 5000,
    });
    assert.equal(res.ok, true);
    if (res.ok) purchases = res.purchases;
  }

  for (let i = 1; i <= 4; i += 1) {
    const res = addPurchase(team, purchases, {
      type: 'Girls',
      playerName: `Girl ${i}`,
      price: 2500,
    });
    assert.equal(res.ok, true);
    if (res.ok) purchases = res.purchases;
  }

  const summary = calculateTeamBudget(team, purchases, DEFAULT_BUDGET_CONFIG);
  assert.equal(summary.totalBought, 11);
  assert.equal(summary.usedAmount, 45000);
  assert.equal(summary.requiredReserve, 0);
  assert.equal(summary.balance, 255000);
  assert.equal(summary.maxBidNextPlayer.Boys, 0);
  assert.equal(summary.maxBidNextPlayer.Girls, 0);
  assert.equal(summary.categories.Boys.isFull, true);
  assert.equal(summary.categories.Girls.isFull, true);
  assert.equal(summary.isSquadComplete, true);

  // Attempting 12th player overall
  const extra = addPurchase(team, purchases, {
    type: 'Boys',
    playerName: 'Boy 12th',
    price: 5000,
  });
  assert.equal(extra.ok, false);
  if (!extra.ok) {
    assert.match(extra.error, /Squad limit reached/i);
  }
});

test('over-limit attempts block 8th Boy and 5th Girl individually', () => {
  const team = makeTeam();

  // Fill 7 Boys (Girls still open) -> 8th Boy must be blocked
  let boyPurchases: Purchase[] = [];
  for (let i = 1; i <= 7; i += 1) {
    const res = addPurchase(team, boyPurchases, {
      type: 'Boys',
      playerName: `Boy ${i}`,
      price: 5000,
    });
    assert.equal(res.ok, true);
    if (res.ok) boyPurchases = res.purchases;
  }

  const eighthBoy = addPurchase(team, boyPurchases, {
    type: 'Boys',
    playerName: 'Boy 8',
    price: 5000,
  });
  assert.equal(eighthBoy.ok, false);
  if (!eighthBoy.ok) {
    assert.match(eighthBoy.error, /Boys slots are full \(7\/7\)/i);
  }

  // Fill 4 Girls (Boys still open) -> 5th Girl must be blocked
  let girlPurchases: Purchase[] = [];
  for (let i = 1; i <= 4; i += 1) {
    const res = addPurchase(team, girlPurchases, {
      type: 'Girls',
      playerName: `Girl ${i}`,
      price: 2500,
    });
    assert.equal(res.ok, true);
    if (res.ok) girlPurchases = res.purchases;
  }

  const fifthGirl = addPurchase(team, girlPurchases, {
    type: 'Girls',
    playerName: 'Girl 5',
    price: 2500,
  });
  assert.equal(fifthGirl.ok, false);
  if (!fifthGirl.ok) {
    assert.match(fifthGirl.error, /Girls slots are full \(4\/4\)/i);
  }
});

test('blocks price below base price and shows allowed range', () => {
  const team = makeTeam();

  const lowBoy = addPurchase(team, [], {
    type: 'Boys',
    playerName: 'Rohan',
    price: 4999,
  });
  assert.equal(lowBoy.ok, false);
  if (!lowBoy.ok) {
    assert.deepEqual(lowBoy.allowedRange, { min: 5000, max: 260000 });
    assert.match(lowBoy.error, /below Boys base price/i);
  }

  const lowGirl = addPurchase(team, [], {
    type: 'Girls',
    playerName: 'Sneha',
    price: 2000,
  });
  assert.equal(lowGirl.ok, false);
  if (!lowGirl.ok) {
    assert.deepEqual(lowGirl.allowedRange, { min: 2500, max: 257500 });
    assert.match(lowGirl.error, /below Girls base price/i);
  }

  const nonPositive = addPurchase(team, [], {
    type: 'Boys',
    playerName: 'Zero',
    price: 0,
  });
  assert.equal(nonPositive.ok, false);
  if (!nonPositive.ok) {
    assert.match(nonPositive.error, /positive number/i);
  }
});

test('blocks price above max bid (would make balance negative) and shows allowed range', () => {
  const team = makeTeam();
  // On empty team, maxBidNextPlayer.Boys = 260000; 260001 must fail
  const tooHigh = addPurchase(team, [], {
    type: 'Boys',
    playerName: 'Expensive Player',
    price: 260001,
  });
  assert.equal(tooHigh.ok, false);
  if (!tooHigh.ok) {
    assert.deepEqual(tooHigh.allowedRange, { min: 5000, max: 260000 });
    assert.match(tooHigh.error, /exceeds max allowed bid/i);
  }

  // Exact boundary (260000) succeeds and leaves balance = 0 (reserves intact for remaining 10 slots!)
  const exactMax = addPurchase(team, [], {
    type: 'Boys',
    playerName: 'Marquee Player',
    price: 260000,
  });
  assert.equal(exactMax.ok, true);
  if (exactMax.ok) {
    assert.equal(exactMax.summary.balance, 0);
    assert.equal(exactMax.summary.requiredReserve, 40000); // 6*5000 + 4*2500
    assert.equal(exactMax.summary.maxBidNextPlayer.Boys, 5000);
    assert.equal(exactMax.summary.maxBidNextPlayer.Girls, 2500);
  }
});

test('changed config dynamically recalculates reserves, max bids, and limits without hard-coding', () => {
  const customConfig = createBudgetConfig({
    teamBudget: 500000,
    categories: {
      Boys: { slots: 5, basePrice: 10000 },
      Girls: { slots: 3, basePrice: 5000 },
    },
  });
  assert.equal(customConfig.squadSize, 8);

  const team = makeTeam('team_c', 'Custom XI', customConfig.teamBudget);
  const emptySummary = calculateTeamBudget(team, [], customConfig);
  // initialReserve = 5*10000 + 3*5000 = 65000
  assert.equal(emptySummary.initialReserve.Boys, 50000);
  assert.equal(emptySummary.initialReserve.Girls, 15000);
  assert.equal(emptySummary.requiredReserve, 65000);
  assert.equal(emptySummary.balance, 435000);
  assert.equal(emptySummary.maxBidNextPlayer.Boys, 445000);
  assert.equal(emptySummary.maxBidNextPlayer.Girls, 440000);

  let purchases: Purchase[] = [];
  const p1 = addPurchase(
    team,
    purchases,
    { type: 'Boys', playerName: 'Aarav', price: 50000 },
    customConfig
  );
  assert.equal(p1.ok, true);
  if (p1.ok) purchases = p1.purchases;

  const p2 = addPurchase(
    team,
    purchases,
    { type: 'Girls', playerName: 'Diya', price: 20000 },
    customConfig
  );
  assert.equal(p2.ok, true);
  if (p2.ok) purchases = p2.purchases;

  const after = calculateTeamBudget(team, purchases, customConfig);
  // used = 70000; remaining Boys = 4*10000 = 40000; remaining Girls = 2*5000 = 10000; required = 50000
  // balance = 500000 - 70000 - 50000 = 380000
  assert.equal(after.usedAmount, 70000);
  assert.equal(after.requiredReserve, 50000);
  assert.equal(after.balance, 380000);
  assert.equal(after.maxBidNextPlayer.Boys, 390000);
  assert.equal(after.maxBidNextPlayer.Girls, 385000);
});

test('edit, delete, unique player names, and negative balance warning after budget change', () => {
  const team = makeTeam();
  let purchases: Purchase[] = [];

  const r1 = addPurchase(team, purchases, { type: 'Boys', playerName: 'Raju', price: 50000 });
  assert.equal(r1.ok, true);
  if (r1.ok) purchases = r1.purchases;

  // Duplicate name (case-insensitive) blocked
  const dup = addPurchase(team, purchases, { type: 'Boys', playerName: ' raju ', price: 10000 });
  assert.equal(dup.ok, false);
  if (!dup.ok) assert.match(dup.error, /already in/i);

  // Edit purchase #1 to valid amount
  const edited = editPurchase(team, purchases, 1, {
    type: 'Boys',
    playerName: 'Raju Sharma',
    price: 40000,
  });
  assert.equal(edited.ok, true);
  if (edited.ok) {
    purchases = edited.purchases;
    assert.equal(edited.summary.usedAmount, 40000);
  }

  // Delete purchase #1 restores empty reserves
  const deleted = deletePurchase(team, purchases, 1);
  assert.equal(deleted.purchases.length, 0);
  assert.equal(deleted.summary.balance, 255000);

  // Negative balance warning when existing purchases exceed reduced budget
  const shrunkTeam = makeTeam('t_neg', 'Tight Budget', 80000);
  const prePurchases: Purchase[] = [
    { sr: 1, teamId: 't_neg', type: 'Boys', playerName: 'Big Buy', price: 60000 },
  ];
  const negSummary = calculateTeamBudget(shrunkTeam, prePurchases, DEFAULT_BUDGET_CONFIG);
  // requiredReserve = 6*5000 + 4*2500 = 40000; balance = 80000 - 60000 - 40000 = -20000
  assert.equal(negSummary.balance, -20000);
  assert.equal(negSummary.hasNegativeBalance, true);
  assert.ok(negSummary.violations.some((v) => /Negative balance/i.test(v)));
});
