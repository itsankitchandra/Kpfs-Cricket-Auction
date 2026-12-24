import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

async function recordAuditEvent(
  supabaseAdmin: any,
  entry: {
    actionType: string;
    category: 'player' | 'registration' | 'captain' | 'system';
    title: string;
    details: string;
    actorName?: string;
    targetName?: string;
  }
): Promise<void> {
  try {
    const { error } = await supabaseAdmin.from('activity_logs').insert({
      action_type: entry.actionType,
      category: entry.category,
      title: entry.title,
      details: entry.details,
      actor_name: entry.actorName ?? 'Admin Host',
      target_name: entry.targetName ?? null,
    });
    if (!error) return;
    const { data: settingsRow } = await supabaseAdmin
      .from('auction_settings')
      .select('sponsors')
      .eq('id', 1)
      .maybeSingle();
    const rawSponsors = Array.isArray(settingsRow?.sponsors) ? [...settingsRow.sponsors] : [];
    const idx = rawSponsors.findIndex((s: any) => s?.id === '__kpfs_activity_logs__');
    let logs: any[] = [];
    if (idx >= 0 && typeof rawSponsors[idx]?.name === 'string') {
      try {
        const parsed = JSON.parse(rawSponsors[idx].name);
        if (Array.isArray(parsed)) logs = parsed;
      } catch {
        logs = [];
      }
    }
    const next = [
      { id: crypto.randomUUID(), ...entry, createdAt: new Date().toISOString() },
      ...logs,
    ].slice(0, 250);
    const marker = { id: '__kpfs_activity_logs__', name: JSON.stringify(next) };
    if (idx >= 0) rawSponsors[idx] = marker;
    else rawSponsors.push(marker);
    await supabaseAdmin.from('auction_settings').update({ sponsors: rawSponsors }).eq('id', 1);
  } catch {
    // non-fatal
  }
}

