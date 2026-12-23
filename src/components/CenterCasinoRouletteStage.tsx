import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import confetti from 'canvas-confetti';
import { Disc3, Sparkles, Users } from 'lucide-react';
import {
  AuctionPublicState,
  LobbyReadiness,
  Player,
  PlayerRole,
  RouletteSlotItem,
} from '../types/auction';
import { auctionBackend } from '../services/backend';
import {
  RouletteFunSpinSync,
  RouletteLiveSpinSync,
} from '../services/auctionBackend';
import { formatCurrency } from '../utils/formatters';
import { soundEngine } from '../utils/sound';
import { PlayerAvatar } from './PlayerAvatar';

export const ROULETTE_SPIN_DURATION_MS = 3400;
export const ROULETTE_POP_REVEAL_HOLD_MS = 1800;
const FUN_LAND_HOLD_MS = 1400;
const IDLE_DEG_PER_SEC = 10;
const BG_CONT_DEG_PER_SEC = 42;
const TRACK_RADIUS = 183;
const POCKET_RADIUS = 147;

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
}

const WheelSlices = memo<WheelSlicesProps>(({ slots, winnerIndex, highlightWinner }) => {
  const sliceCount = slots.length;
  const sliceAngle = 360 / sliceCount;

  return (
    <>
      {slots.map((slot, idx) => {
        const startA = idx * sliceAngle;
        const endA = startA + sliceAngle;
        const midA = startA + sliceAngle / 2;
        const isWinner = highlightWinner && idx === winnerIndex;
        const fill = slot.pocketColor === 'red' ? '#DC2626' : '#0B111E';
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
              stroke="#F59E0B"
              strokeWidth={isWinner ? '2.4' : '0.85'}
              strokeOpacity={isWinner ? '1' : '0.52'}
            />
            {isWinner && (
              <path d={buildWedgePath(200, 200, 174, startA, endA)} fill="#F59E0B" fillOpacity="0.32" />
            )}
            <text
              x={numPos.x}
              y={numPos.y}
              fill="#FDE68A"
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
            fill="#FBBF24"
            stroke="#78350F"
            strokeWidth="0.9"
          />
        );
      })}
    </>
  );
});
WheelSlices.displayName = 'WheelSlices';

interface CasinoRouletteWheelDiscProps {
  slots: RouletteSlotItem[];
  rotorRef?: React.Ref<SVGGElement>;
  ballRef?: React.Ref<SVGGElement>;
  initialWheelAngle?: number;
  initialBallAngle?: number;
  initialBallRadius?: number;
  winnerIndex: number;
  highlightWinner: boolean;
  sizeClass?: string;
}

