import React from 'react';
import { useTheme } from '../context/ThemeContext';

interface ThemeToggleButtonProps {
  className?: string;
  showLabel?: boolean;
}

/**
 * Apple-inspired Half-Moon appearance toggle (Light Frosted Glass <-> Dark Obsidian).
 */
export const ThemeToggleButton: React.FC<ThemeToggleButtonProps> = ({
  className = '',
  showLabel = false,
}) => {
  const { theme, toggleTheme } = useTheme();
  const isLight = theme === 'light';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isLight ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
      title={isLight ? 'Dark Mode' : 'Light Mode'}
      className={`h-9 inline-flex items-center justify-center gap-2 rounded-full border px-2.5 text-xs font-semibold transition-all duration-200 ${
        isLight
          ? 'border-black/10 bg-white/80 text-[#1D1D1F] shadow-sm backdrop-blur-xl hover:bg-white'
          : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
      } ${className}`}
    >
      {/* Crisp Half-Moon / Half-Circle Icon */}
      <svg
        viewBox="0 0 24 24"
        className={`h-4 w-4 transition-transform duration-300 ${isLight ? 'rotate-0' : 'rotate-180'}`}
        fill="none"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.8" />
        <path d="M12 3a9 9 0 0 0 0 18V3z" fill="currentColor" />
      </svg>
      {showLabel && <span>{isLight ? 'Light' : 'Dark'}</span>}
    </button>
  );
};
