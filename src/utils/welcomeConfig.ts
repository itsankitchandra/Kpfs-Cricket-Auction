export const WELCOME_THEME_IDS = [
  'stadium',
  'minimal',
  'broadcast',
  'aurora',
  'cricket',
  'playground',
  'kinetic',
  'plexus',
  'orbital',
  'victory',
] as const;

export type WelcomeThemeStyleId = (typeof WELCOME_THEME_IDS)[number];

export type WelcomeAnimationStyle = 'auto' | WelcomeThemeStyleId;

export type WelcomeAnimationIntensity = 'subtle' | 'balanced' | 'vivid';

export const ROULETTE_THEME_IDS = ['kpfs', 'classic'] as const;

export type RouletteThemeId = (typeof ROULETTE_THEME_IDS)[number];

export const DEFAULT_ROULETTE_THEME: RouletteThemeId = 'kpfs';

/**
 * Normalizes a saved roulette wheel theme identifier, defaulting to `'kpfs'` when unset or unknown.
 */
export function normalizeRouletteTheme(val?: unknown): RouletteThemeId {
  return val === 'classic' ? 'classic' : DEFAULT_ROULETTE_THEME;
}

export interface EventProfile {
  eventName: string;
  subtitle: string;
  managedBy: string;
  logoUrl?: string;
  teamLogos?: Record<string, string>;
  registrationsOpen?: boolean;
  welcomeStyle?: WelcomeAnimationStyle;
  welcomeAutoIndex?: number;
  welcomeAutoUpdatedAt?: string | null;
  welcomeAutoIntervalMinutes?: number;
  welcomeIntensity?: WelcomeAnimationIntensity;
  welcomeSpeed?: number;
  rouletteTheme?: RouletteThemeId;
}

export const DEFAULT_WELCOME_STYLE: WelcomeAnimationStyle = 'stadium';
export const DEFAULT_WELCOME_INTERVAL_MINUTES = 10;
export const DEFAULT_WELCOME_INTENSITY: WelcomeAnimationIntensity = 'balanced';
export const DEFAULT_WELCOME_SPEED = 1.0;

export const DEFAULT_EVENT_PROFILE: EventProfile = {
  eventName: 'KPFS PREMIERE LEAGUE 2027',
  subtitle: 'Live Cricket Player Auction',
  managedBy: 'Kalpa Prisha Fund Services (KPFS)',
  registrationsOpen: true,
  welcomeStyle: DEFAULT_WELCOME_STYLE,
  welcomeAutoIndex: 0,
  welcomeAutoUpdatedAt: null,
  welcomeAutoIntervalMinutes: DEFAULT_WELCOME_INTERVAL_MINUTES,
  welcomeIntensity: DEFAULT_WELCOME_INTENSITY,
  welcomeSpeed: DEFAULT_WELCOME_SPEED,
  rouletteTheme: DEFAULT_ROULETTE_THEME,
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

export function resolveConcreteWelcomeStyle(
  profile?: Partial<EventProfile> | null
): WelcomeThemeStyleId {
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
  const cleanName = String(
    raw?.eventName ?? fallbackAuctionName ?? DEFAULT_EVENT_PROFILE.eventName
  ).trim();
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

  const cleanTeamLogos =
    raw?.teamLogos && typeof raw.teamLogos === 'object' && !Array.isArray(raw.teamLogos)
      ? Object.fromEntries(
          Object.entries(raw.teamLogos).filter(
            ([k, v]) => typeof k === 'string' && typeof v === 'string' && v.trim().length > 0
          )
        )
      : undefined;

  return {
    eventName: cleanName || DEFAULT_EVENT_PROFILE.eventName,
    subtitle: cleanSub || DEFAULT_EVENT_PROFILE.subtitle,
    managedBy: cleanOrg || DEFAULT_EVENT_PROFILE.managedBy,
    logoUrl: cleanLogo || undefined,
    ...(cleanTeamLogos && Object.keys(cleanTeamLogos).length > 0
      ? { teamLogos: cleanTeamLogos }
      : {}),
    registrationsOpen: raw?.registrationsOpen === false ? false : true,
    welcomeStyle,
    welcomeAutoIndex,
    welcomeAutoUpdatedAt: raw?.welcomeAutoUpdatedAt ?? null,
    welcomeAutoIntervalMinutes: clampWelcomeIntervalMinutes(raw?.welcomeAutoIntervalMinutes),
    welcomeIntensity,
    welcomeSpeed: clampWelcomeSpeed(raw?.welcomeSpeed),
    rouletteTheme: normalizeRouletteTheme(raw?.rouletteTheme),
  };
}
