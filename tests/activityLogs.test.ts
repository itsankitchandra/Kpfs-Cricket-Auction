import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterActivityLogs,
  synthesizeAndMergeActivityLogs,
} from '../src/utils/activityLogs.ts';
import type { ActivityLogEntry } from '../src/types/auction.ts';

test('synthesizeAndMergeActivityLogs reconstructs prior non-bidding history and merges cleanly without duplicating audited items', () => {
  const auditLogs: ActivityLogEntry[] = [
    {
      id: 'audit-del-1',
      actionType: 'PLAYER_DELETED',
      category: 'player',
      title: 'Player Deleted — Duplicate Player',
      details: 'Removed Duplicate Player [KPFS-99] from Players Pool.',
      actorName: 'Admin Host',
      targetName: 'Duplicate Player [KPFS-99]',
      source: 'audit',
      createdAt: '2026-12-24T10:00:00.000Z',
    },
    {
      id: 'audit-reg-1',
      actionType: 'PLAYER_REGISTERED',
      category: 'registration',
      title: 'New Player Registered',
      details: 'Aarav Verma [KPFS-104] registered via portal.',
      targetName: 'Aarav Verma [KPFS-104]',
      source: 'audit',
      createdAt: '2026-12-24T09:00:00.000Z',
    },
  ];

  const merged = synthesizeAndMergeActivityLogs({
    auditLogs,
    registrations: [
      {
        id: 'reg-1',
        name: 'Aarav Verma',
        employee_id: 'KPFS-104',
        email: 'aarav@kpfs.com',
        role: 'Batter',
        category: 'Boys',
        status: 'approved',
        source: 'self',
        approved_player_id: 'ply-1',
        approved_at: '2026-12-24T09:30:00.000Z',
        created_at: '2026-12-24T09:00:00.000Z',
      },
      {
        id: 'reg-2',
        name: 'Neha Singh',
        employee_id: 'KPFS-205',
        email: 'neha@kpfs.com',
        role: 'Bowler',
        category: 'Girls',
        status: 'pending',
        source: 'self',
        created_at: '2026-12-23T18:00:00.000Z',
      },
    ],
    players: [
      {
        id: 'ply-1',
        name: 'Aarav Verma',
        employee_id: 'KPFS-104',
        role: 'Batter',
        category: 'Boys',
        tier: 'Set 1',
        created_at: '2026-12-24T09:30:00.000Z',
      },
      {
        id: 'ply-direct',
        name: 'Harsh Soni',
        role: 'All-Rounder',
        category: 'Boys',
        tier: 'Set 1',
        created_at: '2026-12-22T12:00:00.000Z',
      },
    ],
    captains: [
      {
        id: 'cap-1',
        display_name: 'Vikram Patel',
        team_name: 'Vikram XI',
        team_code: 'VIKR',
        email: 'vikram@kpfs.com',
        role: 'user',
        invited_at: '2026-12-21T15:00:00.000Z',
        created_at: '2026-12-21T14:00:00.000Z',
      },
    ],
  });

  // Deduplicates audited PLAYER_REGISTERED for Aarav Verma and approved_player_id ply-1
  const selfRegCountForAarav = merged.filter(
    (e) => e.actionType === 'PLAYER_REGISTERED' && e.targetName?.includes('Aarav Verma')
  ).length;
  assert.equal(selfRegCountForAarav, 1);

  // Includes prior pending registration, prior approval, direct pool add, and captain invite
  assert.ok(merged.some((e) => e.actionType === 'PLAYER_DELETED' && e.source === 'audit'));
  assert.ok(merged.some((e) => e.actionType === 'PLAYER_APPROVED' && e.targetName === 'Aarav Verma [KPFS-104]'));
  assert.ok(merged.some((e) => e.actionType === 'PLAYER_REGISTERED' && e.targetName === 'Neha Singh [KPFS-205]'));
  assert.ok(merged.some((e) => e.actionType === 'PLAYER_ADDED' && e.targetName === 'Harsh Soni'));
  assert.ok(merged.some((e) => e.actionType === 'CAPTAIN_INVITED' && e.targetName === 'Vikram Patel (Vikram XI)'));

  // Sorted newest-first
  for (let i = 1; i < merged.length; i += 1) {
    assert.ok(Date.parse(merged[i - 1].createdAt) >= Date.parse(merged[i].createdAt));
  }
});

test('filterActivityLogs filters accurately by category and search query', () => {
  const entries: ActivityLogEntry[] = [
    {
      id: '1',
      actionType: 'PLAYER_DELETED',
      category: 'player',
      title: 'Player Deleted — Rohan',
      details: 'Removed Rohan [EMP-01] from pool.',
      targetName: 'Rohan [EMP-01]',
      source: 'audit',
      createdAt: '2026-12-24T10:00:00.000Z',
    },
    {
      id: '2',
      actionType: 'PLAYER_REGISTERED',
      category: 'registration',
      title: 'New Player Registered',
      details: 'Priya registered via portal.',
      targetName: 'Priya',
      source: 'history',
      createdAt: '2026-12-24T09:00:00.000Z',
    },
  ];

  assert.equal(filterActivityLogs(entries, 'player', '').length, 1);
  assert.equal(filterActivityLogs(entries, 'all', 'EMP-01').length, 1);
  assert.equal(filterActivityLogs(entries, 'captain', '').length, 0);
});
