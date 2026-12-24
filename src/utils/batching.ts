export const MULTI_CAPTAIN_PALETTE: readonly string[] = [
  '#0EA5E9',
  '#F59E0B',
  '#EF4444',
  '#A855F7',
  '#10B981',
  '#EC4899',
  '#0DC0E8',
  '#F97316',
  '#6366F1',
  '#14B8A6',
  '#E11D48',
  '#84CC16',
  '#8B5CF6',
  '#06B6D4',
  '#D97706',
  '#3B82F6',
];

/**
 * Splits an array of IDs or rows into bounded chunks so Supabase `.in(...)` queries
 * and batch RPCs stay safely under URL length and payload limits for unlimited players.
 */
export function chunkItems<T>(items: readonly T[], chunkSize = 80): T[][] {
  const safeSize = Math.max(1, Math.floor(chunkSize));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    chunks.push(items.slice(i, i + safeSize));
  }
  return chunks;
}

/**
 * Picks a distinct team badge color from the 16-color captain palette cleanly across 10+ captains.
 */
export function pickDistinctCaptainColor(
  index: number,
  preferred?: string | null
): string {
  const cleaned = typeof preferred === 'string' ? preferred.trim() : '';
  if (/^#[0-9a-fA-F]{6}$/.test(cleaned)) {
    return cleaned;
  }
  const safeIdx = ((Math.trunc(index) % MULTI_CAPTAIN_PALETTE.length) + MULTI_CAPTAIN_PALETTE.length) %
    MULTI_CAPTAIN_PALETTE.length;
  return MULTI_CAPTAIN_PALETTE[safeIdx];
}

/**
 * Generates an uppercase 2-4 char team code and appends a short numeric suffix when
 * an existing team already uses that code (prevents duplicate codes across 10+ captains).
 */
export function makeUniqueTeamCode(
  teamName: string,
  usedCodes: Set<string>
): string {
  const cleaned = String(teamName || '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase();
  const base = cleaned.slice(0, 4) || 'CAPT';
  if (!usedCodes.has(base)) {
    usedCodes.add(base);
    return base;
  }
  const prefix = base.slice(0, 3) || 'CAP';
  let suffix = 2;
  while (suffix < 99) {
    const candidate = `${prefix}${suffix}`;
    if (!usedCodes.has(candidate)) {
      usedCodes.add(candidate);
      return candidate;
    }
    suffix += 1;
  }
  const fallback = `${base.slice(0, 2)}${usedCodes.size + 1}`;
  usedCodes.add(fallback);
  return fallback;
}
