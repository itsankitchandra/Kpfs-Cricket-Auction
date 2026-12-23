import type { Player, PlayerRole } from '../types/auction.ts';

export type GroundRole = 'BAT' | 'BWL' | 'AR' | 'WK';
export type GroundHand = 'RHB' | 'LHB';
export type GroundGender = 'male' | 'female';

export interface GroundRosterPlayer {
  id: string;
  name: string;
  role: GroundRole;
  hand: GroundHand;
  jersey: number;
  gender: GroundGender;
  isFixedVikas?: boolean;
}

export const FIXED_BATSMAN_NAME = 'Vikas Yadav';
export const FIXED_BATSMAN_ID = 'fixed-vikas-yadav';

export const BAT_SLOT_KEYS = ['STRIKER', 'NON_STRIKER'] as const;
export const FIELDING_SLOT_KEYS = [
  'BOWLER',
  'WK',
  'SLIP',
  'POINT',
  'COVER',
  'MID_OFF',
  'MID_ON',
  'SQ_LEG',
  'DEEP_COVER',
  'LONG_ON',
  'DEEP_MIDW',
] as const;

export const DEFAULT_GROUND_ROSTER: GroundRosterPlayer[] = [
  { id: 'mock-1', name: 'Aarav Patel', role: 'BAT', hand: 'RHB', jersey: 7, gender: 'male' },
  { id: 'mock-2', name: 'Manav Shah', role: 'BAT', hand: 'LHB', jersey: 4, gender: 'male' },
  { id: 'mock-3', name: 'Vikram Desai', role: 'BWL', hand: 'RHB', jersey: 99, gender: 'male' },
  { id: 'mock-4', name: 'Kabir Mehta', role: 'WK', hand: 'LHB', jersey: 17, gender: 'male' },
  { id: 'mock-5', name: 'Rohan Joshi', role: 'AR', hand: 'RHB', jersey: 12, gender: 'male' },
  { id: 'mock-6', name: 'Devansh Kulkarni', role: 'BAT', hand: 'RHB', jersey: 18, gender: 'male' },
  { id: 'mock-7', name: 'Siddharth Rao', role: 'AR', hand: 'LHB', jersey: 33, gender: 'male' },
  { id: 'mock-8', name: 'Arjun Nair', role: 'BWL', hand: 'RHB', jersey: 23, gender: 'male' },
  { id: 'mock-9', name: 'Pranav Iyer', role: 'BAT', hand: 'LHB', jersey: 45, gender: 'male' },
  { id: 'mock-10', name: 'Harshil Gandhi', role: 'AR', hand: 'RHB', jersey: 8, gender: 'male' },
  { id: 'mock-11', name: 'Nikhil Verma', role: 'BWL', hand: 'RHB', jersey: 11, gender: 'male' },
  { id: 'mock-12', name: 'Yash Sharma', role: 'BAT', hand: 'LHB', jersey: 9, gender: 'male' },
  { id: 'mock-13', name: 'Kunal Malhotra', role: 'AR', hand: 'RHB', jersey: 27, gender: 'male' },
  { id: 'mock-14', name: 'Anirudh Kapoor', role: 'BWL', hand: 'RHB', jersey: 64, gender: 'male' },
  { id: 'mock-15', name: 'Tejas Bhosale', role: 'BAT', hand: 'LHB', jersey: 5, gender: 'male' },
  { id: 'mock-16', name: 'Omkar Sawant', role: 'WK', hand: 'RHB', jersey: 21, gender: 'male' },
  { id: 'mock-17', name: 'Rishabh Jain', role: 'AR', hand: 'LHB', jersey: 14, gender: 'male' },
  { id: 'mock-18', name: 'Karan Chawla', role: 'BWL', hand: 'RHB', jersey: 55, gender: 'male' },
  { id: 'mock-19', name: 'Vivaan Bansal', role: 'BAT', hand: 'RHB', jersey: 10, gender: 'male' },
  { id: 'mock-20', name: 'Mihir Trivedi', role: 'AR', hand: 'RHB', jersey: 19, gender: 'male' },
  { id: 'mock-21', name: 'Aditya Menon', role: 'BWL', hand: 'LHB', jersey: 31, gender: 'male' },
  { id: 'mock-22', name: 'Dhruv Sinha', role: 'BAT', hand: 'RHB', jersey: 24, gender: 'male' },
];

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mapPlayerRole(role: PlayerRole | string | undefined): GroundRole {
  if (role === 'Batter') return 'BAT';
  if (role === 'Bowler') return 'BWL';
  if (role === 'Wicketkeeper') return 'WK';
  return 'AR';
}

function resolvePlayerGender(p: Player): GroundGender {
  return p.category === 'Girls' ? 'female' : 'male';
}

function isVikasName(name: string): boolean {
  return name.trim().toLowerCase() === FIXED_BATSMAN_NAME.toLowerCase();
}

