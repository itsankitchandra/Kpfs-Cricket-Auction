import {
  AuctionPublicState,
  AuctionSettings,
  BidIncrementSlab,
  EventProfile,
  Player,
  PlayerCategory,
  Profile,
  WELCOME_THEME_IDS,
  WelcomeAnimationIntensity,
  WelcomeAnimationStyle,
  WelcomeThemeStyleId,
} from '../types/auction';
import {
  BudgetConfig,
  DEFAULT_BUDGET_CONFIG,
  Purchase,
  TeamBudgetSummary,
  calculateTeamBudget,
  createBudgetConfig,
} from './calc';

const EVENT_PROFILE_CACHE_KEY = 'kpfs_event_profile_cache';

export const DEFAULT_WELCOME_STYLE: WelcomeAnimationStyle = 'stadium';
export const DEFAULT_WELCOME_INTERVAL_MINUTES = 10;
export const DEFAULT_WELCOME_INTENSITY: WelcomeAnimationIntensity = 'balanced';
export const DEFAULT_WELCOME_SPEED = 1.0;

export const DEFAULT_EVENT_PROFILE: EventProfile = {
  eventName: 'KPFS PREMIERE LEAGUE 2027',
  subtitle: 'Live Cricket Player Auction',
  managedBy: 'Kalpa Prisha Fund Services (KPFS)',
  welcomeStyle: DEFAULT_WELCOME_STYLE,
  welcomeAutoIndex: 0,
  welcomeAutoUpdatedAt: null,
  welcomeAutoIntervalMinutes: DEFAULT_WELCOME_INTERVAL_MINUTES,
  welcomeIntensity: DEFAULT_WELCOME_INTENSITY,
  welcomeSpeed: DEFAULT_WELCOME_SPEED,
};

export function clampWelcomeIntervalMinutes(val?: number | null): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_WELCOME_INTERVAL_MINUTES;
  return Math.max(1, Math.min(180, Math.round(num)));
}

export function clampWelcomeSpeed(val?: number | null): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return DEFAULT_WELCOME_SPEED;
  return Math.round(Math.max(0.5, Math.min(1.8, num)) * 10) / 10;
}

export function resolveConcreteWelcomeStyle(profile?: Partial<EventProfile> | null): WelcomeThemeStyleId {
  const raw = profile?.welcomeStyle;
  if (raw === 'auto') {
    const idx = Number.isFinite(Number(profile?.welcomeAutoIndex))
      ? ((Math.trunc(Number(profile?.welcomeAutoIndex)) % WELCOME_THEME_IDS.length) +
          WELCOME_THEME_IDS.length) %
        WELCOME_THEME_IDS.length
      : 0;
    return WELCOME_THEME_IDS[idx];
  }
  if (raw && (WELCOME_THEME_IDS as readonly string[]).includes(raw)) {
    return raw as WelcomeThemeStyleId;
  }
  return 'stadium';
}

export function createEventProfile(
  raw?: Partial<EventProfile> | null,
  fallbackAuctionName?: string
): EventProfile {
  const cleanName = String(raw?.eventName ?? fallbackAuctionName ?? DEFAULT_EVENT_PROFILE.eventName).trim();
  const cleanSub = String(raw?.subtitle ?? DEFAULT_EVENT_PROFILE.subtitle).trim();
  const cleanOrg = String(raw?.managedBy ?? DEFAULT_EVENT_PROFILE.managedBy).trim();
  const cleanLogo = raw?.logoUrl ? String(raw.logoUrl).trim() : '';
  const styleCandidate = raw?.welcomeStyle;
  const welcomeStyle: WelcomeAnimationStyle =
    styleCandidate === 'auto' ||
    (styleCandidate && (WELCOME_THEME_IDS as readonly string[]).includes(styleCandidate))
      ? (styleCandidate as WelcomeAnimationStyle)
      : DEFAULT_WELCOME_STYLE;
  const rawIdx = Number(raw?.welcomeAutoIndex ?? 0);
  const welcomeAutoIndex = Number.isFinite(rawIdx)
    ? ((Math.trunc(rawIdx) % WELCOME_THEME_IDS.length) + WELCOME_THEME_IDS.length) %
      WELCOME_THEME_IDS.length
    : 0;
  const welcomeIntensity: WelcomeAnimationIntensity =
    raw?.welcomeIntensity === 'subtle' ||
    raw?.welcomeIntensity === 'vivid' ||
    raw?.welcomeIntensity === 'balanced'
      ? raw.welcomeIntensity
      : DEFAULT_WELCOME_INTENSITY;
  return {
    eventName: cleanName || DEFAULT_EVENT_PROFILE.eventName,
    subtitle: cleanSub || DEFAULT_EVENT_PROFILE.subtitle,
    managedBy: cleanOrg || DEFAULT_EVENT_PROFILE.managedBy,
    logoUrl: cleanLogo || undefined,
    welcomeStyle,
    welcomeAutoIndex,
    welcomeAutoUpdatedAt: raw?.welcomeAutoUpdatedAt ?? null,
    welcomeAutoIntervalMinutes: clampWelcomeIntervalMinutes(raw?.welcomeAutoIntervalMinutes),
    welcomeIntensity,
    welcomeSpeed: clampWelcomeSpeed(raw?.welcomeSpeed),
  };
}

