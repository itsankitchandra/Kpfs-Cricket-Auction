import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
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

interface InvitePlayerInput {
  name: string;
  email: string;
  role?: string;
  tier?: string;
}

interface InvitePlayersBody {
  players: InvitePlayerInput[];
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildPlayerInviteHtml(params: {
  eventName: string;
  playerName: string;
  registerLink: string;
  portalHomeLink: string;
}) {
  const safeEventName = escapeHtml(params.eventName);
  const safePlayerName = escapeHtml(params.playerName);
  const safeRegisterLink = escapeHtml(params.registerLink);
  const safePortalHome = escapeHtml(params.portalHomeLink);
  return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:540px;margin:0 auto;padding:28px;border:1px solid #e5e7eb;border-radius:18px;background:#ffffff;color:#111827">
    <h2 style="margin:0 0 8px;font-size:22px;color:#111827">${safeEventName}</h2>
    <p style="margin:0 0 18px;color:#4b5563;font-size:14px;line-height:1.6">
      Hi <strong>${safePlayerName}</strong>, you are invited to register as a Player in <strong>${safeEventName}</strong>!
    </p>
    <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:14px 16px;margin-bottom:20px;font-size:13px;line-height:1.7">
      <div><strong>Tournament:</strong> ${safeEventName}</div>
      <div><strong>Registration Portal:</strong> <a href="${safeRegisterLink}">${safePortalHome}/player-registration</a></div>
    </div>
    <p style="margin:0 0 18px">
      <a href="${safeRegisterLink}" style="display:inline-block;background:#3851A1;color:#ffffff;padding:12px 24px;border-radius:10px;text-decoration:none;font-weight:700;font-size:14px">
        Open Player Registration Portal
      </a>
    </p>
    <p style="margin:0;color:#6b7280;font-size:12px">
      Once you submit your details, the Admin Host will verify and enter you into the live auction pool. You can also share this portal link with teammates.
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
    return res.status(403).json({ error: 'Only Admins can send Player Portal invitations.' });
  }

  const actorName = callerProfile.display_name
    ? `${callerProfile.display_name} (${userData.user.email || callerProfile.email || ''})`
    : String(userData.user.email || 'Admin Host');

  let body: InvitePlayersBody;
  try {
    body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) as InvitePlayersBody;
  } catch {
    return res.status(400).json({ error: 'Invalid request body.' });
  }
  if (!body || !Array.isArray(body.players) || body.players.length === 0) {
    return res.status(400).json({ error: 'No players provided.' });
  }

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

  const { data: settingsRow } = await supabaseAdmin
    .from('auction_settings')
    .select('auction_name')
    .eq('id', 1)
    .maybeSingle();
  const eventName = String(settingsRow?.auction_name || '').trim() || 'KPFS PREMIERE LEAGUE 2027';

  const existingRegs: Array<{ id: string; email: string | null; status: string }> = [];
  for (let from = 0; ; from += 1000) {
    const { data, error: regFetchErr } = await supabaseAdmin
      .from('player_registrations')
      .select('id, email, status')
      .range(from, from + 999);
    if (regFetchErr) return res.status(500).json({ error: regFetchErr.message });
    const batch = (data ?? []) as Array<{ id: string; email: string | null; status: string }>;
    existingRegs.push(...batch);
    if (batch.length < 1000) break;
  }

  const regByEmailLower = new Map<string, { id: string; status: string }>();
  for (const r of existingRegs) {
    if (r.email) {
      regByEmailLower.set(String(r.email).trim().toLowerCase(), { id: r.id, status: r.status });
    }
  }

  const results: Array<{
    name: string;
    email: string;
    registerUrl: string;
    emailStatus: 'sent' | 'failed';
    emailError?: string;
  }> = [];

  for (const item of body.players) {
    const name = String(item.name || '').trim();
    const email = String(item.email || '').trim().toLowerCase();
    if (!name || !email) continue;

    const role = ['Batter', 'Bowler', 'All-Rounder', 'Wicketkeeper', 'None of This'].includes(
      String(item.role || '')
    )
      ? String(item.role)
      : 'Batter';
    const tier = String(item.tier || 'Set 1').trim() || 'Set 1';

    const existing = regByEmailLower.get(email);
    const nowIso = new Date().toISOString();

    if (existing) {
      await supabaseAdmin
        .from('player_registrations')
        .update({ invite_sent_at: nowIso })
        .eq('id', existing.id);
    } else {
      const { data: inserted } = await supabaseAdmin
        .from('player_registrations')
        .insert({
          name,
          email,
          role,
          tier,
          country: 'India',
          status: 'pending',
          source: 'invite',
          invite_sent_at: nowIso,
        })
        .select('id, status')
        .single();
      if (inserted) {
        regByEmailLower.set(email, inserted);
      }
    }

    const registerUrl = `${basePortalUrl}/player-registration?name=${encodeURIComponent(name)}&email=${encodeURIComponent(email)}`;
    let emailStatus: 'sent' | 'failed' = 'failed';
    let emailError: string | undefined;

    if (smtpTransport) {
      try {
        await smtpTransport.sendMail({
          from: process.env.SMTP_FROM || `"${eventName}" <${smtpUser}>`,
          to: email,
          subject: `Player Invite — ${eventName}`,
          html: buildPlayerInviteHtml({
            eventName,
            playerName: name,
            registerLink: registerUrl,
            portalHomeLink: basePortalUrl,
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
            subject: `Player Invite — ${eventName}`,
            html: buildPlayerInviteHtml({
              eventName,
              playerName: name,
              registerLink: registerUrl,
              portalHomeLink: basePortalUrl,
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
      emailError = 'SMTP or RESEND_API_KEY not configured for non-account player emails.';
    }

    results.push({
      name,
      email,
      registerUrl,
      emailStatus,
      emailError,
    });
  }

  if (results.length > 0) {
    const namesPreview = results
      .slice(0, 6)
      .map((r) => r.name)
      .join(', ');
    await recordAuditEvent(supabaseAdmin, {
      actionType: 'PLAYER_INVITED',
      category: 'registration',
      title: `Invited ${results.length} Player(s) to Register`,
      details: `Sent player registration invite(s) to: ${namesPreview}${results.length > 6 ? ` +${results.length - 6} more` : ''}.`,
      actorName,
      targetName: results.length === 1 ? results[0].name : `${results.length} players`,
    });
  }

  return res.status(200).json({
    ok: true,
    players: results,
  });
}