export function mapAuctionPlayersToGroundRoster(players?: Player[] | null): GroundRosterPlayer[] {
  const realList = Array.isArray(players)
    ? players.filter((p) => p && typeof p.name === 'string' && p.name.trim().length > 0)
    : [];

  let mapped: GroundRosterPlayer[];
  if (realList.length === 0) {
    mapped = DEFAULT_GROUND_ROSTER.map((p) => ({ ...p }));
  } else {
    mapped = realList.map((p, idx) => {
      const cleanName = p.name.trim();
      const h = hashString(`${p.id}:${cleanName}`);
      const isVikas = isVikasName(cleanName);
      return {
        id: p.id || `real-${idx + 1}`,
        name: isVikas ? FIXED_BATSMAN_NAME : cleanName,
        role: isVikas ? 'BAT' : mapPlayerRole(p.role),
        hand: h % 10 < 3 ? 'LHB' : 'RHB',
        jersey: 1 + ((h + idx * 7) % 98),
        gender: isVikas ? 'male' : resolvePlayerGender(p),
        isFixedVikas: isVikas || undefined,
      };
    });
  }

  // Always guarantee fixed batsman Vikas Yadav exists in roster
  const existingVikas = mapped.find((p) => p.isFixedVikas || isVikasName(p.name));
  if (existingVikas) {
    existingVikas.name = FIXED_BATSMAN_NAME;
    existingVikas.gender = 'male';
    existingVikas.role = 'BAT';
    existingVikas.isFixedVikas = true;
  } else {
    mapped.unshift({
      id: FIXED_BATSMAN_ID,
      name: FIXED_BATSMAN_NAME,
      role: 'BAT',
      hand: 'RHB',
      jersey: 45,
      gender: 'male',
      isFixedVikas: true,
    });
  }

  // Always guarantee at least one other male player so the 2nd batsman is always Male
  const hasOtherMale = mapped.some((p) => !p.isFixedVikas && p.gender === 'male');
  if (!hasOtherMale) {
    mapped.push({ ...DEFAULT_GROUND_ROSTER[0] });
  }

  // Pad remaining open slots up to 13 only when fewer than 13 players exist.
  if (mapped.length < 13) {
    const usedIds = new Set(mapped.map((p) => p.id));
    for (const mock of DEFAULT_GROUND_ROSTER) {
      if (mapped.length >= 13) break;
      if (!usedIds.has(mock.id)) {
        mapped.push({ ...mock });
      }
    }
  }

  return mapped;
}

function pickRandom<T>(arr: T[], rng: () => number): T | null {
  if (arr.length === 0) return null;
  return arr[Math.floor(rng() * arr.length)] ?? null;
}

