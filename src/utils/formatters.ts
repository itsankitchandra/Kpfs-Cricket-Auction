import { Player, PlayerRole, Profile } from '../types/auction';

const indianNumberFormatter = new Intl.NumberFormat('en-IN');

export function formatIndianNumber(value: number): string {
  return indianNumberFormatter.format(Math.round(value));
}

export function formatCurrency(value: number, currencyLabel: string): string {
  const formatted = formatIndianNumber(value);
  if (currencyLabel === '₹' || currencyLabel === '$' || currencyLabel === '€') {
    return `${currencyLabel}${formatted}`;
  }
  return `${formatted} ${currencyLabel}`;
}

export function generateId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export const ROLE_META: Record<
  PlayerRole,
  { badgeClass: string; dotColor: string; short: string }
> = {
  Batter: {
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-400/30',
    dotColor: '#38BDF8',
    short: 'BAT',
  },
  Bowler: {
    badgeClass: 'bg-purple-500/15 text-purple-300 border-purple-400/30',
    dotColor: '#C084FC',
    short: 'BOWL',
  },
  'All-Rounder': {
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
    dotColor: '#F59E0B',
    short: 'AR',
  },
  Wicketkeeper: {
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
    dotColor: '#10B981',
    short: 'WK',
  },
  'None of This': {
    badgeClass: 'bg-slate-500/15 text-slate-300 border-slate-400/35',
    dotColor: '#94A3B8',
    short: 'NONE',
  },
};

export function compressImageSrc(src: string, maxDimension = 320, quality = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onerror = () => reject(new Error('Invalid image format.'));
    img.onload = () => {
      const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable.'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/webp', quality));
    };
    img.src = src;
  });
}

export function compressImageFile(file: File, maxDimension = 320, quality = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => compressImageSrc(String(reader.result), maxDimension, quality).then(resolve, reject);
    reader.readAsDataURL(file);
  });
}

export function generateAdminResultsCsv(
  players: Player[],
  profiles: Profile[],
  currencyLabel: string
): string {
  const profileMap = new Map(profiles.map((p) => [p.id, p]));
  const escapeCsv = (val: string | number | undefined | null) => {
    const str = String(val ?? '');
    return str.includes(',') || str.includes('"') || str.includes('\n')
      ? `"${str.replace(/"/g, '""')}"`
      : str;
  };

  const rows = [
    [
      'Winning Bidder',
      'Team Name',
      'Player Name',
      'Role',
      'Tier/Set',
      'Status',
      `Base Price (${currencyLabel})`,
      `Sold Price (${currencyLabel})`,
      'Matches',
      'Runs',
      'Wickets',
      'Strike Rate',
      'Economy',
    ].join(','),
  ];

  const sorted = [...players].sort((a, b) => (b.soldPrice ?? 0) - (a.soldPrice ?? 0));
  for (const player of sorted) {
    const winner = player.soldToUserId ? profileMap.get(player.soldToUserId) : undefined;
    rows.push(
      [
        escapeCsv(winner ? winner.displayName : player.status.toUpperCase()),
        escapeCsv(winner ? winner.teamName : '-'),
        escapeCsv(player.name),
        escapeCsv(player.role),
        escapeCsv(player.tier),
        escapeCsv(player.status.toUpperCase()),
        escapeCsv(player.basePrice),
        escapeCsv(player.soldPrice ?? 0),
        escapeCsv(player.stats.matches),
        escapeCsv(player.stats.runs),
        escapeCsv(player.stats.wickets),
        escapeCsv(player.stats.strikeRate),
        escapeCsv(player.stats.economy),
      ].join(',')
    );
  }

  return rows.join('\n');
}

export function generateTeamSquadsCsv(
  players: Player[],
  profiles: Profile[],
  currencyLabel: string
): string {
  const escapeCsv = (val: string | number | undefined | null) => {
    const str = String(val ?? '');
    return str.includes(',') || str.includes('"') || str.includes('\n')
      ? `"${str.replace(/"/g, '""')}"`
      : str;
  };

  const teams = profiles.filter((p) => p.role === 'user');
  const rows = [
    [
      'Team Name',
      'Team Code',
      'Captain',
      `Remaining Purse (${currencyLabel})`,
      'Player Name',
      'Role',
      'Tier',
      `Sold Price (${currencyLabel})`,
    ].join(','),
  ];

  for (const team of teams) {
    const squad = players
      .filter((p) => p.status === 'sold' && p.soldToUserId === team.id)
      .sort((a, b) => (b.soldPrice ?? 0) - (a.soldPrice ?? 0));
    if (squad.length === 0) {
      rows.push(
        [
          escapeCsv(team.teamName),
          escapeCsv(team.teamCode),
          escapeCsv(team.displayName),
          escapeCsv(team.remainingPurse),
          'No players bought yet',
          '-',
          '-',
          0,
        ].join(',')
      );
      continue;
    }
    for (const player of squad) {
      rows.push(
        [
          escapeCsv(team.teamName),
          escapeCsv(team.teamCode),
          escapeCsv(team.displayName),
          escapeCsv(team.remainingPurse),
          escapeCsv(player.name),
          escapeCsv(player.role),
          escapeCsv(player.tier),
          escapeCsv(player.soldPrice ?? 0),
        ].join(',')
      );
    }
  }

  return rows.join('\n');
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/csv;charset=utf-8;'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
