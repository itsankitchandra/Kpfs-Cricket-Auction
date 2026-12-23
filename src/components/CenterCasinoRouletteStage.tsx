import React, { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import confetti from 'canvas-confetti';
import { Disc3, Sparkles, Users } from 'lucide-react';
import {
  AuctionPublicState,
  DEFAULT_ROULETTE_THEME,
  LobbyReadiness,
  Player,
  PlayerRole,
  RouletteSlotItem,
  RouletteThemeId,
} from '../types/auction';
import { auctionBackend } from '../services/backend';
import {
  RouletteArmSpinSync,
  RouletteFunSpinSync,
  RouletteLiveSpinSync,
} from '../services/auctionBackend';
import { formatCurrency } from '../utils/formatters';
import { soundEngine } from '../utils/sound';
import { attachCircularWheelScrollLock, isPointInsideWheelCircle } from '../utils/wheelScrollLock';
import { PlayerAvatar } from './PlayerAvatar';

export const ROULETTE_SPIN_DURATION_MS = 3400;
export const ROULETTE_POP_REVEAL_HOLD_MS = 1800;
const FUN_LAND_HOLD_MS = 1400;
const IDLE_DEG_PER_SEC = 14;
const BG_CONT_DEG_PER_SEC = 42;
const DEFAULT_S0 = 2.65;
const TRACK_RADIUS = 183;
const POCKET_RADIUS = 147;

function shortestAngleDiffDeg(target: number, current: number): number {
  let diff = ((target - current) % 360 + 540) % 360 - 180;
  if (diff < -180) diff += 360;
  return diff;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function buildWedgePath(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return [
    'M',
    cx,
    cy,
    'L',
    start.x,
    start.y,
    'A',
    r,
    r,
    0,
    largeArc,
    0,
    end.x,
    end.y,
    'Z',
  ].join(' ');
}

export function buildPreviewRouletteSlots(
  players: Player[],
  pocketFilter: 'all' | 'red' | 'black' = 'all',
  roleFilter: 'All' | PlayerRole = 'All',
  shuffleSeed = 0
): RouletteSlotItem[] {
  const roleMatched = players.filter((p) => roleFilter === 'All' || p.role === roleFilter);
  const freshPool = roleMatched.filter((p) => p.status === 'available');
  const unsoldPool = roleMatched.filter((p) => p.status === 'unsold');

  // Fresh players only until ALL fresh players are done; unsold only appears in the final round
  // Sort deterministically by id first so Operator, Projector, Admin, and Captains match 100%
  const sourcePool = [...(freshPool.length > 0 ? freshPool : unsoldPool)].sort((a, b) =>
    a.id.localeCompare(b.id)
  );

  const poolCopy = [...sourcePool];
  let seed = (shuffleSeed || 1) * 2654435761 + poolCopy.length * 1597334677;
  for (const p of poolCopy) {
    for (let k = 0; k < Math.min(6, p.id.length); k++) {
      seed = (seed * 31 + p.id.charCodeAt(k)) >>> 0;
    }
  }
  for (let i = poolCopy.length - 1; i > 0; i--) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const tmp = poolCopy[i];
    poolCopy[i] = poolCopy[j];
    poolCopy[j] = tmp;
  }

  const eligible = poolCopy.slice(0, 20);

  if (eligible.length === 0) {
    return Array.from({ length: 12 }, (_, idx) => {
      const pocketColor: 'red' | 'black' =
        pocketFilter === 'red'
          ? 'red'
          : pocketFilter === 'black'
            ? 'black'
            : idx % 2 === 0
              ? 'red'
              : 'black';
      return {
        id: `preview-${idx}`,
        name: 'READY',
        role: 'All-Rounder',
        tier: 'Pool',
        basePrice: 0,
        matches: 0,
        runs: 0,
        wickets: 0,
        pocketNumber: idx + 1,
        pocketColor,
      };
    });
  }

  return eligible.map((p, idx) => {
    const pocketColor: 'red' | 'black' =
      pocketFilter === 'red'
        ? 'red'
        : pocketFilter === 'black'
          ? 'black'
          : idx % 2 === 0
            ? 'red'
            : 'black';
    return {
      id: p.id,
      name: p.name,
      role: p.role,
      tier: p.tier,
      basePrice: p.basePrice,
      photoUrl: p.photoUrl,
      matches: p.stats?.matches ?? 0,
      runs: p.stats?.runs ?? 0,
      wickets: p.stats?.wickets ?? 0,
      pocketNumber: idx + 1,
      pocketColor,
    };
  });
}

interface WheelSlicesProps {
  slots: RouletteSlotItem[];
  winnerIndex: number;
  highlightWinner: boolean;
  wheelTheme: RouletteThemeId;
  cobaltGradId: string;
  cyanMintGradId: string;
}

const WheelSlices = memo<WheelSlicesProps>(
  ({ slots, winnerIndex, highlightWinner, wheelTheme, cobaltGradId, cyanMintGradId }) => {
    const sliceCount = slots.length;
    const sliceAngle = 360 / sliceCount;
    const isKpfs = wheelTheme === 'kpfs';

    return (
      <>
        {slots.map((slot, idx) => {
          const startA = idx * sliceAngle;
          const endA = startA + sliceAngle;
          const midA = startA + sliceAngle / 2;
          const isWinner = highlightWinner && idx === winnerIndex;
          const isAltA = slot.pocketColor === 'red';
          const fill = isKpfs
            ? isAltA
              ? `url(#${cobaltGradId})`
              : `url(#${cyanMintGradId})`
            : isAltA
              ? '#DC2626'
              : '#0B111E';
          const sliceStroke = isKpfs ? (isWinner ? '#04D99D' : '#0DC0E8') : '#F59E0B';
          const numFill = isKpfs ? (isAltA ? '#67E8F9' : '#A7F3D0') : '#FDE68A';
          const textPos = polarToCartesian(200, 200, 127, midA);
          const numPos = polarToCartesian(200, 200, 162, midA);
          const displayLabel =
            slot.name === 'READY'
              ? 'KPFS'
              : slot.name.length > 10
                ? `${slot.name.slice(0, 9)}..`
                : slot.name;

          return (
            <g key={`${slot.id}-${idx}`}>
              <path
                d={buildWedgePath(200, 200, 174, startA, endA)}
                fill={fill}
                stroke={sliceStroke}
                strokeWidth={isWinner ? '2.5' : isKpfs ? '1' : '0.85'}
                strokeOpacity={isWinner ? '1' : isKpfs ? '0.68' : '0.52'}
              />
              {isWinner && (
                <path
                  d={buildWedgePath(200, 200, 174, startA, endA)}
                  fill={isKpfs ? '#04D99D' : '#F59E0B'}
                  fillOpacity="0.34"
                />
              )}
              <text
                x={numPos.x}
                y={numPos.y}
                fill={numFill}
                fontSize={sliceCount > 24 ? '7' : '8.5'}
                fontWeight="800"
                textAnchor="middle"
                dominantBaseline="central"
                transform={`rotate(${midA} ${numPos.x} ${numPos.y})`}
              >
                {slot.pocketNumber}
              </text>
              {sliceCount <= 34 && (
                <text
                  x={textPos.x}
                  y={textPos.y}
                  fill="#FFFFFF"
                  fontSize={sliceCount > 22 ? '6.5' : sliceCount > 14 ? '7.5' : '9'}
                  fontWeight="700"
                  letterSpacing="0.03em"
                  textAnchor="middle"
                  dominantBaseline="central"
                  transform={`rotate(${midA - 90} ${textPos.x} ${textPos.y})`}
                >
                  {displayLabel.toUpperCase()}
                </text>
              )}
            </g>
          );
        })}

        {Array.from({ length: 8 }).map((_, i) => {
          const stud = polarToCartesian(200, 200, 178, i * 45);
          return (
            <circle
              key={i}
              cx={stud.x}
              cy={stud.y}
              r="3.2"
              fill={isKpfs ? (i % 2 === 0 ? '#0DC0E8' : '#04D99D') : '#FBBF24'}
              stroke={isKpfs ? '#071126' : '#78350F'}
              strokeWidth="0.95"
            />
          );
        })}
      </>
    );
  }
);
WheelSlices.displayName = 'WheelSlices';

interface CasinoRouletteWheelDiscProps {
  slots: RouletteSlotItem[];
  rotorRef?: React.Ref<HTMLDivElement>;
  ballRef?: React.Ref<HTMLDivElement>;
  ballTranslateRef?: React.Ref<SVGGElement>;
  wheelDiscRef?: React.Ref<HTMLDivElement>;
  discInteractive?: boolean;
  discCursorClass?: string;
  onDiscPointerDown?: React.PointerEventHandler<HTMLDivElement>;
  onDiscPointerMove?: React.PointerEventHandler<HTMLDivElement>;
  onDiscPointerUp?: React.PointerEventHandler<HTMLDivElement>;
  onDiscPointerCancel?: React.PointerEventHandler<HTMLDivElement>;
  winnerIndex: number;
  highlightWinner: boolean;
  wheelTheme?: RouletteThemeId;
  sizeClass?: string;
}

export const CasinoRouletteWheelDisc: React.FC<CasinoRouletteWheelDiscProps> = ({
  slots,
  rotorRef,
  ballRef,
  ballTranslateRef,
  wheelDiscRef,
  discInteractive = false,
  discCursorClass = '',
  onDiscPointerDown,
  onDiscPointerMove,
  onDiscPointerUp,
  onDiscPointerCancel,
  winnerIndex,
  highlightWinner,
  wheelTheme = DEFAULT_ROULETTE_THEME,
  sizeClass = 'w-[340px] h-[340px] sm:w-[440px] sm:h-[440px] lg:w-[490px] lg:h-[490px]',
}) => {
  const safeSlots = useMemo(
    () => (slots.length > 0 ? slots : buildPreviewRouletteSlots([], 'all', 'All')),
    [slots]
  );
  const uid = useId().replace(/:/g, '_');
  const turretGradId = `kpfsTurret_${uid}`;
  const rimGradId = `kpfsRim_${uid}`;
  const cobaltGradId = `kpfsCobalt_${uid}`;
  const cyanMintGradId = `kpfsCyanMint_${uid}`;
  const hubTextGradId = `kpfsHubText_${uid}`;
  const isKpfs = wheelTheme === 'kpfs';

  return (
    <div
      data-keep-dark="true"
      className={`pointer-events-none relative mx-auto flex items-center justify-center select-none ${sizeClass}`}
    >
      {/* Top Diamond Pointer */}
      <div className="pointer-events-none absolute -top-2.5 left-1/2 z-30 -translate-x-1/2">
        <div
          className={`h-0 w-0 border-l-[13px] border-r-[13px] border-t-[24px] border-l-transparent border-r-transparent ${
            isKpfs ? 'border-t-[#04D99D]' : 'border-t-amber-400'
          }`}
          style={{
            filter: isKpfs
              ? 'drop-shadow(0 0 11px rgba(4,217,157,0.95))'
              : 'drop-shadow(0 0 10px rgba(245,158,11,0.95))',
          }}
        />
      </div>

      {/* Unboxed Direct Circular Wheel (GPU-composited rotor & ball layers; exact circular touch/pointer zone) */}
      <div
        ref={wheelDiscRef}
        onPointerDown={onDiscPointerDown}
        onPointerMove={onDiscPointerMove}
        onPointerUp={onDiscPointerUp}
        onPointerCancel={onDiscPointerCancel}
        style={
          discInteractive
            ? {
                touchAction: 'none',
                overscrollBehavior: 'none',
                WebkitTouchCallout: 'none',
                userSelect: 'none',
              }
            : undefined
        }
        className={`relative h-full w-full rounded-full border-[7px] p-2.5 ${
          discInteractive ? 'pointer-events-auto' : 'pointer-events-none'
        } ${discCursorClass} ${
          isKpfs
            ? 'border-[#0DC0E8]/70 bg-gradient-to-br from-[#142552] via-[#09132B] to-[#060A14] shadow-[0_24px_80px_rgba(6,10,20,0.8),0_0_44px_rgba(13,192,232,0.26),inset_0_0_30px_rgba(4,217,157,0.24)]'
            : 'border-amber-500/55 bg-gradient-to-br from-slate-900 via-[#090D16] to-slate-950 shadow-[0_24px_80px_rgba(0,0,0,0.65),inset_0_0_28px_rgba(245,158,11,0.28)]'
        }`}
      >
        <div className="relative h-full w-full">
          {/* Layer 1: Static Outer Track & Rim */}
          <svg viewBox="0 0 400 400" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
            <defs>
              <linearGradient id={rimGradId} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#3851A1" />
                <stop offset="50%" stopColor="#0DC0E8" />
                <stop offset="100%" stopColor="#04D99D" />
              </linearGradient>
            </defs>
            <circle
              cx="200"
              cy="200"
              r="196"
              fill={isKpfs ? '#071126' : '#070B14'}
              stroke={isKpfs ? `url(#${rimGradId})` : '#F59E0B'}
              strokeWidth={isKpfs ? '3' : '2.5'}
              strokeOpacity={isKpfs ? '0.9' : '0.65'}
            />
            <circle
              cx="200"
              cy="200"
              r="184"
              fill="none"
              stroke={isKpfs ? '#0DC0E8' : '#94A3B8'}
              strokeWidth="1"
              strokeOpacity={isKpfs ? '0.35' : '0.22'}
            />
          </svg>

          {/* Layer 2: GPU-Composited Rotating Pockets Disc */}
          <div
            ref={rotorRef}
            style={{ willChange: 'transform', transformOrigin: '50% 50%' }}
            className="pointer-events-none absolute inset-0"
          >
            <svg viewBox="0 0 400 400" className="h-full w-full overflow-visible">
              <defs>
                <radialGradient id={cobaltGradId} cx="50%" cy="50%" r="55%">
                  <stop offset="25%" stopColor="#24377A" />
                  <stop offset="100%" stopColor="#3851A1" />
                </radialGradient>
                <radialGradient id={cyanMintGradId} cx="50%" cy="50%" r="55%">
                  <stop offset="25%" stopColor="#046E5A" />
                  <stop offset="100%" stopColor="#0B82A6" />
                </radialGradient>
              </defs>
              <WheelSlices
                slots={safeSlots}
                winnerIndex={winnerIndex}
                highlightWinner={highlightWinner}
                wheelTheme={wheelTheme}
                cobaltGradId={cobaltGradId}
                cyanMintGradId={cyanMintGradId}
              />
            </svg>
          </div>

          {/* Layer 3: GPU-Composited Orbiting Ivory Roulette Ball */}
          <div
            ref={ballRef}
            style={{ willChange: 'transform', transformOrigin: '50% 50%' }}
            className="pointer-events-none absolute inset-0 z-10"
          >
            <svg viewBox="0 0 400 400" className="h-full w-full overflow-visible">
              <g ref={ballTranslateRef}>
                <circle cx="201.5" cy="202" r="6.8" fill="rgba(0,0,0,0.55)" />
                <circle
                  cx="200"
                  cy="200"
                  r="6.2"
                  fill={isKpfs ? '#FFFFFF' : '#F8FAFC'}
                  stroke={isKpfs ? '#0DC0E8' : '#CBD5E1'}
                  strokeWidth={isKpfs ? '1.4' : '1.2'}
                />
                <circle cx="198.2" cy="198.2" r="2" fill="#FFFFFF" />
              </g>
            </svg>
          </div>

          {/* Layer 4: Static Center Metallic Turret & KPFS Hub */}
          <svg viewBox="0 0 400 400" className="pointer-events-none absolute inset-0 z-20 h-full w-full overflow-visible">
            <circle
              cx="200"
              cy="200"
              r="64"
              fill={isKpfs ? '#09142E' : '#0B111E'}
              stroke={isKpfs ? `url(#${rimGradId})` : '#F59E0B'}
              strokeWidth="3"
            />
            <circle
              cx="200"
              cy="200"
              r="52"
              fill={`url(#${turretGradId})`}
              opacity={isKpfs ? '0.28' : '0.24'}
            />
            <circle
              cx="200"
              cy="200"
              r="44"
              fill={isKpfs ? '#060D1E' : '#090D16'}
              stroke={isKpfs ? '#0DC0E8' : '#FBBF24'}
              strokeWidth="1.4"
              strokeOpacity={isKpfs ? '0.8' : '0.65'}
            />
            <text
              x="200"
              y="194"
              fill={isKpfs ? `url(#${hubTextGradId})` : '#FBBF24'}
              fontSize="14"
              fontWeight="900"
              letterSpacing="0.16em"
              textAnchor="middle"
            >
              KPFS
            </text>
            <text
              x="200"
              y="211"
              fill={isKpfs ? '#A5F3FC' : '#94A3B8'}
              fontSize="7.5"
              fontWeight="700"
              letterSpacing="0.14em"
              textAnchor="middle"
            >
              ROULETTE
            </text>

            <defs>
              <radialGradient id={turretGradId}>
                <stop offset="0%" stopColor={isKpfs ? '#0DC0E8' : '#FBBF24'} />
                <stop offset="100%" stopColor={isKpfs ? '#3851A1' : '#B45309'} />
              </radialGradient>
              <linearGradient id={hubTextGradId} x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#60A5FA" />
                <stop offset="50%" stopColor="#0DC0E8" />
                <stop offset="100%" stopColor="#04D99D" />
              </linearGradient>
            </defs>
          </svg>
        </div>
      </div>
    </div>
  );
};

interface SpinResultReturn {
  spinId: string;
  playerId: string;
  playerName: string;
  pocketColor: 'black' | 'red';
  slotCount: number;
}

interface CenterCasinoRouletteStageProps {
  mode: 'projector' | 'operator' | 'spectator';
  stage: AuctionPublicState;
  players: Player[];
  currency: string;
  soundEnabled: boolean;
  wheelTheme?: RouletteThemeId;
  serverNow?: string | null;
  canFinalizeOpen?: boolean;
  finalizeDelayOffsetMs?: number;
  onAfterOpen?: () => void;
  // Operator-only controls (Roulette Handler Spin-Only Access)
  readiness?: LobbyReadiness;
  allCaptainsReady?: boolean;
  enrichedActiveCount?: number;
  pocketFilter?: 'all' | 'red' | 'black';
  onPocketFilterChange?: (val: 'all' | 'red' | 'black') => void;
  roleFilter?: 'All' | PlayerRole;
  onRoleFilterChange?: (val: 'All' | PlayerRole) => void;
  onSpin?: (slotIds?: string[]) => Promise<SpinResultReturn | void> | SpinResultReturn | void;
  spinningRequest?: boolean;
  operatorEmail?: string;
}

function computePhysicsFrame(params: {
  t: number;
  startWheel: number;
  startBall: number;
  totalRotorDelta: number;
  targetSliceCenter: number;
  dir: 1 | -1;
  s0?: number;
}): { wheelAngle: number; ballAngle: number; ballRadius: number } {
  const {
    t,
    startWheel,
    startBall,
    totalRotorDelta,
    targetSliceCenter,
    dir,
    s0: rawS0 = DEFAULT_S0,
  } = params;

  // Monotonic C^1 Hermite stop curve (exact velocity s0 at t=0, smooth zero-velocity stop at t=1)
  const s0 = Math.min(2.75, Math.max(0.6, rawS0));
  const omt = 1 - t;
  const rotorEase = 1 - omt * omt * omt + (s0 - 3) * t * omt * omt;
  const currentWheel = startWheel + totalRotorDelta * rotorEase;

  // Ball orbits opposite to rotor on outer mahogany track and captures at t = 0.84 into exact target pocket
  const captureT = 0.84;
  const omtC = 1 - captureT;
  const captureEase = 1 - omtC * omtC * omtC + (s0 - 3) * captureT * omtC * omtC;
  const ballCaptureWheel = startWheel + totalRotorDelta * captureEase;
  const ballCaptureAngle = ballCaptureWheel + targetSliceCenter;

  // Continuous phase from startBall -> ballCaptureAngle (mod 360) with 8+ opposite revolutions (zero angle snap at handoff)
  const ballEndMod = ((ballCaptureAngle % 360) + 360) % 360;
  const ballStartMod = ((startBall % 360) + 360) % 360;
  const ballRem =
    dir === 1
      ? (((ballStartMod - ballEndMod) % 360) + 360) % 360
      : (((ballEndMod - ballStartMod) % 360) + 360) % 360;
  const ballTotalDelta = -dir * (8 * 360 + ballRem);

  if (t < captureT) {
    const trackT = t / captureT;
    const ballEase = 1 - Math.pow(1 - trackT, 2.75);
    const curBallAngle = startBall + ballTotalDelta * ballEase;
    if (t < 0.52) {
      return { wheelAngle: currentWheel, ballAngle: curBallAngle, ballRadius: TRACK_RADIUS };
    }
    const dropT = (t - 0.52) / (captureT - 0.52);
    const bounce = Math.abs(Math.sin(dropT * Math.PI * 4)) * 8.5 * (1 - dropT);
    return {
      wheelAngle: currentWheel,
      ballAngle: curBallAngle,
      ballRadius: TRACK_RADIUS - dropT * (TRACK_RADIUS - POCKET_RADIUS) + bounce,
    };
  }

  const settleT = (t - captureT) / (1 - captureT);
  const settleBounce = Math.abs(Math.sin(settleT * Math.PI * 2.2)) * 3.8 * (1 - settleT);
  const pocketRattle = Math.sin(settleT * Math.PI * 3) * 2.2 * (1 - settleT);
  return {
    wheelAngle: currentWheel,
    ballAngle: currentWheel + targetSliceCenter + pocketRattle,
    ballRadius: POCKET_RADIUS + settleBounce,
  };
}

export const CenterCasinoRouletteStage: React.FC<CenterCasinoRouletteStageProps> = ({
  mode,
  stage,
  players,
  currency,
  soundEnabled,
  wheelTheme = DEFAULT_ROULETTE_THEME,
  serverNow,
  canFinalizeOpen = false,
  finalizeDelayOffsetMs = 0,
  onAfterOpen,
  readiness,
  allCaptainsReady = false,
  enrichedActiveCount = 0,
  pocketFilter = 'all',
  roleFilter = 'All',
  onSpin,
  spinningRequest = false,
}) => {
  const isKpfsTheme = wheelTheme === 'kpfs';
  const wheelThemeRef = useRef<RouletteThemeId>(wheelTheme);
  wheelThemeRef.current = wheelTheme;
  const [phase, setPhase] = useState<'idle' | 'spinning' | 'landed'>('idle');
  const [isDraggingWheel, setIsDraggingWheel] = useState(false);
  const [funSpinActive, setFunSpinActive] = useState(false);
  const [funWinnerIdx, setFunWinnerIdx] = useState(-1);
  const [mirroredPocketFilter, setMirroredPocketFilter] = useState<'all' | 'red' | 'black'>('all');
  const [mirroredRoleFilter, setMirroredRoleFilter] = useState<'All' | PlayerRole>('All');
  const [instantLiveSpin, setInstantLiveSpin] = useState<RouletteLiveSpinSync | null>(null);
  const [armingSpin, setArmingSpin] = useState<RouletteArmSpinSync | null>(null);

  // Direct GPU-composited HTML transform refs for zero-CPU 60/120fps smooth spinning
  const rotorRef = useRef<HTMLDivElement | null>(null);
  const ballRef = useRef<HTMLDivElement | null>(null);
  const ballTranslateRef = useRef<SVGGElement | null>(null);
  const wheelAngleRef = useRef<number>(0);
  const ballAngleRef = useRef<number>(0);
  const ballRadiusRef = useRef<number>(TRACK_RADIUS);

  const applyWheelVisual = useCallback((wDeg: number, bDeg: number, bRad: number) => {
    wheelAngleRef.current = wDeg;
    ballAngleRef.current = bDeg;
    if (rotorRef.current) {
      rotorRef.current.style.transform = `rotate(${wDeg}deg)`;
    }
    if (ballRef.current) {
      ballRef.current.style.transform = `rotate(${bDeg}deg)`;
    }
    if (ballTranslateRef.current && ballRadiusRef.current !== bRad) {
      ballRadiusRef.current = bRad;
      ballTranslateRef.current.setAttribute('transform', `translate(0 ${-bRad})`);
    }
  }, []);

  useLayoutEffect(() => {
    applyWheelVisual(wheelAngleRef.current, ballAngleRef.current, ballRadiusRef.current);
    if (ballTranslateRef.current) {
      ballTranslateRef.current.setAttribute('transform', `translate(0 ${-ballRadiusRef.current})`);
    }
  }, [applyWheelVisual]);

  // Accurate shared clock calibration across Operator, Projector, Admin, and Captains (/api/server-time + initial serverNow seed)
  const clockOffsetMsRef = useRef<number>(0);
  const apiClockCalibratedRef = useRef<boolean>(false);
  const getSyncedServerMs = useCallback(() => Date.now() + clockOffsetMsRef.current, []);

  useEffect(() => {
    if (!serverNow || apiClockCalibratedRef.current) return;
    const serverMs = new Date(serverNow).getTime();
    if (Number.isFinite(serverMs)) {
      clockOffsetMsRef.current = serverMs - Date.now();
    }
  }, [serverNow]);

  useEffect(() => {
    let cancelled = false;
    const calibrateClock = async () => {
      let bestRtt = Infinity;
      let bestOffset = clockOffsetMsRef.current;
      let updatedFromApi = false;
      for (let sample = 0; sample < 2; sample += 1) {
        if (cancelled) return;
        try {
          const t0Perf = performance.now();
          const resp = await fetch('/api/server-time', { cache: 'no-store' });
          const t1Perf = performance.now();
          const t1Wall = Date.now();
          if (!resp.ok) continue;
          const json = (await resp.json()) as { serverMs?: number };
          if (typeof json.serverMs === 'number' && Number.isFinite(json.serverMs)) {
            const rtt = Math.max(0, t1Perf - t0Perf);
            if (rtt < bestRtt) {
              bestRtt = rtt;
              bestOffset = json.serverMs + rtt / 2 - t1Wall;
              updatedFromApi = true;
            }
          }
        } catch {
          // Ignore offline calibration error
        }
      }
      if (!cancelled && updatedFromApi && Number.isFinite(bestOffset)) {
        clockOffsetMsRef.current = bestOffset;
        apiClockCalibratedRef.current = true;
      }
    };

    void calibrateClock();
    const timer = window.setInterval(() => {
      void calibrateClock();
    }, 45000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  // Animation, arming & sync tracking refs
  const activeSpinIdRef = useRef<string | null>(null);
  const activeSpinSourceSigRef = useRef<string | null>(null);
  const activeLiveTimelineRef = useRef<{
    spinId: string;
    startWheel: number;
    startBall: number;
    totalRotorDelta: number;
    targetSliceCenter: number;
    dir: 1 | -1;
    s0: number;
    startedAtMs: number;
    targetEndWheel: number;
  } | null>(null);
  const liveSpinMetaMapRef = useRef<Map<string, RouletteLiveSpinSync>>(new Map());
  const liveSpinRafRef = useRef<number>(0);
  const dbFallbackTimerRef = useRef<number>(0);
  const pulseTimersRef = useRef<number[]>([]);
  const armRafRef = useRef<number>(0);
  const armSpinRef = useRef<RouletteArmSpinSync | null>(null);
  const funSpinRafRef = useRef<number>(0);
  const funResetTimerRef = useRef<number>(0);
  const lastFunSpinIdRef = useRef<string | null>(null);
  const openedSpinRef = useRef<string | null>(null);
  const mountedAtRef = useRef<number>(Date.now());
  const lastIdleFrameRef = useRef<number>(performance.now());
  const lastMirrorSendRef = useRef<number>(0);
  const remoteDragUntilPerfRef = useRef<number>(0);
  const remoteIdleAnchorRef = useRef<{ wheel: number; ball: number; serverMs: number } | null>(null);

  // Touch / Mouse drag gesture refs (Operator only)
  const wheelBoxRef = useRef<HTMLDivElement | null>(null);
  const pointerActiveRef = useRef(false);
  const pointerDownAtRef = useRef(0);
  const lastPointerAngleRef = useRef(0);
  const lastMoveTsRef = useRef(0);
  const totalDragAbsRef = useRef(0);
  const angularVelocityRef = useRef(0);
  const flickDirRef = useRef<1 | -1>(1);
  const funSpinActiveRef = useRef(false);

  const effectivePocketFilter = mode === 'operator' ? pocketFilter : mirroredPocketFilter;
  const effectiveRoleFilter = mode === 'operator' ? roleFilter : mirroredRoleFilter;

  const sharedShuffleSeed = useMemo(() => {
    const elig = players.filter((p) => p.status === 'available' || p.status === 'unsold');
    const fresh = elig.filter((p) => p.status === 'available');
    const pool = fresh.length > 0 ? fresh : elig;
    return pool.length * 131 + elig.length * 37;
  }, [players]);

  const rawPreviewSlots = useMemo(
    () =>
      buildPreviewRouletteSlots(
        players,
        effectivePocketFilter,
        effectiveRoleFilter,
        sharedShuffleSeed
      ),
    [players, effectivePocketFilter, effectiveRoleFilter, sharedShuffleSeed]
  );

  // Stabilize previewSlots reference so poll updates never rebuild unchanged SVG wedges
  const stablePreviewSlotsRef = useRef<RouletteSlotItem[]>(rawPreviewSlots);
  const stablePreviewSigRef = useRef<string>('');
  const nextPreviewSig = rawPreviewSlots.map((s) => `${s.id}:${s.pocketColor}:${s.name}`).join('|');
  if (nextPreviewSig !== stablePreviewSigRef.current) {
    stablePreviewSigRef.current = nextPreviewSig;
    stablePreviewSlotsRef.current = rawPreviewSlots;
  }
  const previewSlots = stablePreviewSlotsRef.current;

  const previewSlotsRef = useRef(previewSlots);
  previewSlotsRef.current = previewSlots;

  // Determine active live spin from DB OR instant Realtime broadcast (whichever arrives first!)
  const dbSlots = stage.rouletteSlots ?? [];
  const dbSpinValid = Boolean(stage.rouletteOpen && stage.rouletteSpinId && dbSlots.length > 0);
  const effectiveSpinId = dbSpinValid ? stage.rouletteSpinId! : instantLiveSpin?.spinId ?? null;
  const effectivePlayerId = dbSpinValid
    ? stage.roulettePlayerId
    : instantLiveSpin?.playerId ?? null;
  const rawEffectiveLiveSlots = dbSpinValid ? dbSlots : instantLiveSpin?.slots ?? [];

  // Stabilize live slots reference cleanly
  const stableLiveSlotsRef = useRef<RouletteSlotItem[]>(rawEffectiveLiveSlots);
  const stableLiveSigRef = useRef<string>('');
  const nextLiveSig = `${effectiveSpinId ?? ''}|${rawEffectiveLiveSlots
    .map((s) => `${s.id}:${s.pocketColor}`)
    .join('|')}`;
  if (nextLiveSig !== stableLiveSigRef.current) {
    stableLiveSigRef.current = nextLiveSig;
    stableLiveSlotsRef.current = rawEffectiveLiveSlots;
  }
  const effectiveLiveSlots = stableLiveSlotsRef.current;

  const isSpinActive = Boolean(effectiveSpinId && effectiveLiveSlots.length > 0);
  const isArmingActive = Boolean(armingSpin && !isSpinActive);

  const isSpinActiveRef = useRef(isSpinActive);
  isSpinActiveRef.current = isSpinActive;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  // Track which spinIds have been confirmed in Postgres so instantLiveSpin clears cleanly after reset
  const seenSpinInDbRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (stage.rouletteSpinId) {
      seenSpinInDbRef.current.add(stage.rouletteSpinId);
    }
    if (!instantLiveSpin) return;
    const confirmedAndMovedOn =
      seenSpinInDbRef.current.has(instantLiveSpin.spinId) &&
      stage.rouletteSpinId !== instantLiveSpin.spinId;
    const closedToStage = !stage.rouletteOpen && Boolean(stage.activePlayerId);
    const expiredFallback =
      getSyncedServerMs() - instantLiveSpin.startedAtMs >
      ROULETTE_SPIN_DURATION_MS + ROULETTE_POP_REVEAL_HOLD_MS + 3500;
    if (confirmedAndMovedOn || closedToStage || expiredFallback) {
      setInstantLiveSpin(null);
    }
  }, [
    instantLiveSpin,
    stage.rouletteOpen,
    stage.rouletteSpinId,
    stage.activePlayerId,
    getSyncedServerMs,
  ]);

  const slots: RouletteSlotItem[] = isSpinActive
    ? effectiveLiveSlots
    : isArmingActive && armingSpin?.slots.length
      ? armingSpin.slots
      : previewSlots;

  const winnerIndex = useMemo(() => {
    if (!isSpinActive || slots.length === 0) return -1;
    const idx = slots.findIndex((s) => s.id === effectivePlayerId);
    return idx >= 0 ? idx : 0;
  }, [isSpinActive, slots, effectivePlayerId]);

  const winner = winnerIndex >= 0 ? slots[winnerIndex] : null;

  const clearArmingState = useCallback(() => {
    if (armRafRef.current) {
      cancelAnimationFrame(armRafRef.current);
      armRafRef.current = 0;
    }
    armSpinRef.current = null;
    setArmingSpin(null);
  }, []);

  const runArmingAnimation = useCallback(
    (arm: RouletteArmSpinSync) => {
      if (isSpinActiveRef.current) return;
      if (armSpinRef.current?.txId === arm.txId) return;

      if (funSpinRafRef.current) cancelAnimationFrame(funSpinRafRef.current);
      if (funResetTimerRef.current) window.clearTimeout(funResetTimerRef.current);
      if (armRafRef.current) cancelAnimationFrame(armRafRef.current);
      funSpinActiveRef.current = false;
      setFunSpinActive(false);
      setFunWinnerIdx(-1);

      armSpinRef.current = arm;
      setArmingSpin(arm);
      setPhase('spinning');

      const sliceAngle = 360 / Math.max(1, arm.slots.length);
      let lastTickStep = -1;

      const stepArm = () => {
        const currentArm = armSpinRef.current;
        if (!currentArm || currentArm.txId !== arm.txId || isSpinActiveRef.current) return;
        const elapsedMs = getSyncedServerMs() - currentArm.startedAtMs;
        // Safety guard: never allow an orphaned arming phase to spin indefinitely on disconnect
        if (elapsedMs > 7000) {
          clearArmingState();
          setPhase('idle');
          return;
        }
        const elapsedSec = Math.max(0, elapsedMs / 1000);
        const curWheel = currentArm.startAngle + currentArm.armVelDegPerSec * elapsedSec;
        const curBall = currentArm.ballStartAngle + currentArm.ballArmVelDegPerSec * elapsedSec;
        applyWheelVisual(curWheel, curBall, TRACK_RADIUS);

        const relTravel = Math.abs(curBall - curWheel);
        const tickStep = Math.floor(relTravel / Math.max(12, sliceAngle * 0.95));
        if (tickStep !== lastTickStep && tickStep > 0) {
          lastTickStep = tickStep;
          soundEngine.playRouletteTick(soundEnabledRef.current, 1.32);
        }
        armRafRef.current = requestAnimationFrame(stepArm);
      };

      armRafRef.current = requestAnimationFrame(stepArm);
    },
    [applyWheelVisual, getSyncedServerMs]
  );

  const runFunSpinAnimation = useCallback(
    (funSpin: RouletteFunSpinSync) => {
      const funSlots = previewSlotsRef.current;
      if (funSlots.length === 0) return;
      if (lastFunSpinIdRef.current === funSpin.spinId) return;
      lastFunSpinIdRef.current = funSpin.spinId;

      clearArmingState();
      if (funSpinRafRef.current) cancelAnimationFrame(funSpinRafRef.current);
      if (funResetTimerRef.current) window.clearTimeout(funResetTimerRef.current);

      const startWheel = Number.isFinite(funSpin.startAngle)
        ? funSpin.startAngle
        : wheelAngleRef.current;
      const startBall =
        funSpin.ballStartAngle !== undefined && Number.isFinite(funSpin.ballStartAngle)
          ? funSpin.ballStartAngle
          : ballAngleRef.current;
      const safeIdx = ((funSpin.chosenIdx % funSlots.length) + funSlots.length) % funSlots.length;
      const dir: 1 | -1 = funSpin.dir === -1 ? -1 : 1;
      const turns = Math.max(4, Math.min(7, funSpin.turns ?? 5));
      const s0 = funSpin.s0 ?? DEFAULT_S0;
      const sliceAngle = 360 / funSlots.length;
      const targetSliceCenter = safeIdx * sliceAngle + sliceAngle / 2;
      const desiredEndMod = (((360 - targetSliceCenter) % 360) + 360) % 360;
      const startMod = ((startWheel % 360) + 360) % 360;
      const extraDeg =
        dir === 1
          ? (((desiredEndMod - startMod) % 360) + 360) % 360
          : (((startMod - desiredEndMod) % 360) + 360) % 360;

      const totalRotorDelta = dir * (turns * 360 + extraDeg);

      let lastTickStep = -1;
      let jackpotPlayed = false;

      funSpinActiveRef.current = true;
      setFunWinnerIdx(safeIdx);
      setFunSpinActive(true);
      setPhase('spinning');

      const stepFun = () => {
        const rawElapsed = getSyncedServerMs() - funSpin.startedAtMs;
        const clampedElapsed = rawElapsed < -400 ? 0 : Math.max(0, rawElapsed);
        const t = Math.min(1, clampedElapsed / ROULETTE_SPIN_DURATION_MS);

        if (t < 1) {
          const frame = computePhysicsFrame({
            t,
            startWheel,
            startBall,
            totalRotorDelta,
            targetSliceCenter,
            dir,
            s0,
          });
          applyWheelVisual(frame.wheelAngle, frame.ballAngle, frame.ballRadius);

          const relTravel = Math.abs(frame.ballAngle - frame.wheelAngle);
          const tickStep = Math.floor(relTravel / Math.max(12, sliceAngle * 0.95));
          if (tickStep !== lastTickStep && tickStep > 0 && t < 0.92) {
            lastTickStep = tickStep;
            soundEngine.playRouletteTick(soundEnabledRef.current, 0.72 + (1 - t) * 0.65);
          }
          funSpinRafRef.current = requestAnimationFrame(stepFun);
        } else if (!jackpotPlayed) {
          jackpotPlayed = true;
          const endFrame = computePhysicsFrame({
            t: 1,
            startWheel,
            startBall,
            totalRotorDelta,
            targetSliceCenter,
            dir,
            s0,
          });
          applyWheelVisual(endFrame.wheelAngle, endFrame.ballAngle, POCKET_RADIUS);
          setPhase('landed');
          soundEngine.playCasinoJackpot(soundEnabledRef.current);
          confetti({
            particleCount: 55,
            spread: 65,
            origin: { y: 0.52 },
            colors:
              wheelThemeRef.current === 'kpfs'
                ? ['#3851A1', '#0DC0E8', '#04D99D', '#FFFFFF']
                : ['#DC2626', '#090D16', '#F59E0B', '#F8FAFC'],
          });
          funResetTimerRef.current = window.setTimeout(() => {
            funSpinActiveRef.current = false;
            setFunSpinActive(false);
            setFunWinnerIdx(-1);
            setPhase('idle');
          }, FUN_LAND_HOLD_MS);
        }
      };

      funSpinRafRef.current = requestAnimationFrame(stepFun);
    },
    [applyWheelVisual, clearArmingState, getSyncedServerMs]
  );

  // Sync filter changes immediately without fighting idle standby rotation with stale background timers
  useEffect(() => {
    if (mode !== 'operator') return undefined;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return undefined;
    if (phaseRef.current !== 'idle' || pointerActiveRef.current || armSpinRef.current) return undefined;
    auctionBackend.broadcastRoulettePreview({
      pocketFilter,
      roleFilter,
      dragDeg: 0,
      cancelArm: true,
    });
    return undefined;
  }, [mode, pocketFilter, roleFilter, phase]);

  useEffect(() => {
    if (mode === 'operator') return undefined;
    return auctionBackend.subscribeRoulettePreview((payload) => {
      setMirroredPocketFilter(payload.pocketFilter);
      setMirroredRoleFilter(payload.roleFilter);

      if (payload.liveSpin) {
        liveSpinMetaMapRef.current.set(payload.liveSpin.spinId, payload.liveSpin);
        clearArmingState();
        setInstantLiveSpin(payload.liveSpin);
        return;
      }

      if (payload.armSpin && !isSpinActiveRef.current) {
        runArmingAnimation(payload.armSpin);
        return;
      }

      if (payload.cancelArm && armSpinRef.current && !isSpinActiveRef.current) {
        clearArmingState();
        setPhase('idle');
        return;
      }

      if (payload.funSpin && !isSpinActiveRef.current && !armSpinRef.current) {
        runFunSpinAnimation(payload.funSpin);
        return;
      }

      if (armSpinRef.current || funSpinActiveRef.current || isSpinActiveRef.current) {
        return;
      }

      if (payload.isDragging && payload.wheelAngle !== undefined) {
        remoteDragUntilPerfRef.current = performance.now() + 450;
        remoteIdleAnchorRef.current = null;
        applyWheelVisual(
          payload.wheelAngle,
          payload.ballAngle ?? ballAngleRef.current,
          TRACK_RADIUS
        );
        return;
      }

      if (payload.idleAnchorWheel !== undefined && payload.anchorServerMs !== undefined) {
        remoteIdleAnchorRef.current = {
          wheel: payload.idleAnchorWheel,
          ball: payload.idleAnchorBall ?? ballAngleRef.current,
          serverMs: payload.anchorServerMs,
        };
      }
    });
  }, [mode, applyWheelVisual, clearArmingState, runArmingAnimation, runFunSpinAnimation]);

  const eligibleCount = useMemo(
    () => players.filter((p) => p.status === 'available' || p.status === 'unsold').length,
    [players]
  );

  const canRealSpin = allCaptainsReady && eligibleCount > 0;
  const canOperatorTouchSpin =
    mode === 'operator' &&
    phase === 'idle' &&
    !funSpinActive &&
    !spinningRequest &&
    !armingSpin;

  useEffect(() => {
    const pulseTimers = pulseTimersRef.current;
    return () => {
      if (funSpinRafRef.current) cancelAnimationFrame(funSpinRafRef.current);
      if (funResetTimerRef.current) window.clearTimeout(funResetTimerRef.current);
      if (liveSpinRafRef.current) cancelAnimationFrame(liveSpinRafRef.current);
      if (dbFallbackTimerRef.current) window.clearTimeout(dbFallbackTimerRef.current);
      if (armRafRef.current) cancelAnimationFrame(armRafRef.current);
      for (const tid of pulseTimers) window.clearTimeout(tid);
    };
  }, []);

  const triggerRealSpin = async (dir: 1 | -1 = 1, turns = 5, flickSpeedDegPerSec = 0) => {
    if (spinningRequest || phase !== 'idle' || funSpinActive || armSpinRef.current) return;
    const currentSlots = previewSlotsRef.current;
    const slotIds = currentSlots
      .map((s) => s.id)
      .filter((id) => Boolean(id) && !id.startsWith('preview-'));

    // Immediately launch continuous wheel momentum on Operator + Projector + Captains while Postgres RPC confirms winner
    const txId = `arm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const armSpeedMag = Math.min(1080, Math.max(760, Math.abs(flickSpeedDegPerSec) || 840));
    const armStartWheel = wheelAngleRef.current;
    const armStartBall = ballAngleRef.current;
    const armStartMs = getSyncedServerMs();
    const armPayload: RouletteArmSpinSync = {
      txId,
      slots: currentSlots,
      startAngle: armStartWheel,
      ballStartAngle: armStartBall,
      dir,
      armVelDegPerSec: dir * armSpeedMag,
      ballArmVelDegPerSec: -dir * Math.max(1200, armSpeedMag * 1.45),
      turns,
      startedAtMs: armStartMs,
    };

    runArmingAnimation(armPayload);
    auctionBackend.broadcastRoulettePreview({
      pocketFilter,
      roleFilter,
      dragDeg: 0,
      armSpin: armPayload,
    });

    const result = await onSpin?.(slotIds);
    if (result && result.spinId) {
      const commitMs = Math.max(armStartMs + 40, getSyncedServerMs());
      const armElapsedSec = (commitMs - armStartMs) / 1000;
      const handoffWheel = armStartWheel + armPayload.armVelDegPerSec * armElapsedSec;
      const handoffBall = armStartBall + armPayload.ballArmVelDegPerSec * armElapsedSec;

      const winIdx = Math.max(
        0,
        currentSlots.findIndex((s) => s.id === result.playerId)
      );
      const sliceAngle = 360 / Math.max(1, currentSlots.length);
      const targetSliceCenter = winIdx * sliceAngle + sliceAngle / 2;
      const desiredEndMod = (((360 - targetSliceCenter) % 360) + 360) % 360;
      const startMod = ((handoffWheel % 360) + 360) % 360;
      const extraDeg =
        dir === 1
          ? (((desiredEndMod - startMod) % 360) + 360) % 360
          : (((startMod - desiredEndMod) % 360) + 360) % 360;
      const totalDeg = turns * 360 + extraDeg;
      const s0 = Math.min(
        2.75,
        Math.max(0.85, (armSpeedMag * (ROULETTE_SPIN_DURATION_MS / 1000)) / totalDeg)
      );

      const meta: RouletteLiveSpinSync = {
        spinId: result.spinId,
        playerId: result.playerId,
        slots: currentSlots,
        startAngle: handoffWheel,
        ballStartAngle: handoffBall,
        dir,
        turns,
        s0,
        startedAtMs: commitMs,
      };
      liveSpinMetaMapRef.current.set(result.spinId, meta);
      clearArmingState();
      setInstantLiveSpin(meta);

      const broadcastLock = () => {
        auctionBackend.broadcastRoulettePreview({
          pocketFilter,
          roleFilter,
          dragDeg: 0,
          liveSpin: meta,
        });
      };
      broadcastLock();
      // Redundant sync pulses ensure late subscribers / Wi-Fi micro-blips lock onto the exact shared timeline
      const t1 = window.setTimeout(broadcastLock, 100);
      const t2 = window.setTimeout(broadcastLock, 260);
      pulseTimersRef.current.push(t1, t2);
    } else {
      clearArmingState();
      setPhase('idle');
      auctionBackend.broadcastRoulettePreview({
        pocketFilter,
        roleFilter,
        dragDeg: 0,
        cancelArm: true,
        idleAnchorWheel: wheelAngleRef.current,
        idleAnchorBall: ballAngleRef.current,
        anchorServerMs: getSyncedServerMs(),
      });
    }
  };

  const triggerFunSpin = (dir: 1 | -1 = 1, turns = 5, flickSpeedDegPerSec = 0) => {
    if (funSpinActive || phase !== 'idle' || armSpinRef.current) return;
    const funSlots = previewSlotsRef.current;
    if (funSlots.length === 0) return;

    const chosenIdx = Math.floor(Math.random() * funSlots.length);
    const sliceAngle = 360 / funSlots.length;
    const targetSliceCenter = chosenIdx * sliceAngle + sliceAngle / 2;
    const startWheel = wheelAngleRef.current;
    const desiredEndMod = (((360 - targetSliceCenter) % 360) + 360) % 360;
    const startMod = ((startWheel % 360) + 360) % 360;
    const extraDeg =
      dir === 1
        ? (((desiredEndMod - startMod) % 360) + 360) % 360
        : (((startMod - desiredEndMod) % 360) + 360) % 360;
    const totalDeg = turns * 360 + extraDeg;
    const flickVel = Math.abs(flickSpeedDegPerSec);
    const s0 =
      flickVel > 200
        ? Math.min(2.75, Math.max(1.2, (flickVel * (ROULETTE_SPIN_DURATION_MS / 1000)) / totalDeg))
        : DEFAULT_S0;

    const payload: RouletteFunSpinSync = {
      spinId: `fun_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      chosenIdx,
      startAngle: startWheel,
      ballStartAngle: ballAngleRef.current,
      dir,
      turns,
      s0,
      startedAtMs: getSyncedServerMs(),
    };

    const emitFun = () => {
      auctionBackend.broadcastRoulettePreview({
        pocketFilter,
        roleFilter,
        dragDeg: 0,
        funSpin: payload,
      });
    };
    emitFun();
    const tid = window.setTimeout(emitFun, 90);
    pulseTimersRef.current.push(tid);

    runFunSpinAnimation(payload);
  };

  // Run Synchronized Live Spin across Operator, Projector, Admin, and Captains
  useEffect(() => {
    if (dbFallbackTimerRef.current) {
      window.clearTimeout(dbFallbackTimerRef.current);
      dbFallbackTimerRef.current = 0;
    }

    if (!isSpinActive || !effectiveSpinId || winnerIndex < 0) {
      // If stage just closed directly into live bidding while landed, preserve landed frame during exit fade
      const closingIntoStage = !stage.rouletteOpen && Boolean(stage.activePlayerId);
      if (closingIntoStage && phaseRef.current === 'landed') {
        return;
      }
      if (liveSpinRafRef.current) {
        cancelAnimationFrame(liveSpinRafRef.current);
        liveSpinRafRef.current = 0;
      }
      activeSpinIdRef.current = null;
      activeSpinSourceSigRef.current = null;
      activeLiveTimelineRef.current = null;
      if (!funSpinActiveRef.current && !armSpinRef.current) {
        setPhase('idle');
      }
      return;
    }

    const syncedMeta =
      liveSpinMetaMapRef.current.get(effectiveSpinId) ??
      (instantLiveSpin?.spinId === effectiveSpinId ? instantLiveSpin : undefined);

    const startSyncedAnimation = (metaForSpin: RouletteLiveSpinSync | undefined) => {
      const sourceSig = metaForSpin
        ? `${effectiveSpinId}:synced:${Math.round(metaForSpin.startedAtMs)}`
        : `${effectiveSpinId}:db:${stage.rouletteStartedAt ?? ''}`;

      if (activeSpinSourceSigRef.current === sourceSig) return;
      activeSpinSourceSigRef.current = sourceSig;
      activeSpinIdRef.current = effectiveSpinId;

      clearArmingState();
      if (funSpinRafRef.current) cancelAnimationFrame(funSpinRafRef.current);
      if (funResetTimerRef.current) window.clearTimeout(funResetTimerRef.current);
      if (liveSpinRafRef.current) cancelAnimationFrame(liveSpinRafRef.current);
      funSpinActiveRef.current = false;
      setFunSpinActive(false);
      setFunWinnerIdx(-1);

      const startWheel = metaForSpin?.startAngle ?? wheelAngleRef.current;
      const startBall =
        metaForSpin?.ballStartAngle !== undefined && Number.isFinite(metaForSpin.ballStartAngle)
          ? metaForSpin.ballStartAngle
          : ballAngleRef.current;
      const dir: 1 | -1 = metaForSpin?.dir === -1 ? -1 : 1;
      const turns = Math.max(4, Math.min(7, metaForSpin?.turns ?? 5));
      const s0 = metaForSpin?.s0 ?? DEFAULT_S0;

      const sliceAngle = 360 / slots.length;
      const targetSliceCenter = winnerIndex * sliceAngle + sliceAngle / 2;
      const desiredEndMod = (((360 - targetSliceCenter) % 360) + 360) % 360;
      const startMod = ((startWheel % 360) + 360) % 360;
      const extraDeg =
        dir === 1
          ? (((desiredEndMod - startMod) % 360) + 360) % 360
          : (((startMod - desiredEndMod) % 360) + 360) % 360;

      const totalRotorDelta = dir * (turns * 360 + extraDeg);
      const targetEndWheel = startWheel + totalRotorDelta;

      // Determine exact unified start timestamp in server-calibrated timeline
      let startedAtMs = getSyncedServerMs();
      if (metaForSpin?.startedAtMs) {
        startedAtMs = metaForSpin.startedAtMs;
      } else if (stage.rouletteStartedAt) {
        const dbStartMs = new Date(stage.rouletteStartedAt).getTime();
        if (Number.isFinite(dbStartMs)) {
          const lag = getSyncedServerMs() - dbStartMs;
          const mountedJustNow = Date.now() - mountedAtRef.current < 1800;
          if (lag >= -200 && (mountedJustNow || lag <= ROULETTE_SPIN_DURATION_MS + ROULETTE_POP_REVEAL_HOLD_MS)) {
            startedAtMs = dbStartMs;
          }
        }
      }

      activeLiveTimelineRef.current = {
        spinId: effectiveSpinId,
        startWheel,
        startBall,
        totalRotorDelta,
        targetSliceCenter,
        dir,
        s0,
        startedAtMs,
        targetEndWheel,
      };

      const initialElapsed = Math.max(0, getSyncedServerMs() - startedAtMs);
      const alreadyLandedOnJoin = initialElapsed >= ROULETTE_SPIN_DURATION_MS;
      let lastTickStep = -1;
      let jackpotPlayed = alreadyLandedOnJoin;

      setPhase(alreadyLandedOnJoin ? 'landed' : 'spinning');

      const step = () => {
        const tl = activeLiveTimelineRef.current;
        if (!tl || tl.spinId !== effectiveSpinId) return;

        // Clamp negative clock noise safely to 0 without freezing for long lags
        const rawElapsed = getSyncedServerMs() - tl.startedAtMs;
        const elapsed = rawElapsed < -400 ? 0 : Math.max(0, rawElapsed);
        const t = Math.min(1, elapsed / ROULETTE_SPIN_DURATION_MS);

        if (t < 1) {
          const frame = computePhysicsFrame({
            t,
            startWheel: tl.startWheel,
            startBall: tl.startBall,
            totalRotorDelta: tl.totalRotorDelta,
            targetSliceCenter: tl.targetSliceCenter,
            dir: tl.dir,
            s0: tl.s0,
          });
          applyWheelVisual(frame.wheelAngle, frame.ballAngle, frame.ballRadius);

          const relTravel = Math.abs(frame.ballAngle - frame.wheelAngle);
          const tickStep = Math.floor(relTravel / Math.max(12, sliceAngle * 0.95));
          if (tickStep !== lastTickStep && tickStep > 0 && t < 0.92) {
            lastTickStep = tickStep;
            soundEngine.playRouletteTick(soundEnabledRef.current, 0.72 + (1 - t) * 0.65);
          }

          liveSpinRafRef.current = requestAnimationFrame(step);
        } else {
          if (!jackpotPlayed) {
            jackpotPlayed = true;
            setPhase('landed');
            soundEngine.playCasinoJackpot(soundEnabledRef.current);
            confetti({
              particleCount: 85,
              spread: 75,
              origin: { y: 0.52 },
              colors:
                wheelThemeRef.current === 'kpfs'
                  ? ['#3851A1', '#0DC0E8', '#04D99D', '#FFFFFF']
                  : ['#DC2626', '#090D16', '#F59E0B', '#F8FAFC'],
            });
          }

          // Deterministic post-landing glide anchored to startedAtMs + DURATION so ALL screens match angle seamlessly
          const extraSec = Math.max(0, (elapsed - ROULETTE_SPIN_DURATION_MS) / 1000);
          const contAngle = tl.targetEndWheel + tl.dir * extraSec * BG_CONT_DEG_PER_SEC;
          applyWheelVisual(contAngle, contAngle + tl.targetSliceCenter, POCKET_RADIUS);
          liveSpinRafRef.current = requestAnimationFrame(step);
        }
      };

      liveSpinRafRef.current = requestAnimationFrame(step);
    };

    if (syncedMeta) {
      startSyncedAnimation(syncedMeta);
    } else if (activeSpinIdRef.current === effectiveSpinId) {
      // Already running fallback DB spin; keep waiting cleanly until syncedMeta arrives
      return;
    } else {
      // Brief 60ms grace lets Realtime Broadcast `liveSpin` arrive ahead of Postgres changes before DB fallback
      dbFallbackTimerRef.current = window.setTimeout(() => {
        dbFallbackTimerRef.current = 0;
        const arrived = liveSpinMetaMapRef.current.get(effectiveSpinId);
        startSyncedAnimation(arrived);
      }, 60);
    }
  }, [
    isSpinActive,
    effectiveSpinId,
    winnerIndex,
    slots.length,
    stage.rouletteStartedAt,
    stage.rouletteOpen,
    stage.activePlayerId,
    instantLiveSpin,
    applyWheelVisual,
    clearArmingState,
    getSyncedServerMs,
  ]);

  // Smooth GPU-composited continuous slow standby rotation across all screens (never stalls when Operator is offline/idle)
  useEffect(() => {
    if (phase !== 'idle') return;
    let rafId = 0;
    lastIdleFrameRef.current = performance.now();

    const tickIdle = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastIdleFrameRef.current) / 1000));
      lastIdleFrameRef.current = now;

      const remoteDragBusy = mode !== 'operator' && now < remoteDragUntilPerfRef.current;
      if (!pointerActiveRef.current && !remoteDragBusy && !armSpinRef.current) {
        let nextWheel = (wheelAngleRef.current + IDLE_DEG_PER_SEC * dt) % 360;
        let nextBall = (ballAngleRef.current - IDLE_DEG_PER_SEC * 1.45 * dt) % 360;

        // Only apply gentle catch-up if Operator explicitly sent a post-drag anchor (< 2s fresh), then clear
        if (mode !== 'operator' && remoteIdleAnchorRef.current) {
          const anchor = remoteIdleAnchorRef.current;
          const elapsedSec = (getSyncedServerMs() - anchor.serverMs) / 1000;
          if (elapsedSec >= 0 && elapsedSec < 1.8) {
            const targetWheel = (anchor.wheel + IDLE_DEG_PER_SEC * elapsedSec) % 360;
            const targetBall = (anchor.ball - IDLE_DEG_PER_SEC * 1.45 * elapsedSec) % 360;
            const wheelGap = shortestAngleDiffDeg(targetWheel, nextWheel);
            const ballGap = shortestAngleDiffDeg(targetBall, nextBall);
            if (Math.abs(wheelGap) < 0.8 && Math.abs(ballGap) < 0.8) {
              remoteIdleAnchorRef.current = null;
            } else {
              const blend = Math.min(1, dt * 6);
              nextWheel = (nextWheel + wheelGap * blend + 360) % 360;
              nextBall = (nextBall + ballGap * blend + 360) % 360;
            }
          } else {
            remoteIdleAnchorRef.current = null;
          }
        }

        applyWheelVisual(nextWheel, nextBall, TRACK_RADIUS);
      }
      rafId = requestAnimationFrame(tickIdle);
    };

    rafId = requestAnimationFrame(tickIdle);
    return () => cancelAnimationFrame(rafId);
  }, [phase, mode, applyWheelVisual, getSyncedServerMs]);

  // Transition cleanly into Live Bidding after synced reveal hold
  useEffect(() => {
    if (
      phase !== 'landed' ||
      funSpinActive ||
      !isSpinActive ||
      !canFinalizeOpen ||
      !effectiveSpinId
    ) {
      return;
    }
    if (openedSpinRef.current === effectiveSpinId) return;

    const timer = window.setTimeout(async () => {
      if (!effectiveSpinId) return;
      openedSpinRef.current = effectiveSpinId;
      try {
        await auctionBackend.openRouletteWinner(effectiveSpinId);
        onAfterOpen?.();
      } catch {
        // Already opened by Operator
      }
    }, ROULETTE_POP_REVEAL_HOLD_MS + finalizeDelayOffsetMs);

    return () => window.clearTimeout(timer);
  }, [
    phase,
    funSpinActive,
    isSpinActive,
    canFinalizeOpen,
    finalizeDelayOffsetMs,
    effectiveSpinId,
    onAfterOpen,
  ]);

  // Direct touch / PC mouse drag-spin physics (Operator ONLY, strictly within circular wheel boundary)
  useEffect(() => {
    if (mode !== 'operator') return undefined;
    const discEl = wheelBoxRef.current;
    if (!discEl) return undefined;
    return attachCircularWheelScrollLock(discEl);
  }, [mode]);

  const getPointerAngleFromCenter = (clientX: number, clientY: number) => {
    const rect = wheelBoxRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI;
  };

  const dragStartWheelRef = useRef<number>(0);

  const handleWheelPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canOperatorTouchSpin) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!isPointInsideWheelCircle(e.clientX, e.clientY, wheelBoxRef.current?.getBoundingClientRect())) {
      return;
    }
    pointerActiveRef.current = true;
    pointerDownAtRef.current = Date.now();
    dragStartWheelRef.current = wheelAngleRef.current;
    totalDragAbsRef.current = 0;
    angularVelocityRef.current = 0;
    setIsDraggingWheel(true);
    lastPointerAngleRef.current = getPointerAngleFromCenter(e.clientX, e.clientY);
    lastMoveTsRef.current = performance.now();
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic pointer capture error
    }
  };

  const handleWheelPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointerActiveRef.current || !canOperatorTouchSpin) return;
    const nextAngle = getPointerAngleFromCenter(e.clientX, e.clientY);
    let delta = nextAngle - lastPointerAngleRef.current;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;

    const nowPerf = performance.now();
    const dtSec = Math.max(0.004, (nowPerf - lastMoveTsRef.current) / 1000);
    const instVel = delta / dtSec;
    angularVelocityRef.current = angularVelocityRef.current * 0.45 + instVel * 0.55;
    totalDragAbsRef.current += Math.abs(delta);

    if (Math.abs(delta) > 0.3) {
      flickDirRef.current = delta >= 0 ? 1 : -1;
    }

    lastPointerAngleRef.current = nextAngle;
    lastMoveTsRef.current = nowPerf;

    const updatedWheel = wheelAngleRef.current + delta;
    applyWheelVisual(updatedWheel, ballAngleRef.current, ballRadiusRef.current);

    const now = Date.now();
    if (now - lastMirrorSendRef.current >= 16) {
      lastMirrorSendRef.current = now;
      auctionBackend.broadcastRoulettePreview({
        pocketFilter,
        roleFilter,
        baseWheelDeg: dragStartWheelRef.current,
        dragDeg: updatedWheel - dragStartWheelRef.current,
        wheelAngle: updatedWheel,
        ballAngle: ballAngleRef.current,
        isDragging: true,
      });
    }
  };

  const handleWheelPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointerActiveRef.current) return;
    pointerActiveRef.current = false;
    setIsDraggingWheel(false);
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore synthetic pointer capture error
    }

    if (!canOperatorTouchSpin) return;

    const wasFlick = totalDragAbsRef.current >= 5;
    const wasQuickTap = totalDragAbsRef.current < 5 && Date.now() - pointerDownAtRef.current < 320;
    if (!wasFlick && !wasQuickTap) {
      auctionBackend.broadcastRoulettePreview({
        pocketFilter,
        roleFilter,
        dragDeg: 0,
        isDragging: false,
        idleAnchorWheel: wheelAngleRef.current,
        idleAnchorBall: ballAngleRef.current,
        anchorServerMs: getSyncedServerMs(),
      });
      return;
    }

    const dir: 1 | -1 = wasFlick ? flickDirRef.current : 1;
    const speed = Math.abs(angularVelocityRef.current);
    const turns = wasFlick ? Math.max(4, Math.min(7, Math.round(4 + speed / 260))) : 5;

    if (canRealSpin) {
      void triggerRealSpin(dir, turns, wasFlick ? speed : 0);
    } else {
      triggerFunSpin(dir, turns, wasFlick ? speed : 0);
    }
  };

  return (
    <div className="relative flex w-full flex-col items-center justify-center bg-transparent py-3 select-none">
      <div className="relative flex w-full max-w-2xl items-center justify-center">
        <motion.div
          animate={
            phase === 'landed' && !funSpinActive
              ? { scale: 0.94, opacity: 0.45, filter: 'blur(2px)' }
              : { scale: isDraggingWheel ? 1.02 : 1, opacity: 1 }
          }
          transition={{ duration: 0.3 }}
          className="pointer-events-none flex items-center justify-center"
        >
          <CasinoRouletteWheelDisc
            slots={slots}
            rotorRef={rotorRef}
            ballRef={ballRef}
            ballTranslateRef={ballTranslateRef}
            wheelDiscRef={wheelBoxRef}
            discInteractive={mode === 'operator'}
            discCursorClass={canOperatorTouchSpin ? 'cursor-grab active:cursor-grabbing' : ''}
            onDiscPointerDown={handleWheelPointerDown}
            onDiscPointerMove={handleWheelPointerMove}
            onDiscPointerUp={handleWheelPointerUp}
            onDiscPointerCancel={handleWheelPointerUp}
            winnerIndex={funSpinActive ? funWinnerIdx : winnerIndex}
            highlightWinner={phase !== 'idle' && !isArmingActive}
            wheelTheme={wheelTheme}
            sizeClass={
              mode === 'projector' || mode === 'operator'
                ? 'w-[340px] h-[340px] sm:w-[420px] sm:h-[420px] lg:w-[460px] lg:h-[460px]'
                : 'w-[290px] h-[290px] sm:w-[370px] sm:h-[370px]'
            }
          />
        </motion.div>

        {/* Foreground Selected Player Pop-Up Card while Wheel continues spinning behind */}
        <AnimatePresence>
          {phase === 'landed' && !funSpinActive && winner && (
            <motion.div
              key={winner.id}
              initial={{ opacity: 0, scale: 0.72, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.92 }}
              transition={{ type: 'spring', stiffness: 320, damping: 24 }}
              className={`glass-card absolute z-30 mx-auto w-[92%] max-w-md rounded-3xl border p-6 shadow-[0_32px_90px_rgba(0,0,0,0.65)] ${
                isKpfsTheme ? 'border-[#0DC0E8]/55' : 'border-amber-400/50'
              }`}
            >
              <div className="flex flex-col items-center text-center">
                <div
                  className={`mb-3 inline-flex items-center gap-2 rounded-full px-3.5 py-1 text-[11px] font-black uppercase tracking-[0.18em] ${
                    isKpfsTheme
                      ? 'border border-[#0DC0E8]/45 bg-[#3851A1]/25 text-[#0DC0E8]'
                      : winner.pocketColor === 'red'
                        ? 'border border-red-500/45 bg-red-600/20 text-red-400'
                        : 'border border-slate-500/45 bg-slate-900/75 text-slate-100'
                  }`}
                >
                  <Sparkles className={`h-3.5 w-3.5 ${isKpfsTheme ? 'text-[#04D99D]' : 'text-amber-400'}`} />
                  {isKpfsTheme
                    ? `KPFS Pocket #${winner.pocketNumber} Selected`
                    : `${winner.pocketColor} Pocket #${winner.pocketNumber} Selected`}
                </div>

                <PlayerAvatar
                  player={{
                    name: winner.name,
                    role: winner.role,
                    photoUrl: winner.photoUrl ?? undefined,
                  }}
                  size="xl"
                  className={`mb-3 shadow-2xl ring-2 ${
                    isKpfsTheme ? 'ring-[#0DC0E8]/55' : 'ring-amber-400/40'
                  }`}
                />

                <h2 className="font-display text-3xl font-black uppercase tracking-tight sm:text-4xl">
                  {winner.name}
                </h2>
                <p className="mt-1 text-xs font-semibold uppercase tracking-widest text-slate-400">
                  {winner.role} • {winner.tier}
                </p>

                <div className="glass-panel mt-4 w-full rounded-2xl px-4 py-3 text-center">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Base Price
                  </div>
                  <div
                    className={`font-display text-2xl font-extrabold ${
                      isKpfsTheme ? 'text-[#0DC0E8]' : 'text-amber-400'
                    }`}
                  >
                    {formatCurrency(winner.basePrice, currency)}
                  </div>
                </div>

                <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-emerald-500/15 px-4 py-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                  <span className="h-2 w-2 animate-ping rounded-full bg-emerald-400" />
                  Opening Live Bidding Stage...
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Operator Controls OR Spectator Live Pill */}
      {mode === 'operator' ? (
        <div className="relative z-20 mt-5 flex w-full max-w-xl flex-col items-center gap-3">
          {readiness && (
            <div className="glass-panel flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold">
              <Users className="h-3.5 w-3.5 text-[#0DC0E8]" />
              <span>
                Captains Online:{' '}
                <strong className={allCaptainsReady ? 'text-emerald-400' : 'text-amber-400'}>
                  {enrichedActiveCount} / {readiness.totalCaptains}
                </strong>
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              if (canRealSpin) {
                void triggerRealSpin(1, 5);
              } else {
                triggerFunSpin(1, 5);
              }
            }}
            disabled={spinningRequest || phase !== 'idle' || funSpinActive || isArmingActive}
            className={`inline-flex w-full max-w-sm items-center justify-center gap-2.5 rounded-2xl px-6 py-4 text-sm font-black uppercase tracking-wider text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45 ${
              canRealSpin
                ? 'bg-gradient-to-r from-emerald-600 via-emerald-500 to-green-500 shadow-[0_14px_38px_rgba(16,185,129,0.4)]'
                : 'bg-gradient-to-r from-red-600 via-orange-600 to-amber-500 shadow-[0_14px_38px_rgba(220,38,38,0.35)]'
            }`}
          >
            {canRealSpin ? (
              <Disc3
                className={`h-5 w-5 ${spinningRequest || phase === 'spinning' || isArmingActive ? 'animate-spin' : ''}`}
              />
            ) : funSpinActive ? (
              <Disc3 className="h-5 w-5 animate-spin" />
            ) : (
              <Sparkles className="h-5 w-5" />
            )}
            {funSpinActive || spinningRequest || phase === 'spinning' || isArmingActive
              ? 'Spinning...'
              : phase === 'landed'
                ? 'Opening Live Bidding...'
                : 'Spin'}
          </button>
        </div>
      ) : (
        <div
          className={`glass-panel relative z-10 mt-5 inline-flex items-center gap-2 rounded-full px-5 py-2 text-xs font-bold uppercase tracking-wider ${
            isKpfsTheme ? 'border-[#0DC0E8]/35 text-[#0DC0E8]' : 'text-amber-300'
          }`}
        >
          <Disc3
            className={`h-4 w-4 ${phase === 'spinning' || funSpinActive || isArmingActive ? 'animate-spin' : ''}`}
          />
          {funSpinActive
            ? 'Roulette Spinning...'
            : phase === 'spinning' || isArmingActive
              ? 'Roulette Spinning Live...'
              : phase === 'landed'
                ? 'Player Selected...'
                : 'Waiting for Roulette Handler to Spin'}
        </div>
      )}
    </div>
  );
};
