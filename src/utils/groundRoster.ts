import type { Player, PlayerRole } from '../types/auction.ts';

export type GroundRole = 'BAT' | 'BWL' | 'AR' | 'WK';
export type GroundHand = 'RHB' | 'LHB';

export interface GroundRosterPlayer {
  id: string;
  name: string;
  role: GroundRole;
  hand: GroundHand;
  jersey: number;
}

export const DEFAULT_GROUND_ROSTER: GroundRosterPlayer[] = [
  { id: 'mock-1', name: 'Aarav Patel', role: 'BAT', hand: 'RHB', jersey: 7 },
  { id: 'mock-2', name: 'Manav Shah', role: 'BAT', hand: 'LHB', jersey: 4 },
  { id: 'mock-3', name: 'Vikram Desai', role: 'BWL', hand: 'RHB', jersey: 99 },
  { id: 'mock-4', name: 'Kabir Mehta', role: 'WK', hand: 'LHB', jersey: 17 },
  { id: 'mock-5', name: 'Rohan Joshi', role: 'AR', hand: 'RHB', jersey: 12 },
  { id: 'mock-6', name: 'Devansh Kulkarni', role: 'BAT', hand: 'RHB', jersey: 18 },
  { id: 'mock-7', name: 'Siddharth Rao', role: 'AR', hand: 'LHB', jersey: 33 },
  { id: 'mock-8', name: 'Arjun Nair', role: 'BWL', hand: 'RHB', jersey: 23 },
  { id: 'mock-9', name: 'Pranav Iyer', role: 'BAT', hand: 'LHB', jersey: 45 },
  { id: 'mock-10', name: 'Harshil Gandhi', role: 'AR', hand: 'RHB', jersey: 8 },
  { id: 'mock-11', name: 'Nikhil Verma', role: 'BWL', hand: 'RHB', jersey: 11 },
  { id: 'mock-12', name: 'Yash Sharma', role: 'BAT', hand: 'LHB', jersey: 9 },
  { id: 'mock-13', name: 'Kunal Malhotra', role: 'AR', hand: 'RHB', jersey: 27 },
  { id: 'mock-14', name: 'Anirudh Kapoor', role: 'BWL', hand: 'RHB', jersey: 64 },
  { id: 'mock-15', name: 'Tejas Bhosale', role: 'BAT', hand: 'LHB', jersey: 5 },
  { id: 'mock-16', name: 'Omkar Sawant', role: 'WK', hand: 'RHB', jersey: 21 },
  { id: 'mock-17', name: 'Rishabh Jain', role: 'AR', hand: 'LHB', jersey: 14 },
  { id: 'mock-18', name: 'Karan Chawla', role: 'BWL', hand: 'RHB', jersey: 55 },
  { id: 'mock-19', name: 'Vivaan Bansal', role: 'BAT', hand: 'RHB', jersey: 10 },
  { id: 'mock-20', name: 'Mihir Trivedi', role: 'AR', hand: 'RHB', jersey: 19 },
  { id: 'mock-21', name: 'Aditya Menon', role: 'BWL', hand: 'LHB', jersey: 31 },
  { id: 'mock-22', name: 'Dhruv Sinha', role: 'BAT', hand: 'RHB', jersey: 24 },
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

export function mapAuctionPlayersToGroundRoster(players?: Player[] | null): GroundRosterPlayer[] {
  const realList = Array.isArray(players)
    ? players.filter((p) => p && typeof p.name === 'string' && p.name.trim().length > 0)
    : [];

  if (realList.length === 0) {
    return DEFAULT_GROUND_ROSTER.map((p) => ({ ...p }));
  }

  const mapped: GroundRosterPlayer[] = realList.map((p, idx) => {
    const cleanName = p.name.trim();
    const h = hashString(`${p.id}:${cleanName}`);
    return {
      id: p.id || `real-${idx + 1}`,
      name: cleanName,
      role: mapPlayerRole(p.role),
      hand: h % 10 < 3 ? 'LHB' : 'RHB',
      jersey: 1 + ((h + idx * 7) % 98),
    };
  });

  // Pad remaining open slots up to 13 only when fewer than 13 real players exist.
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
