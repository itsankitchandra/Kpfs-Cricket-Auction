import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDeviceMetadata } from '../src/utils/deviceSession.ts';
import { createEventProfile } from '../src/utils/welcomeConfig.ts';

test('parseDeviceMetadata identifies desktop, Android mobile, and iPhone browsers accurately', () => {
  const winChrome = parseDeviceMetadata(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36'
  );
  assert.deepEqual(winChrome, { browser: 'Chrome', os: 'Windows', deviceType: 'Desktop' });

  const androidChrome = parseDeviceMetadata(
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36'
  );
  assert.deepEqual(androidChrome, { browser: 'Chrome', os: 'Android', deviceType: 'Mobile' });

  const iphoneSafari = parseDeviceMetadata(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1'
  );
  assert.deepEqual(iphoneSafari, { browser: 'Safari', os: 'iOS', deviceType: 'Mobile' });
});

test('createEventProfile defaults registrationsOpen to true and preserves explicit false cutoff', () => {
  assert.equal(createEventProfile({}).registrationsOpen, true);
  assert.equal(createEventProfile({ registrationsOpen: true }).registrationsOpen, true);
  assert.equal(createEventProfile({ registrationsOpen: false }).registrationsOpen, false);
});
