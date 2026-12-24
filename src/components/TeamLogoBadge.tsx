import React from 'react';

interface TeamLogoBadgeProps {
  teamCode: string;
  teamColor: string;
  teamLogoUrl?: string | null;
  teamName?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<TeamLogoBadgeProps['size']>, string> = {
  sm: 'h-7 w-7 rounded-lg text-[11px]',
  md: 'h-8 w-8 rounded-lg text-xs',
  lg: 'h-10 w-10 rounded-xl text-xs',
  xl: 'h-11 w-11 rounded-xl text-sm',
};

/**
 * Displays a Captain's cropped Team Logo when configured, or falls back cleanly
 * to their colored Team Code monogram badge.
 */
export const TeamLogoBadge: React.FC<TeamLogoBadgeProps> = ({
  teamCode,
  teamColor,
  teamLogoUrl,
  teamName,
  size = 'lg',
  className = '',
}) => {
  const cleanLogo = teamLogoUrl?.trim();
  const sizeCls = SIZE_CLASSES[size];

  if (cleanLogo) {
    return (
      <div
        data-keep-dark="true"
        className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden border border-white/20 bg-slate-900/90 p-0.5 shadow ${sizeCls} ${className}`}
        style={{ boxShadow: `0 0 0 1px ${teamColor}40` }}
        title={teamName || teamCode}
      >
        <img
          src={cleanLogo}
          alt={teamName ? `${teamName} logo` : teamCode}
          className="h-full w-full object-contain"
        />
      </div>
    );
  }

  return (
    <span
      data-keep-dark="true"
      className={`inline-flex shrink-0 items-center justify-center font-display font-extrabold text-white shadow ${sizeCls} ${className}`}
      style={{ backgroundColor: teamColor || '#0DC0E8' }}
      title={teamName || teamCode}
    >
      {teamCode}
    </span>
  );
};
