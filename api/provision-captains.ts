import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { createClient } from '@supabase/supabase-js';

interface CaptainPayloadItem {
  captainName: string;
  email: string;
  username: string;
  password: string;
  teamName?: string;
  teamColor?: string;
  teamLogoUrl?: string | null;
  startingPurse?: number;
  playerNames?: string[];
}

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

async function persistFallbackTeamLogos(
  supabaseAdmin: any,
  entries: Array<[string, string]>
): Promise<void> {
  if (entries.length === 0) return;
  const { data: settingsRow } = await supabaseAdmin
    .from('auction_settings')
    .select('auction_name, sponsors')
    .eq('id', 1)
    .maybeSingle();

  const rawSponsors = Array.isArray(settingsRow?.sponsors) ? [...settingsRow.sponsors] : [];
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
      // keep default
    }
  }
  const teamLogos =
    parsedEvent.teamLogos && typeof parsedEvent.teamLogos === 'object'
      ? { ...parsedEvent.teamLogos }
      : {};
  for (const [id, url] of entries) {
    teamLogos[id] = url;
  }
  parsedEvent.teamLogos = teamLogos;
  const nextMarker = { id: EVENT_PROFILE_MARKER_ID, name: JSON.stringify(parsedEvent) };
  if (markerIdx >= 0) {
    rawSponsors[markerIdx] = nextMarker;
  } else {
    rawSponsors.push(nextMarker);
  }
  await supabaseAdmin
    .from('auction_settings')
    .update({ sponsors: rawSponsors, updated_at: new Date().toISOString() })
    .eq('id', 1);
}

interface ProvisionRequestBody {
  captains: CaptainPayloadItem[];
  playerAssignmentMode?: 'pool' | 'assign';
  defaultBasePrice?: number;
}

const TEAM_COLORS = [
  '#0EA5E9',
  '#F59E0B',
  '#EF4444',
  '#A855F7',
  '#10B981',
  '#EC4899',
  '#0DC0E8',
  '#F97316',
  '#14B8A6',
  '#6366F1',
  '#84CC16',
  '#E11D48',
  '#06B6D4',
  '#D97706',
  '#8B5CF6',
  '#22C55E',
];

