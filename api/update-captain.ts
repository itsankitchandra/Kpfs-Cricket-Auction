import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { waitUntil } from '@vercel/functions';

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
      .select('sponsors, updated_at')
      .eq('id', 1)
      .maybeSingle();
    if (!Array.isArray(settingsRow?.sponsors)) return;
    const rawSponsors = [...settingsRow.sponsors];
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
    await supabaseAdmin.from('auction_settings').update({ sponsors: rawSponsors })
      .eq('id', 1).eq('updated_at', settingsRow.updated_at);
  } catch {
    // non-fatal
  }
}

interface UpdateCaptainRequestBody {
  userId?: string;
  displayName?: string;
  email?: string;
  username?: string;
  password?: string;
  teamName?: string;
  teamCode?: string;
  teamColor?: string;
  teamLogoUrl?: string | null;
  totalPurse?: number;
  approved?: boolean;
}

const EVENT_PROFILE_MARKER_ID = '__kpfs_event_profile__';

function sanitizeTeamLogoUrl(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).trim();
  if (!cleaned) return null;
  if (/^(data:image\/|https?:\/\/)/i.test(cleaned) && cleaned.length <= 500_000) {
    return cleaned;
  }
  return null;
}

async function persistFallbackTeamLogo(
  supabaseAdmin: any,
  userId: string,
  logoUrl: string | null
): Promise<void> {
  const { data: settingsRow } = await supabaseAdmin
    .from('auction_settings')
    .select('auction_name, sponsors, updated_at')
    .eq('id', 1)
    .maybeSingle();

  if (!Array.isArray(settingsRow?.sponsors)) throw new Error('Could not read logo settings.');
  const rawSponsors = [...settingsRow.sponsors];
  const markerIdx = rawSponsors.findIndex((s: any) => s?.id === EVENT_PROFILE_MARKER_ID);
  let parsedEvent: Record<string, any> = {
    eventName: String(settingsRow?.auction_name || 'KPFS PREMIERE LEAGUE 2027').trim(),
    subtitle: 'Live Cricket Player Auction',
    managedBy: 'Kalpa Prisha Fund Services (KPFS)',
  };
  if (markerIdx >= 0 && typeof rawSponsors[markerIdx]?.name === 'string') {
    try {
      parsedEvent = JSON.parse(rawSponsors[markerIdx].name);
    } catch {
      throw new Error('Cannot safely update invalid event settings.');
    }
  }
  const existingLogos =
    parsedEvent.teamLogos && typeof parsedEvent.teamLogos === 'object'
      ? { ...parsedEvent.teamLogos }
      : {};
  if (logoUrl) {
    existingLogos[userId] = logoUrl;
  } else {
    delete existingLogos[userId];
  }
  if (Object.keys(existingLogos).length > 0) {
    parsedEvent.teamLogos = existingLogos;
  } else {
    delete parsedEvent.teamLogos;
  }

  const nextMarker = { id: EVENT_PROFILE_MARKER_ID, name: JSON.stringify(parsedEvent) };
  if (markerIdx >= 0) {
    rawSponsors[markerIdx] = nextMarker;
  } else {
    rawSponsors.push(nextMarker);
  }

  const { error, data } = await supabaseAdmin
    .from('auction_settings')
    .update({ sponsors: rawSponsors, updated_at: new Date().toISOString() })
    .eq('id', 1).eq('updated_at', settingsRow.updated_at).select('id').maybeSingle();
  if (error || !data) throw new Error('Logo save not confirmed. Reload and retry.');
}

