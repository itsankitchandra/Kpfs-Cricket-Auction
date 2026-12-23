import React, { useEffect, useState } from 'react';

interface KpfsLogoProps {
  className?: string;
  heightClass?: string;
  logoUrl?: string | null;
  alt?: string;
}

export const KpfsLogo: React.FC<KpfsLogoProps> = ({
  className = '',
  heightClass = 'h-8 sm:h-9',
  logoUrl,
  alt,
}) => {
  const [srcStage, setSrcStage] = useState<'local' | 'remote' | 'svg'>('local');
  const [customFailed, setCustomFailed] = useState(false);

  useEffect(() => {
    setCustomFailed(false);
  }, [logoUrl]);

  if (logoUrl && !customFailed) {
    return (
      <img
        src={logoUrl}
        alt={alt || 'Event Logo'}
        onError={() => setCustomFailed(true)}
        className={`${heightClass} w-auto max-w-[140px] shrink-0 object-contain rounded-lg select-none ${className}`}
      />
    );
  }

  if (srcStage === 'svg') {
    return (
      <svg
        viewBox="0 0 180 60"
        className={`${heightClass} w-auto shrink-0 ${className}`}
        aria-label="KPFS Logo"
      >
        <defs>
          <linearGradient id="kpfsFallbackGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#3851A1" />
            <stop offset="52%" stopColor="#0DC0E8" />
            <stop offset="100%" stopColor="#04D99D" />
          </linearGradient>
        </defs>
        <text
          x="4"
          y="44"
          fill="url(#kpfsFallbackGrad)"
          fontFamily="Geologica, sans-serif"
          fontWeight="800"
          fontSize="44"
          letterSpacing="-1"
        >
          KPFS
        </text>
      </svg>
    );
  }

  return (
    <img
      src={
        srcStage === 'local'
          ? '/kpfs-logo.png'
          : 'https://kpfs.co.in/wp-content/uploads/2025/06/LOGO-png.png'
      }
      alt="Kalpa Prisha Fund Services (KPFS)"
      onError={() => setSrcStage((prev) => (prev === 'local' ? 'remote' : 'svg'))}
      className={`${heightClass} w-auto shrink-0 object-contain select-none ${className}`}
    />
  );
};
