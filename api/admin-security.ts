import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const DEVICES_MARKER_ID = '__kpfs_device_sessions__';
const LOGS_MARKER_ID = '__kpfs_activity_logs__';
const MAX_FALLBACK_DEVICES = 80;
const MAX_FALLBACK_LOGS = 250;

function extractClientIp(req: any): string {
  const fwd = req.headers?.['x-forwarded-for'] || req.headers?.['x-real-ip'] || '';
  const first = String(fwd).split(',')[0]?.trim();
  return first || 'Unknown';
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

async function readFallbackDevices(supabaseAdmin: any): Promise<any[]> {
  const { data: settingsRow } = await supabaseAdmin
    .from('auction_settings')
    .select('sponsors')
    .eq('id', 1)
    .maybeSingle();
  const rawSponsors = Array.isArray(settingsRow?.sponsors) ? settingsRow.sponsors : [];
  const marker = rawSponsors.find((s: any) => s?.id === DEVICES_MARKER_ID);
  if (!marker?.name) return [];
  try {
    const parsed = JSON.parse(marker.name);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const FALLBACK_DEVICES_CACHE_MS = 60_000;
const FALLBACK_DEVICE_TOUCH_MS = 10 * 60_000;
let fallbackDevicesCache: { at: number; items: any[] } | null = null;

async function writeFallbackDevices(supabaseAdmin: any, items: any[]): Promise<void> {
  const { data: settingsRow } = await supabaseAdmin
    .from('auction_settings')
    .select('sponsors')
    .eq('id', 1)
    .maybeSingle();
  const rawSponsors = Array.isArray(settingsRow?.sponsors) ? [...settingsRow.sponsors] : [];
  const idx = rawSponsors.findIndex((s: any) => s?.id === DEVICES_MARKER_ID);
  const sorted = [...items]
    .sort((a, b) => Date.parse(b.lastActiveAt || '') - Date.parse(a.lastActiveAt || ''))
    .slice(0, MAX_FALLBACK_DEVICES);
  const marker = { id: DEVICES_MARKER_ID, name: JSON.stringify(sorted) };
  if (idx >= 0) rawSponsors[idx] = marker;
  else rawSponsors.push(marker);
  await supabaseAdmin
    .from('auction_settings')
    .update({ sponsors: rawSponsors, updated_at: new Date().toISOString() })
    .eq('id', 1);
  fallbackDevicesCache = { at: Date.now(), items: sorted };
}

function mapDeviceRow(r: any) {
  return {
    deviceSessionId: String(r.device_session_id ?? r.deviceSessionId ?? ''),
    userId: String(r.user_id ?? r.userId ?? ''),
    email: String(r.email ?? ''),
    displayName: String(r.display_name ?? r.displayName ?? ''),
    role: (r.role === 'admin' ? 'admin' : r.role === 'roulette' ? 'roulette' : 'user') as
      | 'admin'
      | 'roulette'
      | 'user',
    teamName: r.team_name ? String(r.team_name) : r.teamName || undefined,
    browser: String(r.browser ?? 'Browser'),
    os: String(r.os ?? 'Unknown OS'),
    deviceType: String(r.device_type ?? r.deviceType ?? 'Desktop'),
    ipAddress: r.ip_address ? String(r.ip_address) : r.ipAddress || undefined,
    portal: r.portal ? String(r.portal) : r.portal || undefined,
    firstSeenAt: String(r.first_seen_at ?? r.firstSeenAt ?? new Date().toISOString()),
    lastActiveAt: String(r.last_active_at ?? r.lastActiveAt ?? new Date().toISOString()),
    revoked: Boolean(r.revoked ?? false),
    revokedAt: r.revoked_at ? String(r.revoked_at) : r.revokedAt || undefined,
    revokedBy: r.revoked_by ? String(r.revoked_by) : r.revokedBy || undefined,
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
    .select('id, email, display_name, team_name, role')
    .eq('id', userData.user.id)
    .single();

  if (!callerProfile) {
    return res.status(403).json({ error: 'Account profile not found.' });
  }

  const actorName = callerProfile.display_name
    ? `${callerProfile.display_name} (${userData.user.email || callerProfile.email || ''})`
    : String(userData.user.email || 'Admin Host');

  let body: Record<string, any> = {};
  if (req.method === 'POST') {
    try {
      body = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {}) as Record<
        string,
        any
      >;
    } catch {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
  }

  // Heartbeat is allowed for ANY authenticated user (Admin, Roulette, Captain)
  if (req.method === 'POST' && body.action === 'heartbeat') {
    const deviceSessionId = String(body.deviceSessionId || '').trim();
    if (!deviceSessionId) {
      return res.status(400).json({ error: 'Missing deviceSessionId.' });
    }

    const nowIso = new Date().toISOString();
    const ipAddress = extractClientIp(req);
    const browser = String(body.browser || 'Browser').slice(0, 60);
    const os = String(body.os || 'Unknown OS').slice(0, 60);
    const deviceType = String(body.deviceType || 'Desktop').slice(0, 30);
    const portal = String(body.portal || '/').slice(0, 60);

    const { data: existingRow, error: tableErr } = await supabaseAdmin
      .from('device_sessions')
      .select('device_session_id, revoked, first_seen_at')
      .eq('device_session_id', deviceSessionId)
      .maybeSingle();

    if (!tableErr) {
      if (existingRow?.revoked) {
        return res.status(200).json({ ok: true, revoked: true });
      }
      await supabaseAdmin.from('device_sessions').upsert(
        {
          device_session_id: deviceSessionId,
          user_id: callerProfile.id,
          email: String(userData.user.email || callerProfile.email || ''),
          display_name: String(callerProfile.display_name || ''),
          role: String(callerProfile.role || 'user'),
          team_name: callerProfile.team_name || null,
          browser,
          os,
          device_type: deviceType,
          ip_address: ipAddress,
          portal,
          revoked: false,
          first_seen_at: existingRow?.first_seen_at || nowIso,
          last_active_at: nowIso,
        },
        { onConflict: 'device_session_id' }
      );
      return res.status(200).json({ ok: true, revoked: false });
    }

    // Fallback storage before SQL migration runs. It lives inside the shared auction_settings row (over 1 MB
    // with team logos), and every write is pushed to every open screen, so heartbeats read it at most once a
    // minute per server instance and only write when a device is new or has been quiet for 10 minutes.
    const nowMs = Date.now();
    if (!fallbackDevicesCache || nowMs - fallbackDevicesCache.at > FALLBACK_DEVICES_CACHE_MS) {
      fallbackDevicesCache = { at: nowMs, items: await readFallbackDevices(supabaseAdmin) };
    }
    const fb = [...fallbackDevicesCache.items];
    const existingFbIdx = fb.findIndex((d: any) => d.deviceSessionId === deviceSessionId);
    if (existingFbIdx >= 0 && fb[existingFbIdx]?.revoked) {
      return res.status(200).json({ ok: true, revoked: true });
    }
    const lastSeenMs = existingFbIdx >= 0 ? Date.parse(fb[existingFbIdx]?.lastActiveAt || '') : NaN;
    if (Number.isFinite(lastSeenMs) && nowMs - lastSeenMs < FALLBACK_DEVICE_TOUCH_MS) {
      return res.status(200).json({ ok: true, revoked: false });
    }
    const nextRecord = {
      deviceSessionId,
      userId: callerProfile.id,
      email: String(userData.user.email || callerProfile.email || ''),
      displayName: String(callerProfile.display_name || ''),
      role: String(callerProfile.role || 'user'),
      teamName: callerProfile.team_name || undefined,
      browser,
      os,
      deviceType,
      ipAddress,
      portal,
      firstSeenAt: existingFbIdx >= 0 ? fb[existingFbIdx].firstSeenAt : nowIso,
      lastActiveAt: nowIso,
      revoked: false,
    };
    if (existingFbIdx >= 0) fb[existingFbIdx] = nextRecord;
    else fb.unshift(nextRecord);
    await writeFallbackDevices(supabaseAdmin, fb);
    return res.status(200).json({ ok: true, revoked: false });
  }

  // All remaining routes require Admin role
  if (callerProfile.role !== 'admin') {
    return res.status(403).json({ error: 'Only Admins can access Account Control & Device Security.' });
  }

  if (req.method === 'GET') {
    const [profilesRes, devicesRes, logCheck, trashCheck] = await Promise.all([
      supabaseAdmin.from('profiles').select('*').order('created_at', { ascending: true }),
      supabaseAdmin
        .from('device_sessions')
        .select('*')
        .order('last_active_at', { ascending: false })
        .limit(200),
      supabaseAdmin.from('activity_logs').select('id').limit(1),
      supabaseAdmin.from('deleted_players_trash').select('id').limit(1),
    ]);

    const devices =
      !devicesRes.error && Array.isArray(devicesRes.data)
        ? devicesRes.data.map(mapDeviceRow)
        : (await readFallbackDevices(supabaseAdmin)).map(mapDeviceRow);

    const accounts = (profilesRes.data ?? []).map((p: any) => ({
      id: String(p.id),
      email: String(p.email ?? ''),
      username: p.username ? String(p.username) : undefined,
      displayName: String(p.display_name ?? ''),
      teamName: String(p.team_name ?? ''),
      teamCode: String(p.team_code ?? ''),
      teamColor: String(p.team_color ?? '#0DC0E8'),
      role: p.role === 'admin' ? 'admin' : p.role === 'roulette' ? 'roulette' : 'user',
      approved: Boolean(p.approved ?? true),
      totalPurse: Number(p.total_purse ?? 0),
      remainingPurse: Number(p.remaining_purse ?? 0),
      lastSeenAt: p.last_seen_at ? String(p.last_seen_at) : undefined,
      createdAt: p.created_at ? String(p.created_at) : undefined,
    }));

    return res.status(200).json({
      ok: true,
      devices,
      accounts,
      schemaStatus: {
        deviceSessionsTable: !devicesRes.error,
        activityLogsTable: !logCheck.error,
        deletedTrashTable: !trashCheck.error,
      },
    });
  }

  const action = String(body.action || '').trim();
  const nowIso = new Date().toISOString();

  if (action === 'revoke_device' || action === 'restore_device') {
    const targetDeviceId = String(body.deviceSessionId || '').trim();
    if (!targetDeviceId) {
      return res.status(400).json({ error: 'Missing deviceSessionId.' });
    }
    const isRevoke = action === 'revoke_device';
    const { data: tableRow, error: tableErr } = await supabaseAdmin
      .from('device_sessions')
      .update({
        revoked: isRevoke,
        revoked_at: isRevoke ? nowIso : null,
        revoked_by: isRevoke ? actorName : null,
      })
      .eq('device_session_id', targetDeviceId)
      .select('*')
      .maybeSingle();

    let targetLabel = targetDeviceId;
    if (!tableErr && tableRow) {
      targetLabel = `${tableRow.display_name} (${tableRow.browser} / ${tableRow.os})`;
    } else {
      const fb = await readFallbackDevices(supabaseAdmin);
      const hit = fb.find((d: any) => d.deviceSessionId === targetDeviceId);
      if (hit) {
        hit.revoked = isRevoke;
        hit.revokedAt = isRevoke ? nowIso : undefined;
        hit.revokedBy = isRevoke ? actorName : undefined;
        targetLabel = `${hit.displayName} (${hit.browser} / ${hit.os})`;
        await writeFallbackDevices(supabaseAdmin, fb);
      }
    }

    await appendAuditLog(supabaseAdmin, {
      actionType: isRevoke ? 'DEVICE_ACCESS_REVOKED' : 'DEVICE_ACCESS_RESTORED',
      category: 'system',
      title: isRevoke ? `Device Access Revoked` : `Device Access Restored`,
      details: `${isRevoke ? 'Revoked' : 'Restored'} access for device ${targetLabel}.`,
      actorName,
      targetName: targetLabel,
    });
    return res.status(200).json({ ok: true });
  }

  if (action === 'revoke_user_all') {
    const targetUserId = String(body.userId || '').trim();
    const suspendAccount = Boolean(body.suspendAccount);
    if (!targetUserId) return res.status(400).json({ error: 'Missing userId.' });
    if (targetUserId === callerProfile.id && suspendAccount) {
      return res.status(400).json({ error: 'Cannot suspend your own active Admin account.' });
    }

    const { data: targetProf } = await supabaseAdmin
      .from('profiles')
      .select('display_name, email, role')
      .eq('id', targetUserId)
      .maybeSingle();

    // Global Supabase Auth signOut invalidates refresh tokens on all devices
    await supabaseAdmin.auth.admin.signOut(targetUserId, 'global').catch(() => {});

    if (suspendAccount) {
      await supabaseAdmin.from('profiles').update({ approved: false }).eq('id', targetUserId);
    }

    const { error: devErr } = await supabaseAdmin
      .from('device_sessions')
      .update({ revoked: true, revoked_at: nowIso, revoked_by: actorName })
      .eq('user_id', targetUserId);

    if (devErr) {
      const fb = await readFallbackDevices(supabaseAdmin);
      let changed = false;
      for (const d of fb) {
        if (d.userId === targetUserId) {
          d.revoked = true;
          d.revokedAt = nowIso;
          d.revokedBy = actorName;
          changed = true;
        }
      }
      if (changed) await writeFallbackDevices(supabaseAdmin, fb);
    }

    const targetLabel = targetProf
      ? `${targetProf.display_name} (${targetProf.email})`
      : targetUserId;
    await appendAuditLog(supabaseAdmin, {
      actionType: 'USER_SESSIONS_REVOKED',
      category: 'system',
      title: `Revoked All Devices — ${targetProf?.display_name || 'User'}`,
      details: `Signed out all logged-in devices for ${targetLabel}${suspendAccount ? ' & suspended account access' : ''}.`,
      actorName,
      targetName: targetLabel,
    });
    return res.status(200).json({ ok: true });
  }

  if (action === 'update_account') {
    const targetUserId = String(body.userId || '').trim();
    if (!targetUserId) return res.status(400).json({ error: 'Missing userId.' });

    const { data: targetProf, error: tErr } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('id', targetUserId)
      .single();
    if (tErr || !targetProf) return res.status(404).json({ error: 'Account not found.' });

    const nextDisplayName = String(body.displayName ?? targetProf.display_name ?? '').trim();
    const nextEmail = String(body.email ?? targetProf.email ?? '').trim().toLowerCase();
    const nextPassword = String(body.password ?? '').trim();
    const nextApproved =
      typeof body.approved === 'boolean' ? body.approved : Boolean(targetProf.approved);

    if (!nextDisplayName) return res.status(400).json({ error: 'Display name is required.' });
    if (!nextEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
      return res.status(400).json({ error: 'Valid email is required.' });
    }
    if (nextPassword.length > 0 && nextPassword.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }
    if (targetUserId === callerProfile.id && !nextApproved) {
      return res.status(400).json({ error: 'You cannot suspend your own active Admin session.' });
    }

    const authPatch: Record<string, any> = {
      email: nextEmail,
      email_confirm: true,
      user_metadata: {
        display_name: nextDisplayName,
        team_name: targetProf.team_name,
        role: targetProf.role,
      },
    };
    if (nextPassword.length >= 6) authPatch.password = nextPassword;

    const { error: authErr } = await supabaseAdmin.auth.admin.updateUserById(targetUserId, authPatch);
    if (authErr) return res.status(400).json({ error: authErr.message });

    const { error: profErr } = await supabaseAdmin
      .from('profiles')
      .update({
        display_name: nextDisplayName,
        email: nextEmail,
        approved: nextApproved,
      })
      .eq('id', targetUserId);
    if (profErr) return res.status(400).json({ error: profErr.message });

    const notes: string[] = [];
    if (nextPassword) notes.push('password reset');
    if (nextEmail !== String(targetProf.email).toLowerCase()) notes.push(`email -> ${nextEmail}`);
    if (nextApproved !== Boolean(targetProf.approved)) {
      notes.push(nextApproved ? 'approved' : 'suspended');
    }

    await appendAuditLog(supabaseAdmin, {
      actionType: 'ACCOUNT_SECURITY_UPDATED',
      category: 'system',
      title: `Account Updated — ${nextDisplayName}`,
      details: `Updated ${String(targetProf.role).toUpperCase()} account ${nextDisplayName} (${nextEmail})${notes.length ? ` • ${notes.join(', ')}` : ''}.`,
      actorName,
      targetName: `${nextDisplayName} (${nextEmail})`,
    });
    return res.status(200).json({ ok: true });
  }

  if (action === 'create_staff_account') {
    const email = String(body.email || '').trim().toLowerCase();
    const displayName = String(body.displayName || '').trim();
    const password = String(body.password || '').trim();
    const role = body.role === 'roulette' ? 'roulette' : 'admin';

    if (!displayName) return res.status(400).json({ error: 'Display Name is required.' });
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Valid Email is required.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const teamName = role === 'admin' ? 'Admin Host' : 'Roulette Handler';
    const teamCode = role === 'admin' ? 'ADMN' : 'ROUL';
    const username = email.split('@')[0].replace(/[^a-z0-9._-]/g, '') || role;

    const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: displayName, team_name: teamName, role },
    });
    if (createErr || !created.user) {
      return res.status(400).json({ error: createErr?.message || 'Failed creating account.' });
    }

    const { error: profErr } = await supabaseAdmin.from('profiles').upsert({
      id: created.user.id,
      email,
      display_name: displayName,
      team_name: teamName,
      team_code: teamCode,
      team_color: role === 'admin' ? '#F59E0B' : '#E11D48',
      username,
      role,
      approved: true,
      profile_completed: true,
      total_purse: 0,
      remaining_purse: 0,
    });
    if (profErr) return res.status(400).json({ error: profErr.message });

    await appendAuditLog(supabaseAdmin, {
      actionType: 'STAFF_ACCOUNT_CREATED',
      category: 'system',
      title: `Created ${role === 'admin' ? 'Co-Admin' : 'Roulette Handler'} Account`,
      details: `Created ${displayName} (${email}) with ${role} role.`,
      actorName,
      targetName: `${displayName} (${email})`,
    });
    return res.status(200).json({ ok: true, id: created.user.id });
  }

  return res.status(400).json({ error: 'Unsupported security action.' });
}
