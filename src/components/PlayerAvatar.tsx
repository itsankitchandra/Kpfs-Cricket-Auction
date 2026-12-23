import React from 'react';
import { Player } from '../types/auction';
import { ROLE_META } from '../utils/formatters';

interface PlayerAvatarProps {
  player: Pick<Player, 'name' | 'role' | 'photoUrl'>;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLS = {
  sm: 'h-10 w-10 text-sm',
  md: 'h-12 w-12 text-base',
  lg: 'h-24 w-24 text-2xl',
  xl: 'h-44 w-44 sm:h-52 sm:w-52 text-5xl',
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export const PlayerAvatar: React.FC<PlayerAvatarProps> = ({
  player,
  size = 'md',
  className = '',
}) => {
  const roleColor = ROLE_META[player.role].dotColor;
  const sizeCls = SIZE_CLS[size];

  if (player.photoUrl) {
    return (
      <div
        className={`relative shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-slate-900 ${sizeCls} ${className}`}
        style={{ boxShadow: `0 0 32px -10px ${roleColor}66` }}
      >
        <img
          src={player.photoUrl}
          alt={player.name}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative shrink-0 overflow-hidden rounded-2xl border border-white/15 flex items-center justify-center ${sizeCls} ${className}`}
      style={{
        background: `radial-gradient(circle at 30% 25%, ${roleColor}40, rgba(15,23,42,0.95) 75%)`,
        boxShadow: `0 0 36px -10px ${roleColor}66`,
      }}
    >
      {/* Subtle cricket silhouette arc */}
      <svg
        viewBox="0 0 120 120"
        className="absolute inset-0 h-full w-full opacity-20"
        aria-hidden="true"
      >
        <circle cx="60" cy="40" r="20" fill={roleColor} />
        <path d="M22 112c4-24 20-36 38-36s34 12 38 36H22z" fill={roleColor} />
      </svg>
      <span className="relative z-10 font-display font-extrabold tracking-wider text-white drop-shadow-md">
        {getInitials(player.name)}
      </span>
    </div>
  );
};
