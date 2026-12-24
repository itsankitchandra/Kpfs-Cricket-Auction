import type { ActivityLogCategory, ActivityLogEntry } from '../types/auction';

export interface HistoricalRegistrationRow {
  id: string;
  name: string;
  employee_id?: string | null;
  email?: string | null;
  role?: string | null;
  category?: string | null;
  status?: string | null;
  source?: string | null;
  invite_sent_at?: string | null;
  approved_player_id?: string | null;
  approved_at?: string | null;
  created_at: string;
}

export interface HistoricalPlayerRow {
  id: string;
  name: string;
  employee_id?: string | null;
  role?: string | null;
  category?: string | null;
  tier?: string | null;
  created_at: string;
}

export interface HistoricalCaptainRow {
  id: string;
  display_name?: string | null;
  team_name?: string | null;
  team_code?: string | null;
  email?: string | null;
  role?: string | null;
  invited_at?: string | null;
  created_at: string;
}

export function normalizeActivityCategory(raw: unknown): ActivityLogCategory {
  if (raw === 'player' || raw === 'registration' || raw === 'captain' || raw === 'system') {
    return raw;
  }
  return 'system';
}

/**
 * Reconstructs prior administrative & registration events from existing database rows
 * (without including live auction bidding ticks or spins) and merges them cleanly
 * with newly persisted audit log entries sorted newest-first.
 */
export function synthesizeAndMergeActivityLogs(params: {
  auditLogs: ActivityLogEntry[];
  registrations: HistoricalRegistrationRow[];
  players: HistoricalPlayerRow[];
  captains: HistoricalCaptainRow[];
}): ActivityLogEntry[] {
  const { auditLogs, registrations, players, captains } = params;

  const auditActionTargets = new Set(
    auditLogs.map((l) => `${l.actionType}:${(l.targetName ?? '').trim().toLowerCase()}`)
  );

  const approvedPlayerIds = new Set<string>();
  const historical: ActivityLogEntry[] = [];

  for (const reg of registrations) {
    const empSuffix = reg.employee_id ? ` [${String(reg.employee_id).trim().toUpperCase()}]` : '';
    const cat = reg.category === 'Girls' ? 'Girls' : 'Boys';
    const roleLabel = reg.role || 'Batter';
    const targetName = `${reg.name}${empSuffix}`;

    if (reg.approved_player_id) {
      approvedPlayerIds.add(String(reg.approved_player_id));
    }

    if (reg.invite_sent_at) {
      historical.push({
        id: `hist_reg_invite_${reg.id}`,
        actionType: 'PLAYER_INVITED',
        category: 'registration',
        title: 'Player Invited to Portal',
        details: `${targetName}${reg.email ? ` (${reg.email})` : ''} was sent a Player Registration invite.`,
        targetName,
        source: 'history',
        createdAt: String(reg.invite_sent_at),
      });
    }

    if (reg.source === 'self' || !reg.invite_sent_at) {
      const regKey = `PLAYER_REGISTERED:${targetName.toLowerCase()}`;
      if (!auditActionTargets.has(regKey) && !auditActionTargets.has(`PLAYER_REGISTERED:${reg.name.trim().toLowerCase()}`)) {
        historical.push({
          id: `hist_reg_self_${reg.id}`,
          actionType: 'PLAYER_REGISTERED',
          category: 'registration',
          title: 'New Player Registered',
          details: `${targetName} registered (${cat} • ${roleLabel})${reg.email ? ` • ${reg.email}` : ''}.`,
          targetName,
          source: 'history',
          createdAt: String(reg.created_at),
        });
      }
    }

    if (reg.status === 'approved' && reg.approved_at) {
      historical.push({
        id: `hist_reg_approve_${reg.id}`,
        actionType: 'PLAYER_APPROVED',
        category: 'registration',
        title: 'Player Approved & Entered',
        details: `${targetName} was approved from Player Approval queue into the Auction Pool (${cat} • ${roleLabel}).`,
        actorName: 'Admin Host',
        targetName,
        source: 'history',
        createdAt: String(reg.approved_at),
      });
    } else if (reg.status === 'rejected') {
      historical.push({
        id: `hist_reg_reject_${reg.id}`,
        actionType: 'REGISTRATION_REJECTED',
        category: 'registration',
        title: 'Registration Rejected',
        details: `${targetName} registration was marked rejected.`,
        actorName: 'Admin Host',
        targetName,
        source: 'history',
        createdAt: String(reg.created_at),
      });
    }
  }

  for (const player of players) {
    if (approvedPlayerIds.has(String(player.id))) continue;
    const empSuffix = player.employee_id ? ` [${String(player.employee_id).trim().toUpperCase()}]` : '';
    const cat = player.category === 'Girls' ? 'Girls' : 'Boys';
    const roleLabel = player.role || 'Batter';
    const targetName = `${player.name}${empSuffix}`;
    const addKey = `PLAYER_ADDED:${player.name.trim().toLowerCase()}`;
    if (auditActionTargets.has(addKey)) continue;

    historical.push({
      id: `hist_player_add_${player.id}`,
      actionType: 'PLAYER_ADDED',
      category: 'player',
      title: 'Player Added to Pool',
      details: `${targetName} added to pool (${cat} • ${roleLabel} • ${player.tier || 'Set 1'}).`,
      actorName: 'Admin Host',
      targetName,
      source: 'history',
      createdAt: String(player.created_at),
    });
  }

  for (const cap of captains) {
    if (cap.role && cap.role !== 'user') continue;
    const team = cap.team_name || 'Team';
    const display = cap.display_name || cap.email || 'Captain';
    const targetName = `${display} (${team})`;
    const capKey = `CAPTAIN_INVITED:${targetName.toLowerCase()}`;
    if (auditActionTargets.has(capKey)) continue;

    historical.push({
      id: `hist_cap_${cap.id}`,
      actionType: 'CAPTAIN_INVITED',
      category: 'captain',
      title: 'Captain Provisioned / Invited',
      details: `${display} added for ${team}${cap.team_code ? ` [${cap.team_code}]` : ''}${cap.email ? ` • ${cap.email}` : ''}.`,
      actorName: 'Admin Host',
      targetName,
      source: 'history',
      createdAt: String(cap.invited_at || cap.created_at),
    });
  }

  return [...auditLogs, ...historical].sort((a, b) => {
    const tb = Date.parse(b.createdAt) || 0;
    const ta = Date.parse(a.createdAt) || 0;
    return tb - ta;
  });
}

export function filterActivityLogs(
  logs: ActivityLogEntry[],
  category: 'all' | ActivityLogCategory,
  query: string
): ActivityLogEntry[] {
  const q = query.trim().toLowerCase();
  return logs.filter((entry) => {
    if (category !== 'all' && entry.category !== category) return false;
    if (!q) return true;
    const haystack = `${entry.title} ${entry.details} ${entry.actionType} ${entry.actorName ?? ''} ${entry.targetName ?? ''}`.toLowerCase();
    return haystack.includes(q);
  });
}