interface RewindAuctionBody {
  mode?: 'whole' | 'selected';
  playerIds?: string[];
  confirmText?: string;
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    return res.status(500).json({ error: 'Server missing SUPABASE_SERVICE_ROLE_KEY configuration.' });
  }

  const authHeader = req.headers?.authorization || '';
  const jwt = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!jwt) {
    return res.status(401).json({ error: 'Missing Authorization Bearer token.' });
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(jwt);
  if (userErr || !userData.user) {
    return res.status(401).json({ error: userErr?.message || 'Invalid session token.' });
  }

  const { data: callerProfile, error: callerErr } = await supabaseAdmin
    .from('profiles')
    .select('role, display_name, email')
    .eq('id', userData.user.id)
    .single();

  if (callerErr || !callerProfile || callerProfile.role !== 'admin') {
    return res.status(403).json({ error: 'Only Admins can rewind the auction.' });
  }

  const actorName = callerProfile.display_name
    ? `${callerProfile.display_name} (${userData.user.email || callerProfile.email || ''})`
    : String(userData.user.email || 'Admin Host');

  let body: RewindAuctionBody;
  try {
    body = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {}) as RewindAuctionBody;
  } catch {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }

  if (String(body.confirmText ?? '').trim() !== 'CONFIRM') {
    return res.status(400).json({ error: 'Type CONFIRM in uppercase to authorize auction rewind.' });
  }

  const mode = body.mode === 'whole' ? 'whole' : 'selected';
  const nowIso = new Date().toISOString();

  const allPlayers: Array<{
    id: string;
    status: string;
    sold_to_user_id: string | null;
    sold_price: number | null;
  }> = [];
  for (let from = 0; ; from += 1000) {
    const { data: pageRows, error: playersErr } = await supabaseAdmin
      .from('players')
      .select('id, status, sold_to_user_id, sold_price')
      .range(from, from + 999);
    if (playersErr) {
      return res.status(500).json({ error: playersErr.message });
    }
    const batch = (pageRows ?? []) as Array<{
      id: string;
      status: string;
      sold_to_user_id: string | null;
      sold_price: number | null;
    }>;
    allPlayers.push(...batch);
    if (batch.length < 1000) break;
  }

  const resetStageToLobby = async () => {
    const { error: stageErr } = await supabaseAdmin
      .from('auction_state')
      .update({
        active_player_id: null,
        status: 'waiting',
        current_bid: 0,
        bid_count: 0,
        highest_bidder_id: null,
        round_started_at: null,
        round_ends_at: null,
        paused_remaining_seconds: null,
        roulette_spin_id: null,
        roulette_player_id: null,
        roulette_pocket_color: null,
        roulette_slots: [],
        roulette_started_at: null,
        roulette_open: true,
        roulette_cue_at: null,
        updated_at: nowIso,
      })
      .eq('id', 1);
    if (stageErr) throw new Error(stageErr.message);
  };

  if (mode === 'whole') {
    const soldPlayers = (allPlayers ?? []).filter((p) => p.status === 'sold');
    const unsoldPlayers = (allPlayers ?? []).filter((p) => p.status === 'unsold');
    const refundedTotal = soldPlayers.reduce(
      (sum, p) => sum + Math.max(0, Number(p.sold_price ?? 0)),
      0
    );

    const { error: bidDelErr } = await supabaseAdmin
      .from('bids')
      .delete()
      .neq('id', '00000000-0000-0000-0000-000000000000');
    if (bidDelErr) return res.status(500).json({ error: bidDelErr.message });

    const { error: plyUpdErr } = await supabaseAdmin
      .from('players')
      .update({
        status: 'available',
        sold_to_user_id: null,
        sold_price: null,
        sold_at: null,
      })
      .neq('id', '00000000-0000-0000-0000-000000000000');
    if (plyUpdErr) return res.status(500).json({ error: plyUpdErr.message });

    const captains: Array<{ id: string; total_purse: number | null }> = [];
    for (let from = 0; ; from += 1000) {
      const { data: capPage, error: capErr } = await supabaseAdmin
        .from('profiles')
        .select('id, total_purse')
        .eq('role', 'user')
        .range(from, from + 999);
      if (capErr) return res.status(500).json({ error: capErr.message });
      const batch = (capPage ?? []) as Array<{ id: string; total_purse: number | null }>;
      captains.push(...batch);
      if (batch.length < 1000) break;
    }

    for (const c of captains) {
      const { error: refErr } = await supabaseAdmin
        .from('profiles')
        .update({ remaining_purse: c.total_purse })
        .eq('id', c.id);
      if (refErr) return res.status(500).json({ error: refErr.message });
    }

    try {
      await resetStageToLobby();
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed resetting stage state.',
      });
    }

    await recordAuditEvent(supabaseAdmin, {
      actionType: 'AUCTION_REWIND',
      category: 'system',
      title: 'Whole Auction Rewound to Lobby',
      details: `Returned ${soldPlayers.length} sold & ${unsoldPlayers.length} unsold player(s) to Available pool; refunded ₹${refundedTotal.toLocaleString('en-IN')}.`,
      actorName,
      targetName: `${soldPlayers.length + unsoldPlayers.length} players`,
    });

    return res.status(200).json({
      ok: true,
      rewoundSold: soldPlayers.length,
      rewoundUnsold: unsoldPlayers.length,
      refundedTotal,
    });
  }

  // Selective rewind for picked Sold & Unsold player IDs
  const requestedIds = Array.isArray(body.playerIds)
    ? Array.from(new Set(body.playerIds.map((id) => String(id).trim()).filter(Boolean)))
    : [];

  if (requestedIds.length === 0) {
    return res.status(400).json({ error: 'Select at least one Sold or Unsold player to rewind.' });
  }

  const targetIdSet = new Set(requestedIds);
  const targetPlayers = (allPlayers ?? []).filter(
    (p) => targetIdSet.has(p.id) && (p.status === 'sold' || p.status === 'unsold')
  );

  if (targetPlayers.length === 0) {
    return res.status(400).json({ error: 'No Sold or Unsold players matched your selection.' });
  }

  const targetIds = targetPlayers.map((p) => p.id);
  const targetSold = targetPlayers.filter((p) => p.status === 'sold');
  const targetUnsold = targetPlayers.filter((p) => p.status === 'unsold');

  const refundByCaptain = new Map<string, number>();
  let refundedTotal = 0;
  for (const p of targetSold) {
    const price = Math.max(0, Number(p.sold_price ?? 0));
    refundedTotal += price;
    if (p.sold_to_user_id && price > 0) {
      refundByCaptain.set(
        p.sold_to_user_id,
        (refundByCaptain.get(p.sold_to_user_id) ?? 0) + price
      );
    }
  }

  if (refundByCaptain.size > 0) {
    const captainIds = Array.from(refundByCaptain.keys());
    const capRows: Array<{ id: string; total_purse: number | null; remaining_purse: number | null }> = [];
    for (let i = 0; i < captainIds.length; i += 80) {
      const chunk = captainIds.slice(i, i + 80);
      const { data, error: capErr } = await supabaseAdmin
        .from('profiles')
        .select('id, total_purse, remaining_purse')
        .in('id', chunk);
      if (capErr) return res.status(500).json({ error: capErr.message });
      if (data) capRows.push(...data);
    }

    for (const c of capRows) {
      const refund = refundByCaptain.get(c.id) ?? 0;
      const nextRemaining = Math.min(
        Number(c.total_purse ?? 0),
        Math.max(0, Number(c.remaining_purse ?? 0)) + refund
      );
      const { error: refErr } = await supabaseAdmin
        .from('profiles')
        .update({ remaining_purse: nextRemaining })
        .eq('id', c.id);
      if (refErr) return res.status(500).json({ error: refErr.message });
    }
  }

  for (let i = 0; i < targetIds.length; i += 80) {
    const chunk = targetIds.slice(i, i + 80);
    const { error: bidDelErr } = await supabaseAdmin
      .from('bids')
      .delete()
      .in('player_id', chunk);
    if (bidDelErr) return res.status(500).json({ error: bidDelErr.message });

    const { error: plyUpdErr } = await supabaseAdmin
      .from('players')
      .update({
        status: 'available',
        sold_to_user_id: null,
        sold_price: null,
        sold_at: null,
      })
      .in('id', chunk);
    if (plyUpdErr) return res.status(500).json({ error: plyUpdErr.message });
  }

  const remainingFinishedCount = (allPlayers ?? []).filter(
    (p) => !targetIdSet.has(p.id) && (p.status === 'sold' || p.status === 'unsold')
  ).length;

  const { data: stageRow } = await supabaseAdmin
    .from('auction_state')
    .select('active_player_id, roulette_player_id')
    .eq('id', 1)
    .maybeSingle();

  const shouldResetStage =
    remainingFinishedCount === 0 ||
    (stageRow?.active_player_id && targetIdSet.has(String(stageRow.active_player_id))) ||
    (stageRow?.roulette_player_id && targetIdSet.has(String(stageRow.roulette_player_id)));

  if (shouldResetStage) {
    try {
      await resetStageToLobby();
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed resetting stage state.',
      });
    }
  }

  await recordAuditEvent(supabaseAdmin, {
    actionType: 'AUCTION_REWIND',
    category: 'system',
    title: `Selective Auction Rewind (${targetPlayers.length} Player(s))`,
    details: `Returned ${targetSold.length} sold & ${targetUnsold.length} unsold selected player(s) to Available pool; refunded ₹${refundedTotal.toLocaleString('en-IN')}.`,
    actorName: 'Admin Host',
    targetName: `${targetPlayers.length} selected players`,
  });

  return res.status(200).json({
    ok: true,
    rewoundSold: targetSold.length,
    rewoundUnsold: targetUnsold.length,
    refundedTotal,
  });
}
