import { createClient } from '@supabase/supabase-js';

const WELCOME_THEME_IDS = [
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

const EVENT_PROFILE_MARKER_ID = '__kpfs_event_profile__';
const DEFAULT_INTERVAL_MINUTES = 10;
const ENTER_DEBOUNCE_MS = 1000;

interface SponsorMarker {
  id: string;
  name: string;
  tagline?: string;
  amount?: number;
}

interface StoredEventProfile {
  eventName?: string;
  subtitle?: string;
  managedBy?: string;
  logoUrl?: string;
  welcomeStyle?: string;
  welcomeAutoIndex?: number;
  welcomeAutoUpdatedAt?: string | null;
  welcomeAutoIntervalMinutes?: number;
  welcomeIntensity?: string;
  welcomeSpeed?: number;
}

function clampInterval(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_INTERVAL_MINUTES;
  return Math.max(1, Math.min(180, Math.round(num)));
}

function normalizeIndex(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return 0;
  return ((Math.trunc(num) % WELCOME_THEME_IDS.length) + WELCOME_THEME_IDS.length) % WELCOME_THEME_IDS.length;
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    return res.status(500).json({ error: 'Missing Supabase server configuration.' });
  }

  let reason: 'enter' | 'interval' = 'enter';
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    if (body?.reason === 'interval') reason = 'interval';
  } catch {
    reason = 'enter';
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: row, error: fetchErr } = await supabaseAdmin
    .from('auction_settings')
    .select('id, auction_name, sponsors')
    .eq('id', 1)
    .single();

  if (fetchErr || !row) {
    return res.status(500).json({ error: fetchErr?.message ?? 'Failed loading settings.' });
  }

  const rawSponsors = Array.isArray(row.sponsors) ? (row.sponsors as SponsorMarker[]) : [];
  const existingMarker = rawSponsors.find((s) => s.id === EVENT_PROFILE_MARKER_ID);

  let parsed: StoredEventProfile = {
    eventName: String(row.auction_name || 'KPFS PREMIERE LEAGUE 2027'),
    subtitle: 'Live Cricket Player Auction',
    managedBy: 'Kalpa Prisha Fund Services (KPFS)',
    welcomeStyle: 'stadium',
    welcomeAutoIndex: 0,
    welcomeAutoUpdatedAt: null,
    welcomeAutoIntervalMinutes: DEFAULT_INTERVAL_MINUTES,
    welcomeIntensity: 'balanced',
    welcomeSpeed: 1.0,
  };

  if (existingMarker?.name) {
    try {
      parsed = { ...parsed, ...(JSON.parse(existingMarker.name) as StoredEventProfile) };
    } catch {
      // keep defaults
    }
  }

  const nowMs = Date.now();
  const intervalMinutes = clampInterval(parsed.welcomeAutoIntervalMinutes);
  const currentIndex = normalizeIndex(parsed.welcomeAutoIndex);

  if (parsed.welcomeStyle !== 'auto') {
    const fixedIdx = WELCOME_THEME_IDS.indexOf(
      parsed.welcomeStyle as (typeof WELCOME_THEME_IDS)[number]
    );
    const activeIdx = fixedIdx >= 0 ? fixedIdx : 0;
    return res.status(200).json({
      advanced: false,
      mode: 'fixed',
      activeIndex: activeIdx,
      activeStyle: WELCOME_THEME_IDS[activeIdx],
      welcomeAutoUpdatedAt: parsed.welcomeAutoUpdatedAt ?? null,
      intervalMinutes,
      serverNowMs: nowMs,
    });
  }

  const lastUpdatedMs = parsed.welcomeAutoUpdatedAt ? Date.parse(parsed.welcomeAutoUpdatedAt) : 0;
  const elapsedMs = Number.isFinite(lastUpdatedMs) && lastUpdatedMs > 0 ? nowMs - lastUpdatedMs : Number.POSITIVE_INFINITY;

  if (reason === 'enter' && elapsedMs < ENTER_DEBOUNCE_MS) {
    return res.status(200).json({
      advanced: false,
      mode: 'auto',
      activeIndex: currentIndex,
      activeStyle: WELCOME_THEME_IDS[currentIndex],
      welcomeAutoUpdatedAt: parsed.welcomeAutoUpdatedAt ?? null,
      intervalMinutes,
      serverNowMs: nowMs,
    });
  }

  if (reason === 'interval' && elapsedMs < intervalMinutes * 60_000 - 2000) {
    return res.status(200).json({
      advanced: false,
      mode: 'auto',
      activeIndex: currentIndex,
      activeStyle: WELCOME_THEME_IDS[currentIndex],
      welcomeAutoUpdatedAt: parsed.welcomeAutoUpdatedAt ?? null,
      intervalMinutes,
      serverNowMs: nowMs,
    });
  }

  const nextIndex = (currentIndex + 1) % WELCOME_THEME_IDS.length;
  const nextUpdatedAt = new Date(nowMs).toISOString();
  const nextProfile: StoredEventProfile = {
    ...parsed,
    welcomeAutoIndex: nextIndex,
    welcomeAutoUpdatedAt: nextUpdatedAt,
    welcomeAutoIntervalMinutes: intervalMinutes,
  };

  const withoutMarker = rawSponsors.filter((s) => s.id !== EVENT_PROFILE_MARKER_ID);
  const nextSponsors: SponsorMarker[] = [
    ...withoutMarker,
    { id: EVENT_PROFILE_MARKER_ID, name: JSON.stringify(nextProfile) },
  ];

  const { error: updErr } = await supabaseAdmin
    .from('auction_settings')
    .update({
      sponsors: nextSponsors,
      updated_at: nextUpdatedAt,
    })
    .eq('id', 1);

  if (updErr) {
    return res.status(500).json({ error: updErr.message });
  }

  return res.status(200).json({
    advanced: true,
    mode: 'auto',
    activeIndex: nextIndex,
    activeStyle: WELCOME_THEME_IDS[nextIndex],
    welcomeAutoUpdatedAt: nextUpdatedAt,
    intervalMinutes,
    serverNowMs: nowMs,
  });
}
