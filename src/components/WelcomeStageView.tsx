import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Trophy, User, Users } from 'lucide-react';
import {
  EventProfile,
  StageStatus,
  WelcomeAnimationStyle,
} from '../types/auction';
import { useTheme } from '../context/ThemeContext';

export interface WelcomeStageCounts {
  total: number;
  available: number;
  sold: number;
  unsold: number;
}

export interface WelcomeStageViewProps {
  eventProfile: EventProfile;
  welcomeStyle: WelcomeAnimationStyle;
  stageStatus: StageStatus;
  rouletteOpen?: boolean;
  teamsCount: number;
  counts: WelcomeStageCounts;
  replayKey?: number;
  onEnterStage?: () => void;
  isPreview?: boolean;
}

interface RippleCircle {
  id: number;
  x: number;
  y: number;
  size: number;
}

interface SparkParticle {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  alpha: number;
  color: string;
  phase: number;
}

const SPARK_COLORS = [
  'rgba(46, 59, 148, ',
  'rgba(31, 209, 139, ',
  'rgba(234, 88, 12, ',
  'rgba(26, 159, 181, ',
];

function getLiveStageLabel(stageStatus: StageStatus, rouletteOpen?: boolean): {
  label: string;
  dotClass: string;
} {
  if (rouletteOpen) {
    return { label: 'Live Roulette Draw', dotClass: 'bg-amber-400 animate-ping' };
  }
  if (stageStatus === 'live') {
    return { label: 'Live Bidding Active', dotClass: 'bg-emerald-500 animate-pulse' };
  }
  if (stageStatus === 'paused') {
    return { label: 'Stage Paused', dotClass: 'bg-amber-500' };
  }
  if (stageStatus === 'sold') {
    return { label: 'Latest Player Sold', dotClass: 'bg-emerald-500 animate-pulse' };
  }
  return { label: 'Stage Connected', dotClass: 'bg-emerald-500 animate-pulse' };
}

function getLivePlayerSummary(counts: WelcomeStageCounts): string {
  if (counts.total === 0) return '0 Players Registered';
  if (counts.available === counts.total) {
    return `${counts.total} ${counts.total === 1 ? 'Player' : 'Players'} Ready`;
  }
  return `${counts.available} Ready • ${counts.sold} Sold • ${counts.total} Total`;
}