export const CasinoRouletteWheelDisc: React.FC<CasinoRouletteWheelDiscProps> = ({
  slots,
  rotorRef,
  ballRef,
  initialWheelAngle = 0,
  initialBallAngle = 0,
  initialBallRadius = TRACK_RADIUS,
  winnerIndex,
  highlightWinner,
  sizeClass = 'w-[340px] h-[340px] sm:w-[440px] sm:h-[440px] lg:w-[490px] lg:h-[490px]',
}) => {
  const safeSlots = useMemo(
    () => (slots.length > 0 ? slots : buildPreviewRouletteSlots([], 'all', 'All')),
    [slots]
  );

  return (
    <div
      data-keep-dark="true"
      className={`relative mx-auto flex items-center justify-center select-none ${sizeClass}`}
    >
      {/* Top Golden Diamond Pointer */}
      <div className="pointer-events-none absolute -top-2.5 left-1/2 z-30 -translate-x-1/2">
        <div
          className="h-0 w-0 border-l-[13px] border-r-[13px] border-t-[24px] border-l-transparent border-r-transparent border-t-amber-400"
          style={{ filter: 'drop-shadow(0 0 10px rgba(245,158,11,0.95))' }}
        />
      </div>

      {/* Unboxed Direct Circular Casino Wheel */}
      <div className="relative h-full w-full rounded-full border-[7px] border-amber-500/55 bg-gradient-to-br from-slate-900 via-[#090D16] to-slate-950 p-2.5 shadow-[0_24px_80px_rgba(0,0,0,0.65),inset_0_0_28px_rgba(245,158,11,0.28)]">
        <svg viewBox="0 0 400 400" className="h-full w-full overflow-visible">
          <circle cx="200" cy="200" r="196" fill="#070B14" stroke="#F59E0B" strokeWidth="2.5" strokeOpacity="0.65" />
          <circle cx="200" cy="200" r="184" fill="none" stroke="#94A3B8" strokeWidth="1" strokeOpacity="0.22" />

          {/* Rotating Black & Red Pockets (60fps direct SVG transform ref) */}
          <g ref={rotorRef} transform={`rotate(${initialWheelAngle} 200 200)`}>
            <WheelSlices slots={safeSlots} winnerIndex={winnerIndex} highlightWinner={highlightWinner} />
          </g>

          {/* Orbiting Ivory Roulette Ball (60fps direct SVG transform ref) */}
          <g
            ref={ballRef}
            transform={`rotate(${initialBallAngle} 200 200) translate(0 ${-initialBallRadius})`}
          >
            <circle cx="201.5" cy="202" r="6.8" fill="rgba(0,0,0,0.55)" />
            <circle cx="200" cy="200" r="6.2" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1.2" />
            <circle cx="198.2" cy="198.2" r="2" fill="#FFFFFF" />
          </g>

          {/* Inner Metallic Turret & KPFS Gold Hub */}
          <circle cx="200" cy="200" r="64" fill="#0B111E" stroke="#F59E0B" strokeWidth="3" />
          <circle cx="200" cy="200" r="52" fill="url(#kpfsGoldTurret)" opacity="0.24" />
          <circle cx="200" cy="200" r="44" fill="#090D16" stroke="#FBBF24" strokeWidth="1.4" strokeOpacity="0.65" />
          <text
            x="200"
            y="194"
            fill="#FBBF24"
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
            fill="#94A3B8"
            fontSize="7.5"
            fontWeight="700"
            letterSpacing="0.14em"
            textAnchor="middle"
          >
            ROULETTE
          </text>

          <defs>
            <radialGradient id="kpfsGoldTurret">
              <stop offset="0%" stopColor="#FBBF24" />
              <stop offset="100%" stopColor="#B45309" />
            </radialGradient>
          </defs>
        </svg>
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
  serverNow?: string | null;
  canFinalizeOpen?: boolean;
  finalizeDelayOffsetMs?: number;
  onAfterOpen?: () => void;
  // Operator-only controls (Divya Spin-Only Access)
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
  totalRotorDelta: number;
  targetSliceCenter: number;
  dir: 1 | -1;
}): { wheelAngle: number; ballAngle: number; ballRadius: number } {
  const { t, startWheel, totalRotorDelta, targetSliceCenter, dir } = params;
  // Realistic casino wheel rotor inertia
  const rotorEase = 1 - Math.pow(1 - t, 2.65);
  const currentWheel = startWheel + totalRotorDelta * rotorEase;

  // Ball captures into pocket at t = 0.84 after counter-rotating along the outer wooden track
  const captureT = 0.84;
  const ballCaptureWheel = startWheel + totalRotorDelta * (1 - Math.pow(1 - captureT, 2.65));
  const ballCaptureAngle = ballCaptureWheel + targetSliceCenter;
  const ballStartAngle = ballCaptureAngle - dir * (9 * 360);

  if (t < captureT) {
    const trackT = t / captureT;
    const ballEase = 1 - Math.pow(1 - trackT, 2.8);
    const curBallAngle = ballStartAngle + (ballCaptureAngle - ballStartAngle) * ballEase;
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
  return {
    wheelAngle: currentWheel,
    ballAngle: currentWheel + targetSliceCenter,
    ballRadius: POCKET_RADIUS + settleBounce,
  };
}

export const CenterCasinoRouletteStage: React.FC<CenterCasinoRouletteStageProps> = ({
  mode,
  stage,
  players,
  currency,
  soundEnabled,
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
  const [phase, setPhase] = useState<'idle' | 'spinning' | 'landed'>('idle');
  const [isDraggingWheel, setIsDraggingWheel] = useState(false);
  const [funSpinActive, setFunSpinActive] = useState(false);
  const [funWinnerIdx, setFunWinnerIdx] = useState(-1);
  const [mirroredPocketFilter, setMirroredPocketFilter] = useState<'all' | 'red' | 'black'>('all');
  const [mirroredRoleFilter, setMirroredRoleFilter] = useState<'All' | PlayerRole>('All');
  const [instantLiveSpin, setInstantLiveSpin] = useState<RouletteLiveSpinSync | null>(null);

  // Direct SVG transform DOM refs for zero-React-rerender 60fps smooth spinning
  const rotorRef = useRef<SVGGElement | null>(null);
  const ballRef = useRef<SVGGElement | null>(null);
  const wheelAngleRef = useRef<number>(0);
  const ballAngleRef = useRef<number>(0);
  const ballRadiusRef = useRef<number>(TRACK_RADIUS);

  const applyWheelVisual = useCallback((wDeg: number, bDeg: number, bRad: number) => {
    wheelAngleRef.current = wDeg;
    ballAngleRef.current = bDeg;
    ballRadiusRef.current = bRad;
    if (rotorRef.current) {
      rotorRef.current.setAttribute('transform', `rotate(${wDeg} 200 200)`);
    }
    if (ballRef.current) {
      ballRef.current.setAttribute('transform', `rotate(${bDeg} 200 200) translate(0 ${-bRad})`);
    }
  }, []);

  // Keep synced server clock offset when serverNow is provided (Captains)
  const clockOffsetMsRef = useRef<number>(0);
  useEffect(() => {
    if (!serverNow) return;
    const serverMs = new Date(serverNow).getTime();
    if (Number.isFinite(serverMs)) {
      clockOffsetMsRef.current = serverMs - Date.now();
    }
  }, [serverNow]);

  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  // Animation & gesture tracking refs
  const activeSpinIdRef = useRef<string | null>(null);
  const liveSpinMetaMapRef = useRef<Map<string, RouletteLiveSpinSync>>(new Map());
  const liveSpinRafRef = useRef<number>(0);
  const funSpinRafRef = useRef<number>(0);
  const funResetTimerRef = useRef<number>(0);
  const lastFunSpinIdRef = useRef<string | null>(null);
  const openedSpinRef = useRef<string | null>(null);
  const mountedAtRef = useRef<number>(Date.now());
  const lastIdleFrameRef = useRef<number>(performance.now());
  const lastMirrorSendRef = useRef<number>(0);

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

  const previewSlots = useMemo(
    () =>
      buildPreviewRouletteSlots(
        players,
        effectivePocketFilter,
        effectiveRoleFilter,
        sharedShuffleSeed
      ),
    [players, effectivePocketFilter, effectiveRoleFilter, sharedShuffleSeed]
  );

  const previewSlotsRef = useRef(previewSlots);
  previewSlotsRef.current = previewSlots;

  // Determine active live spin from DB OR instant Realtime broadcast (whichever arrives first!)
  const dbSlots = stage.rouletteSlots ?? [];
  const dbSpinValid = Boolean(stage.rouletteOpen && stage.rouletteSpinId && dbSlots.length > 0);
  const effectiveSpinId = dbSpinValid ? stage.rouletteSpinId! : instantLiveSpin?.spinId ?? null;
  const effectivePlayerId = dbSpinValid
    ? stage.roulettePlayerId
    : instantLiveSpin?.playerId ?? null;
  const effectiveLiveSlots = dbSpinValid ? dbSlots : instantLiveSpin?.slots ?? [];
  const isSpinActive = Boolean(effectiveSpinId && effectiveLiveSlots.length > 0);

  const isSpinActiveRef = useRef(isSpinActive);
  isSpinActiveRef.current = isSpinActive;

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
      Date.now() - instantLiveSpin.startedAtMs >
      ROULETTE_SPIN_DURATION_MS + ROULETTE_POP_REVEAL_HOLD_MS + 3500;
    if (confirmedAndMovedOn || closedToStage || expiredFallback) {
      setInstantLiveSpin(null);
    }
  }, [instantLiveSpin, stage.rouletteOpen, stage.rouletteSpinId, stage.activePlayerId]);

  const slots: RouletteSlotItem[] = isSpinActive ? effectiveLiveSlots : previewSlots;

  const winnerIndex = useMemo(() => {
    if (!isSpinActive || slots.length === 0) return -1;
    const idx = slots.findIndex((s) => s.id === effectivePlayerId);
    return idx >= 0 ? idx : 0;
  }, [isSpinActive, slots, effectivePlayerId]);

  const winner = winnerIndex >= 0 ? slots[winnerIndex] : null;

  const runFunSpinAnimation = useCallback(
    (funSpin: RouletteFunSpinSync) => {
      const funSlots = previewSlotsRef.current;
      if (funSlots.length === 0) return;
      if (lastFunSpinIdRef.current === funSpin.spinId) return;
      lastFunSpinIdRef.current = funSpin.spinId;

      if (funSpinRafRef.current) cancelAnimationFrame(funSpinRafRef.current);
      if (funResetTimerRef.current) window.clearTimeout(funResetTimerRef.current);

      const startWheel = Number.isFinite(funSpin.startAngle)
        ? funSpin.startAngle
        : wheelAngleRef.current;
      const safeIdx = ((funSpin.chosenIdx % funSlots.length) + funSlots.length) % funSlots.length;
      const dir: 1 | -1 = funSpin.dir === -1 ? -1 : 1;
      const turns = Math.max(4, Math.min(7, funSpin.turns ?? 5));
      const sliceAngle = 360 / funSlots.length;
      const targetSliceCenter = safeIdx * sliceAngle + sliceAngle / 2;
      const desiredEndMod = (((360 - targetSliceCenter) % 360) + 360) % 360;
      const startMod = ((startWheel % 360) + 360) % 360;
      const extraDeg =
        dir === 1
          ? (((desiredEndMod - startMod) % 360) + 360) % 360
          : (((startMod - desiredEndMod) % 360) + 360) % 360;

      const totalRotorDelta = dir * (turns * 360 + extraDeg);

      // Elapsed catch-up clamped safely so network jitter never cuts spin
      const rawSkew = Date.now() + clockOffsetMsRef.current - funSpin.startedAtMs;
      const initialElapsed = rawSkew >= 0 && rawSkew <= 1200 ? rawSkew : 40;
      const localStartPerf = performance.now() - initialElapsed;

      let lastTickStep = -1;
      let jackpotPlayed = false;

      funSpinActiveRef.current = true;
      setFunWinnerIdx(safeIdx);
      setFunSpinActive(true);
      setPhase('spinning');

      const stepFun = (nowMs: number) => {
        const elapsed = Math.max(0, nowMs - localStartPerf);
        const t = Math.min(1, elapsed / ROULETTE_SPIN_DURATION_MS);

        if (t < 1) {
          const frame = computePhysicsFrame({
            t,
            startWheel,
            totalRotorDelta,
            targetSliceCenter,
            dir,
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
            totalRotorDelta,
            targetSliceCenter,
            dir,
          });
          applyWheelVisual(endFrame.wheelAngle, endFrame.ballAngle, POCKET_RADIUS);
          setPhase('landed');
          soundEngine.playCasinoJackpot(soundEnabledRef.current);
          confetti({
            particleCount: 55,
            spread: 65,
            origin: { y: 0.52 },
            colors: ['#DC2626', '#090D16', '#F59E0B', '#F8FAFC'],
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
    [applyWheelVisual]
  );

  // Sync Realtime preview & instant spin broadcasts
  useEffect(() => {
    if (mode !== 'operator') return;
    auctionBackend.broadcastRoulettePreview({
      pocketFilter,
      roleFilter,
      dragDeg: 0,
      baseWheelDeg: wheelAngleRef.current,
    });
  }, [mode, pocketFilter, roleFilter]);

  useEffect(() => {
    if (mode === 'operator') return undefined;
    return auctionBackend.subscribeRoulettePreview((payload) => {
      setMirroredPocketFilter(payload.pocketFilter);
      setMirroredRoleFilter(payload.roleFilter);

      if (payload.liveSpin) {
        liveSpinMetaMapRef.current.set(payload.liveSpin.spinId, payload.liveSpin);
        setInstantLiveSpin(payload.liveSpin);
        return;
      }

      if (payload.funSpin && !isSpinActiveRef.current) {
        runFunSpinAnimation(payload.funSpin);
        return;
      }

      if (!funSpinActiveRef.current && !isSpinActiveRef.current && Number.isFinite(payload.dragDeg)) {
        // Mirror Operator's finger/mouse wheel drag live
        if (payload.baseWheelDeg !== undefined && payload.dragDeg !== 0) {
          applyWheelVisual(
            payload.baseWheelDeg + payload.dragDeg,
            ballAngleRef.current,
            ballRadiusRef.current
          );
        }
      }
    });
  }, [mode, applyWheelVisual, runFunSpinAnimation]);

  const eligibleCount = useMemo(
    () => players.filter((p) => p.status === 'available' || p.status === 'unsold').length,
    [players]
  );

  const canRealSpin = allCaptainsReady && eligibleCount > 0;
  const canOperatorTouchSpin =
    mode === 'operator' && phase === 'idle' && !funSpinActive && !spinningRequest;

  useEffect(() => {
    return () => {
      if (funSpinRafRef.current) cancelAnimationFrame(funSpinRafRef.current);
      if (funResetTimerRef.current) window.clearTimeout(funResetTimerRef.current);
      if (liveSpinRafRef.current) cancelAnimationFrame(liveSpinRafRef.current);
    };
  }, []);

  const triggerRealSpin = async (dir: 1 | -1 = 1, turns = 5) => {
    if (spinningRequest || phase !== 'idle' || funSpinActive) return;
    const currentSlots = previewSlotsRef.current;
    const slotIds = currentSlots
      .map((s) => s.id)
      .filter((id) => Boolean(id) && !id.startsWith('preview-'));
    const capturedStartAngle = wheelAngleRef.current;

    const result = await onSpin?.(slotIds);
    if (result && result.spinId) {
      const meta: RouletteLiveSpinSync = {
        spinId: result.spinId,
        playerId: result.playerId,
        slots: currentSlots,
        startAngle: capturedStartAngle,
        dir,
        turns,
        startedAtMs: Date.now() + clockOffsetMsRef.current,
      };
      liveSpinMetaMapRef.current.set(result.spinId, meta);
      auctionBackend.broadcastRoulettePreview({
        pocketFilter,
        roleFilter,
        dragDeg: 0,
        liveSpin: meta,
      });
      setInstantLiveSpin(meta);
    }
  };

  const triggerFunSpin = (dir: 1 | -1 = 1, turns = 5) => {
    if (funSpinActive || phase !== 'idle') return;
    const funSlots = previewSlotsRef.current;
    if (funSlots.length === 0) return;

    const payload: RouletteFunSpinSync = {
      spinId: `fun_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      chosenIdx: Math.floor(Math.random() * funSlots.length),
      startAngle: wheelAngleRef.current,
      dir,
      turns,
      startedAtMs: Date.now() + clockOffsetMsRef.current,
    };

    auctionBackend.broadcastRoulettePreview({
      pocketFilter,
      roleFilter,
      dragDeg: 0,
      funSpin: payload,
    });

    runFunSpinAnimation(payload);
  };

  // Run Synchronized Live Spin across Operator, Projector, Admin, and Captains
  useEffect(() => {
    if (!isSpinActive || !effectiveSpinId || winnerIndex < 0) {
      if (liveSpinRafRef.current) {
        cancelAnimationFrame(liveSpinRafRef.current);
        liveSpinRafRef.current = 0;
      }
      activeSpinIdRef.current = null;
      if (!funSpinActiveRef.current) {
        setPhase('idle');
      }
      return;
    }

    if (activeSpinIdRef.current === effectiveSpinId) {
      return;
    }
    activeSpinIdRef.current = effectiveSpinId;

    if (funSpinRafRef.current) cancelAnimationFrame(funSpinRafRef.current);
    if (funResetTimerRef.current) window.clearTimeout(funResetTimerRef.current);
    if (liveSpinRafRef.current) cancelAnimationFrame(liveSpinRafRef.current);
    funSpinActiveRef.current = false;
    setFunSpinActive(false);
    setFunWinnerIdx(-1);

    const syncedMeta = liveSpinMetaMapRef.current.get(effectiveSpinId);
    const startWheel = syncedMeta?.startAngle ?? wheelAngleRef.current;
    const dir: 1 | -1 = syncedMeta?.dir === -1 ? -1 : 1;
    const turns = Math.max(4, Math.min(7, syncedMeta?.turns ?? 5));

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

    // Synchronize start offset using Realtime broadcast timestamp OR Postgres roulette_started_at
    let initialElapsedMs = 0;
    const syncedNow = Date.now() + clockOffsetMsRef.current;
    if (syncedMeta?.startedAtMs) {
      const lag = syncedNow - syncedMeta.startedAtMs;
      if (lag >= 0 && lag <= ROULETTE_SPIN_DURATION_MS + ROULETTE_POP_REVEAL_HOLD_MS) {
        initialElapsedMs = lag;
      }
    } else if (stage.rouletteStartedAt) {
      const dbStartMs = new Date(stage.rouletteStartedAt).getTime();
      if (Number.isFinite(dbStartMs)) {
        const lag = syncedNow - dbStartMs;
        const mountedJustNow = Date.now() - mountedAtRef.current < 1800;
        if (lag >= 0 && (mountedJustNow || lag <= 2400)) {
          initialElapsedMs = Math.min(lag, ROULETTE_SPIN_DURATION_MS + ROULETTE_POP_REVEAL_HOLD_MS);
        }
      }
    }

    const localStartPerf = performance.now() - initialElapsedMs;
    const alreadyLandedOnJoin = initialElapsedMs >= ROULETTE_SPIN_DURATION_MS;
    let lastTickStep = -1;
    let jackpotPlayed = alreadyLandedOnJoin;
    let landedAtPerf = alreadyLandedOnJoin
      ? localStartPerf + ROULETTE_SPIN_DURATION_MS
      : 0;

    setPhase(alreadyLandedOnJoin ? 'landed' : 'spinning');

    const step = (nowMs: number) => {
      const elapsed = Math.max(0, nowMs - localStartPerf);
      const t = Math.min(1, elapsed / ROULETTE_SPIN_DURATION_MS);

      if (t < 1) {
        const frame = computePhysicsFrame({
          t,
          startWheel,
          totalRotorDelta,
          targetSliceCenter,
          dir,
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
          landedAtPerf = nowMs;
          setPhase('landed');
          soundEngine.playCasinoJackpot(soundEnabledRef.current);
          confetti({
            particleCount: 85,
            spread: 75,
            origin: { y: 0.52 },
            colors: ['#DC2626', '#090D16', '#F59E0B', '#F8FAFC'],
          });
        }

        const extraSec = (nowMs - landedAtPerf) / 1000;
        const contAngle = targetEndWheel + dir * extraSec * BG_CONT_DEG_PER_SEC;
        applyWheelVisual(contAngle, contAngle + targetSliceCenter, POCKET_RADIUS);
        liveSpinRafRef.current = requestAnimationFrame(step);
      }
    };

    liveSpinRafRef.current = requestAnimationFrame(step);
  }, [isSpinActive, effectiveSpinId, winnerIndex, slots.length, stage.rouletteStartedAt, applyWheelVisual]);

  // Smooth 60fps ambient idle glide while waiting (direct SVG DOM transform)
  useEffect(() => {
    if (phase !== 'idle') return;
    let rafId = 0;
    lastIdleFrameRef.current = performance.now();

    const tickIdle = (now: number) => {
      const dt = Math.min(0.1, (now - lastIdleFrameRef.current) / 1000);
      lastIdleFrameRef.current = now;
      if (!pointerActiveRef.current) {
        const nextWheel = (wheelAngleRef.current + IDLE_DEG_PER_SEC * dt) % 360;
        const nextBall = (ballAngleRef.current - IDLE_DEG_PER_SEC * 1.6 * dt) % 360;
        applyWheelVisual(nextWheel, nextBall, TRACK_RADIUS);
      }
      rafId = requestAnimationFrame(tickIdle);
    };

    rafId = requestAnimationFrame(tickIdle);
    return () => cancelAnimationFrame(rafId);
  }, [phase, applyWheelVisual]);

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

  // Direct touch / PC mouse drag-spin physics (Operator ONLY)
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
    pointerActiveRef.current = true;
    pointerDownAtRef.current = Date.now();
    dragStartWheelRef.current = wheelAngleRef.current;
    totalDragAbsRef.current = 0;
    angularVelocityRef.current = 0;
    setIsDraggingWheel(true);
    lastPointerAngleRef.current = getPointerAngleFromCenter(e.clientX, e.clientY);
    lastMoveTsRef.current = performance.now();
    e.currentTarget.setPointerCapture?.(e.pointerId);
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
    if (now - lastMirrorSendRef.current >= 33) {
      lastMirrorSendRef.current = now;
      auctionBackend.broadcastRoulettePreview({
        pocketFilter,
        roleFilter,
        baseWheelDeg: dragStartWheelRef.current,
        dragDeg: updatedWheel - dragStartWheelRef.current,
      });
    }
  };

  const handleWheelPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointerActiveRef.current) return;
    pointerActiveRef.current = false;
    setIsDraggingWheel(false);
    e.currentTarget.releasePointerCapture?.(e.pointerId);

    if (!canOperatorTouchSpin) return;

    const wasFlick = totalDragAbsRef.current >= 5;
    const wasQuickTap = totalDragAbsRef.current < 5 && Date.now() - pointerDownAtRef.current < 320;
    if (!wasFlick && !wasQuickTap) return;

    const dir: 1 | -1 = wasFlick ? flickDirRef.current : 1;
    const speed = Math.abs(angularVelocityRef.current);
    const turns = wasFlick ? Math.max(4, Math.min(7, Math.round(4 + speed / 260))) : 5;

    if (canRealSpin) {
      void triggerRealSpin(dir, turns);
    } else {
      triggerFunSpin(dir, turns);
    }
  };

  return (
    <div className="relative flex w-full flex-col items-center justify-center bg-transparent py-3 select-none">
      <div className="relative flex w-full max-w-2xl items-center justify-center">
        <motion.div
          ref={wheelBoxRef}
          onPointerDown={handleWheelPointerDown}
          onPointerMove={handleWheelPointerMove}
          onPointerUp={handleWheelPointerUp}
          onPointerCancel={handleWheelPointerUp}
          style={{ touchAction: canOperatorTouchSpin ? 'none' : 'auto' }}
          animate={
            phase === 'landed' && !funSpinActive
              ? { scale: 0.94, opacity: 0.45, filter: 'blur(2px)' }
              : { scale: isDraggingWheel ? 1.02 : 1, opacity: 1, filter: 'blur(0px)' }
          }
          transition={{ duration: 0.3 }}
          className={`flex items-center justify-center ${
            canOperatorTouchSpin ? 'cursor-grab active:cursor-grabbing' : 'pointer-events-none'
          }`}
        >
          <CasinoRouletteWheelDisc
            slots={slots}
            rotorRef={rotorRef}
            ballRef={ballRef}
            initialWheelAngle={wheelAngleRef.current}
            initialBallAngle={ballAngleRef.current}
            initialBallRadius={ballRadiusRef.current}
            winnerIndex={funSpinActive ? funWinnerIdx : winnerIndex}
            highlightWinner={phase !== 'idle'}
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
              className="glass-card absolute z-30 mx-auto w-[92%] max-w-md rounded-3xl border border-amber-400/50 p-6 shadow-[0_32px_90px_rgba(0,0,0,0.65)]"
            >
              <div className="flex flex-col items-center text-center">
                <div
                  className={`mb-3 inline-flex items-center gap-2 rounded-full px-3.5 py-1 text-[11px] font-black uppercase tracking-[0.18em] ${
                    winner.pocketColor === 'red'
                      ? 'border border-red-500/45 bg-red-600/20 text-red-400'
                      : 'border border-slate-500/45 bg-slate-900/75 text-slate-100'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                  {winner.pocketColor} Pocket #{winner.pocketNumber} Selected
                </div>

                <PlayerAvatar
                  player={{
                    name: winner.name,
                    role: winner.role,
                    photoUrl: winner.photoUrl ?? undefined,
                  }}
                  size="xl"
                  className="mb-3 shadow-2xl ring-2 ring-amber-400/40"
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
                  <div className="font-display text-2xl font-extrabold text-amber-400">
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
              {!canRealSpin && (
                <span className="text-[11px] text-amber-400/90">
                  {eligibleCount === 0
                    ? '• Fun Spin Mode (No Players Yet)'
                    : '• Fun Spin Ready (Live at 100% Join)'}
                </span>
              )}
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
            disabled={spinningRequest || phase !== 'idle' || funSpinActive}
            className="inline-flex w-full max-w-sm items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-r from-red-600 via-orange-600 to-amber-500 px-6 py-4 text-sm font-black uppercase tracking-wider text-white shadow-[0_14px_38px_rgba(220,38,38,0.35)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {canRealSpin ? (
              <Disc3 className={`h-5 w-5 ${spinningRequest || phase === 'spinning' ? 'animate-spin' : ''}`} />
            ) : funSpinActive ? (
              <Disc3 className="h-5 w-5 animate-spin" />
            ) : (
              <Sparkles className="h-5 w-5" />
            )}
            {funSpinActive
              ? 'Fun Spin...'
              : spinningRequest || phase === 'spinning'
                ? 'Spinning Live...'
                : phase === 'landed'
                  ? 'Opening Live Bidding...'
                  : canRealSpin
                    ? 'Spin Wheel'
                    : eligibleCount === 0
                      ? 'Spin Wheel (Fun Mode)'
                      : `Spin Wheel (Fun Mode • ${enrichedActiveCount}/${readiness?.totalCaptains ?? 0})`}
          </button>
        </div>
      ) : (
        <div className="glass-panel relative z-10 mt-5 inline-flex items-center gap-2 rounded-full px-5 py-2 text-xs font-bold uppercase tracking-wider text-amber-300">
          <Disc3 className={`h-4 w-4 ${phase === 'spinning' || funSpinActive ? 'animate-spin' : ''}`} />
          {funSpinActive
            ? 'Fun Spin Live • Waiting for All Captains to Join'
            : phase === 'spinning'
              ? 'Roulette Spinning Live...'
              : phase === 'landed'
                ? 'Player Selected...'
                : 'Waiting for Roulette Handler to Spin'}
        </div>
      )}
    </div>
  );
};