function makeTeamCode(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return cleaned.slice(0, 4) || 'CAPT';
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

  let body: UpdateCaptainRequestBody;
  try {
    body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) as UpdateCaptainRequestBody;
  } catch {
    return res.status(400).json({ error: 'Invalid request body.' });
  }

  const userId = String(body?.userId || '').trim();

  const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(jwt);
  if (userErr || !userData.user) {
    return res.status(401).json({ error: userErr?.message || 'Invalid session token.' });
  }

  if (!userId) return res.status(400).json({ error: 'Missing Captain userId.' });
  const [{ data: callerProfile, error: callerErr }, targetResult] = await Promise.all([
    supabaseAdmin.from('profiles').select('role, display_name, email').eq('id', userData.user.id).single(),
    supabaseAdmin.from('profiles').select('*').eq('id', userId).maybeSingle(),
  ]);
  const target = targetResult.data as Record<string, any> | null;
  const displayName = String(body.displayName ?? target?.display_name ?? '').trim();
  const teamName = String(body.teamName ?? target?.team_name ?? '').trim();
  const email = String(body.email ?? target?.email ?? '').trim().toLowerCase();
  const rawUsername = String(body.username ?? target?.username ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '.')
    .replace(/[^a-z0-9._-]/g, '');
  const username = rawUsername || email.split('@')[0].replace(/[^a-z0-9._-]/g, '') || 'captain';
  const emailValid = Boolean(email) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  if (callerErr || !callerProfile || callerProfile.role !== 'admin') {
    return res.status(403).json({ error: 'Only Admins can update Captain accounts.' });
  }

  const actorName = callerProfile.display_name
    ? `${callerProfile.display_name} (${userData.user.email || callerProfile.email || ''})`
    : String(userData.user.email || 'Admin Host');

  if (targetResult.error) {
    return res.status(400).json({ error: targetResult.error.message });
  }
  if (!target) {
    return res.status(404).json({ error: 'Captain account not found.' });
  }
  if (target.role !== 'user') {
    return res.status(400).json({ error: 'Only Captain accounts can be edited here.' });
  }
  if (!displayName) {
    return res.status(400).json({ error: 'Captain Name is required.' });
  }
  if (!teamName) {
    return res.status(400).json({ error: 'Team Name is required.' });
  }
  if (!emailValid) {
    return res.status(400).json({ error: 'Please enter a valid Email address.' });
  }

  const rawCode = String(body.teamCode ?? target.team_code ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
  const teamCode = rawCode || makeTeamCode(teamName);

  const rawColor = String(body.teamColor ?? target.team_color ?? '#0DC0E8').trim();
  const teamColor = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : String(target.team_color || '#0DC0E8');
  const approved = typeof body.approved === 'boolean' ? body.approved : Boolean(target.approved);
  const password = String(body.password ?? '').trim();
  const hasLogoField = Object.prototype.hasOwnProperty.call(body, 'teamLogoUrl');
  const nextTeamLogoUrl = hasLogoField ? sanitizeTeamLogoUrl(body.teamLogoUrl) : undefined;

  if (password.length > 0 && password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }
  if (hasLogoField && body.teamLogoUrl !== null && !nextTeamLogoUrl) {
    return res.status(400).json({ error: 'Invalid or oversized logo.' });
  }
  const onlyField = Object.keys(body).filter((key) => key !== 'userId');
  if (onlyField.length === 1 && (password || hasLogoField)) {
    if (password) {
      const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, { password });
      if (error) return res.status(400).json({ error: error.message });
    } else {
      if ('team_logo_url' in target) {
        const { error } = await supabaseAdmin.from('profiles').update({ team_logo_url: nextTeamLogoUrl })
          .eq('id', userId).select('id').single();
        if (error) return res.status(400).json({ error: error.message });
      }
      try {
        await persistFallbackTeamLogo(supabaseAdmin, userId, nextTeamLogoUrl ?? null);
      } catch {
        return res.status(409).json({ error: 'Logo save not confirmed. Reload and retry.' });
      }
    }
    waitUntil(recordAuditEvent(supabaseAdmin, {
      actionType: 'CAPTAIN_UPDATED', category: 'captain', actorName, targetName: displayName,
      title: `Captain Updated — ${teamName}`, details: password ? 'Password updated' : 'Team logo updated',
    }));
    return res.status(200).json({ ok: true, profile: hasLogoField ? { ...target, team_logo_url: nextTeamLogoUrl } : target });
  }

  // 3. Purse calculation guarding spent amount
  const oldTotal = Number(target.total_purse ?? 0);
  const oldRemaining = Number(target.remaining_purse ?? 0);
  const spent = Math.max(0, oldTotal - oldRemaining);
  const nextTotal =
    body.totalPurse !== undefined && body.totalPurse !== null
      ? Math.round(Number(body.totalPurse))
      : oldTotal;

  if (!Number.isFinite(nextTotal) || nextTotal < 0) {
    return res.status(400).json({ error: 'Total Purse must be a valid non-negative number.' });
  }
  if (nextTotal < spent) {
    return res.status(400).json({
      error: `Total Purse cannot be lower than already spent amount (${spent}).`,
    });
  }
  const nextRemaining = Math.max(0, nextTotal - spent);

  // 4. Enforce unique Email and Username against other profiles
  const emailChanged = body.email !== undefined && email !== target.email;
  const usernameChanged = body.username !== undefined && username !== target.username;
  const [emailCheck, usernameCheck] = await Promise.all([
    emailChanged ? supabaseAdmin.from('profiles').select('id').ilike('email', email).neq('id', userId).limit(1).maybeSingle() : null,
    usernameChanged ? supabaseAdmin.from('profiles').select('id').ilike('username', username).neq('id', userId).limit(1).maybeSingle() : null,
  ]);
  if (emailCheck?.error || usernameCheck?.error) return res.status(503).json({ error: 'Account checks unavailable. Retry shortly.' });
  const emailConflict = emailCheck?.data;
  const userConflict = usernameCheck?.data;
  if (emailConflict) {
    return res.status(400).json({ error: `Email "${email}" is already used by another account.` });
  }
  if (userConflict) {
    return res.status(400).json({ error: `Username "@${username}" is already taken.` });
  }

  // Supabase merges user_metadata. Only update fields the admin actually edited.
  const nameChanged = body.displayName !== undefined && displayName !== target.display_name;
  const teamChanged = body.teamName !== undefined && teamName !== target.team_name;
  const authChanged = emailChanged || nameChanged || teamChanged || Boolean(password);
  if (authChanged) {
    const { error: authUpdateErr } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      ...(emailChanged ? { email, email_confirm: true } : {}),
      ...(password ? { password } : {}),
      ...(nameChanged || teamChanged ? { user_metadata: {
        ...(nameChanged ? { display_name: displayName } : {}),
        ...(teamChanged ? { team_name: teamName } : {}),
      } } : {}),
    });
    if (authUpdateErr) {
      return res.status(400).json({ error: authUpdateErr.message });
    }
  }

  const patch: Record<string, unknown> = {};
  if (emailChanged) patch.email = email;
  if (usernameChanged) patch.username = username;
  if (nameChanged) patch.display_name = displayName;
  if (teamChanged) patch.team_name = teamName;
  if (body.teamCode !== undefined && teamCode !== target.team_code) patch.team_code = teamCode;
  if (body.teamColor !== undefined && teamColor !== target.team_color) patch.team_color = teamColor;
  if (approved !== Boolean(target.approved)) patch.approved = approved;
  if (hasLogoField && 'team_logo_url' in target) patch.team_logo_url = nextTeamLogoUrl;
  if (nextTotal !== oldTotal) {
    patch.total_purse = nextTotal;
    patch.remaining_purse = nextRemaining;
  }

  let updatedProfile = target;
  if (Object.keys(patch).length) {
    let query = supabaseAdmin.from('profiles').update(patch).eq('id', userId).eq('role', 'user');
    // A sale between reading the profile and saving must not be undone by a purse edit.
    if (nextTotal !== oldTotal) query = query.eq('total_purse', oldTotal).eq('remaining_purse', oldRemaining);
    const { data, error } = await query.select('*').maybeSingle();
    if (error || !data) {
      const reason = error?.message || 'Captain changed during save. Reload and retry.';
      return res.status(409).json({ error: authChanged ? `Login updated, profile not confirmed. ${reason}` : reason });
    }
    updatedProfile = data;
  } else if (!hasLogoField && !authChanged) {
    return res.status(200).json({ ok: true, profile: target });
  }

  const changeNotes: string[] = [];
  if (password.length > 0) changeNotes.push('password updated');
  if (hasLogoField) changeNotes.push(nextTeamLogoUrl ? 'team logo set' : 'team logo removed');
  if (nextTotal !== oldTotal) changeNotes.push(`purse ₹${nextTotal.toLocaleString('en-IN')}`);
  if (typeof body.approved === 'boolean' && body.approved !== Boolean(target.approved)) {
    changeNotes.push(approved ? 'approved' : 'suspended');
  }

  // The fallback audit and logo markers share the same row. Never write them concurrently.
  if (hasLogoField) {
    try {
      await persistFallbackTeamLogo(supabaseAdmin, userId, nextTeamLogoUrl ?? null);
      updatedProfile = { ...updatedProfile, team_logo_url: nextTeamLogoUrl };
    } catch {
      return res.status(409).json({ error: 'Profile saved but logo not confirmed. Reload before retrying.' });
    }
  }
  // Neither the audit trail nor the broadcast refresh is the source of truth for this save.
  waitUntil(Promise.allSettled([
    nameChanged || teamChanged || patch.team_color || patch.team_code
      ? supabaseAdmin.from('auction_state').update({ updated_at: new Date().toISOString() })
          .eq('id', 1).eq('highest_bidder_id', userId)
      : null,
    recordAuditEvent(supabaseAdmin, {
      actionType: 'CAPTAIN_UPDATED',
      category: 'captain',
      title: `Captain Updated — ${teamName}`,
      details: `${displayName} (${teamName} [${teamCode}])${changeNotes.length ? ` • ${changeNotes.join(', ')}` : ' profile edited'}.`,
      actorName,
      targetName: `${displayName} (${teamName})`,
    }),
  ]));

  return res.status(200).json({ ok: true, profile: updatedProfile });
}