export const WelcomeStageView: React.FC<WelcomeStageViewProps> = ({
  eventProfile,
  welcomeStyle,
  stageStatus,
  rouletteOpen = false,
  teamsCount,
  counts,
  replayKey = 0,
  onEnterStage,
  isPreview = false,
}) => {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const sectionRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [ripples, setRipples] = useState<RippleCircle[]>([]);

  useEffect(() => {
    const section = sectionRef.current;
    const canvas = canvasRef.current;
    if (!section || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animFrameId = 0;
    let particles: SparkParticle[] = [];

    const buildParticles = (w: number, h: number) => {
      particles = [];
      const count =
        welcomeStyle === 'minimal'
          ? isPreview
            ? 6
            : 10
          : welcomeStyle === 'broadcast'
          ? isPreview
            ? 24
            : 48
          : isPreview
          ? 14
          : 26;

      for (let i = 0; i < count; i += 1) {
        particles.push({
          x: Math.random() * w,
          y: Math.random() * h,
          r: Math.random() * (welcomeStyle === 'broadcast' ? 2.8 : 2.1) + 0.8,
          vy: -(Math.random() * (welcomeStyle === 'broadcast' ? 0.85 : 0.35) + 0.12),
          vx: (Math.random() - 0.5) * 0.25,
          alpha: Math.random() * 0.38 + 0.12,
          color: SPARK_COLORS[i % SPARK_COLORS.length],
          phase: Math.random() * Math.PI * 2,
        });
      }
    };

    const syncCanvasSize = () => {
      const w = Math.max(1, section.clientWidth);
      const h = Math.max(1, section.clientHeight);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      buildParticles(w, h);
    };

    syncCanvasSize();
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => syncCanvasSize())
        : null;
    ro?.observe(section);

    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      const alphaBoost = isDark ? 1.5 : 1;

      for (const p of particles) {
        p.phase += 0.015;
        p.x += p.vx + Math.sin(p.phase) * 0.15;
        p.y += p.vy;

        if (p.y < -10) {
          p.y = h + 10;
          p.x = Math.random() * w;
        }
        if (p.x < -10) p.x = w + 10;
        if (p.x > w + 10) p.x = -10;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `${p.color}${Math.min(0.85, p.alpha * alphaBoost)})`;
        ctx.fill();
      }

      animFrameId = window.requestAnimationFrame(draw);
    };

    animFrameId = window.requestAnimationFrame(draw);

    return () => {
      window.cancelAnimationFrame(animFrameId);
      ro?.disconnect();
    };
  }, [welcomeStyle, isDark, isPreview]);

  const handleCtaClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height);
    const id = Date.now() + Math.random();
    const x = e.clientX ? e.clientX - rect.left - size / 2 : rect.width / 2 - size / 2;
    const y = e.clientY ? e.clientY - rect.top - size / 2 : rect.height / 2 - size / 2;

    setRipples((prev) => [...prev, { id, x, y, size }]);
    window.setTimeout(() => {
      setRipples((prev) => prev.filter((item) => item.id !== id));
    }, 650);

    onEnterStage?.();
  };

  const stageStatusMeta = getLiveStageLabel(stageStatus, rouletteOpen);
  const teamsText = `${teamsCount} ${teamsCount === 1 ? 'Team' : 'Teams'}`;
  const playersText = getLivePlayerSummary(counts);

  // Dynamically fit Event Name onto a single horizontal line across mobile, admin preview & 4K projector
  const trimmedName = eventProfile.eventName.trim();
  const estimatedEm = Math.max(10, trimmedName.length * 0.71);
  const maxCqw = Math.min(isPreview ? 4.3 : 4.6, 86 / estimatedEm);
  const titleFontSize = isPreview
    ? `clamp(0.75rem, ${maxCqw.toFixed(2)}cqw, 2.35rem)`
    : `clamp(0.85rem, ${maxCqw.toFixed(2)}cqw, 3.85rem)`;

  return (
    <section
      ref={sectionRef}
      data-welcome-style={welcomeStyle}
      style={{ containerType: 'inline-size' }}
      className={`welcome-stage-card relative w-full overflow-hidden flex flex-col items-center justify-center ${
        isPreview
          ? 'min-h-[390px] rounded-2xl'
          : 'flex-1 min-h-[calc(100vh-92px)] rounded-[28px]'
      }`}
    >
      {/* 1. Animated Aurora Mesh Orbs & Soft Sweep */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div
          className={`welcome-aurora-orb welcome-orb-indigo opacity-80 ${
            isPreview
              ? 'w-[300px] h-[300px] -top-24 -left-16'
              : 'w-[520px] h-[520px] -top-36 -left-24'
          }`}
        />
        <div
          className={`welcome-aurora-orb welcome-orb-emerald opacity-80 ${
            isPreview
              ? 'w-[300px] h-[300px] -bottom-24 -right-14'
              : 'w-[520px] h-[520px] -bottom-40 -right-20'
          }`}
        />
        <div
          className={`welcome-aurora-orb welcome-orb-gold top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 opacity-75 ${
            isPreview ? 'w-[240px] h-[240px]' : 'w-[420px] h-[420px]'
          }`}
        />
        <div className="welcome-light-sweep-beam" />
      </div>

      {/* 2. Concentric Stadium / Radar Arc Rings */}
      <div className="welcome-rings-wrap absolute inset-0 flex items-center justify-center pointer-events-none transition-opacity duration-500">
        <svg
          viewBox="0 0 900 900"
          className={`overflow-visible ${
            isPreview ? 'w-[min(95%,520px)] h-[min(95%,520px)]' : 'w-[min(92vw,880px)] h-[min(92vw,880px)]'
          }`}
        >
          <circle cx="450" cy="450" r="145" className="welcome-ring" strokeWidth="1.2" strokeDasharray="6 10" />
          <circle cx="450" cy="450" r="225" className="welcome-ring" strokeWidth="1" />
          <circle cx="450" cy="450" r="315" className="welcome-ring" strokeWidth="1" strokeDasharray="3 12" />
          <circle cx="450" cy="450" r="410" className="welcome-ring" strokeWidth="0.9" />
          <circle cx="450" cy="450" r="200" className="welcome-ring-pulse" />
          <circle cx="450" cy="450" r="200" className="welcome-ring-pulse delay-1" />
          <circle cx="450" cy="450" r="200" className="welcome-ring-pulse delay-2" />
        </svg>
      </div>

      {/* 3. Subtle Floating Sparks Canvas */}
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />

      {/* 4. Hero Centerpiece Content (Replays cleanly via key={replayKey}) */}
      <div
        key={replayKey}
        className={`relative z-10 w-full max-w-[1440px] mx-auto flex flex-col items-center text-center ${
          isPreview ? 'px-4 py-7' : 'px-4 sm:px-8 py-14'
        }`}
      >
        {/* Animated Trophy Emblem with Pulsing Halo & Diagonal Sheen */}
        <div
          className={`welcome-reveal relative ${isPreview ? 'mb-4' : 'mb-6'}`}
          style={{ animationDelay: '0.05s' }}
        >
          <div className="welcome-trophy-halo absolute inset-0 -m-3 rounded-full bg-gradient-to-tr from-[#c25e17]/20 via-[#fbbf24]/25 to-[#ea580c]/15 blur-xl" />
          <div
            className={`welcome-trophy-float relative flex items-center justify-center rounded-full border border-amber-500/20 shadow-lg shadow-amber-900/5 overflow-hidden backdrop-blur-sm ${
              isDark ? 'bg-slate-800/70' : 'bg-white/75'
            } ${isPreview ? 'w-16 h-16' : 'w-20 h-20 sm:w-24 sm:h-24'}`}
          >
            <div
              className={`welcome-trophy-sheen absolute inset-0 w-1/2 h-full bg-gradient-to-r from-transparent to-transparent pointer-events-none ${
                isDark ? 'via-amber-200/30' : 'via-white/85'
              }`}
            />
            <Trophy
              className={`drop-shadow-sm ${
                isPreview ? 'w-8 h-8' : 'w-11 h-11 sm:w-12 sm:h-12'
              } ${isDark ? 'text-amber-400' : 'text-[#c25e17]'}`}
              strokeWidth={2}
            />
          </div>
        </div>

        {/* WELCOME TO Label */}
        <p
          className={`welcome-reveal-label font-geo font-extrabold uppercase ${
            isPreview ? 'text-[10px] mb-2' : 'text-xs sm:text-sm mb-3'
          } ${isDark ? 'text-emerald-400' : 'text-[#2e3b94]'}`}
          style={{ animationDelay: '0.16s' }}
        >
          WELCOME TO
        </p>

        {/* Dynamic Live Event Title (Always single horizontal line) */}
        <h1
          className={`welcome-reveal-title welcome-gradient-title font-black uppercase w-full whitespace-nowrap px-2 ${
            isPreview ? 'mb-3' : 'mb-5'
          }`}
          style={{
            animationDelay: '0.28s',
            fontSize: titleFontSize,
          }}
        >
          {trimmedName}
        </h1>

        {/* Subtitle with Accent Hairlines */}
        <div
          className={`welcome-reveal flex items-center justify-center gap-3 sm:gap-4 w-full max-w-xl ${
            isPreview ? 'mb-2.5' : 'mb-4'
          }`}
          style={{ animationDelay: '0.42s' }}
        >
          <span
            className={`h-[1.5px] w-8 sm:w-14 rounded-full bg-gradient-to-r from-transparent ${
              isDark ? 'to-emerald-400/50' : 'to-[#2e3b94]/40'
            }`}
          />
          <p
            className={`font-geo font-bold tracking-[0.26em] uppercase ${
              isPreview ? 'text-[10px]' : 'text-[11px] sm:text-xs md:text-sm'
            } ${isDark ? 'text-slate-400' : 'text-slate-500'}`}
          >
            {eventProfile.subtitle}
          </p>
          <span
            className={`h-[1.5px] w-8 sm:w-14 rounded-full bg-gradient-to-l from-transparent ${
              isDark ? 'to-emerald-400/50' : 'to-[#1fd18b]/60'
            }`}
          />
        </div>

        {/* Dynamic Organizer */}
        <p
          className={`welcome-reveal font-medium ${
            isPreview ? 'text-xs mb-6' : 'text-sm sm:text-base mb-10'
          } ${isDark ? 'text-slate-300' : 'text-slate-600'}`}
          style={{ animationDelay: '0.54s' }}
        >
          Managed By{' '}
          <span className={`font-bold ${isDark ? 'text-amber-400' : 'text-[#c25e17]'}`}>
            {eventProfile.managedBy}
          </span>
        </p>

        {/* Enter Live Stage CTA Button */}
        <div className="welcome-reveal" style={{ animationDelay: '0.66s' }}>
          <button
            type="button"
            onClick={handleCtaClick}
            className={`welcome-cta-btn group relative overflow-hidden rounded-full text-white font-geo font-extrabold tracking-[0.14em] uppercase flex items-center gap-2.5 cursor-pointer ${
              isPreview ? 'px-6 py-2.5 text-[11px]' : 'px-10 py-4 text-xs sm:text-sm'
            }`}
          >
            <span className="welcome-cta-shimmer pointer-events-none" />
            {ripples.map((r) => (
              <span
                key={r.id}
                className="welcome-ripple"
                style={{
                  width: r.size,
                  height: r.size,
                  left: r.x,
                  top: r.y,
                }}
              />
            ))}
            <span className="relative z-10">ENTER LIVE STAGE</span>
            <ArrowRight
              className="relative z-10 w-4 h-4 transition-transform duration-300 group-hover:translate-x-1"
              strokeWidth={2.5}
            />
          </button>
        </div>
      </div>

      {/* 5. Live Stage Telemetry Bar (100% Real Match State Only) */}
      <div
        className={`relative z-10 w-full flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 ${
          isPreview ? 'px-4 pb-4 pt-1' : 'px-6 pb-6 pt-2'
        }`}
      >
        <div
          className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full border text-[11px] font-semibold backdrop-blur-md shadow-sm ${
            isDark
              ? 'bg-slate-800/75 border-slate-700/70 text-slate-300'
              : 'bg-white/80 border-slate-200/80 text-slate-600'
          }`}
        >
          <span className={`w-2 h-2 rounded-full ${stageStatusMeta.dotClass}`} />
          {stageStatusMeta.label}
        </div>
        <div
          className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full border text-[11px] font-semibold backdrop-blur-md shadow-sm tabular-nums-strict ${
            isDark
              ? 'bg-slate-800/75 border-slate-700/70 text-slate-300'
              : 'bg-white/80 border-slate-200/80 text-slate-600'
          }`}
        >
          <Users className={`w-3.5 h-3.5 ${isDark ? 'text-indigo-400' : 'text-[#2e3b94]'}`} />
          {teamsText}
        </div>
        <div
          className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full border text-[11px] font-semibold backdrop-blur-md shadow-sm tabular-nums-strict ${
            isDark
              ? 'bg-slate-800/75 border-slate-700/70 text-slate-300'
              : 'bg-white/80 border-slate-200/80 text-slate-600'
          }`}
        >
          <User className={`w-3.5 h-3.5 ${isDark ? 'text-amber-400' : 'text-[#c25e17]'}`} />
          {playersText}
        </div>
      </div>
    </section>
  );
};
