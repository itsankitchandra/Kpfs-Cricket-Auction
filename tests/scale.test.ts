import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MULTI_CAPTAIN_PALETTE,
  chunkItems,
  makeUniqueTeamCode,
  pickDistinctCaptainColor,
} from '../src/utils/batching.ts';
import { createEventProfile } from '../src/utils/welcomeConfig.ts';

test('chunkItems splits unlimited player IDs into URL-safe PostgREST chunks', () => {
  const ids = Array.from({ length: 1250 }, (_, idx) => `player-${idx + 1}`);
  const chunks = chunkItems(ids, 80);

  assert.equal(chunks.length, 16);
  assert.equal(chunks[0].length, 80);
  assert.equal(chunks[chunks.length - 1].length, 50);
  assert.deepEqual(chunks.flat(), ids);
  assert.deepEqual(chunkItems([]), []);
});

test('pickDistinctCaptainColor provides 16 distinct colors across 10+ captains', () => {
  assert.equal(MULTI_CAPTAIN_PALETTE.length, 16);
  const firstTenColors = Array.from({ length: 10 }, (_, idx) => pickDistinctCaptainColor(idx));
  assert.equal(new Set(firstTenColors).size, 10);

  assert.equal(pickDistinctCaptainColor(0, '#123456'), '#123456');
  assert.equal(pickDistinctCaptainColor(16), MULTI_CAPTAIN_PALETTE[0]);
});

test('makeUniqueTeamCode guarantees unique short codes across 10+ identically prefixed teams', () => {
  const used = new Set<string>();
  const codes = Array.from({ length: 12 }, () => makeUniqueTeamCode('KPFS Warriors', used));

  assert.equal(new Set(codes).size, 12);
  assert.equal(codes[0], 'KPFS');
  assert.equal(codes[1], 'KPF2');
  assert.equal(codes[11], 'KPF12');
});

test('createEventProfile preserves fallback teamLogos map cleanly while ignoring invalid entries', () => {
  const profile = createEventProfile({
    eventName: 'KPFS Season 2',
    teamLogos: {
      'cap-1': 'data:image/png;base64,AAA',
      'cap-empty': '',
    },
  });
  assert.deepEqual(profile.teamLogos, { 'cap-1': 'data:image/png;base64,AAA' });
});

test('chunkItems cleanly batches 250 player registration approvals into 100-item chunks', () => {
  const regIds = Array.from({ length: 250 }, (_, i) => `reg-${i + 1}`);
  const batches = chunkItems(regIds, 100);
  assert.deepEqual(
    batches.map((b) => b.length),
    [100, 100, 50]
  );
  assert.deepEqual(batches.flat(), regIds);
});
