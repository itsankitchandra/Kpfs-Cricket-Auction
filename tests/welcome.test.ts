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

test('resolveConcreteWelcomeStyle cycles cleanly across all 9 Welcome themes in Auto mode', () => {
  assert.equal(WELCOME_THEME_IDS.length, 9);
  for (let idx = 0; idx < WELCOME_THEME_IDS.length; idx += 1) {
    const style = resolveConcreteWelcomeStyle({
      welcomeStyle: 'auto',
      welcomeAutoIndex: idx,
    });
    assert.equal(style, WELCOME_THEME_IDS[idx]);
  }
  // Wraps safely on out-of-range or negative index
  assert.equal(
    resolveConcreteWelcomeStyle({ welcomeStyle: 'auto', welcomeAutoIndex: 9 }),
    WELCOME_THEME_IDS[0]
  );
  assert.equal(
    resolveConcreteWelcomeStyle({ welcomeStyle: 'auto', welcomeAutoIndex: -1 }),
    WELCOME_THEME_IDS[8]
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
