import type { Player } from '../types/auction.ts';

export interface DuplicatePlayerGroup {
  key: string;
  kind: 'employee_id' | 'name';
  label: string;
  employeeId?: string;
  players: Player[];
  suggestedKeepId: string;
  extraIds: string[];
}

export function normalizeEmployeeId(raw?: string | null): string {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

export function normalizePlayerName(raw?: string | null): string {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function pickSuggestedKeepId(players: Player[]): string {
  const sold = players.find((p) => p.status === 'sold');
  if (sold) return sold.id;
  const withEmp = players.find((p) => normalizeEmployeeId(p.employeeId) !== '');
  if (withEmp) return withEmp.id;
  return players[0]?.id ?? '';
}

export function findDuplicatePlayerGroups(players: Player[]): DuplicatePlayerGroup[] {
  const groups: DuplicatePlayerGroup[] = [];
  const byEmpId = new Map<string, Player[]>();
  const empGroupMemberSets: Set<string>[] = [];

  for (const player of players) {
    const empId = normalizeEmployeeId(player.employeeId);
    if (!empId) continue;
    const list = byEmpId.get(empId) ?? [];
    list.push(player);
    byEmpId.set(empId, list);
  }

  for (const [empId, members] of byEmpId.entries()) {
    if (members.length < 2) continue;
    const suggestedKeepId = pickSuggestedKeepId(members);
    groups.push({
      key: `emp:${empId}`,
      kind: 'employee_id',
      label: `KPFS Employee ID: ${empId}`,
      employeeId: empId,
      players: members,
      suggestedKeepId,
      extraIds: members.filter((m) => m.id !== suggestedKeepId).map((m) => m.id),
    });
    empGroupMemberSets.push(new Set(members.map((m) => m.id)));
  }

  const byName = new Map<string, Player[]>();
  for (const player of players) {
    const nameKey = normalizePlayerName(player.name);
    if (!nameKey) continue;
    const list = byName.get(nameKey) ?? [];
    list.push(player);
    byName.set(nameKey, list);
  }

  for (const [nameKey, members] of byName.entries()) {
    if (members.length < 2) continue;

    // Distinct non-empty Employee IDs prove two same-name employees are different people
    const nonEmptyEmpIds = members
      .map((m) => normalizeEmployeeId(m.employeeId))
      .filter(Boolean);
    const allHaveDistinctEmpIds =
      nonEmptyEmpIds.length === members.length && new Set(nonEmptyEmpIds).size === members.length;
    if (allHaveDistinctEmpIds) continue;

    // Skip if every member is already captured in a single Employee ID duplicate group
    const alreadyCoveredByOneEmpGroup = empGroupMemberSets.some((set) =>
      members.every((m) => set.has(m.id))
    );
    if (alreadyCoveredByOneEmpGroup) continue;

    const displayName = members[0]?.name.trim() || nameKey;
    const suggestedKeepId = pickSuggestedKeepId(members);
    groups.push({
      key: `name:${nameKey}`,
      kind: 'name',
      label: `Same Name: ${displayName}`,
      players: members,
      suggestedKeepId,
      extraIds: members.filter((m) => m.id !== suggestedKeepId).map((m) => m.id),
    });
  }

  return groups;
}

export function buildDuplicateLookupMap(groups: DuplicatePlayerGroup[]): Map<string, DuplicatePlayerGroup> {
  const map = new Map<string, DuplicatePlayerGroup>();
  for (const group of groups) {
    for (const p of group.players) {
      if (!map.has(p.id) || group.kind === 'employee_id') {
        map.set(p.id, group);
      }
    }
  }
  return map;
}

export function filterPlayersByQuery(players: Player[], rawQuery: string): Player[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return players;
  return players.filter(
    (p) =>
      p.name.toLowerCase().includes(q) ||
      (p.employeeId ? p.employeeId.toLowerCase().includes(q) : false) ||
      p.tier.toLowerCase().includes(q) ||
      p.role.toLowerCase().includes(q)
  );
}
