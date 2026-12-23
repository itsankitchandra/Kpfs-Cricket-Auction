import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampWelcomeIntervalMinutes,
  clampWelcomeSpeed,
  createEventProfile,
  DEFAULT_EVENT_PROFILE,
  resolveConcreteWelcomeStyle,
  WELCOME_THEME_IDS,
} from '../src/utils/welcomeConfig.ts';
import { mapAuctionPlayersToGroundRoster } from '../src/utils/groundRoster.ts';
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
});

test('mapAuctionPlayersToGroundRoster uses real players and falls back cleanly when empty or partial', () => {
  const emptyRoster = mapAuctionPlayersToGroundRoster([]);
  assert.equal(emptyRoster.length, 22);
  assert.equal(emptyRoster[0].id, 'mock-1');
  assert.equal(emptyRoster[0].name, 'Aarav Patel');

  const mkPlayer = (idx: number, role: Player['role']): Player => ({
    id: `real-p-${idx}`,
    name: `Real Player ${idx}`,
    country: 'India',
    role,
    category: 'Boys',
    basePrice: 5000,
    status: 'available',
  });

  const partial = mapAuctionPlayersToGroundRoster([
    mkPlayer(1, 'Batter'),
    mkPlayer(2, 'Bowler'),
    mkPlayer(3, 'Wicketkeeper'),
    mkPlayer(4, 'None of This'),
  ]);
  assert.equal(partial.length, 13);
  assert.equal(partial[0].name, 'Real Player 1');
  assert.equal(partial[0].role, 'BAT');
  assert.equal(partial[1].role, 'BWL');
  assert.equal(partial[2].role, 'WK');
  assert.equal(partial[3].role, 'AR');
  assert.ok(partial.slice(4).every((p) => p.id.startsWith('mock-')));

  const fullReal = Array.from({ length: 15 }, (_, i) => mkPlayer(i + 1, 'All-Rounder'));
  const mappedFull = mapAuctionPlayersToGroundRoster(fullReal);
  assert.equal(mappedFull.length, 15);
  assert.ok(mappedFull.every((p) => p.id.startsWith('real-p-')));
});