function makeUniqueTeamCode(name: string, usedCodes: Set<string>): string {
  const cleaned = name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const base = cleaned.slice(0, 4) || 'CAPT';
  if (!usedCodes.has(base)) {
    usedCodes.add(base);
    return base;
  }
  const stem = base.slice(0, 3);
  for (let i = 1; i <= 99; i += 1) {
    const candidate = `${stem}${i}`.slice(0, 5);
    if (!usedCodes.has(candidate)) {
      usedCodes.add(candidate);
      return candidate;
    }
  }
  const fallback = `${base.slice(0, 2)}${crypto.randomInt(10, 99)}`;
  usedCodes.add(fallback);
  return fallback;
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

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildInviteHtml(params: {
  eventName: string;
  captainName: string;
  teamName: string;
  username: string;
  password: string;
  actionLink: string;
  portalLink: string;
}) {
  const safeEventName = escapeHtml(params.eventName);
  const safeCaptainName = escapeHtml(params.captainName);
  const safeTeamName = escapeHtml(params.teamName);
  const safeUsername = escapeHtml(params.username);
  const safePassword = escapeHtml(params.password);
  const safeActionLink = escapeHtml(params.actionLink);
  const safePortalLink = escapeHtml(params.portalLink);
  return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:540px;margin:0 auto;padding:28px;border:1px solid #e5e7eb;border-radius:18px;background:#ffffff;color:#111827">
    <h2 style="margin:0 0 8px;font-size:22px;color:#111827">${safeEventName}</h2>
    <p style="margin:0 0 18px;color:#4b5563;font-size:14px;line-height:1.6">
      Hi <strong>${safeCaptainName}</strong>, you are invited as Captain for <strong>${safeTeamName}</strong>.
    </p>
    <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:14px 16px;margin-bottom:20px;font-size:13px;line-height:1.7">
      <div><strong>Username:</strong> <code>${safeUsername}</code></div>
      <div><strong>Password:</strong> <code>${safePassword}</code></div>
      <div><strong>Portal URL:</strong> <a href="${safePortalLink}">${safePortalLink}</a></div>
    </div>
    <p style="margin:0 0 18px">
      <a href="${safeActionLink}" style="display:inline-block;background:#3851A1;color:#ffffff;padding:12px 24px;border-radius:10px;text-decoration:none;font-weight:700;font-size:14px">
        Open Captain Portal &amp; Join Lobby
      </a>
    </p>
    <p style="margin:0;color:#6b7280;font-size:12px">
      On first sign-in you will confirm your Captain Name &amp; Team Name before entering the live auction arena.
    </p>
  </div>`;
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
    return res.status(403).json({
      error: callerErr ? `Admin check failed: ${callerErr.message}` : 'Only Admins can provision invited Captains.',
    });
  }

  const actorName = callerProfile.display_name
    ? `${callerProfile.display_name} (${userData.user.email || callerProfile.email || ''})`
    : String(userData.user.email || 'Admin Host');

  let body: ProvisionRequestBody;
  try {
    body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) as ProvisionRequestBody;
  } catch {
    return res.status(400).json({ error: 'Invalid request body.' });
  }
  if (!body || !Array.isArray(body.captains) || body.captains.length === 0) {
    return res.status(400).json({ error: 'No captains provided.' });
  }

  const assignmentMode = body.playerAssignmentMode === 'assign' ? 'assign' : 'pool';
  const defaultBasePrice = Math.max(50, Number(body.defaultBasePrice) || 500);

  // Load live Event Name & team budget rule from auction_settings
  const { data: settingsRow } = await supabaseAdmin
    .from('auction_settings')
    .select('auction_name, category_rules')
    .eq('id', 1)
    .maybeSingle();
  const eventName = String(settingsRow?.auction_name || '').trim() || 'KPFS PREMIERE LEAGUE 2027';
  const ruleBudgetRaw = Number(
    (settingsRow?.category_rules as Record<string, unknown> | null)?.teamBudget ?? 300000
  );
  const defaultTeamBudget =
    Number.isFinite(ruleBudgetRaw) && ruleBudgetRaw >= 0 ? ruleBudgetRaw : 300000;

  // Load existing players (paginated for unlimited players) & existing profiles/auth users
  const [existingPlayers, existingProfiles] = await Promise.all([
    fetchAllPaged<{ id: string; name: string; status: string }>((from, to) =>
      supabaseAdmin.from('players').select('id, name, status').range(from, to)
    ),
    fetchAllPaged<{
      id: string;
      email: string;
      username: string | null;
      team_code: string | null;
      invite_token: string | null;
      role: string;
      total_purse?: number | null;
      remaining_purse?: number | null;
    }>((from, to) =>
      supabaseAdmin
        .from('profiles')
        .select('id, email, username, team_code, invite_token, role, total_purse, remaining_purse')
        .range(from, to)
    ),
  ]);

  const playerByNameLower = new Map<string, { id: string; name: string; status: string }>();
  for (const p of existingPlayers) {
    playerByNameLower.set(String(p.name).trim().toLowerCase(), p);
  }

  const profileByEmailLower = new Map<
    string,
    {
      id: string;
      email: string;
      username: string | null;
      team_code: string | null;
      invite_token: string | null;
      role: string;
      total_purse?: number | null;
      remaining_purse?: number | null;
    }
  >();
  const usedUsernameByOtherId = new Map<string, string>();
  const usedTeamCodes = new Set<string>();
  for (const prof of existingProfiles) {
    profileByEmailLower.set(String(prof.email).trim().toLowerCase(), prof);
    if (prof.username) {
      usedUsernameByOtherId.set(String(prof.username).trim().toLowerCase(), prof.id);
    }
    if (prof.team_code) {
      usedTeamCodes.add(String(prof.team_code).trim().toUpperCase());
    }
  }

  const authIdByEmailLower = new Map<string, string>();
  for (let page = 1; ; page += 1) {
    const { data: authListData } = await supabaseAdmin.auth.admin.listUsers({
      page,
      perPage: 1000,
    });
    const users = authListData?.users ?? [];
    for (const au of users) {
      if (au.email) {
        authIdByEmailLower.set(au.email.trim().toLowerCase(), au.id);
      }
    }
    if (users.length < 1000) break;
  }

  const provisioned: Array<{
    id: string;
    captainName: string;
    teamName: string;
    email: string;
    username: string;
    password: string;
    inviteToken: string;
    playerNames: string[];
    emailStatus: 'sent' | 'rate_limited' | 'failed';
    emailError?: string;
  }> = [];

  const originHeader = String(req.headers?.origin || '').trim();
  const basePortalUrl = originHeader || 'https://kpfs-premiere-league-2027.vercel.app';

  const smtpHost = process.env.SMTP_HOST?.trim();
  const smtpPort = Number(process.env.SMTP_PORT || 587);
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  const resendApiKey = process.env.RESEND_API_KEY?.trim();

  const smtpTransport =
    smtpHost && smtpUser && smtpPass
      ? nodemailer.createTransport({
          host: smtpHost,
          port: smtpPort,
          secure: smtpPort === 465,
          auth: { user: smtpUser, pass: smtpPass },
        })
      : null;

  let totalPlayersAdded = 0;
  const fallbackLogosToPersist: Array<[string, string]> = [];

  for (let i = 0; i < body.captains.length; i += 1) {
    const item = body.captains[i];
    const email = String(item.email || '').trim().toLowerCase();
    const captainName = String(item.captainName || '').trim();
    if (!email || !captainName) continue;

    const teamName = String(item.teamName || `${captainName} XI`).trim();
    const baseUsername =
      String(item.username || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '.')
        .replace(/[^a-z0-9._-]/g, '') || email.split('@')[0];

    const password = String(item.password || '').trim() || `${crypto.randomBytes(12).toString('base64url')}aA1!`;
    const parsedPurse = Number(item.startingPurse);
    const startingPurse =
      Number.isFinite(parsedPurse) && parsedPurse > 0 ? Math.round(parsedPurse) : defaultTeamBudget;
    const existingProf = profileByEmailLower.get(email);
    const teamColor = item.teamColor || TEAM_COLORS[i % TEAM_COLORS.length];
    const teamCode = existingProf?.team_code
      ? String(existingProf.team_code).trim().toUpperCase()
      : makeUniqueTeamCode(teamName, usedTeamCodes);
    const existingAuthId = existingProf?.id || authIdByEmailLower.get(email);

    let captainId: string;
    const inviteToken = existingProf?.invite_token || crypto.randomBytes(10).toString('hex');

    if (existingAuthId) {
      captainId = existingAuthId;
      // Only update password/metadata for Captains ('user'), never overwrite Admin/Roulette passwords
      if (!existingProf || existingProf.role === 'user') {
        const { error: updErr } = await supabaseAdmin.auth.admin.updateUserById(captainId, {
          password,
          email_confirm: true,
          user_metadata: {
            display_name: captainName,
            team_name: teamName,
            role: 'user',
          },
        });
        if (updErr) {
          return res.status(400).json({
            error: `Failed updating credentials for ${email}: ${updErr.message}`,
          });
        }
      }
    } else {
      // Create confirmed Auth account WITH exact Admin-created password so login works immediately
      const { data: createdAuth, error: createErr } = await supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          display_name: captainName,
          team_name: teamName,
          role: 'user',
        },
      });
      if (createErr || !createdAuth.user) {
        return res.status(400).json({
          error: `Failed creating account for ${email}: ${createErr?.message ?? 'Unknown error'}`,
        });
      }
      captainId = createdAuth.user.id;
      authIdByEmailLower.set(email, captainId);
    }

    // Guarantee unique username (never fails on idx_profiles_username_lower)
    let username = baseUsername;
    const ownerOfBase = usedUsernameByOtherId.get(username);
    if (ownerOfBase && ownerOfBase !== captainId) {
      username = `${baseUsername}.${crypto.randomInt(10, 99)}`;
    }
    usedUsernameByOtherId.set(username, captainId);

    const prevSpent = existingProf
      ? Math.max(
          0,
          Number(existingProf.total_purse ?? 0) - Number(existingProf.remaining_purse ?? 0)
        )
      : 0;
    const resolvedRemainingPurse = existingProf
      ? Math.max(0, startingPurse - prevSpent)
      : startingPurse;

    const providedLogo = sanitizeTeamLogoUrl(item.teamLogoUrl);
    const baseUpsertRow: Record<string, unknown> = {
      id: captainId,
      email,
      display_name: captainName,
      team_name: teamName,
      team_code: teamCode,
      team_color: teamColor,
      username,
      invite_token: inviteToken,
      invited_at: new Date().toISOString(),
      role: existingProf?.role === 'admin' ? 'admin' : existingProf?.role === 'roulette' ? 'roulette' : 'user',
      approved: true,
      ...(existingProf ? {} : { profile_completed: false }),
      total_purse: startingPurse,
      remaining_purse: resolvedRemainingPurse,
    };

    let { error: profUpsertErr } = await supabaseAdmin.from('profiles').upsert(
      providedLogo ? { ...baseUpsertRow, team_logo_url: providedLogo } : baseUpsertRow,
      { onConflict: 'id' }
    );

    if (profUpsertErr && /team_logo_url/i.test(profUpsertErr.message)) {
      const retryUpsert = await supabaseAdmin
        .from('profiles')
        .upsert(baseUpsertRow, { onConflict: 'id' });
      profUpsertErr = retryUpsert.error;
    }

    if (profUpsertErr) {
      return res.status(400).json({
        error: `Failed saving profile for ${email}: ${profUpsertErr.message}`,
      });
    }

    if (providedLogo) {
      fallbackLogosToPersist.push([captainId, providedLogo]);
    }

    // Trigger real direct Invite Email (keeps password intact!)
    let emailStatus: 'sent' | 'rate_limited' | 'failed' = 'failed';
    let emailError: string | undefined;
    const portalInviteUrl = `${basePortalUrl}/captain?invite=${encodeURIComponent(inviteToken)}`;

    if (smtpTransport) {
      try {
        await smtpTransport.sendMail({
          from: process.env.SMTP_FROM || `"${eventName}" <${smtpUser}>`,
          to: email,
          subject: `Captain Portal Invite — ${teamName} (${eventName})`,
          html: buildInviteHtml({
            eventName,
            captainName,
            teamName,
            username,
            password,
            actionLink: portalInviteUrl,
            portalLink: basePortalUrl,
          }),
        });
        emailStatus = 'sent';
      } catch (err) {
        emailStatus = 'failed';
        emailError = err instanceof Error ? err.message : 'SMTP error';
      }
    } else if (resendApiKey) {
      try {
        const resendRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: process.env.RESEND_FROM_EMAIL || `${eventName} <onboarding@resend.dev>`,
            to: [email],
            subject: `Captain Portal Invite — ${teamName} (${eventName})`,
            html: buildInviteHtml({
              eventName,
              captainName,
              teamName,
              username,
              password,
              actionLink: portalInviteUrl,
              portalLink: basePortalUrl,
            }),
          }),
        });
        if (resendRes.ok) {
          emailStatus = 'sent';
        } else {
          emailStatus = 'failed';
          emailError = await resendRes.text();
        }
      } catch (err) {
        emailStatus = 'failed';
        emailError = err instanceof Error ? err.message : 'Resend API error';
      }
    } else {
      // Never trigger Supabase Reset Password email — Captains sign in directly using the password shown in their invite.
      emailStatus = 'failed';
      emailError =
        'Email relay (SMTP_HOST/SMTP_USER/SMTP_PASS or RESEND_API_KEY) not configured on Vercel. Share credentials via Copy / WhatsApp / Email App.';
    }

    const cleanPlayers = (item.playerNames ?? [])
      .map((n) => String(n || '').trim())
      .filter(Boolean);

    for (const pName of cleanPlayers) {
      const key = pName.toLowerCase();
      const foundPlayer = playerByNameLower.get(key);
      if (!foundPlayer) {
        const { data: insertedPlayer, error: pErr } = await supabaseAdmin
          .from('players')
          .insert({
            name: pName,
            role: 'All-Rounder',
            tier: 'Set 1',
            country: 'India',
            base_price: defaultBasePrice,
            matches: 0,
            runs: 0,
            wickets: 0,
            strike_rate: 130,
            economy: 0,
            status: assignmentMode === 'assign' ? 'sold' : 'available',
            sold_to_user_id: assignmentMode === 'assign' ? captainId : null,
            sold_price: assignmentMode === 'assign' ? 0 : null,
            sold_at: assignmentMode === 'assign' ? new Date().toISOString() : null,
          })
          .select('id, name, status')
          .single();

        if (!pErr && insertedPlayer) {
          playerByNameLower.set(key, insertedPlayer);
          totalPlayersAdded += 1;
        }
      } else if (assignmentMode === 'assign' && foundPlayer.status === 'available') {
        await supabaseAdmin
          .from('players')
          .update({
            status: 'sold',
            sold_to_user_id: captainId,
            sold_price: 0,
            sold_at: new Date().toISOString(),
          })
          .eq('id', foundPlayer.id);
      }
    }

    provisioned.push({
      id: captainId,
      captainName,
      teamName,
      email,
      username,
      password,
      inviteToken,
      playerNames: cleanPlayers,
      emailStatus,
      emailError,
    });
  }

  if (fallbackLogosToPersist.length > 0) {
    await persistFallbackTeamLogos(supabaseAdmin, fallbackLogosToPersist);
  }

  if (provisioned.length > 0) {
    const preview = provisioned
      .slice(0, 5)
      .map((c) => `${c.captainName} (${c.teamName})`)
      .join(', ');
    await recordAuditEvent(supabaseAdmin, {
      actionType: 'CAPTAIN_INVITED',
      category: 'captain',
      title:
        provisioned.length === 1
          ? `Captain Invited — ${provisioned[0].teamName}`
          : `Invited ${provisioned.length} Captains`,
      details: `${preview}${provisioned.length > 5 ? ` +${provisioned.length - 5} more` : ''}${totalPlayersAdded > 0 ? ` • Added ${totalPlayersAdded} roster player(s)` : ''}.`,
      actorName,
      targetName:
        provisioned.length === 1
          ? `${provisioned[0].captainName} (${provisioned[0].teamName})`
          : `${provisioned.length} captains`,
    });
  }

  return res.status(200).json({
    ok: true,
    captains: provisioned,
    totalPlayersAdded,
  });
}