export function cacheEventProfile(profile: EventProfile): void {
  if (typeof window === 'undefined') return;
  try {
    // Store display identity only; never store or decide Welcome rotation state locally
    const identityOnly = {
      eventName: profile.eventName,
      subtitle: profile.subtitle,
      managedBy: profile.managedBy,
      logoUrl: profile.logoUrl,
    };
    window.localStorage.setItem(EVENT_PROFILE_CACHE_KEY, JSON.stringify(identityOnly));
  } catch {
    // Ignore storage quota errors
  }
}

export function readCachedEventProfile(): EventProfile {
  if (typeof window === 'undefined') return DEFAULT_EVENT_PROFILE;
  try {
    const raw = window.localStorage.getItem(EVENT_PROFILE_CACHE_KEY);
    if (!raw) return DEFAULT_EVENT_PROFILE;
    return createEventProfile(JSON.parse(raw) as Partial<EventProfile>);
  } catch {
    return DEFAULT_EVENT_PROFILE;
  }
}

export function syncDocumentTitle(profile?: Partial<EventProfile> | null, auctionNameFallback?: string): void {
  if (typeof document === 'undefined') return;
  const resolved = createEventProfile(profile, auctionNameFallback);
  document.title = `${resolved.eventName} • ${resolved.subtitle}`;
}

export const DEFAULT_SETTINGS: AuctionSettings = {
  auctionName: DEFAULT_EVENT_PROFILE.eventName,
  currencyLabel: '₹',
  timerDuration: 30,
  autoResetLast5s: true,
  autoResetSeconds: 10,
  defaultBasePrice: DEFAULT_BUDGET_CONFIG.categories.Boys.basePrice,
  minSquadSize: 5,
  maxSquadSize: DEFAULT_BUDGET_CONFIG.squadSize,
  auctionTheme: 'classic',
  overlayTheme: 'ribbon',
  orderMode: 'random',
  autoNextPlayer: false,
  showSponsor: false,
  sponsors: [],
  slabs: [
    { id: 'slab_1', upTo: 1000, increment: 100 },
    { id: 'slab_2', upTo: 10000, increment: 500 },
    { id: 'slab_3', upTo: null, increment: 1000 },
  ],
  categoryRules: DEFAULT_BUDGET_CONFIG,
  eventProfile: DEFAULT_EVENT_PROFILE,
};

export function getEffectiveCategoryRules(settings: AuctionSettings): BudgetConfig {
  return createBudgetConfig(
    settings.categoryRules ?? {
      teamBudget: DEFAULT_BUDGET_CONFIG.teamBudget,
      squadSize: settings.maxSquadSize || DEFAULT_BUDGET_CONFIG.squadSize,
      categories: DEFAULT_BUDGET_CONFIG.categories,
    }
  );
}

export function getIncrementForBid(currentBid: number, slabs: BidIncrementSlab[]): number {
  if (!slabs || slabs.length === 0) return 100;

  const sorted = [...slabs].sort((a, b) => {
    if (a.upTo === null && b.upTo === null) return 0;
    if (a.upTo === null) return 1;
    if (b.upTo === null) return -1;
    return a.upTo - b.upTo;
  });

  const matched = sorted.find((slab) => slab.upTo === null || currentBid < slab.upTo);
  return matched ? Math.max(1, matched.increment) : sorted[sorted.length - 1].increment;
}

