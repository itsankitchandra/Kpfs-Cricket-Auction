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

export default async function handler(req: any, res: any) {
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

  // 1. Verify caller is an authenticated Admin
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
    return res.status(403).json({ error: 'Only Admins can delete Captain accounts.' });
  }

  const actorName = callerProfile.display_name
    ? `${callerProfile.display_name} (${userData.user.email || callerProfile.email || ''})`
    : String(userData.user.email || 'Admin Host');

  let body: { userId?: string };
  try {
    body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) as {
      userId?: string;
    };
  } catch {
    return res.status(400).json({ error: 'Invalid request body.' });
  }
  const userId = String(body?.userId || '').trim();
  if (!userId) {
    return res.status(400).json({ error: 'Missing Captain userId.' });
  }

  // 2. Verify target profile is a Captain ('user' role) so hosts/roulette cannot be deleted here
  const { data: target, error: targetErr } = await supabaseAdmin
    .from('profiles')
    .select('id, role, display_name, team_name')
    .eq('id', userId)
    .maybeSingle();

  if (targetErr) {
    return res.status(400).json({ error: targetErr.message });
  }
  if (!target) {
    return res.status(404).json({ error: 'Captain account not found.' });
  }
  if (target.role !== 'user') {
    return res.status(400).json({ error: 'Only Captain accounts can be deleted here.' });
  }

  // 3. Release any sold players assigned to this Captain back into the available pool
  const { error: releaseErr } = await supabaseAdmin
    .from('players')
    .update({
      status: 'available',
      sold_to_user_id: null,
      sold_price: null,
      sold_at: null,
    })
    .eq('sold_to_user_id', userId);

  if (releaseErr) {
    return res.status(400).json({ error: `Failed releasing Captain players: ${releaseErr.message}` });
  }

  // 4. Delete Captain's bids and reconcile active stage if they were leading bidder
  await supabaseAdmin.from('bids').delete().eq('user_id', userId);

  const { data: stateRow } = await supabaseAdmin
    .from('auction_state')
    .select('active_player_id, highest_bidder_id')
    .eq('id', 1)
    .maybeSingle();

  if (stateRow?.highest_bidder_id === userId && stateRow.active_player_id) {
    const { data: remainingBids } = await supabaseAdmin
      .from('bids')
      .select('user_id, amount')
      .eq('player_id', stateRow.active_player_id)
      .order('amount', { ascending: false });

    const topBid = remainingBids?.[0];
    let fallbackBase = 0;
    if (!topBid) {
      const { data: activePlayer } = await supabaseAdmin
        .from('players')
        .select('base_price')
        .eq('id', stateRow.active_player_id)
        .maybeSingle();
      fallbackBase = Number(activePlayer?.base_price ?? 0);
    }

    await supabaseAdmin
      .from('auction_state')
      .update({
        highest_bidder_id: topBid?.user_id ?? null,
        current_bid: topBid ? Number(topBid.amount) : fallbackBase,
        bid_count: remainingBids?.length ?? 0,
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1);
  }

  // 5. Delete Supabase Auth user (cascades to public.profiles), fallback delete profile row if orphan
  const { error: delAuthErr } = await supabaseAdmin.auth.admin.deleteUser(userId);
  if (delAuthErr && !/not found/i.test(delAuthErr.message)) {
    return res.status(400).json({ error: `Failed deleting Captain auth user: ${delAuthErr.message}` });
  }

  await supabaseAdmin.from('profiles').delete().eq('id', userId);

  await recordAuditEvent(supabaseAdmin, {
    actionType: 'CAPTAIN_DELETED',
    category: 'captain',
    title: `Captain Deleted — ${target.team_name}`,
    details: `Removed Captain ${target.display_name} (${target.team_name}) and returned any bought players to Available pool.`,
    actorName,
    targetName: `${target.display_name} (${target.team_name})`,
  });

  return res.status(200).json({
    ok: true,
    deletedUserId: userId,
    captainName: target.display_name,
    teamName: target.team_name,
  });
}
