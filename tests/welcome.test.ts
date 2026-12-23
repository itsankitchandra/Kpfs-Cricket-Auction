import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampWelcomeIntervalMinutes,
  clampWelcomeSpeed,
  createEventProfile,
  DEFAULT_EVENT_PROFILE,
  DEFAULT_ROULETTE_THEME,
  normalizeRouletteTheme,
  resolveConcreteWelcomeStyle,
  ROULETTE_THEME_IDS,
  WELCOME_THEME_IDS,
} from '../src/utils/welcomeConfig.ts';
import {
  FIXED_BATSMAN_NAME,
  mapAuctionPlayersToGroundRoster,
  reconcileGroundAssignments,
  rotateGroundPlayersRandomly,
} from '../src/utils/groundRoster.ts';
import type { Player } from '../src/types/auction.ts';

test('resolveConcreteWelcomeStyle cycles cleanly across all 10 Welcome themes in Auto mode', () => {
  assert.equal(WELCOME_THEME_IDS.length, 10);
  for (let idx = 0; idx < WELCOME_THEME_IDS.length; idx += 1) {
    const style = resolveConcreteWelcomeStyle({
      welcomeStyle: 'auto',
      welcomeAutoIndex: idx,
    });
    assert.equal(style, WELCOME_THEME_IDS[idx]);
  }
  // Wraps safely on out-of-range or negative index
  assert.equal(
    resolveConcreteWelcomeStyle({ welcomeStyle: 'auto', welcomeAutoIndex: 10 }),
    WELCOME_THEME_IDS[0]
  );
  assert.equal(
    resolveConcreteWelcomeStyle({ welcomeStyle: 'auto', welcomeAutoIndex: -1 }),
    WELCOME_THEME_IDS[9]
  );
});

test('resolveConcreteWelcomeStyle respects fixed style overrides and falls back safely', () => {
  assert.equal(resolveConcreteWelcomeStyle({ welcomeStyle: 'kinetic' }), 'kinetic');
  assert.equal(resolveConcreteWelcomeStyle({ welcomeStyle: 'victory' }), 'victory');
  assert.equal(
    resolveConcreteWelcomeStyle({ welcomeStyle: 'unknown-style' as unknown as 'stadium' }),
    'stadium'
  );
});

test('clampWelcomeIntervalMinutes & clampWelcomeSpeed enforce valid ranges', () => {
  assert.equal(clampWelcomeIntervalMinutes(undefined), 10);
  assert.equal(clampWelcomeIntervalMinutes(0), 10);
  assert.equal(clampWelcomeIntervalMinutes(-5), 10);
  assert.equal(clampWelcomeIntervalMinutes(10.4), 10);
  assert.equal(clampWelcomeIntervalMinutes(250), 180);

  assert.equal(clampWelcomeSpeed(undefined), 1.0);
  assert.equal(clampWelcomeSpeed(0.2), 0.5);
  assert.equal(clampWelcomeSpeed(1.36), 1.4);
  assert.equal(clampWelcomeSpeed(3.0), 1.8);
});

test('createEventProfile normalizes Auto metadata while preserving defaults cleanly', () => {
  const normalized = createEventProfile({
    eventName: 'KPFS - PREMIERE LEAGUE - SEASON 2',
    welcomeStyle: 'auto',
    welcomeAutoIndex: 4,
    welcomeAutoIntervalMinutes: 10,
    welcomeIntensity: 'vivid',
    welcomeSpeed: 1.3,
  });

  assert.equal(normalized.eventName, 'KPFS - PREMIERE LEAGUE - SEASON 2');
  assert.equal(normalized.subtitle, DEFAULT_EVENT_PROFILE.subtitle);
  assert.equal(normalized.welcomeStyle, 'auto');
  assert.equal(normalized.welcomeAutoIndex, 4);
  assert.equal(normalized.welcomeAutoIntervalMinutes, 10);
  assert.equal(normalized.welcomeIntensity, 'vivid');
  assert.equal(normalized.welcomeSpeed, 1.3);
  assert.equal(normalized.rouletteTheme, DEFAULT_ROULETTE_THEME);
});

test('normalizeRouletteTheme and EventProfile support both KPFS Color Code and Classic Casino options', () => {
  assert.deepEqual(ROULETTE_THEME_IDS, ['kpfs', 'classic']);
  assert.equal(DEFAULT_ROULETTE_THEME, 'kpfs');
  assert.equal(normalizeRouletteTheme(undefined), 'kpfs');
  assert.equal(normalizeRouletteTheme('kpfs'), 'kpfs');
  assert.equal(normalizeRouletteTheme('classic'), 'classic');
  assert.equal(normalizeRouletteTheme('invalid-theme'), 'kpfs');

  const classicProfile = createEventProfile({ rouletteTheme: 'classic' });
  const kpfsProfile = createEventProfile({ rouletteTheme: 'kpfs' });
  assert.equal(classicProfile.rouletteTheme, 'classic');
  assert.equal(kpfsProfile.rouletteTheme, 'kpfs');
});

