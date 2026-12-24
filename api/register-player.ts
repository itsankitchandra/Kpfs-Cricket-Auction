import { createClient } from '@supabase/supabase-js';

interface RegisterPlayerBody {
  name?: string;
  employeeId?: string;
  email?: string;
  phone?: string;
  role?: string;
  category?: string;
  tier?: string;
  country?: string;
  photoUrl?: string;
}

const VALID_ROLES = new Set([
  'Batter',
  'Bowler',
  'All-Rounder',
  'Wicketkeeper',
  'None of This',
]);

const LEGACY_ROLES = new Set(['Batter', 'Bowler', 'All-Rounder', 'Wicketkeeper']);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_PHOTO_CHARS = 900_000;

function normalizeEmpId(raw: unknown): string | null {
  const s = String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
  return s || null;
}

async function checkEmployeeIdDuplicate(supabaseAdmin: any, cleanEmpId: string) {
  // Narrow the rows in Postgres, then compare exactly so legacy spacing and case still match.
  const pattern = `%${cleanEmpId.replace(/[\\%_]/g, '\\$&').replace(/ /g, '%')}%`;
  const [{ data: regRows }, { data: poolRows }] = await Promise.all([
    supabaseAdmin
      .from('player_registrations')
      .select('name, employee_id, status')
      .in('status', ['pending', 'approved'])
      .ilike('employee_id', pattern),
    supabaseAdmin
      .from('players')
      .select('name, employee_id')
      .ilike('employee_id', pattern),
  ]);

  const matchedPool = (poolRows ?? []).find(
    (p: any) => normalizeEmpId(p.employee_id) === cleanEmpId
  );
  if (matchedPool) {
    return {
      exists: true as const,
      where: 'pool' as const,
      matchedName: String(matchedPool.name ?? ''),
      employeeId: cleanEmpId,
    };
  }

  const matchedReg = (regRows ?? []).find(
    (r: any) =>
      normalizeEmpId(r.employee_id) === cleanEmpId &&
      (r.status === 'pending' || r.status === 'approved')
  );
  if (matchedReg) {
    return {
      exists: true as const,
      where: matchedReg.status === 'approved' ? ('approved' as const) : ('pending' as const),
      matchedName: String(matchedReg.name ?? ''),
      employeeId: cleanEmpId,
    };
  }

  return { exists: false as const };
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    return res.status(500).json({ error: 'Server missing Supabase service configuration.' });
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (req.method === 'GET') {
    const cleanEmpId = normalizeEmpId(req.query?.employeeId);
    if (!cleanEmpId) {
      return res.status(200).json({ exists: false });
    }
    const check = await checkEmployeeIdDuplicate(supabaseAdmin, cleanEmpId).catch(() => ({
      exists: false as const,
    }));
    return res.status(200).json(check);
  }

  let body: RegisterPlayerBody;
  try {
    body = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {}) as RegisterPlayerBody;
  } catch {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }

  const cleanName = String(body.name ?? '').trim();
  const cleanEmail = String(body.email ?? '').trim().toLowerCase();
  const cleanPhone = String(body.phone ?? '').trim() || null;
  const cleanEmpId = normalizeEmpId(body.employeeId);
  const cleanRole = VALID_ROLES.has(String(body.role ?? ''))
    ? String(body.role)
    : 'Batter';
  const cleanCategory = body.category === 'Girls' ? 'Girls' : 'Boys';
  const cleanTier = String(body.tier ?? 'Set 1').trim() || 'Set 1';
  const cleanCountry = String(body.country ?? 'India').trim() || 'India';
  const cleanPhoto = String(body.photoUrl ?? '').trim();

  if (!cleanName) {
    return res.status(400).json({ error: 'Full Name is required.' });
  }
  if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
    return res.status(400).json({ error: 'Please enter a valid Email address.' });
  }
  if (!cleanPhoto) {
    return res.status(400).json({ error: 'Profile Photo is required to complete registration.' });
  }
  if (!/^(data:image\/|https?:\/\/)/i.test(cleanPhoto)) {
    return res.status(400).json({ error: 'Invalid photo format. Please re-upload and crop your photo.' });
  }
  if (cleanPhoto.length > MAX_PHOTO_CHARS) {
    return res.status(413).json({
      error: 'Cropped photo is too large. Please re-crop or choose a smaller photo.',
    });
  }

  // These reads are independent. Nothing is written until every check has finished.
  const [{ data: settingsRow }, dupCheck, { data: pendingMatches }] = await Promise.all([
    // Enforce Admin cutoff toggle on registrations
    supabaseAdmin.from('auction_settings').select('sponsors').eq('id', 1).maybeSingle(),
    cleanEmpId
      ? checkEmployeeIdDuplicate(supabaseAdmin, cleanEmpId).catch(() => ({ exists: false as const }))
      : { exists: false as const },
    // Match pending invite row for same email, or identical same-person pending re-submission
    supabaseAdmin
      .from('player_registrations')
      .select('id, name, source, employee_id')
      .ilike('email', cleanEmail)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(10),
  ]);

  const rawSponsors = Array.isArray(settingsRow?.sponsors) ? settingsRow.sponsors : [];
  const eventMarker = rawSponsors.find((s: any) => s?.id === '__kpfs_event_profile__');
  if (eventMarker?.name) {
    try {
      const parsedEvent = JSON.parse(eventMarker.name);
      if (parsedEvent?.registrationsOpen === false) {
        return res.status(403).json({
          error: 'Player registrations are currently closed by the Admin Host.',
        });
      }
    } catch {
      // Allow open default
    }
  }

  if (dupCheck.exists) {
    const placeLabel =
      dupCheck.where === 'pool'
        ? 'already in the Players Pool'
        : dupCheck.where === 'approved'
          ? 'already Approved'
          : 'already pending approval';
    return res.status(409).json({
      error: `KPFS Employee ID ${cleanEmpId} is ${placeLabel}${dupCheck.matchedName ? ` (${dupCheck.matchedName})` : ''}.`,
    });
  }

  const normNameLower = cleanName.toLowerCase();
  const matchedPending = (pendingMatches ?? []).find((row: any) => {
    if (row.source === 'invite') return true;
    const sameEmp =
      cleanEmpId &&
      row.employee_id &&
      String(row.employee_id).trim().toUpperCase() === cleanEmpId;
    const sameName = String(row.name ?? '').trim().toLowerCase() === normNameLower;
    return Boolean(sameEmp || sameName);
  });

  const buildRowPayload = (opts: { includeExtras: boolean; legacyRoleOnly: boolean }) => {
    const resolvedRole =
      opts.legacyRoleOnly && !LEGACY_ROLES.has(cleanRole) ? 'Batter' : cleanRole;
    const payload: Record<string, unknown> = {
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone,
      role: resolvedRole,
      tier: cleanTier,
      country: cleanCountry,
      matches: 0,
      runs: 0,
      wickets: 0,
      strike_rate: 130,
      economy: 0,
      photo_url: cleanPhoto,
      status: 'pending',
      source: 'self',
    };
    if (opts.includeExtras) {
      payload.category = cleanCategory;
      payload.employee_id = cleanEmpId;
    }
    return payload;
  };

  const writeRow = async (opts: { includeExtras: boolean; legacyRoleOnly: boolean }) => {
    const payload = buildRowPayload(opts);
    if (matchedPending?.id) {
      return supabaseAdmin
        .from('player_registrations')
        .update(payload)
        .eq('id', matchedPending.id)
        .select('id')
        .single();
    }
    return supabaseAdmin
      .from('player_registrations')
      .insert(payload)
      .select('id')
      .single();
  };

  let result = await writeRow({ includeExtras: true, legacyRoleOnly: false });

  if (result.error && /employee_id|category|column/i.test(result.error.message)) {
    result = await writeRow({ includeExtras: false, legacyRoleOnly: false });
  }
  if (result.error && /role_check|violates check constraint/i.test(result.error.message)) {
    result = await writeRow({ includeExtras: true, legacyRoleOnly: true });
    if (result.error && /employee_id|category|column/i.test(result.error.message)) {
      result = await writeRow({ includeExtras: false, legacyRoleOnly: true });
    }
  }

  if (result.error || !result.data?.id) {
    return res.status(400).json({
      error: result.error?.message || 'Unable to save player registration. Please try again.',
    });
  }

  try {
    const targetName = `${cleanName}${cleanEmpId ? ` [${cleanEmpId}]` : ''}`;
    await supabaseAdmin.from('activity_logs').insert({
      action_type: 'PLAYER_REGISTERED',
      category: 'registration',
      title: 'New Player Registered',
      details: `${targetName} registered via portal (${cleanCategory} • ${cleanRole}) • ${cleanEmail}.`,
      actor_name: cleanName,
      target_name: targetName,
    });
  } catch {
    // Non-fatal if activity_logs table hasn't been created yet (historical builder still reads player_registrations)
  }

  return res.status(200).json({ ok: true, id: result.data.id });
}
