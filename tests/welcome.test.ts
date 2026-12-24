import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampWelcomeIntervalMinutes,
  clampWelcomeSpeed,
  createEventProfile,
} from '../src/utils/welcomeConfig.ts';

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

test('createEventProfile always uses Stadium Glow and the Classic Casino wheel', () => {
  const saved = createEventProfile({ welcomeStyle: 'auto', welcomeAutoIndex: 4, rouletteTheme: 'kpfs' });
  assert.equal(saved.welcomeStyle, 'stadium');
  assert.equal(saved.rouletteTheme, 'classic');
  assert.equal(createEventProfile().welcomeStyle, 'stadium');
});
