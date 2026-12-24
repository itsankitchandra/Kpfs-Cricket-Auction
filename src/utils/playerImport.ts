import { auctionBackend } from '../services/backend';
import type { AuctionSettings, Player } from '../types/auction';
import type { ParsedInvitedPlayer } from './captainImport';

/** Adds Excel player rows straight to the auction pool, skipping names already in it. */
export async function importPlayerRows(
  rows: ParsedInvitedPlayer[],
  existing: Player[],
  settings: AuctionSettings
): Promise<{ added: number; skipped: number }> {
  const seen = new Set(existing.map((p) => p.name.trim().toLowerCase()));
  const fresh = rows.filter((row) => {
    const key = row.playerName.trim().toLowerCase();
    if (row.errors.length > 0 || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (fresh.length > 0) {
    await auctionBackend.bulkImportPlayers(
      fresh.map((row) => ({
        name: row.playerName,
        role: row.role,
        category: row.category,
        tier: row.tier,
        basePrice: settings.categoryRules?.categories[row.category]?.basePrice ?? settings.defaultBasePrice,
        stats: { matches: 0, runs: 0, wickets: 0, strikeRate: 0, economy: 0 },
      }))
    );
  }
  return { added: fresh.length, skipped: rows.length - fresh.length };
}
