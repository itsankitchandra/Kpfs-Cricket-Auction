import test from 'node:test';
import assert from 'node:assert/strict';
import type { Player } from '../src/types/auction.ts';
import {
  buildDuplicateLookupMap,
  filterPlayersByQuery,
  findDuplicatePlayerGroups,
  normalizeEmployeeId,
} from '../src/utils/duplicatePlayers.ts';

function makePlayer(overrides: Partial<Player> & { id: string; name: string }): Player {
  return {
    role: 'Batter',
    category: 'Boys',
    tier: 'Set 1',
    basePrice: 5000,
    stats: { matches: 0, runs: 0, wickets: 0, strikeRate: 130, economy: 0 },
    status: 'available',
    ...overrides,
  };
}

test('normalizeEmployeeId trims, collapses spaces, and uppercases cleanly', () => {
  assert.equal(normalizeEmployeeId('  kpfs-104  '), 'KPFS-104');
  assert.equal(normalizeEmployeeId(null), '');
});

test('groups duplicates by normalized KPFS Employee ID even if names differ', () => {
  const list = [
    makePlayer({ id: '1', name: 'Rahul Sharma', employeeId: 'kpfs-104', status: 'available' }),
    makePlayer({ id: '2', name: 'Rahul R Sharma', employeeId: 'KPFS-104', status: 'sold', soldToUserId: 't1', soldPrice: 12000 }),
    makePlayer({ id: '3', name: 'Vikas Yadav', employeeId: 'KPFS-200' }),
  ];

  const groups = findDuplicatePlayerGroups(list);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].kind, 'employee_id');
  assert.equal(groups[0].employeeId, 'KPFS-104');
  assert.equal(groups[0].suggestedKeepId, '2'); // prefers sold player
  assert.deepEqual(groups[0].extraIds, ['1']);
});

test('same name with distinct Employee IDs is NOT flagged as duplicate', () => {
  const list = [
    makePlayer({ id: '1', name: 'Amit Kumar', employeeId: 'KPFS-101' }),
    makePlayer({ id: '2', name: 'Amit Kumar', employeeId: 'KPFS-205' }),
  ];

  const groups = findDuplicatePlayerGroups(list);
  assert.equal(groups.length, 0);
});

test('flags legacy same-name employee paired with newly registered Employee ID entry without modifying either', () => {
  const list = [
    makePlayer({ id: 'legacy-1', name: 'Aarav Verma' }),
    makePlayer({ id: 'new-2', name: 'aarav  verma ', employeeId: 'KPFS-301' }),
  ];

  const groups = findDuplicatePlayerGroups(list);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].kind, 'name');
  assert.equal(groups[0].suggestedKeepId, 'new-2');
  assert.deepEqual(groups[0].extraIds, ['legacy-1']);

  const map = buildDuplicateLookupMap(groups);
  assert.equal(map.get('legacy-1')?.key, groups[0].key);
  assert.equal(map.get('new-2')?.key, groups[0].key);
});

test('filterPlayersByQuery matches Employee ID, name, role, and tier', () => {
  const list = [
    makePlayer({ id: '1', name: 'Priya Nair', employeeId: 'KPFS-512', role: 'Bowler', tier: 'Set 2' }),
    makePlayer({ id: '2', name: 'Rohan Joshi', role: 'Batter', tier: 'Set 1' }),
  ];

  assert.deepEqual(
    filterPlayersByQuery(list, '512').map((p) => p.id),
    ['1']
  );
  assert.deepEqual(
    filterPlayersByQuery(list, 'kpfs-512').map((p) => p.id),
    ['1']
  );
  assert.deepEqual(
    filterPlayersByQuery(list, 'rohan').map((p) => p.id),
    ['2']
  );
});
