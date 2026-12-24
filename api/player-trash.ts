import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

interface StashPlayerPayload {
  id?: string;
  name: string;
  employeeId?: string;
  role: string;
  category?: string;
  tier?: string;
  basePrice?: number;
  photoUrl?: string | null;
  country?: string;
  stats?: Record<string, unknown>;
}

const TRASH_MARKER_ID = '__kpfs_deleted_players__';
const LOGS_MARKER_ID = '__kpfs_activity_logs__';
const MAX_FALLBACK_TRASH = 30;
const MAX_FALLBACK_LOGS = 250;

function normalizeEmpId(raw: unknown): string | null {
  const s = String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
  return s || null;
}

async function appendAuditLog(
  supabaseAdmin: any,
  entry: {
    actionType: string;
    category: 'player' | 'registration' | 'captain' | 'system';
    title: string;
    details: string;
    actorName: string;
    targetName?: string;
  }
): Promise<void> {
  try {
    const { error } = await supabaseAdmin.from('activity_logs').insert({
      action_type: entry.actionType,
      category: entry.category,
      title: entry.title,
      details: entry.details,
      actor_name: entry.actorName,
      target_name: entry.targetName ?? null,
    });
    if (!error) return;
    const { data: settingsRow } = await supabaseAdmin
      .from('auction_settings')
      .select('sponsors')
      .eq('id', 1)
      .maybeSingle();
    const rawSponsors = Array.isArray(settingsRow?.sponsors) ? [...settingsRow.sponsors] : [];
    const idx = rawSponsors.findIndex((s: any) => s?.id === LOGS_MARKER_ID);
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
    ].slice(0, MAX_FALLBACK_LOGS);
    const marker = { id: LOGS_MARKER_ID, name: JSON.stringify(next) };
    if (idx >= 0) rawSponsors[idx] = marker;
    else rawSponsors.push(marker);
    await supabaseAdmin.from('auction_settings').update({ sponsors: rawSponsors }).eq('id', 1);
  } catch {
    // non-fatal
  }
}

