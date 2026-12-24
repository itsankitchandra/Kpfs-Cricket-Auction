import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

type LogCategory = 'player' | 'registration' | 'captain' | 'system';

interface CompactFallbackLog {
  id: string;
  actionType: string;
  category: LogCategory;
  title: string;
  details: string;
  actorName?: string;
  targetName?: string;
  createdAt: string;
}

const LOGS_MARKER_ID = '__kpfs_activity_logs__';
const MAX_FALLBACK_LOGS = 250;

function normCategory(raw: unknown): LogCategory {
  if (raw === 'player' || raw === 'registration' || raw === 'captain' || raw === 'system') {
    return raw;
  }
  return 'system';
}

async function fetchAllPaged<T = Record<string, any>>(
  buildPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const pageSize = 1000;
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await buildPage(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < pageSize) break;
  }
  return rows;
}

async function appendFallbackLog(supabaseAdmin: any, entry: CompactFallbackLog): Promise<void> {
  const { data: settingsRow } = await supabaseAdmin
    .from('auction_settings')
    .select('sponsors')
    .eq('id', 1)
    .maybeSingle();

  const rawSponsors = Array.isArray(settingsRow?.sponsors) ? [...settingsRow.sponsors] : [];
  const idx = rawSponsors.findIndex((s: any) => s?.id === LOGS_MARKER_ID);
  let logs: CompactFallbackLog[] = [];
  if (idx >= 0 && typeof rawSponsors[idx]?.name === 'string') {
    try {
      const parsed = JSON.parse(rawSponsors[idx].name);
      if (Array.isArray(parsed)) logs = parsed;
    } catch {
      logs = [];
    }
  }
  const next = [entry, ...logs].slice(0, MAX_FALLBACK_LOGS);
  const marker = { id: LOGS_MARKER_ID, name: JSON.stringify(next) };
  if (idx >= 0) rawSponsors[idx] = marker;
  else rawSponsors.push(marker);

  await supabaseAdmin
    .from('auction_settings')
    .update({ sponsors: rawSponsors, updated_at: new Date().toISOString() })
    .eq('id', 1);
}

async function readFallbackLogs(supabaseAdmin: any): Promise<CompactFallbackLog[]> {
  const { data: settingsRow } = await supabaseAdmin
    .from('auction_settings')
    .select('sponsors')
    .eq('id', 1)
    .maybeSingle();
  const rawSponsors = Array.isArray(settingsRow?.sponsors) ? settingsRow.sponsors : [];
  const marker = rawSponsors.find((s: any) => s?.id === LOGS_MARKER_ID);
  if (!marker?.name) return [];
  try {
    const parsed = JSON.parse(marker.name);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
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
    return res.status(403).json({ error: 'Only Admins can access activity logs.' });
  }

  const resolvedAdminActor = callerProfile.display_name
    ? `${callerProfile.display_name} (${userData.user.email || callerProfile.email || ''})`
    : String(userData.user.email || 'Admin Host');

  if (req.method === 'POST') {
    let body: Record<string, unknown>;
    try {
      body = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {}) as Record<string, unknown>;
    } catch {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }

    const actionType = String(body.actionType ?? 'ADMIN_ACTION').trim().slice(0, 64);
    const category = normCategory(body.category);
    const title = String(body.title ?? '').trim().slice(0, 140);
    const details = String(body.details ?? '').trim().slice(0, 500);
    if (!title || !details) {
      return res.status(400).json({ error: 'title and details are required.' });
    }

    const actorName = String(body.actorName ?? resolvedAdminActor).trim() || resolvedAdminActor;
    const targetName = body.targetName ? String(body.targetName).trim().slice(0, 180) : undefined;
    const nowIso = new Date().toISOString();

    const { data: inserted, error: insErr } = await supabaseAdmin
      .from('activity_logs')
      .insert({
        action_type: actionType,
        category,
        title,
        details,
        actor_name: actorName,
        target_name: targetName ?? null,
      })
      .select('id, created_at')
      .single();

    if (insErr) {
      const entry: CompactFallbackLog = {
        id: crypto.randomUUID(),
        actionType,
        category,
        title,
        details,
        actorName,
        targetName,
        createdAt: nowIso,
      };
      await appendFallbackLog(supabaseAdmin, entry);
      return res.status(200).json({ ok: true, id: entry.id, storage: 'fallback' });
    }

    return res.status(200).json({ ok: true, id: inserted?.id, storage: 'table' });
  }

  // GET: Return merged Audit Logs + Reconstructed Previous Actions from DB history (excluding bidding)
  let auditRows: Array<{
    id: string;
    actionType: string;
    category: LogCategory;
    title: string;
    details: string;
    actorName?: string;
    targetName?: string;
    source: 'audit';
    createdAt: string;
  }> = [];

  const { data: tableLogs, error: tableErr } = await supabaseAdmin
    .from('activity_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(500);

  if (!tableErr && Array.isArray(tableLogs)) {
    auditRows = tableLogs.map((r: any) => ({
      id: String(r.id),
      actionType: String(r.action_type ?? 'ADMIN_ACTION'),
      category: normCategory(r.category),
      title: String(r.title ?? ''),
      details: String(r.details ?? ''),
      actorName: r.actor_name ? String(r.actor_name) : undefined,
      targetName: r.target_name ? String(r.target_name) : undefined,
      source: 'audit' as const,
      createdAt: String(r.created_at),
    }));
  }

  const fallbackRows = await readFallbackLogs(supabaseAdmin);
  const seenAuditIds = new Set(auditRows.map((a) => a.id));
  for (const fb of fallbackRows) {
    if (!seenAuditIds.has(fb.id)) {
      auditRows.push({
        id: fb.id,
        actionType: fb.actionType,
        category: normCategory(fb.category),
        title: fb.title,
        details: fb.details,
        actorName: fb.actorName,
        targetName: fb.targetName,
        source: 'audit',
        createdAt: fb.createdAt,
      });
    }
  }

  const [registrations, players, captains] = await Promise.all([
    fetchAllPaged<any>((from, to) =>
      supabaseAdmin
        .from('player_registrations')
        .select('id, name, employee_id, email, role, category, status, source, invite_sent_at, approved_player_id, approved_at, created_at')
        .order('created_at', { ascending: false })
        .range(from, to)
    ).catch(() => []),
    fetchAllPaged<any>((from, to) =>
      supabaseAdmin
        .from('players')
        .select('id, name, employee_id, role, category, tier, created_at')
        .order('created_at', { ascending: false })
        .range(from, to)
    ).catch(() => []),
    fetchAllPaged<any>((from, to) =>
      supabaseAdmin
        .from('profiles')
        .select('id, display_name, team_name, team_code, email, role, invited_at, created_at')
        .eq('role', 'user')
        .order('created_at', { ascending: false })
        .range(from, to)
    ).catch(() => []),
  ]);

  return res.status(200).json({
    ok: true,
    auditLogs: auditRows,
    registrations,
    players,
    captains,
  });
}