test('mapAuctionPlayersToGroundRoster guarantees Vikas Yadav + male 2nd batsman and falls back cleanly', () => {
  const emptyRoster = mapAuctionPlayersToGroundRoster([]);
  assert.ok(emptyRoster.length >= 22);
  assert.ok(emptyRoster.some((p) => p.name === FIXED_BATSMAN_NAME && p.isFixedVikas && p.gender === 'male'));

  const mkPlayer = (
    idx: number,
    role: Player['role'],
    category: 'Boys' | 'Girls' = 'Boys',
    customName?: string
  ): Player => ({
    id: `real-p-${idx}`,
    name: customName ?? `Real Player ${idx}`,
    country: 'India',
    role,
    category,
    basePrice: 5000,
    tier: 'Standard',
    stats: { matches: 0, runs: 0, wickets: 0, strikeRate: 0, economy: 0 },
    status: 'available',
  });

  // All-Girls real dataset -> injects Vikas Yadav + at least one other male player + keeps real girls
  const allGirls = Array.from({ length: 14 }, (_, i) => mkPlayer(i + 1, 'Batter', 'Girls', `Girl Player ${i + 1}`));
  const mappedGirls = mapAuctionPlayersToGroundRoster(allGirls);
  const byIdGirls = new Map(mappedGirls.map((p) => [p.id, p]));
  assert.ok(mappedGirls.some((p) => p.name === FIXED_BATSMAN_NAME && p.isFixedVikas));
  assert.ok(mappedGirls.some((p) => !p.isFixedVikas && p.gender === 'male'));

  let curGirls = reconcileGroundAssignments(mappedGirls, {});
  for (let i = 0; i < 20; i += 1) {
    curGirls = rotateGroundPlayersRandomly(mappedGirls, curGirls);
    const bat1 = byIdGirls.get(curGirls.STRIKER);
    const bat2 = byIdGirls.get(curGirls.NON_STRIKER);
    assert.ok(bat1 && bat2);
    assert.ok(bat1.name === FIXED_BATSMAN_NAME || bat2.name === FIXED_BATSMAN_NAME);
    const otherBat = bat1.name === FIXED_BATSMAN_NAME ? bat2 : bat1;
    assert.notEqual(otherBat.name, FIXED_BATSMAN_NAME);
    assert.equal(otherBat.gender, 'male');
  }

  // Mixed real dataset including Vikas Yadav -> does not duplicate Vikas Yadav and rotates randomly
  const mixed = [
    mkPlayer(1, 'All-Rounder', 'Boys', 'Vikas Yadav'),
    ...Array.from({ length: 10 }, (_, i) => mkPlayer(i + 2, 'Batter', 'Boys', `Boy ${i + 2}`)),
    ...Array.from({ length: 8 }, (_, i) => mkPlayer(i + 20, 'Bowler', 'Girls', `Girl ${i + 1}`)),
  ];
  const mappedMixed = mapAuctionPlayersToGroundRoster(mixed);
  const vikasCount = mappedMixed.filter((p) => p.name === FIXED_BATSMAN_NAME).length;
  assert.equal(vikasCount, 1);
  const byIdMixed = new Map(mappedMixed.map((p) => [p.id, p]));

  let curMixed = reconcileGroundAssignments(mappedMixed, {});
  const seenSecondBatsmen = new Set<string>();
  const seenBowlers = new Set<string>();
  for (let i = 0; i < 30; i += 1) {
    curMixed = rotateGroundPlayersRandomly(mappedMixed, curMixed);
    const bat1 = byIdMixed.get(curMixed.STRIKER);
    const bat2 = byIdMixed.get(curMixed.NON_STRIKER);
    assert.ok(bat1 && bat2);
    assert.ok(bat1.name === FIXED_BATSMAN_NAME || bat2.name === FIXED_BATSMAN_NAME);
    const otherBat = bat1.name === FIXED_BATSMAN_NAME ? bat2 : bat1;
    assert.notEqual(otherBat.name, FIXED_BATSMAN_NAME);
    assert.equal(otherBat.gender, 'male');
    seenSecondBatsmen.add(otherBat.name);
    if (curMixed.BOWLER) seenBowlers.add(byIdMixed.get(curMixed.BOWLER)?.name ?? '');
  }
  assert.ok(seenSecondBatsmen.size >= 3, '2nd male batsman rotates across multiple boys');
  assert.ok(seenBowlers.size >= 3, 'Bowler & fielders rotate across multiple players');
});