async function readFallbackTrash(supabaseAdmin: any): Promise<any[]> {
  const { data: settingsRow } = await supabaseAdmin
    .from('auction_settings')
    .select('sponsors')
    .eq('id', 1)
    .maybeSingle();
  const rawSponsors = Array.isArray(settingsRow?.sponsors) ? settingsRow.sponsors : [];
  const marker = rawSponsors.find((s: any) => s?.id === TRASH_MARKER_ID);
  if (!marker?.name) return [];
  try {
    const parsed = JSON.parse(marker.name);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeFallbackTrash(supabaseAdmin: any, items: any[]): Promise<void> {
  const { data: settingsRow } = await supabaseAdmin
    .from('auction_settings')
    .select('sponsors')
    .eq('id', 1)
    .maybeSingle();
  const rawSponsors = Array.isArray(settingsRow?.sponsors) ? [...settingsRow.sponsors] : [];
  const idx = rawSponsors.findIndex((s: any) => s?.id === TRASH_MARKER_ID);
  const trimmed = items.slice(0, MAX_FALLBACK_TRASH);
  const marker = { id: TRASH_MARKER_ID, name: JSON.stringify(trimmed) };
  if (idx >= 0) rawSponsors[idx] = marker;
  else rawSponsors.push(marker);
  await supabaseAdmin
    .from('auction_settings')
    .update({ sponsors: rawSponsors, updated_at: new Date().toISOString() })
    .eq('id', 1);
}

function mapTrashRow(r: any) {
  return {
    id: String(r.id),
    originalPlayerId: r.original_player_id ? String(r.original_player_id) : r.originalPlayerId,
    name: String(r.name ?? ''),
    employeeId: r.employee_id ? String(r.employee_id) : r.employeeId || undefined,
    role: String(r.role ?? 'Batter'),
    category: r.category === 'Girls' ? 'Girls' : 'Boys',
    tier: String(r.tier ?? 'Set 1'),
    basePrice: Number(r.base_price ?? r.basePrice ?? 5000),
    photoUrl: r.photo_url !== undefined ? r.photo_url : r.photoUrl ?? null,
    country: String(r.country ?? 'India'),
    stats: (r.stats && typeof r.stats === 'object' ? r.stats : {}) as Record<string, unknown>,
    deletedBy: r.deleted_by ? String(r.deleted_by) : r.deletedBy || 'Admin Host',
    deletedAt: String(r.deleted_at ?? r.deletedAt ?? new Date().toISOString()),
  };
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (req.method !== 'GET' && req.method !== 'POST') {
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

  const { data: callerProfile } = await supabaseAdmin
    .from('profiles')
    .select('role, display_name, email')
    .eq('id', userData.user.id)
    .single();

  if (!callerProfile || callerProfile.role !== 'admin') {
    return res.status(403).json({ error: 'Only Admins can manage deleted player trash.' });
  }

  const actorName = callerProfile.display_name
    ? `${callerProfile.display_name} (${userData.user.email || callerProfile.email || ''})`
    : String(userData.user.email || 'Admin Host');

  if (req.method === 'GET') {
    const { data: tableRows, error: tableErr } = await supabaseAdmin
      .from('deleted_players_trash')
      .select('*')
      .order('deleted_at', { ascending: false })
      .limit(200);

    if (!tableErr && Array.isArray(tableRows)) {
      return res.status(200).json({ ok: true, items: tableRows.map(mapTrashRow) });
    }
    const fb = await readFallbackTrash(supabaseAdmin);
    return res.status(200).json({ ok: true, items: fb.map(mapTrashRow) });
  }

  let body: { action?: string; players?: StashPlayerPayload[]; trashId?: string };
  try {
    body = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {}) as {
      action?: string;
      players?: StashPlayerPayload[];
      trashId?: string;
    };
  } catch {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }

  const action = String(body.action || '').trim();

  if (action === 'stash') {
    const incoming = Array.isArray(body.players) ? body.players : [];
    if (incoming.length === 0) return res.status(200).json({ ok: true, count: 0 });

    const nowIso = new Date().toISOString();
    const rows = incoming.map((p) => ({
      original_player_id: p.id || null,
      name: String(p.name || '').trim() || 'Unknown Player',
      employee_id: normalizeEmpId(p.employeeId),
      role: String(p.role || 'Batter'),
      category: p.category === 'Girls' ? 'Girls' : 'Boys',
      tier: String(p.tier || 'Set 1'),
      base_price: Math.max(0, Number(p.basePrice ?? 5000) || 5000),
      photo_url: p.photoUrl ?? null,
      country: String(p.country || 'India'),
      stats: p.stats && typeof p.stats === 'object' ? p.stats : {},
      deleted_by: actorName,
      deleted_at: nowIso,
    }));

    const { error: insErr } = await supabaseAdmin.from('deleted_players_trash').insert(rows);
    if (!insErr) {
      return res.status(200).json({ ok: true, count: rows.length });
    }

    const fb = await readFallbackTrash(supabaseAdmin);
    const wrapped = rows.map((r) => ({ id: crypto.randomUUID(), ...r }));
    await writeFallbackTrash(supabaseAdmin, [...wrapped, ...fb]);
    return res.status(200).json({ ok: true, count: rows.length, storage: 'fallback' });
  }

  if (action === 'restore') {
    const trashId = String(body.trashId || '').trim();
    if (!trashId) return res.status(400).json({ error: 'Missing trashId.' });

    let found: any = null;
    let usingFallback = false;

    const { data: tableRow, error: tableErr } = await supabaseAdmin
      .from('deleted_players_trash')
      .select('*')
      .eq('id', trashId)
      .maybeSingle();

    if (!tableErr && tableRow) {
      found = mapTrashRow(tableRow);
    } else {
      const fb = await readFallbackTrash(supabaseAdmin);
      const hit = fb.find((i: any) => String(i.id) === trashId);
      if (hit) {
        found = mapTrashRow(hit);
        usingFallback = true;
      }
    }

    if (!found) {
      return res.status(404).json({ error: 'Deleted player record not found in trash.' });
    }

    const stats = found.stats || {};
    const insertPayload: Record<string, unknown> = {
      name: found.name,
      employee_id: found.employeeId || null,
      role: found.role || 'Batter',
      category: found.category === 'Girls' ? 'Girls' : 'Boys',
      tier: found.tier || 'Set 1',
      country: found.country || 'India',
      base_price: found.basePrice || 5000,
      matches: Number(stats.matches ?? 0),
      runs: Number(stats.runs ?? 0),
      wickets: Number(stats.wickets ?? 0),
      strike_rate: Number(stats.strikeRate ?? 0),
      economy: Number(stats.economy ?? 0),
      photo_url: found.photoUrl ?? null,
      status: 'available',
    };

    let { error: insErr } = await supabaseAdmin.from('players').insert(insertPayload);
    if (insErr && /employee_id|category/i.test(insErr.message)) {
      delete insertPayload.employee_id;
      delete insertPayload.category;
      const retry = await supabaseAdmin.from('players').insert(insertPayload);
      insErr = retry.error;
    }
    if (insErr) {
      return res.status(400).json({ error: `Failed restoring player: ${insErr.message}` });
    }

    if (usingFallback) {
      const fb = await readFallbackTrash(supabaseAdmin);
      await writeFallbackTrash(
        supabaseAdmin,
        fb.filter((i: any) => String(i.id) !== trashId)
      );
    } else {
      await supabaseAdmin.from('deleted_players_trash').delete().eq('id', trashId);
    }

    const label = `${found.name}${found.employeeId ? ` [${found.employeeId}]` : ''}`;
    await appendAuditLog(supabaseAdmin, {
      actionType: 'PLAYER_RESTORED',
      category: 'player',
      title: `Restored Deleted Player — ${found.name}`,
      details: `Restored ${label} (${found.category} • ${found.role}) from Trash back into Available Players Pool.`,
      actorName,
      targetName: label,
    });

    return res.status(200).json({ ok: true, restoredName: found.name });
  }

  if (action === 'purge') {
    const trashId = String(body.trashId || '').trim();
    if (!trashId) return res.status(400).json({ error: 'Missing trashId.' });
    const { error: delErr } = await supabaseAdmin
      .from('deleted_players_trash')
      .delete()
      .eq('id', trashId);
    if (delErr) {
      const fb = await readFallbackTrash(supabaseAdmin);
      await writeFallbackTrash(
        supabaseAdmin,
        fb.filter((i: any) => String(i.id) !== trashId)
      );
    }
    return res.status(200).json({ ok: true });
  }

  if (action === 'empty') {
    const { error: delErr } = await supabaseAdmin
      .from('deleted_players_trash')
      .delete()
      .neq('id', '00000000-0000-0000-0000-000000000000');
    if (delErr) {
      await writeFallbackTrash(supabaseAdmin, []);
    }
    await appendAuditLog(supabaseAdmin, {
      actionType: 'TRASH_EMPTIED',
      category: 'player',
      title: 'Emptied Deleted Players Trash',
      details: 'Permanently purged all items from Recently Deleted Players Trash.',
      actorName,
      targetName: 'Trash Bin',
    });
    return res.status(200).json({ ok: true });
  }

  return res.status(400).json({ error: 'Unsupported action.' });
}