export function getBidderSquadCount(userId: string, players: Player[]): number {
  let count = 0;
  for (const p of players) {
    if (p.status === 'sold' && p.soldToUserId === userId) count += 1;
  }
  return count;
}

export function calculatePurseReservation(
  remainingPurse: number,
  wonPlayersOrCount: Player[] | number,
  settings: AuctionSettings,
  activeCategory: PlayerCategory = 'Boys'
): {
  summary: TeamBudgetSummary;
  reserveBalance: number;
  balancePlayers: number;
  availableBalance: number;
  maxBidAllowed: number;
  boysCount: number;
  girlsCount: number;
  isCategoryFull: boolean;
  maxBidNextBoy: number;
  maxBidNextGirl: number;
} {
  const config = getEffectiveCategoryRules(settings);
  const purchases: Purchase[] = Array.isArray(wonPlayersOrCount)
    ? wonPlayersOrCount.map((p, idx) => ({
        sr: idx + 1,
        teamId: 'team',
        type: p.category === 'Girls' ? 'Girls' : 'Boys',
        playerName: p.name,
        price: Number(p.soldPrice ?? p.basePrice ?? 0),
      }))
    : Array.from({ length: Math.max(0, wonPlayersOrCount) }, (_, idx) => ({
        sr: idx + 1,
        teamId: 'team',
        type: 'Boys' as PlayerCategory,
        playerName: `Slot ${idx + 1}`,
        price: 0,
      }));

  const usedAmount = purchases.reduce((sum, p) => sum + p.price, 0);
  const effectiveBudget = remainingPurse + usedAmount;
  const summary = calculateTeamBudget(
    { id: 'team', name: 'Team', budget: effectiveBudget },
    purchases,
    config
  );

  const balancePlayers = Math.max(0, summary.squadSize - summary.totalBought);
  return {
    summary,
    reserveBalance: summary.requiredReserve,
    balancePlayers,
    availableBalance: summary.balance,
    maxBidAllowed: summary.maxBidNextPlayer[activeCategory],
    boysCount: summary.boughtCount.Boys,
    girlsCount: summary.boughtCount.Girls,
    isCategoryFull: summary.categories[activeCategory].isFull,
    maxBidNextBoy: summary.maxBidNextPlayer.Boys,
    maxBidNextGirl: summary.maxBidNextPlayer.Girls,
  };
}

export function calculateBidderMaxBid(
  bidder: Pick<Profile, 'id' | 'teamName' | 'totalPurse' | 'remainingPurse'>,
  players: Player[],
  settings: AuctionSettings,
  activeCategory: PlayerCategory = 'Boys'
) {
  const wonPlayers = players.filter((p) => p.status === 'sold' && p.soldToUserId === bidder.id);
  const res = calculatePurseReservation(
    bidder.remainingPurse,
    wonPlayers,
    settings,
    activeCategory
  );
  return {
    ...res,
    squadCount: wonPlayers.length,
  };
}

export function computeMinimumNextBid(
  stage: Pick<AuctionPublicState, 'bidCount' | 'currentBid'>,
  activePlayer: Player | null | undefined,
  settings: AuctionSettings
): number {
  if (!activePlayer) return 0;
  if (stage.bidCount === 0) {
    return activePlayer.basePrice;
  }
  return stage.currentBid + getIncrementForBid(stage.currentBid, settings.slabs);
}

export function computeRemainingSeconds(
  stage: AuctionPublicState,
  defaultDuration: number,
  clockOffsetMs = 0
): number {
  if (stage.status === 'paused') {
    return Math.max(0, stage.pausedRemainingSeconds ?? defaultDuration);
  }
  if (stage.status === 'waiting') {
    return defaultDuration;
  }
  if (stage.status === 'sold' || stage.status === 'unsold') {
    return 0;
  }
  if (!stage.roundEndsAt) {
    return defaultDuration;
  }
  const nowMs = Date.now() + clockOffsetMs;
  const endMs = new Date(stage.roundEndsAt).getTime();
  return Math.max(0, Math.ceil((endMs - nowMs) / 1000));
}
