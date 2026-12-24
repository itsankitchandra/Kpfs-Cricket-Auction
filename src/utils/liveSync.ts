import type { AuctionPublicState, Profile, PublicTeamSummary } from '../types/auction.ts';

export type StageChange = 'none' | 'bid' | 'stage';

const STAGE_FIELDS = ['activePlayerId', 'status', 'rouletteSpinId', 'roulettePlayerId', 'roulettePocketColor'] as const;
const STAGE_TIMES = ['rouletteStartedAt', 'rouletteCueAt'] as const;
const BID_FIELDS = [
  'currentBid',
  'bidCount',
  'highestBidderId',
  'highestBidderName',
  'highestBidderTeam',
  'highestBidderColor',
  'pausedRemainingSeconds',
] as const;
const BID_TIMES = ['roundStartedAt', 'roundEndsAt'] as const;

// Realtime and REST format the same timestamp differently, so compare the instant.
// Normalizing also covers browsers that only parse strict ISO strings.
function parseStageTime(value: string): number {
  const isoish = value.replace(' ', 'T').replace(/([+-][0-9][0-9])$/, '$1:00');
  return Date.parse(isoish);
}
const sameTime = (a?: string | null, b?: string | null) =>
  a && b ? parseStageTime(a) === parseStageTime(b) : !a && !b;

/**
 * Tells a new bid apart from a change of player, verdict or spin. Only the latter
 * moves players, purses and photos, so only it needs a full reload.
 */
export function compareStage(prev: AuctionPublicState, next: AuctionPublicState): StageChange {
  const prevSlots = prev.rouletteSlots ?? [];
  const nextSlots = next.rouletteSlots ?? [];
  if (
    STAGE_FIELDS.some((key) => (prev[key] ?? null) !== (next[key] ?? null)) ||
    STAGE_TIMES.some((key) => !sameTime(prev[key], next[key])) ||
    Boolean(prev.rouletteOpen) !== Boolean(next.rouletteOpen) ||
    prevSlots.length !== nextSlots.length ||
    prevSlots.some((slot, i) => slot.id !== nextSlots[i].id || slot.pocketColor !== nextSlots[i].pocketColor)
  ) {
    return 'stage';
  }
  return BID_FIELDS.some((key) => (prev[key] ?? null) !== (next[key] ?? null)) ||
    BID_TIMES.some((key) => !sameTime(prev[key], next[key]))
    ? 'bid'
    : 'none';
}

/**
 * Fallback polling plan, called once a second. Realtime normally delivers every change
 * at once, so polling only has to cover a dropped connection or a missed event.
 */
export function nextPollAction(
  seconds: number,
  connected: boolean,
  fullEvery = connected ? 15 : 5
): 'full' | 'live' | null {
  if (seconds % fullEvery === 0) return 'full';
  return connected && seconds % 2 === 1 ? null : 'live';
}

/**
 * True when a profile update, such as a captain's presence heartbeat, changes nothing a
 * team list shows. Logos are left out: Realtime omits them unless they changed.
 */
export function isTeamUnchanged(teams: PublicTeamSummary[], profile: Profile): boolean {
  const team = teams.find((t) => t.id === profile.id);
  const listed = profile.role === 'user' && profile.approved;
  if (!team || !listed) return !team && !listed;
  return (
    team.teamName === profile.teamName &&
    (team.teamCode || 'TEAM') === (profile.teamCode || 'TEAM') &&
    team.teamColor === profile.teamColor &&
    team.captainName === profile.displayName &&
    team.totalPurse === profile.totalPurse &&
    team.remainingPurse === profile.remainingPurse
  );
}