function shuffleInPlace<T>(arr: T[], rng: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function findVikasPlayer(roster: GroundRosterPlayer[]): GroundRosterPlayer | undefined {
  return roster.find((p) => p.isFixedVikas || isVikasName(p.name));
}

/**
 * Ensures:
 * 1) Fixed batsman "Vikas Yadav" always occupies STRIKER or NON_STRIKER.
 * 2) The 2nd batsman slot is always an eligible Male player (different from Vikas Yadav).
 * 3) All remaining 11 fielding/bowler/WK slots are validly filled randomly without duplicates.
 */
export function reconcileGroundAssignments(
  roster: GroundRosterPlayer[],
  current: Record<string, string>,
  rng: () => number = Math.random
): Record<string, string> {
  const byId = new Map(roster.map((p) => [p.id, p]));
  const vikas = findVikasPlayer(roster);
  const next: Record<string, string> = {};
  const assigned = new Set<string>();

  // 1. Keep Vikas Yadav anchored inside STRIKER or NON_STRIKER
  let vikasSlot: 'STRIKER' | 'NON_STRIKER' = 'STRIKER';
  if (vikas) {
    if (current.NON_STRIKER === vikas.id) {
      vikasSlot = 'NON_STRIKER';
    }
    next[vikasSlot] = vikas.id;
    assigned.add(vikas.id);
  }

  // 2. Preserve valid Male 2nd batsman if already present & non-Vikas
  const otherBatSlot: 'STRIKER' | 'NON_STRIKER' =
    vikasSlot === 'STRIKER' ? 'NON_STRIKER' : 'STRIKER';
  const curSecondBat = current[otherBatSlot] ? byId.get(current[otherBatSlot]) : undefined;
  if (curSecondBat && !assigned.has(curSecondBat.id) && curSecondBat.gender === 'male') {
    next[otherBatSlot] = curSecondBat.id;
    assigned.add(curSecondBat.id);
  }

  // 3. Preserve valid non-batsman fielding assignments
  for (const key of FIELDING_SLOT_KEYS) {
    const pid = current[key];
    const pl = pid ? byId.get(pid) : undefined;
    if (pl && !assigned.has(pl.id)) {
      next[key] = pl.id;
      assigned.add(pl.id);
    }
  }

  // 4. Fill 2nd batsman cleanly from unassigned Male players (or swap if needed)
  if (!next[otherBatSlot]) {
    const unassignedMales = roster.filter((p) => !assigned.has(p.id) && p.gender === 'male');
    const chosenMale = pickRandom(unassignedMales, rng);
    if (chosenMale) {
      next[otherBatSlot] = chosenMale.id;
      assigned.add(chosenMale.id);
    } else {
      const assignedMaleFieldKey = FIELDING_SLOT_KEYS.find((k) => {
        const pl = next[k] ? byId.get(next[k]) : undefined;
        return pl && pl.gender === 'male';
      });
      if (assignedMaleFieldKey) {
        next[otherBatSlot] = next[assignedMaleFieldKey];
        delete next[assignedMaleFieldKey];
      }
    }
  }

  // 5. Fill any remaining open fielding slots randomly from unassigned pool
  const pool = shuffleInPlace(
    roster.filter((p) => !assigned.has(p.id)),
    rng
  );
  const takeFromPool = (preferredRoles: GroundRole[]): GroundRosterPlayer | null => {
    for (const r of preferredRoles) {
      const idx = pool.findIndex((p) => p.role === r);
      if (idx >= 0) return pool.splice(idx, 1)[0];
    }
    return pool.shift() ?? null;
  };

  for (const key of FIELDING_SLOT_KEYS) {
    if (!next[key]) {
      const picked =
        key === 'WK'
          ? takeFromPool(['WK', 'AR', 'BAT', 'BWL'])
          : key === 'BOWLER'
          ? takeFromPool(['BWL', 'AR', 'BAT', 'WK'])
          : takeFromPool(['AR', 'BWL', 'BAT', 'WK']);
      if (picked) {
        next[key] = picked.id;
        assigned.add(picked.id);
      }
    }
  }

  return next;
}

/**
 * Randomly rotates player names on the ground across deliveries/overs while guaranteeing:
 * - Fixed batsman "Vikas Yadav" remains in STRIKER or NON_STRIKER.
 * - 2nd batsman is always Male and rotates randomly among other Male players.
 * - Non-protected fielding/bowling/WK positions continuously shuffle randomly.
 */
export function rotateGroundPlayersRandomly(
  roster: GroundRosterPlayer[],
  current: Record<string, string>,
  protectedIds: Set<string> = new Set(),
  fieldSwapCount = 5,
  rng: () => number = Math.random
): Record<string, string> {
  const next = reconcileGroundAssignments(roster, current, rng);
  const byId = new Map(roster.map((p) => [p.id, p]));
  const vikas = findVikasPlayer(roster);
  const vikasSlot: 'STRIKER' | 'NON_STRIKER' =
    vikas && next.NON_STRIKER === vikas.id ? 'NON_STRIKER' : 'STRIKER';
  const otherBatSlot: 'STRIKER' | 'NON_STRIKER' =
    vikasSlot === 'STRIKER' ? 'NON_STRIKER' : 'STRIKER';

  // 1. Rotate the 2nd batsman randomly among eligible Male players
  const curSecondBatId = next[otherBatSlot];
  if (!curSecondBatId || !protectedIds.has(curSecondBatId)) {
    const assignedIds = new Set(Object.values(next));
    const maleReserves = roster.filter(
      (p) => p.gender === 'male' && (!vikas || p.id !== vikas.id) && !assignedIds.has(p.id)
    );

    if (maleReserves.length > 0) {
      const incoming = pickRandom(maleReserves, rng);
      if (incoming) next[otherBatSlot] = incoming.id;
    } else {
      const maleFieldSlots = FIELDING_SLOT_KEYS.filter((k) => {
        const pid = next[k];
        const pl = pid ? byId.get(pid) : undefined;
        return pl && pl.gender === 'male' && !protectedIds.has(pl.id);
      });
      const swapSlot = pickRandom(maleFieldSlots, rng);
      if (swapSlot && curSecondBatId) {
        const tmp = next[otherBatSlot];
        next[otherBatSlot] = next[swapSlot];
        next[swapSlot] = tmp;
      }
    }
  }

  // 2. Rotate fielding/bowler/WK slots randomly from reserves, then cross-swap among non-batsmen
  const movableFieldSlots = shuffleInPlace(
    FIELDING_SLOT_KEYS.filter((k) => next[k] && !protectedIds.has(next[k])),
    rng
  );
  const assignedAfterBat = new Set(Object.values(next));
  const reserves = shuffleInPlace(
    roster.filter((p) => !assignedAfterBat.has(p.id) && (!vikas || p.id !== vikas.id)),
    rng
  );

  const reserveSwaps = Math.min(fieldSwapCount, movableFieldSlots.length, reserves.length);
  for (let i = 0; i < reserveSwaps; i += 1) {
    next[movableFieldSlots[i]] = reserves[i].id;
  }

  // Also cross-swap a couple field positions when roster size is small so names still change dynamically
  if (movableFieldSlots.length >= 4 && reserveSwaps < 2) {
    const idxA = reserveSwaps;
    const idxB = reserveSwaps + 1;
    if (idxB < movableFieldSlots.length) {
      const kA = movableFieldSlots[idxA];
      const kB = movableFieldSlots[idxB];
      const tmp = next[kA];
      next[kA] = next[kB];
      next[kB] = tmp;
    }
  }

  return reconcileGroundAssignments(roster, next, rng);
}
