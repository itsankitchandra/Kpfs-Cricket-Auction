import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Player } from '../types/auction';
import { useTheme } from '../context/ThemeContext';
import {
  FIXED_BATSMAN_ID,
  mapAuctionPlayersToGroundRoster,
  reconcileGroundAssignments,
  rotateGroundPlayersRandomly,
  type GroundGender,
  type GroundHand,
  type GroundRole,
  type GroundRosterPlayer,
} from '../utils/groundRoster';

export type { GroundGender, GroundHand, GroundRole, GroundRosterPlayer };
export { mapAuctionPlayersToGroundRoster };

export type CameraMode = 'aerial' | 'wide' | 'pitch';
type FormationKey = 'BALANCED' | 'ATTACKING' | 'POWERPLAY';

export interface CricketPlaygroundViewProps {
  players?: Player[];
  soundEnabled?: boolean;
  speed?: number;
  isPreview?: boolean;
  isActive?: boolean;
  onEnterStage?: () => void;
}

// World Geometry Constants (True Circular Boundary + Authentic ICC 30-Yard Capsule)
const BOUND_R = 46.5;
const INNER_CIRCLE_R = 24.5;
const STUMP_Y = 11.2;
const CROWD_INNER_R = BOUND_R + 5.6;
const CROWD_OUTER_R = 92.0;

const FIELDING_XI_SLOTS = [
  'BOWLER',
  'WK',
  'SLIP',
  'POINT',
  'COVER',
  'MID_OFF',
  'MID_ON',
  'SQ_LEG',
  'DEEP_COVER',
  'LONG_ON',
  'DEEP_MIDW',
] as const;
const FIELDER_ONLY_SLOTS = FIELDING_XI_SLOTS.filter((k) => k !== 'BOWLER' && k !== 'WK');
const FORMATION_KEYS: FormationKey[] = ['BALANCED', 'ATTACKING', 'POWERPLAY'];

const FIELD_FORMATIONS: Record<
  FormationKey,
  Record<string, { x: number; y: number; label: string }>
> = {
  BALANCED: {
    SLIP: { x: -22.5, y: 31.8, label: 'THIRD MAN' },
    POINT: { x: -16.4, y: 9.4, label: 'POINT' },
    COVER: { x: -17.0, y: -2.0, label: 'COVER' },
    MID_OFF: { x: -8.8, y: -17.4, label: 'MID-OFF' },
    MID_ON: { x: 9.2, y: -16.8, label: 'MID-ON' },
    SQ_LEG: { x: 16.6, y: 8.8, label: 'SQ LEG' },
    DEEP_COVER: { x: -38.8, y: 2.0, label: 'DEEP COVER' },
    LONG_ON: { x: 19.8, y: -35.8, label: 'LONG-ON' },
    DEEP_MIDW: { x: 38.8, y: 6.5, label: 'DEEP MID-W' },
  },
  ATTACKING: {
    SLIP: { x: -4.2, y: 15.6, label: '1ST SLIP' },
    POINT: { x: -14.2, y: 10.2, label: 'POINT' },
    COVER: { x: -15.8, y: -1.4, label: 'COVER' },
    MID_OFF: { x: -8.2, y: -15.8, label: 'MID-OFF' },
    MID_ON: { x: 8.4, y: -15.6, label: 'MID-ON' },
    SQ_LEG: { x: 14.6, y: 8.6, label: 'SQ LEG' },
    DEEP_COVER: { x: -37.2, y: -1.5, label: 'DEEP COVER' },
    LONG_ON: { x: 16.6, y: -34.2, label: 'LONG-ON' },
    DEEP_MIDW: { x: 37.8, y: 5.4, label: 'DEEP MID-W' },
  },
  POWERPLAY: {
    SLIP: { x: -4.4, y: 15.5, label: '1ST SLIP' },
    POINT: { x: -15.4, y: 9.4, label: 'POINT' },
    COVER: { x: -16.8, y: -2.2, label: 'COVER' },
    MID_OFF: { x: -9.0, y: -17.2, label: 'MID-OFF' },
    MID_ON: { x: 9.0, y: -16.8, label: 'MID-ON' },
    SQ_LEG: { x: 15.8, y: 9.6, label: 'SQ LEG' },
    DEEP_COVER: { x: -17.8, y: -15.0, label: 'EXTRA COVER' },
    LONG_ON: { x: 19.5, y: -36.0, label: 'LONG-ON' },
    DEEP_MIDW: { x: 38.6, y: 7.0, label: 'DEEP MID-W' },
  },
};

const BASE_FIELD_SLOTS = [
  { key: 'STRIKER', label: 'STRIKER', cat: 'BAT', base: { x: 0.4, y: 9.8 } },
  { key: 'NON_STRIKER', label: 'NON-STRIKER', cat: 'BAT', base: { x: -1.7, y: -9.8 } },
  { key: 'BOWLER', label: 'BOWLER', cat: 'BWL', base: { x: 0.6, y: -14.2 } },
  { key: 'WK', label: 'WK', cat: 'WK', base: { x: 0.0, y: 14.0 } },
  ...FIELDER_ONLY_SLOTS.map((k) => ({
    key: k,
    label: FIELD_FORMATIONS.BALANCED[k].label,
    cat: 'FLD',
    base: { x: FIELD_FORMATIONS.BALANCED[k].x, y: FIELD_FORMATIONS.BALANCED[k].y },
  })),
];

const OUTCOME_POOL = [
  'SIX',
  'FOUR',
  'NO_BALL',
  'WIDE',
  'CATCH_OUT',
  'BOWLED',
  'LBW',
  'RUN_OUT',
  'DOT',
  '1',
  '2',
  '3',
  'BYE',
  'LEG_BYE',
] as const;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

function damp(a: number, b: number, lambda: number, dt: number): number {
  return lerp(a, b, 1 - Math.exp(-lambda * dt));
}

function dampAngle(a: number, b: number, lambda: number, dt: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * (1 - Math.exp(-lambda * dt));
}

interface FielderState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
  latSpeed: number;
  phase: number;
  shufflePhase: number;
  facing: number;
  torsoTwist: number;
  dive: number;
  hopZ: number;
  throwT: number;
  celebrateT: number;
  catchFlash: number;
  idleMode: 'READY' | 'KNEES' | 'STRETCH';
  idleTimer: number;
}

interface Spectator {
  x: number;
  y: number;
  r: number;
  team: 'HOME' | 'AWAY' | 'NEUTRAL';
  isJersey: boolean;
  shirtColor: string;
  accentColor: string | null;
  hairColor: string;
  hasHat: boolean;
  hatColor: string;
  hasFlag: boolean;
  flagColor: string;
  facing: number;
  scale: number;
  seed: number;
  fadeMult: number;
  reactTimer: number;
  reactDelay: number;
  reactDur: number;
  reactAmt: number;
  reactStyle: 'NONE' | 'BOTH_ARMS' | 'ONE_ARM' | 'CLAP' | 'DISMAY' | 'FLAG';
  duckTimer: number;
  duckAmt: number;
  isWalker: boolean;
  walkAng: number;
  walkR: number;
  walkDir: number;
  walkSpeed: number;
  walkPhase: number;
}

interface HitBox {
  player: GroundRosterPlayer;
  x: number;
  y: number;
  box: { x0: number; x1: number; y0: number; y1: number };
}

interface TickerState {
  runs: number;
  wickets: number;
  balls: number;
  lastBalls: string[];
}

interface ToastState {
  msg: string;
  tone: 'emerald' | 'amber' | 'rose' | 'brand' | 'slate';
  visible: boolean;
}

function makeFielderState(x: number, y: number): FielderState {
  return {
    x,
    y,
    vx: 0,
    vy: 0,
    speed: 0,
    latSpeed: 0,
    phase: Math.random() * Math.PI * 2,
    shufflePhase: Math.random() * Math.PI * 2,
    facing: Math.atan2(0 - x, 9 - y),
    torsoTwist: 0,
    dive: 0,
    hopZ: 0,
    throwT: 0,
    celebrateT: 0,
    catchFlash: 0,
    idleMode: 'READY',
    idleTimer: 1.5 + Math.random() * 2.5,
  };
}

function makeSpectator(x: number, y: number, isWalker = false): Spectator {
  const r = Math.hypot(x, y);
  const roll = Math.random();
  const team = roll < 0.34 ? 'HOME' : roll < 0.56 ? 'AWAY' : 'NEUTRAL';
  const isJersey = team !== 'NEUTRAL' && Math.random() < 0.48;

  const homeJerseys = [
    { c: '#1b9e6d', acc: '#f5b82e' },
    { c: '#2d55aa', acc: '#2fd396' },
    { c: '#e2e8f0', acc: '#1b9e6d' },
  ];
  const awayJerseys = [
    { c: '#3d5490', acc: '#f5b82e' },
    { c: '#c45a3a', acc: '#fde68a' },
    { c: '#6d4c9e', acc: '#38bdf8' },
  ];
  const casuals = [
    '#64748b',
    '#788594',
    '#5b6b7a',
    '#8c7d6b',
    '#6b7d6e',
    '#7d6f7a',
    '#55707d',
    '#948d83',
    '#5f6368',
    '#a3b1bc',
    '#7a645a',
    '#4f646f',
    '#889480',
    '#b5bec9',
  ];
  const hairs = ['#18181b', '#27272a', '#3f2e21', '#0f172a', '#52525b'];

  let shirtColor: string;
  let accentColor: string | null = null;
  if (isJersey) {
    const pick =
      team === 'HOME'
        ? homeJerseys[Math.floor(Math.random() * homeJerseys.length)]
        : awayJerseys[Math.floor(Math.random() * awayJerseys.length)];
    shirtColor = pick.c;
    accentColor = pick.acc;
  } else {
    shirtColor = casuals[Math.floor(Math.random() * casuals.length)];
  }

  const distFade =
    r < CROWD_INNER_R + 2.2
      ? lerp(0.88, 1.0, clamp((r - CROWD_INNER_R) / 2.2, 0, 1))
      : r > 76
      ? lerp(1.0, 0.52, clamp((r - 76) / (CROWD_OUTER_R - 76), 0, 1))
      : 1.0;

  return {
    x,
    y,
    r,
    team,
    isJersey,
    shirtColor,
    accentColor,
    hairColor: hairs[Math.floor(Math.random() * hairs.length)],
    hasHat: Math.random() < (isJersey ? 0.56 : 0.24),
    hatColor: isJersey ? shirtColor : casuals[Math.floor(Math.random() * casuals.length)],
    hasFlag: isJersey && Math.random() < 0.14,
    flagColor: team === 'HOME' ? '#2fd396' : '#f5b82e',
    facing: Math.atan2(-x, -y),
    scale: 0.9 + Math.random() * 0.24,
    seed: Math.random() * Math.PI * 2,
    fadeMult: distFade,
    reactTimer: 0,
    reactDelay: 0,
    reactDur: 1.5,
    reactAmt: 0,
    reactStyle: 'NONE',
    duckTimer: 0,
    duckAmt: 0,
    isWalker,
    walkAng: Math.atan2(y, x),
    walkR: r,
    walkDir: Math.random() < 0.5 ? 1 : -1,
    walkSpeed: 0.8 + Math.random() * 0.65,
    walkPhase: Math.random() * Math.PI * 2,
  };
}

function buildAudienceRing(maxAudience: number): {
  staticCrowd: Spectator[];
  audience: Spectator[];
  walkers: Spectator[];
} {
  const allAudience: Spectator[] = [];
  const walkers: Spectator[] = [];
  const cellSize = 1.25;
  const cells = new Map<string, Array<[number, number]>>();
  const keyOf = (cx: number, cy: number) => `${cx},${cy}`;
  const insertCell = (x: number, y: number) => {
    const k = keyOf(Math.floor(x / cellSize), Math.floor(y / cellSize));
    let bucket = cells.get(k);
    if (!bucket) {
      bucket = [];
      cells.set(k, bucket);
    }
    bucket.push([x, y]);
  };
  const canPlace = (x: number, y: number, minDist: number) => {
    const r = Math.hypot(x, y);
    if (r < CROWD_INNER_R || r > CROWD_OUTER_R) return false;
    const cx = Math.floor(x / cellSize);
    const cy = Math.floor(y / cellSize);
    const minSq = minDist * minDist;
    for (let ox = -1; ox <= 1; ox += 1) {
      for (let oy = -1; oy <= 1; oy += 1) {
        const bucket = cells.get(keyOf(cx + ox, cy + oy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i += 1) {
          const dx = x - bucket[i][0];
          const dy = y - bucket[i][1];
          if (dx * dx + dy * dy < minSq) return false;
        }
      }
    }
    return true;
  };

  const dense = maxAudience >= 2500;
  const frontRings = [
    { r: CROWD_INNER_R + 0.28, step: dense ? 0.84 : 1.22, skip: 0.01, jitterR: 0.22, minD: 0.72 },
    { r: CROWD_INNER_R + 1.15, step: dense ? 0.86 : 1.28, skip: 0.02, jitterR: 0.28, minD: 0.73 },
    { r: CROWD_INNER_R + 2.05, step: dense ? 0.88 : 1.34, skip: 0.03, jitterR: 0.34, minD: 0.74 },
    { r: CROWD_INNER_R + 3.00, step: dense ? 0.90 : 1.40, skip: 0.04, jitterR: 0.40, minD: 0.75 },
    { r: CROWD_INNER_R + 4.00, step: dense ? 0.92 : 1.46, skip: 0.05, jitterR: 0.44, minD: 0.76 },
    { r: CROWD_INNER_R + 5.05, step: dense ? 0.94 : 1.52, skip: 0.05, jitterR: 0.48, minD: 0.78 },
    { r: CROWD_INNER_R + 6.15, step: dense ? 0.96 : 1.58, skip: 0.06, jitterR: 0.52, minD: 0.79 },
    { r: CROWD_INNER_R + 7.30, step: dense ? 0.98 : 1.66, skip: 0.06, jitterR: 0.56, minD: 0.80 },
    { r: CROWD_INNER_R + 8.50, step: dense ? 1.00 : 1.74, skip: 0.07, jitterR: 0.60, minD: 0.82 },
    { r: CROWD_INNER_R + 9.75, step: dense ? 1.04 : 1.82, skip: 0.08, jitterR: 0.64, minD: 0.84 },
  ];

  for (const ring of frontRings) {
    const count = Math.floor((Math.PI * 2 * ring.r) / ring.step);
    const offset = Math.random() * Math.PI * 2;
    for (let s = 0; s < count && allAudience.length < maxAudience; s += 1) {
      if (Math.random() < ring.skip) continue;
      const ang = offset + (s / count) * Math.PI * 2 + (Math.random() - 0.5) * (0.65 / ring.r);
      const rad = ring.r + (Math.random() - 0.5) * ring.jitterR;
      const px = Math.cos(ang) * rad;
      const py = Math.sin(ang) * rad;
      if (canPlace(px, py, ring.minD)) {
        insertCell(px, py);
        allAudience.push(makeSpectator(px, py, false));
      }
    }
  }

  const clusterCap = Math.round(maxAudience * 0.8);
  const clusterCount = dense ? 320 : 140;
  for (let c = 0; c < clusterCount && allAudience.length < clusterCap; c += 1) {
    const ang = Math.random() * Math.PI * 2;
    const rad = CROWD_INNER_R + 8.0 + Math.pow(Math.random(), 1.32) * (CROWD_OUTER_R - CROWD_INNER_R - 9.0);
    const gx = Math.cos(ang) * rad;
    const gy = Math.sin(ang) * rad;
    const groupSize = 6 + Math.floor(Math.random() * 7);
    for (let m = 0; m < groupSize && allAudience.length < maxAudience; m += 1) {
      const px = gx + (Math.random() - 0.5) * 4.2;
      const py = gy + (Math.random() - 0.5) * 4.2;
      if (canPlace(px, py, 0.74 + Math.random() * 0.14)) {
        insertCell(px, py);
        allAudience.push(makeSpectator(px, py, false));
      }
    }
  }

  const attemptCap = dense ? 26000 : 6500;
  for (let attempt = 0; attempt < attemptCap && allAudience.length < maxAudience; attempt += 1) {
    const ang = Math.random() * Math.PI * 2;
    const densityWave = 0.78 + 0.22 * Math.sin(ang * 5 + 0.7) * Math.cos(ang * 3 - 0.6);
    if (Math.random() > densityWave + 0.22) continue;

    const u = Math.pow(Math.random(), 1.42);
    const rad = CROWD_INNER_R + 7.5 + u * (CROWD_OUTER_R - CROWD_INNER_R - 7.5);
    const px = Math.cos(ang) * rad + (Math.random() - 0.5) * 0.75;
    const py = Math.sin(ang) * rad + (Math.random() - 0.5) * 0.75;
    const minDist = rad < CROWD_INNER_R + 20 ? 0.74 + Math.random() * 0.14 : 0.84 + Math.random() * 0.2;
    if (canPlace(px, py, minDist)) {
      insertCell(px, py);
      allAudience.push(makeSpectator(px, py, false));
    }
  }

  allAudience.sort((a, b) => b.r - a.r);

  // Split into GPU-cached static crowd (~95%) and live reactive foreground crowd (~240 fans)
  const dynamicTarget = dense ? 240 : 80;
  const staticCrowd: Spectator[] = [];
  const audience: Spectator[] = [];
  const stride = Math.max(1, Math.floor(allAudience.length / dynamicTarget));
  for (let i = 0; i < allAudience.length; i += 1) {
    if (audience.length < dynamicTarget && i % stride === 0) {
      audience.push(allAudience[i]);
    } else {
      staticCrowd.push(allAudience[i]);
    }
  }

  const walkerCount = dense ? 20 : 8;
  for (let w = 0; w < walkerCount; w += 1) {
    const ang = (w / walkerCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.32;
    const rad = CROWD_INNER_R + 7.5 + Math.random() * 19.0;
    walkers.push(makeSpectator(Math.cos(ang) * rad, Math.sin(ang) * rad, true));
  }

  return { staticCrowd, audience, walkers };
}

export const CricketPlaygroundView: React.FC<CricketPlaygroundViewProps> = ({
  players,
  soundEnabled = false,
  speed = 1.0,
  isPreview = false,
  isActive = true,
  onEnterStage,
}) => {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tagsLayerRef = useRef<HTMLDivElement | null>(null);
  const tagSvgRef = useRef<SVGSVGElement | null>(null);
  const camDockRef = useRef<HTMLDivElement | null>(null);
  const camThumbRef = useRef<HTMLSpanElement | null>(null);

  const isDarkRef = useRef(isDark);
  isDarkRef.current = isDark;

  const soundRef = useRef(soundEnabled && !isPreview && isActive);
  soundRef.current = soundEnabled && !isPreview && isActive;

  const speedRef = useRef(clamp(speed, 0.5, 1.8));
  speedRef.current = clamp(speed, 0.5, 1.8);

  const [camera, setCamera] = useState<CameraMode>('aerial');
  const cameraRef = useRef<CameraMode>('aerial');
  cameraRef.current = camera;

  const [ticker, setTicker] = useState<TickerState>({
    runs: 42,
    wickets: 1,
    balls: 16,
    lastBalls: ['1', '4', '•', '6'],
  });

  const [toast, setToast] = useState<ToastState>({
    msg: 'FOUR!',
    tone: 'emerald',
    visible: false,
  });
  const toastTimerRef = useRef<number | null>(null);

  const mappedRoster = useMemo(() => mapAuctionPlayersToGroundRoster(players), [players]);
  const rosterSig = useMemo(
    () => mappedRoster.map((p) => `${p.id}:${p.name}:${p.role}:${p.gender}`).join('|'),
    [mappedRoster]
  );

  const rosterRef = useRef<GroundRosterPlayer[]>(mappedRoster);
  const assignmentsRef = useRef<Record<string, string>>({});

  // Sync live roster seamlessly while guaranteeing Vikas Yadav fixed + male 2nd batsman + random initial mix
  useEffect(() => {
    rosterRef.current = mappedRoster;
    const hadAny = Object.keys(assignmentsRef.current).length > 0;
    const reconciled = reconcileGroundAssignments(mappedRoster, assignmentsRef.current);
    // Replace fallback mock placeholders immediately when real non-Vikas players load
    if (hadAny && mappedRoster.some((p) => !p.id.startsWith('mock-') && p.id !== FIXED_BATSMAN_ID)) {
      const cleaned: Record<string, string> = {};
      for (const [k, pid] of Object.entries(reconciled)) {
        if (!pid.startsWith('mock-')) cleaned[k] = pid;
      }
      assignmentsRef.current = reconcileGroundAssignments(mappedRoster, cleaned);
    } else {
      assignmentsRef.current = reconciled;
    }
  }, [mappedRoster, rosterSig]);

  // Apple Liquid Glass thumb sliding physics
  const lastCamRef = useRef<CameraMode | null>(null);
  const camSwellTimerRef = useRef<number | null>(null);

  const syncCamThumb = (animate = true) => {
    const dock = camDockRef.current;
    const thumb = camThumbRef.current;
    if (!dock || !thumb) return;
    const activeBtn = dock.querySelector<HTMLButtonElement>('.playground-cam-btn.is-active');
    if (!activeBtn) return;
    const x = activeBtn.offsetLeft;
    const w = activeBtn.offsetWidth;
    if (w === 0) return;

    thumb.style.transition = animate ? '' : 'none';
    thumb.style.width = `${w}px`;
    thumb.style.transform = `translate3d(${x}px, 0, 0)`;

    if (!animate) {
      void thumb.offsetWidth;
      thumb.style.transition = '';
    } else if (lastCamRef.current && lastCamRef.current !== cameraRef.current) {
      thumb.classList.remove('is-gliding');
      void thumb.offsetWidth;
      thumb.classList.add('is-gliding');
      if (camSwellTimerRef.current) window.clearTimeout(camSwellTimerRef.current);
      camSwellTimerRef.current = window.setTimeout(() => {
        thumb.classList.remove('is-gliding');
      }, 150);
    }
    lastCamRef.current = cameraRef.current;
  };

  useEffect(() => {
    syncCamThumb(true);
  }, [camera]);

  useEffect(() => {
    const dock = camDockRef.current;
    if (!dock) return;
    const moveGlare = (clientX: number, clientY: number) => {
      const rect = dock.getBoundingClientRect();
      dock.style.setProperty('--glare-x', `${(clientX - rect.left).toFixed(1)}px`);
      dock.style.setProperty('--glare-y', `${(clientY - rect.top).toFixed(1)}px`);
    };
    const onMove = (e: MouseEvent) => {
      dock.classList.add('is-hovering');
      moveGlare(e.clientX, e.clientY);
    };
    const onLeave = () => dock.classList.remove('is-hovering');
    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      dock.classList.add('is-hovering');
      moveGlare(t.clientX, t.clientY);
    };
    const onTouchEnd = () => dock.classList.remove('is-hovering');

    dock.addEventListener('mousemove', onMove);
    dock.addEventListener('mouseleave', onLeave);
    dock.addEventListener('touchstart', onTouchStart, { passive: true });
    dock.addEventListener('touchend', onTouchEnd, { passive: true });

    let cancelled = false;
    syncCamThumb(false);
    document.fonts?.ready?.then(() => {
      if (!cancelled) syncCamThumb(false);
    });

    return () => {
      cancelled = true;
      dock.removeEventListener('mousemove', onMove);
      dock.removeEventListener('mouseleave', onLeave);
      dock.removeEventListener('touchstart', onTouchStart);
      dock.removeEventListener('touchend', onTouchEnd);
    };
  }, []);

  // Audio synthesis manager (reactive to soundEnabled + isActive, compressed to max audible output)
  const audioStateRef = useRef<{
    ctx: AudioContext | null;
    master: GainNode | null;
    noise: AudioBuffer | null;
    ambientGain: GainNode | null;
  }>({ ctx: null, master: null, noise: null, ambientGain: null });

  const getAudioCtx = (): { ac: AudioContext; out: AudioNode } | null => {
    if (!soundRef.current) return null;
    try {
      const state = audioStateRef.current;
      if (!state.ctx) {
        const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtor) return null;
        state.ctx = new AudioCtor();
      }
      if (!state.master) {
        const compressor = state.ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-4, state.ctx.currentTime);
        compressor.knee.setValueAtTime(6, state.ctx.currentTime);
        compressor.ratio.setValueAtTime(10, state.ctx.currentTime);
        compressor.attack.setValueAtTime(0.002, state.ctx.currentTime);
        compressor.release.setValueAtTime(0.12, state.ctx.currentTime);

        const masterGain = state.ctx.createGain();
        masterGain.gain.setValueAtTime(1.0, state.ctx.currentTime);

        compressor.connect(state.ctx.destination);
        masterGain.connect(compressor);
        state.master = masterGain;
      }
      if (state.ctx.state === 'suspended') {
        state.ctx.resume().catch(() => {});
      }
      return { ac: state.ctx, out: state.master };
    } catch {
      return null;
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const resumePlaygroundAudio = () => {
      const st = audioStateRef.current;
      if (soundRef.current && st.ctx && st.ctx.state === 'suspended') {
        void st.ctx.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', resumePlaygroundAudio, { passive: true, capture: true });
    window.addEventListener('touchstart', resumePlaygroundAudio, { passive: true, capture: true });
    return () => {
      window.removeEventListener('pointerdown', resumePlaygroundAudio, { capture: true });
      window.removeEventListener('touchstart', resumePlaygroundAudio, { capture: true });
    };
  }, []);

  const getNoiseBuffer = (ac: AudioContext): AudioBuffer => {
    if (audioStateRef.current.noise) return audioStateRef.current.noise;
    const len = Math.floor(ac.sampleRate * 1.5);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i += 1) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = clamp(b0 + b1 + b2 + white * 0.25, -1, 1);
    }
    audioStateRef.current.noise = buf;
    return buf;
  };

  useEffect(() => {
    const state = audioStateRef.current;
    if (!soundEnabled || isPreview || !isActive) {
      if (state.ambientGain && state.ctx) {
        try {
          state.ambientGain.gain.setTargetAtTime(0.0001, state.ctx.currentTime, 0.25);
        } catch {
          // ignore
        }
      }
      return;
    }
    const audio = getAudioCtx();
    if (!audio) return;
    const { ac, out } = audio;
    try {
      if (!state.ambientGain) {
        const src = ac.createBufferSource();
        src.buffer = getNoiseBuffer(ac);
        src.loop = true;
        const filter = ac.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 340;
        filter.Q.value = 0.7;
        const lfo = ac.createOscillator();
        const lfoGain = ac.createGain();
        lfo.frequency.value = 0.14;
        lfoGain.gain.value = 110;
        lfo.connect(lfoGain);
        lfoGain.connect(filter.frequency);
        const gain = ac.createGain();
        gain.gain.value = 0.0001;
        src.connect(filter);
        filter.connect(gain);
        gain.connect(out);
        src.start();
        lfo.start();
        state.ambientGain = gain;
      }
      state.ambientGain.gain.setTargetAtTime(0.42, ac.currentTime, 0.35);
    } catch {
      // ignore autoplay blocks
    }
  }, [soundEnabled, isPreview, isActive]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (camSwellTimerRef.current) window.clearTimeout(camSwellTimerRef.current);
      const ctx = audioStateRef.current.ctx;
      if (ctx) {
        void ctx.close().catch(() => {});
        audioStateRef.current.ctx = null;
        audioStateRef.current.ambientGain = null;
      }
    };
  }, []);

  // Main Canvas 2D Engine
  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    const tagsLayer = tagsLayerRef.current;
    const tagSvg = tagSvgRef.current;
    if (!stage || !canvas || !tagsLayer || !tagSvg) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const showToastMsg = (msg: string, tone: ToastState['tone']) => {
      setToast({ msg, tone, visible: true });
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => {
        setToast((prev) => ({ ...prev, visible: false }));
      }, 2200);
    };

    const playBatCrack = (power = 1.0, variant: 'sweet' | 'soft' | 'pad' = 'sweet') => {
      const audio = getAudioCtx();
      if (!audio) return;
      const { ac, out } = audio;
      try {
        const now = ac.currentTime;
        if (variant === 'pad') {
          const osc = ac.createOscillator();
          const g = ac.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(118, now);
          osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
          g.gain.setValueAtTime(0.95, now);
          g.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
          osc.connect(g);
          g.connect(out);
          osc.start(now);
          osc.stop(now + 0.12);
          return;
        }
        const isSweet = variant === 'sweet';
        const osc = ac.createOscillator();
        const og = ac.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime((isSweet ? 290 : 195) + power * 90, now);
        osc.frequency.exponentialRampToValueAtTime(82, now + 0.085);
        og.gain.setValueAtTime(Math.min(1.0, (isSweet ? 0.95 : 0.72) * power), now);
        og.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
        osc.connect(og);
        og.connect(out);
        osc.start(now);
        osc.stop(now + 0.11);

        const ns = ac.createBufferSource();
        ns.buffer = getNoiseBuffer(ac);
        const bp = ac.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(isSweet ? 1550 : 920, now);
        bp.Q.value = isSweet ? 2.2 : 1.5;
        const ng = ac.createGain();
        ng.gain.setValueAtTime(Math.min(1.0, (isSweet ? 0.95 : 0.65) * power), now);
        ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
        ns.connect(bp);
        bp.connect(ng);
        ng.connect(out);
        ns.start(now);
        ns.stop(now + 0.075);
      } catch {
        // ignore
      }
    };

    const playStumpClatter = () => {
      const audio = getAudioCtx();
      if (!audio) return;
      const { ac, out } = audio;
      try {
        const now = ac.currentTime;
        [0, 0.038, 0.085, 0.14].forEach((offset, i) => {
          const osc = ac.createOscillator();
          const g = ac.createGain();
          osc.type = i % 2 === 0 ? 'square' : 'triangle';
          osc.frequency.setValueAtTime(680 - i * 115, now + offset);
          osc.frequency.exponentialRampToValueAtTime(190, now + offset + 0.055);
          g.gain.setValueAtTime(Math.max(0.55, 0.85 - i * 0.08), now + offset);
          g.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.07);
          osc.connect(g);
          g.connect(out);
          osc.start(now + offset);
          osc.stop(now + offset + 0.075);

          const ns = ac.createBufferSource();
          ns.buffer = getNoiseBuffer(ac);
          const bp = ac.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.value = 1280 - i * 140;
          bp.Q.value = 2.8;
          const ng = ac.createGain();
          ng.gain.setValueAtTime(0.95, now + offset);
          ng.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.06);
          ns.connect(bp);
          bp.connect(ng);
          ng.connect(out);
          ns.start(now + offset);
          ns.stop(now + offset + 0.065);
        });
      } catch {
        // ignore
      }
    };

    const playCatchThud = (strength = 1.0) => {
      const audio = getAudioCtx();
      if (!audio) return;
      const { ac, out } = audio;
      try {
        const now = ac.currentTime;
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(145, now);
        osc.frequency.exponentialRampToValueAtTime(52, now + 0.085);
        g.gain.setValueAtTime(Math.min(1.0, 0.95 * strength), now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
        osc.connect(g);
        g.connect(out);
        osc.start(now);
        osc.stop(now + 0.11);

        const ns = ac.createBufferSource();
        ns.buffer = getNoiseBuffer(ac);
        const bp = ac.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 820;
        bp.Q.value = 1.6;
        const ng = ac.createGain();
        ng.gain.setValueAtTime(Math.min(1.0, 0.85 * strength), now);
        ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
        ns.connect(bp);
        bp.connect(ng);
        ng.connect(out);
        ns.start(now);
        ns.stop(now + 0.065);
      } catch {
        // ignore
      }
    };

    const playTurfSlide = () => {
      const audio = getAudioCtx();
      if (!audio) return;
      const { ac, out } = audio;
      try {
        const now = ac.currentTime;
        const ns = ac.createBufferSource();
        ns.buffer = getNoiseBuffer(ac);
        const bp = ac.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1450, now);
        bp.frequency.exponentialRampToValueAtTime(480, now + 0.24);
        bp.Q.value = 1.2;
        const ng = ac.createGain();
        ng.gain.setValueAtTime(0.9, now);
        ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
        ns.connect(bp);
        bp.connect(ng);
        ng.connect(out);
        ns.start(now);
        ns.stop(now + 0.3);
      } catch {
        // ignore
      }
    };

    const playRopeThump = () => {
      const audio = getAudioCtx();
      if (!audio) return;
      const { ac, out } = audio;
      try {
        const now = ac.currentTime;
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(92, now);
        osc.frequency.exponentialRampToValueAtTime(38, now + 0.11);
        g.gain.setValueAtTime(0.95, now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
        osc.connect(g);
        g.connect(out);
        osc.start(now);
        osc.stop(now + 0.14);
      } catch {
        // ignore
      }
    };

    let cw = Math.max(1, stage.clientWidth);
    let ch = Math.max(1, stage.clientHeight);
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let turfPatternLight: CanvasPattern | null = null;
    let turfPatternDark: CanvasPattern | null = null;

    let playerHitBoxes: HitBox[] = [];
    let hoveredPlayerId: string | null = null;
    let selectedPlayerId: string | null = null;
    let hoveringTagEl = false;
    const tagEls = new Map<
      string,
      { el: HTMLButtonElement; lx?: string; ly?: string; vis?: boolean; pin?: boolean }
    >();
    let lastTagSvgMarkup = '';

    const camState = { cx: 0, cy: 0.8, sy: 0.5, scale: 8.2, ox: 0, oy: 0, shake: 0 };
    let camDriftT = 0;

    const fieldSlots = BASE_FIELD_SLOTS.map((s) => ({ ...s, base: { ...s.base } }));
    const fielders: Record<string, FielderState> = {};
    FIELDER_ONLY_SLOTS.forEach((k) => {
      const f = FIELD_FORMATIONS.BALANCED[k];
      fielders[k] = makeFielderState(f.x, f.y);
    });

    const match = {
      formation: 'BALANCED' as FormationKey,
      runs: 42,
      wickets: 1,
      balls: 16,
      lastBalls: ['1', '4', '•', '6'],
      phase: 'READY' as 'READY' | 'RUN_UP' | 'DELIVERY' | 'SHOT' | 'OVER_CHANGE',
      phaseT: 0,
      outcome: 'DOT' as string,
      outcomeCommitted: false,
      isFreeHit: false,
      nextIsFreeHit: false,
      deliveryType: 'SEAM',
      isSpin: false,
      bowlerOverSide: 1,
      wideSide: 1,
      swingAx: 0,
      seamTurnVx: 0,
      batSwing: 0,
      hitStopTimer: 0,
      ledFlashText: '',
      ledFlashTimer: 0,
      noBallLineTimer: 0,
      umpireSignal: 'NONE',
      stumpsBrokenEnd: null as null | 'STRIKER' | 'NON_STRIKER',
      lastStepDustBowler: 0,
      lastStepDustStriker: 0,
      chaserKey: null as string | null,
      backupKey: null as string | null,
      caughtByKey: null as string | null,
      catchTarget: { x: 0, y: 0 },
      catchFlightT: 1.2,
      catchDone: false,
      bowledPending: false,
      chaseSavePending: false,
      ropeThumped: false,
      runOutThrown: false,
      runOutDone: false,
      fielded: false,
      relayActive: false,
      relayStage: 0,
      returnThrown: false,
      returnCaught: false,
      returnTarget: 'WK' as 'WK' | 'BOWLER',
      ball: {
        x: 0.68,
        y: -18,
        z: 1.2,
        vx: 0,
        vy: 0,
        vz: 0,
        spin: 0,
        trail: [] as Array<{ x: number; y: number; z: number }>,
      },
      strikerPos: {
        x: 0.42,
        y: 9.8,
        vx: 0,
        vy: 0,
        speed: 0,
        phase: 0,
        facing: Math.PI,
        torsoTwist: -0.58,
        celebrateT: 0,
        isLHB: false,
        headYaw: 0,
        triggerStep: 0,
        shotType: 'NONE',
        tapPhase: 0,
        reachBat: 0,
        gloveTap: 0,
      },
      nonStrikerPos: {
        x: -1.7,
        y: -9.8,
        vx: 0,
        vy: 0,
        speed: 0,
        phase: 0,
        facing: 0,
        torsoTwist: 0.35,
        celebrateT: 0,
        reachBat: 0,
        gloveTap: 0,
      },
      bowlerPos: {
        x: 0.68,
        y: -20.2,
        z: 0,
        vx: 0,
        vy: 0,
        speed: 0,
        phase: 0,
        facing: 0,
        torsoTwist: 0,
        state: 'WALK_BACK',
        tossProg: 0,
        runProg: 0,
        actionProg: 0,
        celebrateT: 0,
      },
      wkPos: { x: 0, y: 14.35, vx: 0, crouch: 0.88, gloveSnap: 0, dive: 0, shufflePhase: 0 },
      umpireSq: {
        x: 19.6,
        y: 10.6,
        vx: 0,
        vy: 0,
        speed: 0,
        phase: 0,
        facing: Math.atan2(-19.6, -0.4),
      },
      fielders,
      flyingBails: [] as Array<{
        x: number;
        y: number;
        z: number;
        vx: number;
        vy: number;
        vz: number;
        r: number;
      }>,
      dustPuffs: [] as Array<{ x: number; y: number; z: number; r: number; life: number }>,
      grassSpray: [] as Array<{
        x: number;
        y: number;
        z: number;
        vx: number;
        vy: number;
        vz: number;
        color: string;
        life: number;
      }>,
      sparks: [] as Array<{
        x: number;
        y: number;
        z: number;
        vx: number;
        vy: number;
        vz: number;
        color: string;
        life: number;
      }>,
      turfMarks: [] as Array<{
        x: number;
        y: number;
        type: 'skid' | 'crater' | 'scuff';
        angle: number;
        len: number;
        life: number;
      }>,
      impactRings: [] as Array<{
        x: number;
        y: number;
        z: number;
        color: string;
        r: number;
        maxR: number;
        rate: number;
        life: number;
      }>,
      ambientMotes: Array.from({ length: 24 }, () => ({
        x: (Math.random() - 0.5) * 96,
        y: (Math.random() - 0.5) * 96,
        vx: 0.9 + Math.random() * 1.1,
        vy: (Math.random() - 0.5) * 0.45,
        r: 1 + Math.random() * 1.4,
        alpha: 0.08 + Math.random() * 0.14,
      })),
    };

    const { staticCrowd, audience, walkers: audienceWalkers } = buildAudienceRing(
      isPreview ? 1800 : 7200
    );

    const buildStaticCrowdBitmap = (dark: boolean): HTMLCanvasElement | null => {
      const size = isPreview ? 768 : 1536;
      const bmp = document.createElement('canvas');
      bmp.width = size;
      bmp.height = size;
      const bctx = bmp.getContext('2d');
      if (!bctx) return null;
      const worldSpan = CROWD_OUTER_R * 2;
      const pxPerM = size / worldSpan;

      for (let i = 0; i < staticCrowd.length; i += 1) {
        const sp = staticCrowd[i];
        const px = (sp.x + CROWD_OUTER_R) * pxPerM;
        const py = (sp.y + CROWD_OUTER_R) * pxPerM;
        const r = Math.max(2.6, pxPerM * 0.56 * sp.scale);
        const alpha = clamp((dark ? 0.50 : 0.54) * sp.fadeMult, 0.18, 0.80);
        const shW = r * 1.98;
        const shD = r * 0.94;

        bctx.save();
        bctx.globalAlpha = alpha;
        bctx.fillStyle = dark ? 'rgba(0,0,0,0.46)' : 'rgba(8,36,20,0.36)';
        bctx.beginPath();
        bctx.ellipse(px + r * 0.26, py + r * 0.32, r * 0.98, r * 0.62, 0.2, 0, Math.PI * 2);
        bctx.fill();

        bctx.translate(px, py);
        bctx.rotate(Math.PI - sp.facing);

        bctx.fillStyle = sp.shirtColor;
        bctx.beginPath();
        bctx.ellipse(0, 0, shW * 0.5, shD * 0.5, 0, 0, Math.PI * 2);
        bctx.fill();

        if (sp.isJersey && sp.accentColor) {
          bctx.strokeStyle = sp.accentColor;
          bctx.lineWidth = Math.max(0.8, r * 0.16);
          bctx.beginPath();
          bctx.moveTo(-shW * 0.36, -r * 0.06);
          bctx.lineTo(-shW * 0.16, -r * 0.06);
          bctx.moveTo(shW * 0.16, -r * 0.06);
          bctx.lineTo(shW * 0.36, -r * 0.06);
          bctx.stroke();
        }

        const hR = r * 0.46;
        bctx.fillStyle = sp.hasHat ? sp.hatColor : sp.hairColor;
        bctx.beginPath();
        bctx.arc(0, 0, hR, 0, Math.PI * 2);
        bctx.fill();
        if (sp.hasHat) {
          bctx.fillStyle = 'rgba(15,23,42,0.45)';
          bctx.beginPath();
          bctx.ellipse(0, -hR * 0.7, hR * 0.72, hR * 0.4, 0, Math.PI, Math.PI * 2);
          bctx.fill();
        }
        bctx.restore();
      }
      return bmp;
    };

    const crowdBitmapLight = buildStaticCrowdBitmap(false);
    const crowdBitmapDark = buildStaticCrowdBitmap(true);
    let outcomeDeck: string[] = [];

    const refillOutcomeDeck = () => {
      outcomeDeck = [...OUTCOME_POOL];
      for (let i = outcomeDeck.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = outcomeDeck[i];
        outcomeDeck[i] = outcomeDeck[j];
        outcomeDeck[j] = tmp;
      }
    };
    refillOutcomeDeck();

    const nextRandomOutcome = (): string => {
      if (outcomeDeck.length === 0) refillOutcomeDeck();
      return outcomeDeck.pop() || 'DOT';
    };

    const getAssignedPlayer = (slotKey: string): GroundRosterPlayer | null => {
      const pid = assignmentsRef.current[slotKey];
      if (!pid) return null;
      return rosterRef.current.find((p) => p.id === pid) || null;
    };

    const getStrikerHand = (): GroundHand => {
      const s = getAssignedPlayer('STRIKER');
      return s && s.hand === 'LHB' ? 'LHB' : 'RHB';
    };

    const getProtectedIds = (): Set<string> => {
      const ids = new Set<string>();
      if (hoveredPlayerId) ids.add(hoveredPlayerId);
      if (selectedPlayerId) ids.add(selectedPlayerId);
      return ids;
    };

    const buildTurfPatterns = () => {
      const mkPattern = (dark: boolean) => {
        const off = document.createElement('canvas');
        off.width = 96;
        off.height = 96;
        const octx = off.getContext('2d');
        if (!octx) return null;
        for (let i = 0; i < 420; i += 1) {
          const x = Math.random() * 96;
          const y = Math.random() * 96;
          const len = 1.2 + Math.random() * 2.2;
          const bright = Math.random() > 0.48;
          octx.fillStyle = dark
            ? bright
              ? 'rgba(255,255,255,0.032)'
              : 'rgba(0,0,0,0.055)'
            : bright
            ? 'rgba(255,255,255,0.048)'
            : 'rgba(10,48,22,0.048)';
          octx.fillRect(x, y, 1, len);
        }
        return ctx.createPattern(off, 'repeat');
      };
      turfPatternLight = mkPattern(false);
      turfPatternDark = mkPattern(true);
    };

    const getCameraTargets = () => {
      const minDim = Math.max(260, Math.min(cw, ch));
      const mode = cameraRef.current;
      if (mode === 'wide') return { scale: minDim / 138, cx: 0, cy: 0, sy: 0.5 };
      if (mode === 'pitch') {
        const bTrackY =
          match.phase === 'DELIVERY' || match.phase === 'SHOT'
            ? clamp(match.ball.y * 0.25, -4, 5)
            : 0;
        return { scale: minDim / 46, cx: 0, cy: bTrackY + 0.5, sy: 0.52 };
      }
      return { scale: minDim / 88, cx: 0, cy: 0.9, sy: 0.5 };
    };

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, isPreview ? 1.5 : 1.75);
      cw = Math.max(1, stage.clientWidth);
      ch = Math.max(1, stage.clientHeight);
      canvas.width = Math.floor(cw * dpr);
      canvas.height = Math.floor(ch * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!turfPatternLight || !turfPatternDark) buildTurfPatterns();
      const tgt = getCameraTargets();
      camState.scale = tgt.scale;
      camState.cx = tgt.cx;
      camState.cy = tgt.cy;
      camState.sy = tgt.sy;
      syncCamThumb(false);
    };
    resize();

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(stage);

    const project = (wx: number, wy: number, wz = 0) => {
      const s = camState.scale * (1 + wz * 0.012);
      return {
        x: cw * 0.5 + (wx - camState.cx) * s + camState.ox,
        y: ch * camState.sy + (wy - camState.cy) * s - wz * camState.scale * 0.19 + camState.oy,
        s,
      };
    };

    const getFormationTarget = (key: string) => {
      const form = FIELD_FORMATIONS[match.formation] || FIELD_FORMATIONS.BALANCED;
      const base = form[key];
      if (!base) return { x: 0, y: 0, label: key };
      const mirror = getStrikerHand() === 'LHB' ? -1 : 1;
      return { x: base.x * mirror, y: base.y, label: base.label };
    };

    const applyFormation = (formKey: FormationKey) => {
      if (!FIELD_FORMATIONS[formKey]) return;
      match.formation = formKey;
      FIELDER_ONLY_SLOTS.forEach((k) => {
        const slot = fieldSlots.find((s) => s.key === k);
        const f = FIELD_FORMATIONS[formKey][k];
        if (slot && f) {
          slot.label = f.label;
          slot.base.x = f.x;
          slot.base.y = f.y;
        }
      });
    };

    const addTurfMark = (
      x: number,
      y: number,
      type: 'skid' | 'crater' | 'scuff',
      angle: number,
      len: number
    ) => {
      match.turfMarks.push({ x, y, type, angle, len, life: 1.0 });
      if (match.turfMarks.length > 32) match.turfMarks.shift();
    };

    const addImpactRing = (
      x: number,
      y: number,
      z: number,
      color: string,
      maxR = 2.6,
      rate = 1.8
    ) => {
      match.impactRings.push({ x, y, z, color, r: 0.25, maxR, rate, life: 1.0 });
    };

    const spawnGrassSpray = (x: number, y: number, count = 6, color = '#34d399') => {
      for (let i = 0; i < count; i += 1) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 2.4 + Math.random() * 4.8;
        match.grassSpray.push({
          x,
          y,
          z: 0.14,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          vz: 2.2 + Math.random() * 3.2,
          color,
          life: 0.85,
        });
      }
    };

    const spawnSparks = () => {
      const cols = ['#f5b82e', '#2fd396', '#38bdf8', '#ffffff'];
      for (let i = 0; i < 28; i += 1) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 8 + Math.random() * 14;
        match.sparks.push({
          x: match.ball.x,
          y: match.ball.y,
          z: Math.max(1.5, match.ball.z),
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          vz: 3 + Math.random() * 6,
          color: cols[i % cols.length],
          life: 1.0,
        });
      }
    };

    const spawnBailsAt = (wy: number) => {
      match.stumpsBrokenEnd = wy > 0 ? 'STRIKER' : 'NON_STRIKER';
      match.flyingBails = [-0.25, 0.25].map((ox, i) => ({
        x: ox,
        y: wy,
        z: 0.9,
        vx: (i === 0 ? -1 : 1) * (3.5 + Math.random() * 2.5),
        vy: (wy > 0 ? 1 : -1) * (5.5 + Math.random() * 3.0),
        vz: 4.5 + Math.random() * 2.5,
        r: Math.random() * Math.PI,
      }));
    };

    const steerActor = (
      actor: { x: number; y: number; vx: number; vy: number; speed: number; phase: number; facing: number },
      tx: number,
      ty: number,
      maxSpeed: number,
      accel: number,
      dt: number
    ) => {
      const dx = tx - actor.x;
      const dy = ty - actor.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.08) {
        actor.vx = damp(actor.vx || 0, 0, 12, dt);
        actor.vy = damp(actor.vy || 0, 0, 12, dt);
        actor.speed = Math.hypot(actor.vx, actor.vy);
        return dist;
      }
      const desiredSpeed = dist < 2.2 ? maxSpeed * (dist / 2.2) : maxSpeed;
      const dvx = (dx / dist) * desiredSpeed;
      const dvy = (dy / dist) * desiredSpeed;
      actor.vx = damp(actor.vx || 0, dvx, accel, dt);
      actor.vy = damp(actor.vy || 0, dvy, accel, dt);
      actor.x += actor.vx * dt;
      actor.y += actor.vy * dt;
      actor.speed = Math.hypot(actor.vx, actor.vy);
      if (actor.speed > 0.28) {
        actor.phase = (actor.phase || 0) + actor.speed * dt * 1.48;
        actor.facing = dampAngle(actor.facing || 0, Math.atan2(actor.vx, actor.vy), 10, dt);
      }
      return dist;
    };

    const pickShotVector = (outcome: string, handSign: number, bx: number, by: number) => {
      let angDeg = -90;
      let dist = 24;
      if (outcome === 'SIX') {
        angDeg =
          (Math.random() < 0.5 ? -150 + Math.random() * 120 : 20 + Math.random() * 140) *
          (handSign > 0 ? 1 : -1);
        dist = BOUND_R + 7 + Math.random() * 7;
      } else if (outcome === 'FOUR' || outcome === 'NO_BALL') {
        angDeg = -175 + Math.random() * 350;
        dist = BOUND_R - 0.3;
      } else if (outcome === 'BYE') {
        angDeg = 70 + Math.random() * 40;
        dist = 20 + Math.random() * 8;
      } else if (outcome === 'LEG_BYE') {
        angDeg = handSign > 0 ? 15 + Math.random() * 45 : 120 + Math.random() * 45;
        dist = 18 + Math.random() * 8;
      } else if (outcome === '3') {
        angDeg = -160 + Math.random() * 320;
        dist = 33 + Math.random() * 8;
      } else if (outcome === '2') {
        angDeg = -160 + Math.random() * 320;
        dist = 24 + Math.random() * 10;
      } else if (outcome === '1') {
        angDeg = -170 + Math.random() * 340;
        dist = 16 + Math.random() * 10;
      } else {
        angDeg = -150 + Math.random() * 120;
        dist = 13 + Math.random() * 6;
      }
      const rad = (angDeg * Math.PI) / 180;
      const tx = Math.cos(rad) * dist;
      const ty = Math.sin(rad) * dist;
      const dx = tx - bx;
      const dy = ty - by;
      const d = Math.hypot(dx, dy) || 1;
      return { dx: dx / d, dy: dy / d, tx, ty, dist: d };
    };

    const pickChaserAndBackup = (tx: number, ty: number, excludeKey: string | null = null) => {
      let bestKey: string | null = null;
      let bestD = Infinity;
      let secondKey: string | null = null;
      let secondD = Infinity;
      for (const k of FIELDER_ONLY_SLOTS) {
        if (k === excludeKey) continue;
        const f = match.fielders[k];
        if (!f) continue;
        const d = Math.hypot(f.x - tx, f.y - ty);
        if (d < bestD) {
          secondD = bestD;
          secondKey = bestKey;
          bestD = d;
          bestKey = k;
        } else if (d < secondD) {
          secondD = d;
          secondKey = k;
        }
      }
      return { chaser: bestKey, backup: secondKey };
    };

    const predictBallPoint = (timeAhead: number) => ({
      x: clamp(match.ball.x + match.ball.vx * timeAhead, -BOUND_R + 0.6, BOUND_R - 0.6),
      y: clamp(match.ball.y + match.ball.vy * timeAhead, -BOUND_R + 0.6, BOUND_R - 0.6),
    });

    const stepBallPhysics = (dt: number, mode: 'DELIVERY' | 'SHOT') => {
      const subSteps = 4;
      const sdt = dt / subSteps;
      const b = match.ball;
      for (let i = 0; i < subSteps; i += 1) {
        if (mode === 'DELIVERY') {
          b.vx += match.swingAx * sdt;
          b.vz -= 18.0 * sdt;
          b.x += b.vx * sdt;
          b.y += b.vy * sdt;
          b.z += b.vz * sdt;
          b.spin += sdt * (match.isSpin ? 26 : 16);
          if (b.z <= 0.14 && b.vz < 0) {
            b.z = 0.14;
            b.vz = -b.vz * (match.isSpin ? 0.58 : 0.54);
            b.vx += match.seamTurnVx;
            addTurfMark(b.x, b.y, 'crater', 0, 0.68);
            match.dustPuffs.push({ x: b.x, y: b.y, z: 0.06, r: 0.22, life: 0.5 });
          }
        } else {
          b.vz -= 17.5 * sdt;
          b.x += b.vx * sdt;
          b.y += b.vy * sdt;
          b.z += b.vz * sdt;
          b.spin += sdt * 20;

          if (b.z <= 0.14) {
            b.z = 0.14;
            if (b.vz < -1.2) {
              b.vz = -b.vz * 0.46;
              b.vx *= 0.88;
              b.vy *= 0.88;
            } else {
              b.vz = 0;
              const dampF = Math.exp(-1.12 * sdt);
              b.vx *= dampF;
              b.vy *= dampF;
            }
          } else {
            const airDrag = Math.exp(-0.18 * sdt);
            b.vx *= airDrag;
            b.vy *= airDrag;
          }

          if (match.outcome !== 'SIX') {
            const r = Math.hypot(b.x, b.y);
            if (r >= BOUND_R - 0.38) {
              const nx = b.x / r;
              const ny = b.y / r;
              b.x = nx * (BOUND_R - 0.38);
              b.y = ny * (BOUND_R - 0.38);
              const vn = b.vx * nx + b.vy * ny;
              if (vn > 0) {
                b.vx = (b.vx - 1.35 * vn * nx) * 0.28;
                b.vy = (b.vy - 1.35 * vn * ny) * 0.28;
              }
            }
          }
        }
      }
    };

    const startNextDelivery = () => {
      match.isFreeHit = Boolean(match.nextIsFreeHit);
      match.nextIsFreeHit = false;

      let out = nextRandomOutcome();
      if (match.isFreeHit && ['BOWLED', 'CATCH_OUT', 'LBW'].includes(out)) {
        out = Math.random() < 0.55 ? 'SIX' : 'FOUR';
      }

      const dTypes = ['FAST_OUT', 'FAST_IN', 'SEAM', 'BOUNCER', 'LEG_SPIN', 'OFF_SPIN'];
      match.deliveryType = dTypes[Math.floor(Math.random() * dTypes.length)];
      match.isSpin = match.deliveryType === 'LEG_SPIN' || match.deliveryType === 'OFF_SPIN';
      const handSign = getStrikerHand() === 'LHB' ? -1 : 1;
      match.bowlerOverSide = Math.random() < 0.8 ? handSign : -handSign;
      match.wideSide = Math.random() < 0.5 ? -1 : 1;

      match.outcome = out;
      match.outcomeCommitted = false;
      match.phase = 'RUN_UP';
      match.phaseT = 0;
      match.umpireSignal = 'NONE';
      match.stumpsBrokenEnd = null;
      match.flyingBails = [];
      match.ball.trail = [];
      match.batSwing = 0;
      match.bowlerPos.actionProg = 0;
      match.lastStepDustBowler = -1;
      match.lastStepDustStriker = -1;
      match.chaserKey = null;
      match.backupKey = null;
      match.caughtByKey = null;
      match.catchDone = false;
      match.bowledPending = false;
      match.chaseSavePending = false;
      match.ropeThumped = false;
      match.runOutThrown = false;
      match.runOutDone = false;
      match.fielded = false;
      match.relayActive = false;
      match.relayStage = 0;
      match.returnThrown = false;
      match.returnCaught = false;
      match.returnTarget = 'WK';

      if (match.isFreeHit) {
        match.ledFlashText = 'FREE HIT DELIVERY!';
        match.ledFlashTimer = 2.0;
      }
    };

    const triggerAudienceReaction = (
      type: 'SIX' | 'FOUR' | 'WICKET' | 'NO_BALL' | 'CHEER_LIGHT',
      ix = 0,
      iy = 0
    ) => {
      for (let i = 0; i < audience.length; i += 1) {
        const sp = audience[i];
        const dist = Math.hypot(sp.x - ix, sp.y - iy);
        const nearBoost = dist < 24 ? (1 - dist / 24) * 0.22 : 0;

        if (type === 'SIX') {
          if (dist < 11.5) sp.duckTimer = 0.72 + Math.random() * 0.35;
          const baseChance = sp.team === 'HOME' ? 0.26 : sp.team === 'NEUTRAL' ? 0.1 : 0.03;
          if (Math.random() < baseChance + nearBoost * 0.8) {
            sp.reactDelay = Math.min(0.85, dist * 0.011) + Math.random() * 0.25;
            sp.reactDur = 2.0 + Math.random() * 1.4;
            sp.reactTimer = sp.reactDur + sp.reactDelay;
            sp.reactStyle =
              sp.hasFlag && Math.random() < 0.75
                ? 'FLAG'
                : Math.random() < 0.52
                ? 'BOTH_ARMS'
                : Math.random() < 0.6
                ? 'ONE_ARM'
                : 'CLAP';
          }
        } else if (type === 'FOUR') {
          const baseChance = sp.team === 'HOME' ? 0.15 : sp.team === 'NEUTRAL' ? 0.065 : 0.018;
          if (Math.random() < baseChance + nearBoost * 0.6) {
            sp.reactDelay = Math.min(0.75, dist * 0.012) + Math.random() * 0.28;
            sp.reactDur = 1.6 + Math.random() * 1.1;
            sp.reactTimer = sp.reactDur + sp.reactDelay;
            sp.reactStyle =
              sp.hasFlag && Math.random() < 0.6
                ? 'FLAG'
                : Math.random() < 0.35
                ? 'ONE_ARM'
                : 'CLAP';
          }
        } else if (type === 'WICKET') {
          if (sp.team === 'AWAY') {
            if (Math.random() < 0.3 + nearBoost * 0.45) {
              sp.reactDelay = 0.08 + Math.random() * 0.42;
              sp.reactDur = 2.1 + Math.random() * 1.3;
              sp.reactTimer = sp.reactDur + sp.reactDelay;
              sp.reactStyle =
                sp.hasFlag && Math.random() < 0.8
                  ? 'FLAG'
                  : Math.random() < 0.56
                  ? 'BOTH_ARMS'
                  : 'ONE_ARM';
            }
          } else if (sp.team === 'NEUTRAL') {
            if (Math.random() < 0.09) {
              sp.reactDelay = 0.12 + Math.random() * 0.45;
              sp.reactDur = 1.5 + Math.random() * 0.9;
              sp.reactTimer = sp.reactDur + sp.reactDelay;
              sp.reactStyle = Math.random() < 0.5 ? 'CLAP' : 'ONE_ARM';
            }
          } else if (Math.random() < 0.12) {
            sp.reactDelay = 0.15 + Math.random() * 0.4;
            sp.reactDur = 1.8 + Math.random() * 0.9;
            sp.reactTimer = sp.reactDur + sp.reactDelay;
            sp.reactStyle = 'DISMAY';
          }
        } else if (type === 'NO_BALL' || type === 'CHEER_LIGHT') {
          if (sp.team === 'HOME' && Math.random() < 0.045) {
            sp.reactDelay = Math.random() * 0.4;
            sp.reactDur = 1.1 + Math.random() * 0.6;
            sp.reactTimer = sp.reactDur + sp.reactDelay;
            sp.reactStyle = 'CLAP';
          }
        }
      }
    };

    const commitOutcomeResult = (outcome: string) => {
      if (match.outcomeCommitted) return;
      match.outcomeCommitted = true;

      const labelMap: Record<string, string> = {
        DOT: '•',
        '1': '1',
        '2': '2',
        '3': '3',
        FOUR: '4',
        SIX: '6',
        WIDE: 'WD',
        NO_BALL: 'NB',
        BOWLED: 'W',
        CATCH_OUT: 'C',
        LBW: 'LBW',
        RUN_OUT: 'RO',
        BYE: 'B',
        LEG_BYE: 'LB',
      };
      const isExtra = outcome === 'WIDE' || outcome === 'NO_BALL';
      if (!isExtra) match.balls += 1;
      match.lastBalls.push(labelMap[outcome] || '•');
      if (match.lastBalls.length > 6) match.lastBalls.shift();

      const bwl = getAssignedPlayer('BOWLER');

      if (outcome === 'FOUR') {
        match.runs += 4;
        match.ledFlashText = match.isFreeHit ? 'FREE HIT • FOUR!' : 'FOUR! • CRISP BOUNDARY';
        match.ledFlashTimer = 2.6;
        match.umpireSignal = 'FOUR';
        camState.shake = 0.42;
        match.hitStopTimer = 0.028;
        addImpactRing(match.ball.x, match.ball.y, match.ball.z, 'rgba(47,211,150,0.92)', 3.2, 0.42);
        match.strikerPos.celebrateT = 1.4;
        match.nonStrikerPos.celebrateT = 1.4;
        triggerAudienceReaction('FOUR', match.ball.x, match.ball.y);
        showToastMsg(match.isFreeHit ? 'FREE HIT • FOUR!' : 'FOUR • Crisp Boundary!', 'emerald');
      } else if (outcome === 'SIX') {
        match.runs += 6;
        match.ledFlashText = match.isFreeHit ? 'FREE HIT • SIX!!' : 'SIX! • MAXIMUM!!';
        match.ledFlashTimer = 3.0;
        match.umpireSignal = 'SIX';
        camState.shake = 0.78;
        match.hitStopTimer = 0.036;
        addImpactRing(match.ball.x, match.ball.y, match.ball.z, 'rgba(245,184,46,0.95)', 4.4, 0.5);
        spawnSparks();
        match.strikerPos.celebrateT = 1.8;
        match.nonStrikerPos.celebrateT = 1.8;
        triggerAudienceReaction('SIX', match.ball.x, match.ball.y);
        showToastMsg(match.isFreeHit ? 'FREE HIT • Monster SIX!' : 'SIX! • Monster Strike!', 'amber');
      } else if (outcome === 'WIDE') {
        match.runs += 1;
        if (match.isFreeHit) match.nextIsFreeHit = true;
        match.ledFlashText = match.isFreeHit ? 'WIDE • FREE HIT STAYS' : 'WIDE BALL • +1 EXTRA';
        match.ledFlashTimer = 2.4;
        match.umpireSignal = 'WIDE';
        showToastMsg(match.isFreeHit ? 'WIDE • +1 (Free Hit Continues)' : 'WIDE • +1 Extra Run', 'brand');
      } else if (outcome === 'NO_BALL') {
        match.runs += 1;
        match.nextIsFreeHit = true;
        match.ledFlashText = 'NO BALL! • FREE HIT NEXT';
        match.ledFlashTimer = 2.9;
        match.noBallLineTimer = 3.0;
        match.umpireSignal = 'NO_BALL';
        camState.shake = 0.34;
        addImpactRing(match.ball.x, match.ball.y, match.ball.z, 'rgba(244,63,94,0.8)', 2.8, 0.4);
        triggerAudienceReaction('NO_BALL', 0, -STUMP_Y);
        showToastMsg('NO BALL • Free Hit Next Ball (+1)', 'rose');
      } else if (outcome === 'BOWLED') {
        match.wickets += 1;
        spawnBailsAt(STUMP_Y);
        playStumpClatter();
        camState.shake = 0.85;
        match.hitStopTimer = 0.04;
        match.ledFlashText = 'BOWLED!! • STUMPS SHATTERED';
        match.ledFlashTimer = 3.0;
        match.umpireSignal = 'OUT';
        match.bowlerPos.celebrateT = 2.0;
        FIELDER_ONLY_SLOTS.forEach((k) => {
          if (match.fielders[k]) match.fielders[k].celebrateT = 1.6;
        });
        triggerAudienceReaction('WICKET', 0, STUMP_Y);
        showToastMsg(`BOWLED! • ${bwl ? bwl.name : 'Bowler'} shatters timber`, 'rose');
      } else if (outcome === 'CATCH_OUT') {
        match.wickets += 1;
        playCatchThud(1.15);
        camState.shake = 0.48;
        match.hitStopTimer = 0.03;
        const catcher = match.caughtByKey ? getAssignedPlayer(match.caughtByKey) : null;
        match.ledFlashText = `CAUGHT OUT! • ${catcher ? catcher.name.toUpperCase() : 'FIELDER'}`;
        match.ledFlashTimer = 3.0;
        match.umpireSignal = 'OUT';
        match.bowlerPos.celebrateT = 1.8;
        FIELDER_ONLY_SLOTS.forEach((k) => {
          if (match.fielders[k]) match.fielders[k].celebrateT = 1.6;
        });
        triggerAudienceReaction('WICKET', match.ball.x, match.ball.y);
        showToastMsg(`CATCH OUT! • Held by ${catcher ? catcher.name : 'Fielder'}`, 'rose');
      } else if (outcome === 'LBW') {
        match.wickets += 1;
        camState.shake = 0.4;
        match.ledFlashText = 'OUT • LBW!';
        match.ledFlashTimer = 2.8;
        match.umpireSignal = 'OUT';
        match.bowlerPos.celebrateT = 1.8;
        FIELDER_ONLY_SLOTS.forEach((k) => {
          if (match.fielders[k]) match.fielders[k].celebrateT = 1.4;
        });
        triggerAudienceReaction('WICKET', match.strikerPos.x, match.strikerPos.y);
        showToastMsg('LBW! • Finger Goes Up', 'rose');
      } else if (outcome === 'RUN_OUT') {
        match.wickets += 1;
        spawnBailsAt(-STUMP_Y);
        playStumpClatter();
        camState.shake = 0.72;
        match.hitStopTimer = 0.034;
        match.ledFlashText = 'RUN OUT! • DIRECT HIT';
        match.ledFlashTimer = 3.0;
        match.umpireSignal = 'OUT';
        FIELDER_ONLY_SLOTS.forEach((k) => {
          if (match.fielders[k]) match.fielders[k].celebrateT = 1.5;
        });
        triggerAudienceReaction('WICKET', 0, -STUMP_Y);
        showToastMsg('RUN OUT! • Direct Hit Shatters Stumps', 'rose');
      } else if (outcome === 'BYE') {
        match.runs += 1;
        match.ledFlashText = 'BYE • +1 RUN';
        match.ledFlashTimer = 2.0;
        match.umpireSignal = 'BYE';
        showToastMsg('BYE • +1 Extra', 'brand');
      } else if (outcome === 'LEG_BYE') {
        match.runs += 1;
        match.ledFlashText = 'LEG BYE • +1 RUN';
        match.ledFlashTimer = 2.0;
        match.umpireSignal = 'LEG_BYE';
        showToastMsg('LEG BYE • +1 Extra', 'brand');
      } else if (outcome === '1' || outcome === '2' || outcome === '3') {
        const val = Number(outcome);
        match.runs += val;
        match.ledFlashText =
          val === 1 ? 'QUICK SINGLE • +1' : val === 2 ? 'TWO RUNS • +2' : 'THREE RUNS • +3';
        match.ledFlashTimer = 2.0;
        if (val === 3) triggerAudienceReaction('CHEER_LIGHT', match.ball.x, match.ball.y);
        showToastMsg(
          val === 1
            ? '1 Run • Quick Single'
            : val === 2
            ? '2 Runs • Good Running'
            : '3 Runs • Great Hustle',
          'emerald'
        );
      } else {
        match.ledFlashText = 'DOT BALL • SOLID DEFENSE';
        match.ledFlashTimer = 1.6;
        showToastMsg('DOT • Tight Bowling', 'slate');
      }

      setTicker({
        runs: match.runs,
        wickets: match.wickets,
        balls: match.balls,
        lastBalls: [...match.lastBalls],
      });
    };

    const updateMatch = (dt: number) => {
      camDriftT += dt;
      if (match.ledFlashTimer > 0) match.ledFlashTimer -= dt;
      if (match.noBallLineTimer > 0) match.noBallLineTimer -= dt;

      // Snappy responsive camera damping (~0.18s settle) + gentle broadcast drift + shake
      const tgt = getCameraTargets();
      camState.scale = damp(camState.scale, tgt.scale, 16.5, dt);
      camState.cx = damp(camState.cx, tgt.cx, 16.5, dt);
      camState.cy = damp(camState.cy, tgt.cy, 16.5, dt);
      camState.sy = damp(camState.sy, tgt.sy, 16.5, dt);

      const driftX = Math.sin(camDriftT * 0.28) * 6.5;
      const driftY = Math.cos(camDriftT * 0.21) * 4.5;
      let sx = 0;
      let sy = 0;
      if (camState.shake > 0.01) {
        sx = (Math.random() - 0.5) * camState.shake * 14;
        sy = (Math.random() - 0.5) * camState.shake * 14;
        camState.shake = Math.max(0, camState.shake - dt * 2.8);
      } else {
        camState.shake = 0;
      }
      camState.ox = driftX + sx;
      camState.oy = driftY + sy;

      for (const m of match.ambientMotes) {
        m.x += m.vx * dt;
        m.y += m.vy * dt + Math.sin(camDriftT * 0.9 + m.x * 0.2) * 0.35 * dt;
        if (m.x > 52) m.x = -52;
        if (m.y > 52) m.y = -52;
        if (m.y < -52) m.y = 52;
      }

      for (let i = match.turfMarks.length - 1; i >= 0; i -= 1) {
        match.turfMarks[i].life -= dt * 0.055;
        if (match.turfMarks[i].life <= 0) match.turfMarks.splice(i, 1);
      }

      for (let i = match.impactRings.length - 1; i >= 0; i -= 1) {
        const ir = match.impactRings[i];
        ir.life -= dt * ir.rate;
        ir.r = lerp(0.25, ir.maxR, 1 - Math.max(0, ir.life));
        if (ir.life <= 0) match.impactRings.splice(i, 1);
      }

      if (match.hitStopTimer > 0) {
        match.hitStopTimer -= dt;
        return;
      }

      match.phaseT += dt;

      // Update audience
      const bx = match.ball.x;
      const by = match.ball.y;
      const trackSlice = Math.floor(camDriftT * 12) & 3;
      for (let i = 0; i < audience.length; i += 1) {
        const sp = audience[i];
        if (sp.duckTimer > 0) {
          sp.duckTimer -= dt;
          sp.duckAmt = damp(sp.duckAmt, 1, 14, dt);
        } else if (sp.duckAmt > 0.005) {
          sp.duckAmt = damp(sp.duckAmt, 0, 5, dt);
        }

        if (sp.reactTimer > 0) {
          sp.reactTimer -= dt;
          if (sp.reactDelay > 0) {
            sp.reactDelay -= dt;
          } else {
            const target = sp.reactTimer < 0.45 ? clamp(sp.reactTimer / 0.45, 0, 1) : 1;
            sp.reactAmt = damp(sp.reactAmt, target, 10, dt);
          }
          if (sp.reactTimer <= 0) {
            sp.reactTimer = 0;
            sp.reactAmt = 0;
            sp.reactStyle = 'NONE';
          }
        }
        if ((i & 3) === trackSlice) {
          sp.facing = dampAngle(sp.facing, Math.atan2(bx - sp.x, by - sp.y), 3.4, dt * 4);
        }
      }
      for (let i = 0; i < audienceWalkers.length; i += 1) {
        const w = audienceWalkers[i];
        const prevX = w.x;
        const prevY = w.y;
        w.walkAng += ((w.walkDir * w.walkSpeed) / w.walkR) * dt;
        w.walkPhase += dt * 4.2;
        const rad = w.walkR + Math.sin(w.walkAng * 3 + w.seed) * 1.4;
        w.x = Math.cos(w.walkAng) * rad;
        w.y = Math.sin(w.walkAng) * rad;
        w.facing = dampAngle(w.facing, Math.atan2(w.x - prevX, w.y - prevY), 8, dt);
      }

      for (const b of match.flyingBails) {
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        b.vz -= 18 * dt;
        b.r += dt * 19;
        if (b.z < 0.08) {
          b.z = 0.08;
          b.vz *= -0.35;
          b.vx *= 0.62;
          b.vy *= 0.62;
        }
      }
      for (let i = match.dustPuffs.length - 1; i >= 0; i -= 1) {
        const d = match.dustPuffs[i];
        d.r += dt * 2.5;
        d.life -= dt * 1.4;
        if (d.life <= 0) match.dustPuffs.splice(i, 1);
      }
      for (let i = match.grassSpray.length - 1; i >= 0; i -= 1) {
        const g = match.grassSpray[i];
        g.x += g.vx * dt;
        g.y += g.vy * dt;
        g.z += g.vz * dt;
        g.vz -= 14 * dt;
        g.life -= dt * 1.5;
        if (g.z < 0.04) {
          g.z = 0.04;
          g.vz *= -0.2;
        }
        if (g.life <= 0) match.grassSpray.splice(i, 1);
      }
      for (let i = match.sparks.length - 1; i >= 0; i -= 1) {
        const sp = match.sparks[i];
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.z += sp.vz * dt;
        sp.vz -= 10 * dt;
        sp.life -= dt * 0.65;
        if (sp.life <= 0) match.sparks.splice(i, 1);
      }

      const handSign = getStrikerHand() === 'LHB' ? -1 : 1;

      const wkTargetX =
        match.phase === 'DELIVERY' || match.phase === 'SHOT'
          ? clamp(match.ball.x * 0.88, -4.4, 4.4)
          : Math.sin(camDriftT * 1.35) * 0.28;
      const wkTargetY = match.isSpin ? 12.15 : 14.35;
      match.wkPos.vx = (wkTargetX - match.wkPos.x) * 6.5;
      match.wkPos.x = damp(match.wkPos.x, wkTargetX, 7.5, dt);
      match.wkPos.y = damp(match.wkPos.y, wkTargetY, 4.2, dt);
      if (Math.abs(match.wkPos.vx) > 0.35) {
        match.wkPos.shufflePhase += Math.abs(match.wkPos.vx) * dt * 2.1;
      }
      match.wkPos.crouch = match.phase === 'SHOT' ? 0.35 : 0.88 + Math.sin(camDriftT * 3.1) * 0.04;
      match.wkPos.gloveSnap = Math.max(0, match.wkPos.gloveSnap - dt * 3.6);
      match.wkPos.dive = damp(
        match.wkPos.dive,
        match.outcome === 'WIDE' && match.phase === 'SHOT' && Math.abs(match.wkPos.vx) > 2.4 ? 0.72 : 0,
        8,
        dt
      );

      const umpTargetX = 19.6 * handSign;
      steerActor(match.umpireSq, umpTargetX, 10.6, 5.2, 4.5, dt);
      if (match.umpireSq.speed < 0.3) {
        match.umpireSq.facing = dampAngle(
          match.umpireSq.facing,
          Math.atan2(0 - match.umpireSq.x, 10.2 - match.umpireSq.y),
          6,
          dt
        );
      }

      match.strikerPos.celebrateT = Math.max(0, match.strikerPos.celebrateT - dt);
      match.nonStrikerPos.celebrateT = Math.max(0, match.nonStrikerPos.celebrateT - dt);
      match.bowlerPos.celebrateT = Math.max(0, match.bowlerPos.celebrateT - dt);
      FIELDER_ONLY_SLOTS.forEach((k) => {
        const f = match.fielders[k];
        if (f) {
          f.celebrateT = Math.max(0, f.celebrateT - dt);
          f.catchFlash = Math.max(0, f.catchFlash - dt * 2.5);
        }
      });

      if (match.phase === 'OVER_CHANGE') {
        const meet = match.phaseT < 1.35;
        match.strikerPos.reachBat = 0;
        match.nonStrikerPos.reachBat = 0;
        steerActor(match.strikerPos, 0.35 * handSign, meet ? 2.8 : 9.8, 4.6, 4.5, dt);
        steerActor(match.nonStrikerPos, -0.35 * handSign, meet ? -2.8 : -9.8, 4.6, 4.5, dt);
        match.strikerPos.gloveTap = match.phaseT > 0.7 && match.phaseT < 1.45 ? 1 : 0;
        match.nonStrikerPos.gloveTap = match.strikerPos.gloveTap;
        if (match.phaseT > 0.7 && match.phaseT < 1.45) {
          match.strikerPos.facing = dampAngle(match.strikerPos.facing, Math.PI, 8, dt);
          match.nonStrikerPos.facing = dampAngle(match.nonStrikerPos.facing, 0, 8, dt);
        }

        match.bowlerPos.state = 'WALK_BACK';
        match.bowlerPos.torsoTwist = damp(match.bowlerPos.torsoTwist, 0, 6, dt);
        steerActor(match.bowlerPos, 0.68 * handSign, -20.2, 6.2, 5.0, dt);

        FIELDER_ONLY_SLOTS.forEach((k) => {
          const f = match.fielders[k];
          const t = getFormationTarget(k);
          if (f) {
            f.dive = damp(f.dive, 0, 8, dt);
            f.throwT = 0;
            f.idleMode = 'READY';
            steerActor(f, t.x, t.y, 7.2, 5.2, dt);
          }
        });

        match.ball.x = match.bowlerPos.x + 0.32;
        match.ball.y = match.bowlerPos.y + 0.15;
        match.ball.z = 1.25;
        if (match.phaseT > 2.45) {
          match.strikerPos.gloveTap = 0;
          match.nonStrikerPos.gloveTap = 0;
          match.phase = 'READY';
          match.phaseT = 0;
        }
      } else if (match.phase === 'READY') {
        match.bowlerPos.state = 'WALK_BACK';
        match.bowlerPos.z = damp(match.bowlerPos.z, 0, 10, dt);
        match.bowlerPos.torsoTwist = damp(match.bowlerPos.torsoTwist, 0, 7, dt);
        match.bowlerPos.tossProg =
          Math.sin(camDriftT * 3.8) > 0.55 ? Math.sin((camDriftT * 3.8 - 0.55) * 3) : 0;
        steerActor(match.bowlerPos, 0.68 * handSign, match.isSpin ? -16.4 : -20.2, 4.4, 5.2, dt);

        match.strikerPos.isLHB = handSign === -1;
        match.strikerPos.reachBat = 0;
        match.nonStrikerPos.reachBat = 0;
        steerActor(match.strikerPos, 0.42 * handSign, 9.8, 3.6, 4.8, dt);
        match.strikerPos.facing = dampAngle(match.strikerPos.facing, Math.PI, 9, dt);
        match.strikerPos.torsoTwist = damp(match.strikerPos.torsoTwist, -0.58 * handSign, 7, dt);
        match.strikerPos.tapPhase = camDriftT * 5.2;
        match.strikerPos.headYaw = Math.sin(camDriftT * 1.65) * 0.28;

        steerActor(match.nonStrikerPos, -1.7 * handSign, -9.8, 3.6, 4.8, dt);
        match.nonStrikerPos.facing = dampAngle(match.nonStrikerPos.facing, 0, 9, dt);
        match.nonStrikerPos.torsoTwist = damp(match.nonStrikerPos.torsoTwist, 0.35 * handSign, 7, dt);

        FIELDER_ONLY_SLOTS.forEach((k) => {
          const f = match.fielders[k];
          const t = getFormationTarget(k);
          if (f) {
            f.dive = damp(f.dive, 0, 7, dt);
            f.hopZ = damp(f.hopZ, 0, 10, dt);
            f.throwT = Math.max(0, f.throwT - dt * 3.2);
            f.torsoTwist = damp(f.torsoTwist, 0, 6, dt);
            f.idleTimer -= dt;
            if (f.idleTimer <= 0) {
              const modes: Array<'READY' | 'KNEES' | 'STRETCH'> = ['READY', 'KNEES', 'STRETCH'];
              f.idleMode = modes[Math.floor(Math.random() * modes.length)];
              f.idleTimer = 1.8 + Math.random() * 2.8;
            }
            const dist = steerActor(f, t.x, t.y, 4.8, 4.6, dt);
            f.latSpeed = dist > 0.2 && dist < 3.5 ? f.speed : 0;
            if (f.latSpeed > 0.25 && f.latSpeed < 4.5) {
              f.shufflePhase += f.latSpeed * dt * 2.0;
            }
            if (f.speed < 0.35) {
              f.facing = dampAngle(f.facing, Math.atan2(0 - f.x, 9 - f.y), 8, dt);
            }
          }
        });

        match.ball.x = match.bowlerPos.x + 0.35;
        match.ball.y = match.bowlerPos.y + 0.15;
        match.ball.z = 1.25 + Math.max(0, match.bowlerPos.tossProg) * 0.65;
        if (match.phaseT > 1.15) startNextDelivery();
      } else if (match.phase === 'RUN_UP') {
        const dur = match.isSpin ? 0.95 : 1.32;
        const p = Math.min(1, match.phaseT / dur);
        const eased = p * p * (1.85 - 0.85 * p);
        const startY = match.isSpin ? -16.0 : -21.2;
        const releaseY = match.outcome === 'NO_BALL' ? -9.05 : -10.55;
        match.bowlerPos.runProg = p;
        match.bowlerPos.tossProg = 0;
        const prevY = match.bowlerPos.y;
        match.bowlerPos.y = lerp(startY, releaseY, eased);
        match.bowlerPos.x =
          0.68 * match.bowlerOverSide -
          Math.sin(p * Math.PI) * (match.isSpin ? 0.08 : 0.24) * match.bowlerOverSide;
        match.bowlerPos.vy = (match.bowlerPos.y - prevY) / Math.max(0.008, dt);
        match.bowlerPos.speed = Math.abs(match.bowlerPos.vy);
        match.bowlerPos.phase += (match.isSpin ? 2.1 : 3.2 + p * 7.2) * dt * 1.48;
        match.bowlerPos.facing = dampAngle(match.bowlerPos.facing, 0, 12, dt);

        const a = clamp((p - 0.72) / 0.28, 0, 1);
        match.bowlerPos.actionProg = a;
        match.bowlerPos.z = !match.isSpin && p > 0.72 ? Math.sin(a * Math.PI) * 0.62 : 0;
        match.bowlerPos.torsoTwist = a > 0 ? Math.sin(a * Math.PI) * -0.52 * match.bowlerOverSide : 0;

        if (match.outcome === 'NO_BALL' && p > 0.84) {
          match.noBallLineTimer = 3.0;
        }
        if (p > 0.28 && match.phaseT - match.lastStepDustBowler > (match.isSpin ? 0.24 : 0.16)) {
          match.lastStepDustBowler = match.phaseT;
          match.dustPuffs.push({
            x: match.bowlerPos.x + (Math.random() - 0.5) * 0.2,
            y: match.bowlerPos.y,
            z: 0.04,
            r: 0.2,
            life: 0.55,
          });
        }

        steerActor(match.nonStrikerPos, -1.7 * handSign, -9.8 + p * 2.8, 3.8, 5.2, dt);
        match.nonStrikerPos.facing = dampAngle(match.nonStrikerPos.facing, 0, 10, dt);

        match.strikerPos.isLHB = handSign === -1;
        match.strikerPos.triggerStep = smoothstep(clamp((p - 0.65) / 0.35, 0, 1));
        match.strikerPos.x = lerp(0.42, 0.25, match.strikerPos.triggerStep) * handSign;
        match.strikerPos.facing = Math.PI;
        match.strikerPos.headYaw = damp(match.strikerPos.headYaw, 0, 8, dt);
        match.strikerPos.torsoTwist = damp(match.strikerPos.torsoTwist, -0.68 * handSign, 9, dt);
        match.strikerPos.speed = 0;

        const hopEnv = p > 0.82 ? Math.sin(((p - 0.82) / 0.18) * Math.PI) : 0;
        FIELDER_ONLY_SLOTS.forEach((k) => {
          const f = match.fielders[k];
          const t = getFormationTarget(k);
          if (f) {
            f.idleMode = 'READY';
            const dx = 0 - t.x;
            const dy = 9 - t.y;
            const dist = Math.hypot(dx, dy) || 1;
            const walkDist = Math.min(3.4, dist * 0.12) * p;
            steerActor(f, t.x + (dx / dist) * walkDist, t.y + (dy / dist) * walkDist, 3.6, 5.6, dt);
            f.facing = dampAngle(f.facing, Math.atan2(dx, dy), 10, dt);
            f.hopZ = hopEnv * 0.32;
          }
        });

        match.ball.x = match.bowlerPos.x + 0.36 * match.bowlerOverSide;
        match.ball.y = match.bowlerPos.y + Math.sin(a * Math.PI * 0.5) * 0.38;
        match.ball.z = 1.45 + a * 1.15 + match.bowlerPos.z;

        if (p >= 1) {
          match.phase = 'DELIVERY';
          match.phaseT = 0;
          addTurfMark(match.bowlerPos.x, releaseY, 'scuff', 0, 0.85);
          match.ball.x = 0.38 * match.bowlerOverSide;
          match.ball.y = releaseY + 0.2;
          match.ball.z = 2.48;

          const gDel = 18.0;
          const speedY = match.isSpin ? 21.0 : match.deliveryType === 'BOUNCER' ? 29.8 : 28.8;
          const T = (10.1 - match.ball.y) / speedY;
          const bounceFrac =
            match.deliveryType === 'BOUNCER'
              ? 0.45
              : match.deliveryType === 'FAST_IN'
              ? 0.82
              : match.isSpin
              ? 0.72
              : 0.67;
          const tb = T * bounceFrac;
          match.ball.vy = speedY;
          match.ball.vz = (0.14 - match.ball.z + 0.5 * gDel * tb * tb) / tb;

          if (match.outcome === 'WIDE') {
            match.ball.vx = match.wideSide * 4.25;
            match.swingAx = match.wideSide * 1.4;
            match.seamTurnVx = match.wideSide * 0.8;
          } else if (match.deliveryType === 'FAST_OUT') {
            match.ball.vx = -0.25 * handSign;
            match.swingAx = -1.65 * handSign;
            match.seamTurnVx = -0.5 * handSign;
          } else if (match.deliveryType === 'FAST_IN') {
            match.ball.vx = 0.35 * handSign;
            match.swingAx = 1.9 * handSign;
            match.seamTurnVx = 0.45 * handSign;
          } else if (match.deliveryType === 'LEG_SPIN') {
            match.ball.vx = -1.1 * handSign;
            match.swingAx = 0.6 * handSign;
            match.seamTurnVx = 2.6 * handSign;
          } else if (match.deliveryType === 'OFF_SPIN') {
            match.ball.vx = 0.8 * handSign;
            match.swingAx = -0.4 * handSign;
            match.seamTurnVx = -2.4 * handSign;
          } else {
            match.ball.vx =
              (match.outcome === 'LBW' ? -0.4 : -0.2 + (Math.random() - 0.5) * 0.3) * handSign;
            match.swingAx = (Math.random() - 0.5) * 1.2;
            match.seamTurnVx = (Math.random() - 0.5) * 0.6;
          }
          match.ball.spin = 1;
        }
      } else if (match.phase === 'DELIVERY') {
        match.bowlerPos.actionProg = Math.min(2.1, 1 + match.phaseT * 2.5);
        match.bowlerPos.z = damp(match.bowlerPos.z, 0, 12, dt);
        match.bowlerPos.torsoTwist = damp(
          match.bowlerPos.torsoTwist,
          0.38 * match.bowlerOverSide,
          10,
          dt
        );
        match.bowlerPos.vy *= Math.exp(-3.4 * dt);
        match.bowlerPos.y += match.bowlerPos.vy * dt;
        match.bowlerPos.x += 0.4 * match.bowlerOverSide * dt;
        match.bowlerPos.speed = Math.abs(match.bowlerPos.vy);
        match.bowlerPos.phase += match.bowlerPos.speed * dt * 1.1;

        stepBallPhysics(dt, 'DELIVERY');
        match.ball.trail.push({ x: match.ball.x, y: match.ball.y, z: match.ball.z });
        if (match.ball.trail.length > 11) match.ball.trail.shift();

        match.strikerPos.shotType =
          match.outcome === 'WIDE' || match.outcome === 'BYE' ? 'NONE' : 'WINDUP';
        match.batSwing =
          match.outcome === 'WIDE' || match.outcome === 'BYE'
            ? 0
            : clamp((-0.28 * (match.ball.y + 10)) / 20, -0.38, 0);

        if (match.ball.y >= 10.1) {
          const out = match.outcome;
          match.phase = 'SHOT';
          match.phaseT = 0;
          match.wkPos.gloveSnap = 1.0;

          if (out === 'WIDE') {
            match.batSwing = 0;
            match.strikerPos.shotType = 'NONE';
            match.ball.vx = match.wideSide * 1.8;
            match.ball.vy = 11.4;
            match.ball.vz = 1.2;
            commitOutcomeResult('WIDE');
          } else if (out === 'NO_BALL') {
            match.batSwing = 1.0;
            match.strikerPos.shotType = 'FOUR';
            match.strikerPos.torsoTwist = 0.62 * handSign;
            playBatCrack(0.96, 'sweet');
            const v = pickShotVector('NO_BALL', handSign, match.ball.x, match.ball.y);
            match.ball.vx = v.dx * 30;
            match.ball.vy = v.dy * 30;
            match.ball.vz = 4.6;
            const pick = pickChaserAndBackup(v.tx * 0.55, v.ty * 0.55);
            match.chaserKey = pick.chaser;
            match.backupKey = pick.backup;
            commitOutcomeResult('NO_BALL');
          } else if (out === 'FOUR') {
            match.batSwing = 1.0;
            match.strikerPos.shotType = 'FOUR';
            match.strikerPos.torsoTwist = 0.72 * handSign;
            playBatCrack(1.18, 'sweet');
            const v = pickShotVector('FOUR', handSign, match.ball.x, match.ball.y);
            const saveChance = Math.random() < 0.3;
            const spd = saveChance
              ? clamp(v.dist * 0.72 + 8, 32, 39.5)
              : clamp(v.dist * 0.9 + 9.5, 36, 48);
            match.ball.vx = v.dx * spd;
            match.ball.vy = v.dy * spd;
            match.ball.vz = saveChance ? 2.6 : 3.2;
            const pick = pickChaserAndBackup(v.tx * 0.85, v.ty * 0.85);
            match.chaserKey = pick.chaser;
            match.backupKey = pick.backup;
            if (saveChance) {
              match.chaseSavePending = true;
              match.ledFlashText = 'CHASING TO THE ROPE...';
              match.ledFlashTimer = 1.8;
            } else {
              commitOutcomeResult('FOUR');
            }
          } else if (out === 'SIX') {
            match.batSwing = 1.0;
            match.strikerPos.shotType = 'SIX';
            match.strikerPos.torsoTwist = 0.92 * handSign;
            playBatCrack(1.45, 'sweet');
            const v = pickShotVector('SIX', handSign, match.ball.x, match.ball.y);
            const T = 1.55;
            match.ball.vx = ((v.tx - match.ball.x) / T) * 1.06;
            match.ball.vy = ((v.ty - match.ball.y) / T) * 1.06;
            match.ball.vz = (0.2 - match.ball.z + 0.5 * 17.5 * T * T) / T;
            const pick = pickChaserAndBackup(v.tx * 0.82, v.ty * 0.82);
            match.chaserKey = pick.chaser;
            match.backupKey = pick.backup;
            commitOutcomeResult('SIX');
          } else if (out === 'CATCH_OUT') {
            match.batSwing = 1.0;
            match.strikerPos.shotType = 'SIX';
            match.strikerPos.torsoTwist = 0.65 * handSign;
            playBatCrack(0.88, 'sweet');
            const key = FIELDER_ONLY_SLOTS[Math.floor(Math.random() * FIELDER_ONLY_SLOTS.length)];
            const fPos = getFormationTarget(key);
            const tx = clamp(fPos.x + (Math.random() - 0.5) * 4.2, -41, 41);
            const ty = clamp(fPos.y + (Math.random() - 0.5) * 4.2, -41, 41);
            const T = Math.hypot(tx, ty) > 25 ? 1.48 : 1.15;
            match.caughtByKey = key;
            match.chaserKey = key;
            match.backupKey = pickChaserAndBackup(tx, ty, key).chaser;
            match.catchTarget = { x: tx, y: ty };
            match.catchFlightT = T;
            match.catchDone = false;
            match.ball.vx = (tx - match.ball.x) / T;
            match.ball.vy = (ty - match.ball.y) / T;
            match.ball.vz = (1.4 - match.ball.z + 0.5 * 17.5 * T * T) / T;
            match.ledFlashText = 'UP IN THE AIR...';
            match.ledFlashTimer = T;
          } else if (out === 'BOWLED') {
            match.batSwing = 1.0;
            match.strikerPos.shotType = 'WICKET';
            match.strikerPos.torsoTwist = 0.25 * handSign;
            match.ball.vx = (0 - match.ball.x) * 4.2;
            match.ball.vy = 14.5;
            match.ball.vz = 1.6;
            match.bowledPending = true;
          } else if (out === 'LBW') {
            match.batSwing = 0.9;
            match.strikerPos.shotType = 'WICKET';
            match.strikerPos.torsoTwist = 0.1 * handSign;
            playBatCrack(0.55, 'pad');
            match.ball.vx = -2.2 * handSign;
            match.ball.vy = -2.4;
            match.ball.vz = 2.0;
            match.dustPuffs.push({
              x: match.strikerPos.x,
              y: match.strikerPos.y,
              z: 0.35,
              r: 0.34,
              life: 0.85,
            });
            commitOutcomeResult('LBW');
          } else if (out === 'RUN_OUT') {
            const infieldKeys = ['MID_OFF', 'MID_ON', 'COVER', 'POINT', 'SQ_LEG'];
            const rKey = infieldKeys[Math.floor(Math.random() * infieldKeys.length)];
            const rt = getFormationTarget(rKey);
            const rDist = Math.hypot(rt.x - match.ball.x, rt.y - match.ball.y) || 1;
            match.batSwing = 1.0;
            match.strikerPos.shotType = 'DOT';
            playBatCrack(0.72, 'soft');
            match.ball.vx = ((rt.x - match.ball.x) / rDist) * 20;
            match.ball.vy = ((rt.y - match.ball.y) / rDist) * 20;
            match.ball.vz = 1.6;
            match.chaserKey = rKey;
            match.backupKey = pickChaserAndBackup(rt.x, rt.y, rKey).chaser;
            match.runOutThrown = false;
            match.runOutDone = false;
            match.ledFlashText = 'DIRECT THROW...';
            match.ledFlashTimer = 1.5;
          } else if (out === '1' || out === '2' || out === '3') {
            match.batSwing = 1.0;
            match.strikerPos.shotType = 'FOUR';
            match.strikerPos.torsoTwist = 0.6 * handSign;
            playBatCrack(out === '3' ? 1.05 : 0.82, out === '3' ? 'sweet' : 'soft');
            const v = pickShotVector(out, handSign, match.ball.x, match.ball.y);
            const spd = out === '3' ? 32 : out === '2' ? 24.5 : 19.5;
            match.ball.vx = v.dx * spd;
            match.ball.vy = v.dy * spd;
            match.ball.vz = out === '3' ? 3.8 : out === '2' ? 2.5 : 1.7;
            match.returnTarget = out === '3' ? 'WK' : Math.random() < 0.55 ? 'WK' : 'BOWLER';
            const pick = pickChaserAndBackup(v.tx, v.ty);
            match.chaserKey = pick.chaser;
            match.backupKey = pick.backup;
            commitOutcomeResult(out);
          } else if (out === 'BYE') {
            match.batSwing = 0.85;
            match.strikerPos.shotType = 'WICKET';
            const v = pickShotVector('BYE', handSign, match.ball.x, match.ball.y);
            match.ball.vx = v.dx * 15;
            match.ball.vy = Math.abs(v.dy) * 14;
            match.ball.vz = 1.4;
            const pick = pickChaserAndBackup(match.ball.x + match.ball.vx * 0.6, 22);
            match.chaserKey = pick.chaser;
            match.backupKey = pick.backup;
            match.returnTarget = 'WK';
            commitOutcomeResult('BYE');
          } else if (out === 'LEG_BYE') {
            match.batSwing = 0.75;
            match.strikerPos.shotType = 'DOT';
            playBatCrack(0.5, 'pad');
            const v = pickShotVector('LEG_BYE', handSign, match.ball.x, match.ball.y);
            match.ball.vx = v.dx * 16.5;
            match.ball.vy = v.dy * 16.5;
            match.ball.vz = 1.5;
            const pick = pickChaserAndBackup(v.tx, v.ty);
            match.chaserKey = pick.chaser;
            match.backupKey = pick.backup;
            match.returnTarget = 'WK';
            commitOutcomeResult('LEG_BYE');
          } else {
            match.batSwing = 1.0;
            match.strikerPos.shotType = 'DOT';
            match.strikerPos.torsoTwist = 0.25 * handSign;
            playBatCrack(0.48, 'soft');
            const v = pickShotVector('DOT', handSign, match.ball.x, match.ball.y);
            match.ball.vx = v.dx * 15.2;
            match.ball.vy = v.dy * 15.2;
            match.ball.vz = 1.2;
            const pick = pickChaserAndBackup(v.tx, v.ty);
            match.chaserKey = pick.chaser;
            match.backupKey = pick.backup;
            match.returnTarget = 'BOWLER';
            commitOutcomeResult('DOT');
          }

          if (!['BOWLED', 'DOT', 'WIDE', 'BYE'].includes(out)) {
            match.dustPuffs.push({ x: match.ball.x, y: match.ball.y, z: 0.4, r: 0.26, life: 0.55 });
          }
        }
      } else if (match.phase === 'SHOT') {
        match.batSwing = Math.max(0, match.batSwing - dt * 2.2);
        match.strikerPos.torsoTwist = damp(match.strikerPos.torsoTwist, 0, 5, dt);
        match.bowlerPos.torsoTwist = damp(match.bowlerPos.torsoTwist, 0, 5, dt);
        match.bowlerPos.vy *= Math.exp(-4.6 * dt);
        match.bowlerPos.y += match.bowlerPos.vy * dt;
        match.bowlerPos.speed = Math.abs(match.bowlerPos.vy);
        match.bowlerPos.phase += match.bowlerPos.speed * dt * 0.9;

        if (match.bowledPending && match.ball.y >= STUMP_Y - 0.15) {
          match.bowledPending = false;
          match.ball.vx = 0.7;
          match.ball.vy = 6.2;
          match.ball.vz = 1.8;
          commitOutcomeResult('BOWLED');
        }

        const rNow = Math.hypot(match.ball.x, match.ball.y);
        if (match.outcome === 'FOUR' && !match.ropeThumped && rNow >= BOUND_R - 0.75) {
          match.ropeThumped = true;
          playRopeThump();
          if (match.chaseSavePending && !match.outcomeCommitted) {
            match.chaseSavePending = false;
            commitOutcomeResult('FOUR');
          }
        }

        if (match.outcome === 'CATCH_OUT' && match.caughtByKey && match.fielders[match.caughtByKey]) {
          const cf = match.fielders[match.caughtByKey];
          if (!match.catchDone) {
            steerActor(cf, match.catchTarget.x, match.catchTarget.y, 12.2, 13.0, dt);
            match.ball.x += match.ball.vx * dt;
            match.ball.y += match.ball.vy * dt;
            match.ball.z += match.ball.vz * dt;
            match.ball.vz -= 17.5 * dt;
            match.ball.spin += dt * 18;
            match.ball.trail.push({ x: match.ball.x, y: match.ball.y, z: match.ball.z });
            if (match.ball.trail.length > 16) match.ball.trail.shift();

            const rem = match.catchFlightT - match.phaseT;
            if (rem < 0.34 && rem > 0) {
              cf.hopZ = Math.sin(((0.34 - rem) / 0.34) * Math.PI) * 0.85;
            }
            if (match.phaseT >= match.catchFlightT - 0.04 || (match.phaseT > 0.55 && match.ball.z <= 1.6)) {
              match.catchDone = true;
              cf.catchFlash = 1.0;
              match.ball.vx = 0;
              match.ball.vy = 0;
              match.ball.vz = 0;
              match.ball.z = 1.4;
              match.ball.x = cf.x;
              match.ball.y = cf.y;
              addImpactRing(cf.x, cf.y, 1.2, 'rgba(245,184,46,0.95)', 3.2, 0.45);
              spawnGrassSpray(cf.x, cf.y, 8, '#f5b82e');
              commitOutcomeResult('CATCH_OUT');
            }
          } else {
            cf.speed *= Math.exp(-9 * dt);
            cf.hopZ = damp(cf.hopZ, 0, 12, dt);
            match.ball.x = cf.x + 0.3;
            match.ball.y = cf.y;
            match.ball.z = 1.4 + cf.hopZ;
            FIELDER_ONLY_SLOTS.forEach((k) => {
              if (k === match.caughtByKey) return;
              const f = match.fielders[k];
              if (f && Math.hypot(f.x - cf.x, f.y - cf.y) > 4.2) {
                steerActor(f, cf.x, cf.y, 5.2, 4.5, dt);
              }
            });
          }
        } else if (match.outcome === 'WIDE') {
          if (match.ball.y >= match.wkPos.y - 0.3) {
            if (match.ball.vy > 0) {
              match.wkPos.gloveSnap = 1.0;
              playCatchThud(0.85);
              addImpactRing(match.wkPos.x, match.wkPos.y - 0.3, 1.0, 'rgba(255,255,255,0.75)', 1.7, 0.3);
            }
            match.ball.vx = 0;
            match.ball.vy = 0;
            match.ball.vz = 0;
            match.ball.x = match.wkPos.x;
            match.ball.y = match.wkPos.y - 0.35;
            match.ball.z = 1.05;
          } else {
            stepBallPhysics(dt, 'SHOT');
          }
        } else if (match.returnCaught) {
          const recv = match.returnTarget === 'BOWLER' ? match.bowlerPos : match.wkPos;
          match.ball.x = recv.x;
          match.ball.y = recv.y + (match.returnTarget === 'WK' ? -0.35 : 0.25);
          match.ball.z = 1.15;
          match.ball.vx = 0;
          match.ball.vy = 0;
          match.ball.vz = 0;
          match.ball.trail = [];
        } else {
          stepBallPhysics(dt, 'SHOT');
          match.ball.trail.push({ x: match.ball.x, y: match.ball.y, z: match.ball.z });
          if (match.ball.trail.length > 16) match.ball.trail.shift();

          if (
            match.relayActive &&
            match.relayStage === 1 &&
            match.backupKey &&
            match.fielders[match.backupKey]
          ) {
            const rf = match.fielders[match.backupKey];
            const dCut = Math.hypot(match.ball.x - rf.x, match.ball.y - rf.y);
            if (dCut < 2.2 && match.ball.z < 2.8 && match.phaseT > 0.2) {
              match.relayStage = 2;
              rf.throwT = 1.0;
              rf.torsoTwist = -0.62;
              playCatchThud(0.95);
              addImpactRing(rf.x, rf.y, 1.0, 'rgba(47,211,150,0.85)', 1.9, 0.3);
              const recv = match.returnTarget === 'BOWLER' ? match.bowlerPos : match.wkPos;
              rf.facing = dampAngle(rf.facing, Math.atan2(recv.x - rf.x, recv.y - rf.y), 20, dt);
              const dist = Math.hypot(recv.x - rf.x, recv.y - rf.y);
              const T = clamp(dist / 38, 0.3, 0.72);
              match.ball.x = rf.x;
              match.ball.y = rf.y;
              match.ball.z = 1.3;
              match.ball.vx = (recv.x - rf.x) / T;
              match.ball.vy = (recv.y - rf.y) / T;
              match.ball.vz = (1.1 - 1.3 + 0.5 * 17.5 * T * T) / T;
              match.returnThrown = true;
            }
          } else if (match.returnThrown && !match.returnCaught) {
            const recv = match.returnTarget === 'BOWLER' ? match.bowlerPos : match.wkPos;
            const distRecv = Math.hypot(match.ball.x - recv.x, match.ball.y - recv.y);
            if (distRecv < 1.9 && match.ball.z < 2.6) {
              match.returnCaught = true;
              playCatchThud(0.8);
              if (match.returnTarget === 'WK') match.wkPos.gloveSnap = 1.0;
              addImpactRing(recv.x, recv.y, 1.0, 'rgba(255,255,255,0.75)', 1.7, 0.3);
            }
          }
        }

        if (['1', '2', '3', 'BYE', 'LEG_BYE', 'RUN_OUT'].includes(match.outcome) || match.chaseSavePending) {
          const isSingleLike = ['1', 'BYE', 'LEG_BYE', 'RUN_OUT'].includes(match.outcome);
          const totalDur =
            match.outcome === '3' || match.chaseSavePending
              ? 2.45
              : match.outcome === '2'
              ? 2.15
              : 1.38;
          const u = clamp(match.phaseT / totalDur, 0, 1);
          let targetSY: number;
          let targetNY: number;
          if (isSingleLike) {
            targetSY = lerp(9.8, match.outcome === 'RUN_OUT' ? -7.2 : -9.8, smoothstep(u));
            targetNY = lerp(-7.2, 9.8, smoothstep(u));
            match.strikerPos.reachBat = u > 0.72 ? (u - 0.72) / 0.28 : 0;
            match.nonStrikerPos.reachBat = u > 0.78 ? (u - 0.78) / 0.22 : 0;
          } else if (match.outcome === '2') {
            const leg = u < 0.5 ? smoothstep(u * 2) : smoothstep((1 - u) * 2);
            targetSY = lerp(9.8, -9.8, leg);
            targetNY = lerp(-7.2, 9.8, leg);
            match.strikerPos.reachBat = (u > 0.38 && u < 0.52) || u > 0.85 ? 1 : 0;
          } else {
            const leg =
              u < 0.33
                ? smoothstep(u * 3)
                : u < 0.66
                ? smoothstep((0.66 - u) * 3)
                : smoothstep((u - 0.66) * 3);
            targetSY = lerp(9.8, -9.8, leg);
            targetNY = lerp(-7.2, 9.8, leg);
            match.strikerPos.reachBat = u > 0.82 ? 1 : 0;
          }
          steerActor(match.strikerPos, 0.92 * handSign, targetSY, 9.4, 15, dt);
          steerActor(match.nonStrikerPos, -1.25 * handSign, targetNY, 9.4, 15, dt);
          if (match.phaseT - match.lastStepDustStriker > 0.18) {
            match.lastStepDustStriker = match.phaseT;
            match.dustPuffs.push({
              x: match.strikerPos.x,
              y: match.strikerPos.y,
              z: 0.04,
              r: 0.16,
              life: 0.5,
            });
          }
        }

        if (match.returnTarget === 'BOWLER' || match.relayActive) {
          steerActor(match.bowlerPos, 0.0, -STUMP_Y - 1.15, 5.8, 6.2, dt);
          match.bowlerPos.facing = dampAngle(
            match.bowlerPos.facing,
            Math.atan2(match.ball.x - match.bowlerPos.x, match.ball.y - match.bowlerPos.y),
            10,
            dt
          );
        }

        if (match.outcome === 'RUN_OUT' && match.chaserKey && match.fielders[match.chaserKey]) {
          const rf = match.fielders[match.chaserKey];
          if (!match.runOutThrown) {
            const d = steerActor(rf, match.ball.x, match.ball.y, 12.6, 12.5, dt);
            if (d < 2.0 || match.phaseT > 0.62) {
              match.runOutThrown = true;
              rf.throwT = 1.0;
              rf.torsoTwist = -0.65;
              rf.facing = dampAngle(rf.facing, Math.atan2(0 - rf.x, -STUMP_Y - rf.y), 20, dt);
              match.ball.x = rf.x;
              match.ball.y = rf.y;
              match.ball.z = 1.3;
              const T = 0.4;
              match.ball.vx = (0 - rf.x) / T;
              match.ball.vy = (-STUMP_Y - rf.y) / T;
              match.ball.vz = (0.72 - 1.3 + 0.5 * 17.5 * T * T) / T;
            }
          } else if (!match.runOutDone) {
            rf.throwT = Math.max(0, rf.throwT - dt * 2.5);
            if (Math.hypot(match.ball.x, match.ball.y + STUMP_Y) < 1.5 || match.phaseT > 1.32) {
              match.runOutDone = true;
              commitOutcomeResult('RUN_OUT');
            }
          }
        } else if (
          !['CATCH_OUT', 'BOWLED', 'LBW', 'WIDE', 'SIX'].includes(match.outcome) &&
          match.chaserKey &&
          match.fielders[match.chaserKey]
        ) {
          const f = match.fielders[match.chaserKey];
          if (!match.fielded && !match.returnThrown) {
            const lead = predictBallPoint(0.28);
            const dBall = Math.hypot(match.ball.x - f.x, match.ball.y - f.y);
            const chaseSpd = match.chaseSavePending ? 13.8 : 12.0;
            const d = steerActor(f, lead.x, lead.y, chaseSpd, match.chaseSavePending ? 13.5 : 10.5, dt);

            if (dBall < 3.6 && f.speed > 5.0 && (match.outcome !== 'FOUR' || match.chaseSavePending)) {
              if (f.dive < 0.25) playTurfSlide();
              f.dive = damp(f.dive, 0.96, 12, dt);
              if (Math.random() < 0.42) {
                spawnGrassSpray(f.x, f.y, 2, '#34d399');
                addTurfMark(f.x, f.y, 'skid', f.facing, 1.35);
              }
            }

            if (match.chaseSavePending && dBall < 2.85 && rNow >= BOUND_R - 6.8 && rNow < BOUND_R - 0.55) {
              match.chaseSavePending = false;
              match.outcome = Math.random() < 0.55 ? '3' : '2';
              match.returnTarget = 'WK';
              match.fielded = true;
              f.dive = 1.0;
              f.throwT = 1.0;
              f.torsoTwist = -0.68;
              match.ball.x = f.x;
              match.ball.y = f.y;
              match.ball.z = 1.15;
              match.ball.vx = 0;
              match.ball.vy = 0;
              match.ball.vz = 0;
              playTurfSlide();
              playCatchThud(1.1);
              spawnGrassSpray(f.x, f.y, 12, '#34d399');
              addImpactRing(f.x, f.y, 0.6, 'rgba(47,211,150,0.95)', 3.0, 0.45);
              commitOutcomeResult(match.outcome);
              match.ledFlashText = `DIVING SAVE! • KEPT TO ${match.outcome}`;
              match.ledFlashTimer = 2.6;
              showToastMsg(`BRILLIANT SAVE! • Pulled Back for ${match.outcome}`, 'emerald');
            } else if ((dBall < 1.7 && match.ball.z < 2.2) || (match.outcome !== 'FOUR' && match.phaseT > 1.45 && d < 2.2)) {
              match.fielded = true;
              f.dive = damp(f.dive, 0, 10, dt);
              f.throwT = 1.0;
              f.torsoTwist = -0.68;
              playCatchThud(0.75);
              match.ball.x = f.x;
              match.ball.y = f.y;
              match.ball.z = 1.25;
              match.ball.vx = 0;
              match.ball.vy = 0;
              match.ball.vz = 0;
              addImpactRing(f.x, f.y, 0.8, 'rgba(255,255,255,0.6)', 1.5, 0.25);
            }
          } else if (match.fielded && !match.returnThrown && !match.relayActive) {
            f.speed *= Math.exp(-9 * dt);
            f.dive = damp(f.dive, 0, 10, dt);
            const recv = match.returnTarget === 'BOWLER' ? match.bowlerPos : match.wkPos;
            const deepDist = Math.hypot(f.x - recv.x, f.y - recv.y);
            const useRelay =
              deepDist > 26.5 &&
              match.backupKey &&
              match.backupKey !== match.chaserKey &&
              match.fielders[match.backupKey];
            const tgtR = useRelay && match.backupKey ? match.fielders[match.backupKey] : recv;
            const aimAng = Math.atan2(tgtR.x - f.x, tgtR.y - f.y);
            f.facing = dampAngle(f.facing, aimAng, 16, dt);
            f.torsoTwist = damp(f.torsoTwist, 0.55, 14, dt);
            f.throwT -= dt * 3.0;
            match.ball.x = f.x;
            match.ball.y = f.y;
            match.ball.z = 1.3;
            if (f.throwT <= 0.45) {
              const dist = Math.hypot(tgtR.x - f.x, tgtR.y - f.y);
              const T = clamp(dist / 36, 0.32, 0.72);
              match.ball.vx = (tgtR.x - f.x) / T;
              match.ball.vy = (tgtR.y - f.y) / T;
              match.ball.vz = (1.1 - 1.3 + 0.5 * 17.5 * T * T) / T;
              if (useRelay) {
                match.relayActive = true;
                match.relayStage = 1;
              } else {
                match.returnThrown = true;
              }
            }
          } else {
            f.throwT = Math.max(0, f.throwT - dt * 2.5);
            f.torsoTwist = damp(f.torsoTwist, 0, 7, dt);
            f.speed *= Math.exp(-6 * dt);
          }
        } else if (match.outcome === 'SIX' && match.chaserKey && match.fielders[match.chaserKey]) {
          const lf = match.fielders[match.chaserKey];
          steerActor(lf, clamp(match.ball.x * 0.8, -42, 42), clamp(match.ball.y * 0.8, -42, 42), 7.5, 6.0, dt);
        }

        if (match.backupKey && match.fielders[match.backupKey] && match.outcome !== 'CATCH_OUT') {
          const bf = match.fielders[match.backupKey];
          if (match.relayActive && match.relayStage === 1) {
            bf.facing = dampAngle(bf.facing, Math.atan2(match.ball.x - bf.x, match.ball.y - bf.y), 14, dt);
            bf.speed *= Math.exp(-6 * dt);
          } else if (match.relayActive && match.relayStage === 2) {
            bf.throwT = Math.max(0, bf.throwT - dt * 2.5);
            bf.torsoTwist = damp(bf.torsoTwist, 0, 7, dt);
          } else {
            const recv = match.returnTarget === 'BOWLER' ? match.bowlerPos : match.wkPos;
            const btx =
              match.chaserKey && match.fielders[match.chaserKey] && Math.hypot(match.ball.x, match.ball.y) > 22
                ? lerp(match.ball.x, recv.x, 0.5)
                : clamp(match.ball.x * 0.72, -38, 38);
            const bty =
              match.chaserKey && match.fielders[match.chaserKey] && Math.hypot(match.ball.x, match.ball.y) > 22
                ? lerp(match.ball.y, recv.y, 0.5)
                : clamp(match.ball.y * 0.72, -38, 38);
            if (Math.hypot(bf.x - btx, bf.y - bty) > 4.5) {
              steerActor(bf, btx, bty, 6.6, 5.2, dt);
            } else {
              bf.facing = dampAngle(bf.facing, Math.atan2(match.ball.x - bf.x, match.ball.y - bf.y), 10, dt);
              bf.speed *= Math.exp(-6 * dt);
            }
          }
        }

        FIELDER_ONLY_SLOTS.forEach((k) => {
          if (k === match.chaserKey || k === match.backupKey) return;
          const f = match.fielders[k];
          if (!f) return;
          if (['BOWLED', 'LBW', 'RUN_OUT'].includes(match.outcome)) {
            const cx = match.outcome === 'RUN_OUT' ? 0 : match.bowlerPos.x;
            const cy = match.outcome === 'RUN_OUT' ? -STUMP_Y : match.bowlerPos.y;
            if (Math.hypot(f.x - cx, f.y - cy) > 6.5) steerActor(f, cx, cy, 4.4, 4.0, dt);
          } else {
            f.facing = dampAngle(f.facing, Math.atan2(match.ball.x - f.x, match.ball.y - f.y), 8, dt);
            f.speed *= Math.exp(-6 * dt);
          }
        });

        const endDur =
          match.relayActive || match.outcome === '3' ? 3.2 : match.outcome === 'FOUR' ? 2.65 : 2.55;
        if (match.phaseT > endDur) {
          if (!match.outcomeCommitted) commitOutcomeResult(match.outcome);
          if (['1', '3', 'BYE', 'LEG_BYE'].includes(match.outcome)) {
            const tmp = assignmentsRef.current.STRIKER;
            assignmentsRef.current.STRIKER = assignmentsRef.current.NON_STRIKER;
            assignmentsRef.current.NON_STRIKER = tmp;
          } else if (['BOWLED', 'CATCH_OUT', 'LBW', 'RUN_OUT'].includes(match.outcome)) {
            applyFormation('ATTACKING');
          }

          // Randomly change fielders, bowler, WK & the male 2nd batsman after each ball while keeping Vikas Yadav fixed
          assignmentsRef.current = rotateGroundPlayersRandomly(
            rosterRef.current,
            assignmentsRef.current,
            getProtectedIds(),
            5
          );

          if (match.balls > 0 && match.balls % 6 === 0 && !['WIDE', 'NO_BALL'].includes(match.outcome)) {
            const tmp = assignmentsRef.current.STRIKER;
            assignmentsRef.current.STRIKER = assignmentsRef.current.NON_STRIKER;
            assignmentsRef.current.NON_STRIKER = tmp;
            const nextForm = FORMATION_KEYS[(FORMATION_KEYS.indexOf(match.formation) + 1) % FORMATION_KEYS.length];
            applyFormation(nextForm);
            const newBwl = getAssignedPlayer('BOWLER');
            showToastMsg(`END OF OVER ${Math.floor(match.balls / 6)} • ${newBwl ? newBwl.name : 'New Bowler'} on`, 'brand');
            match.ledFlashText = `OVER ${Math.floor(match.balls / 6)} COMPLETE`;
            match.ledFlashTimer = 2.4;
            match.phase = 'OVER_CHANGE';
            match.phaseT = 0;
          } else {
            match.phase = 'READY';
            match.phaseT = 0;
          }
        }
      }
    };

    const traceEllipsePath = (rx: number, ry: number, z: number, reverse = false) => {
      const segs = 84;
      for (let i = 0; i <= segs; i += 1) {
        const t = reverse ? (segs - i) / segs : i / segs;
        const a = t * Math.PI * 2;
        const p = project(Math.cos(a) * rx, Math.sin(a) * ry, z);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
    };

    const drawEllipseWorld = (
      rx: number,
      ry: number,
      z: number,
      fillStyle: string | null,
      strokeStyle: string | null,
      lineWidth = 1.5,
      dash: number[] | null = null
    ) => {
      ctx.save();
      ctx.beginPath();
      traceEllipsePath(rx, ry, z, false);
      if (fillStyle) {
        ctx.fillStyle = fillStyle;
        ctx.fill();
      }
      if (strokeStyle) {
        if (dash) ctx.setLineDash(dash);
        ctx.strokeStyle = strokeStyle;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawRingWorld = (
      rxOuter: number,
      ryOuter: number,
      zOuter: number,
      rxInner: number,
      ryInner: number,
      zInner: number,
      fillStyle: string
    ) => {
      ctx.save();
      ctx.beginPath();
      traceEllipsePath(rxOuter, ryOuter, zOuter, false);
      traceEllipsePath(rxInner, ryInner, zInner, true);
      ctx.fillStyle = fillStyle;
      ctx.fill('evenodd');
      ctx.restore();
    };

    const drawFieldingCircleWorld = (
      radius: number,
      stumpY: number,
      strokeStyle: string,
      lineWidth = 1.35,
      dash: number[] = [6, 8]
    ) => {
      const segs = 36;
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i <= segs; i += 1) {
        const a = (i / segs) * Math.PI;
        const p = project(Math.cos(a) * radius, stumpY + Math.sin(a) * radius, 0);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      for (let i = 0; i <= segs; i += 1) {
        const a = Math.PI + (i / segs) * Math.PI;
        const p = project(Math.cos(a) * radius, -stumpY + Math.sin(a) * radius, 0);
        ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
      ctx.setLineDash(dash);
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
      ctx.restore();
    };

    const drawSpectatorSprite = (sp: Spectator, dark: boolean) => {
      const hop =
        sp.reactAmt > 0.1 && sp.reactStyle !== 'DISMAY' && sp.reactStyle !== 'CLAP'
          ? Math.max(0, Math.sin(camDriftT * 9.5 + sp.seed)) * 0.24 * sp.reactAmt
          : 0;
      const swayX = Math.sin(camDriftT * 1.15 + sp.seed) * 0.08;
      const swayY = Math.cos(camDriftT * 0.95 + sp.seed) * 0.08;
      const s = camState.scale * (1 + hop * 0.012);
      const px = cw * 0.5 + (sp.x + swayX - camState.cx) * s + camState.ox;
      const py = ch * camState.sy + (sp.y + swayY - camState.cy) * s - hop * camState.scale * 0.19 + camState.oy;
      if (px < -24 || px > cw + 24 || py < -24 || py > ch + 24) return;

      const r = Math.max(2.9, s * 0.56 * sp.scale);
      const duckScale = sp.duckAmt > 0.01 ? 1 - sp.duckAmt * 0.22 : 1;
      const baseAlpha = (dark ? 0.38 : 0.44) * sp.fadeMult;
      const reactBoost = sp.reactStyle === 'DISMAY' ? -0.02 : sp.reactAmt * 0.24;
      const alpha = clamp(baseAlpha + reactBoost, 0.14, 0.74);

      ctx.save();
      ctx.globalAlpha = alpha;

      ctx.fillStyle = dark ? 'rgba(0,0,0,0.46)' : 'rgba(8,36,20,0.36)';
      ctx.beginPath();
      ctx.ellipse(px + r * 0.26, py + r * 0.32, r * 0.98, r * 0.62, 0.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.translate(px, py);
      ctx.rotate(Math.PI - sp.facing);
      if (duckScale !== 1) ctx.scale(duckScale, duckScale);

      const shW = r * 1.98;
      const shD = r * 0.94;

      const armWave = Math.sin(camDriftT * 10.5 + sp.seed);
      if (sp.reactAmt > 0.08 && sp.reactStyle !== 'NONE') {
        ctx.strokeStyle = sp.shirtColor;
        ctx.lineWidth = Math.max(1.6, r * 0.34);
        ctx.lineCap = 'round';
        if (sp.reactStyle === 'BOTH_ARMS') {
          ctx.beginPath();
          ctx.moveTo(-shW * 0.42, 0);
          ctx.lineTo(-shW * 0.68, -r * (0.95 + 0.28 * armWave) * sp.reactAmt);
          ctx.moveTo(shW * 0.42, 0);
          ctx.lineTo(shW * 0.68, -r * (0.95 - 0.28 * armWave) * sp.reactAmt);
          ctx.stroke();
        } else if (sp.reactStyle === 'ONE_ARM') {
          ctx.beginPath();
          ctx.moveTo(shW * 0.42, 0);
          ctx.lineTo(shW * 0.62, -r * (1.05 + 0.25 * armWave) * sp.reactAmt);
          ctx.stroke();
        } else if (sp.reactStyle === 'CLAP') {
          const clapX = Math.abs(Math.sin(camDriftT * 14 + sp.seed)) * r * 0.28;
          ctx.beginPath();
          ctx.moveTo(-shW * 0.42, 0);
          ctx.lineTo(-clapX - r * 0.08, -r * 0.72);
          ctx.moveTo(shW * 0.42, 0);
          ctx.lineTo(clapX + r * 0.08, -r * 0.72);
          ctx.stroke();
        } else if (sp.reactStyle === 'DISMAY') {
          ctx.beginPath();
          ctx.moveTo(-shW * 0.42, 0);
          ctx.lineTo(-r * 0.38, -r * 0.25);
          ctx.moveTo(shW * 0.42, 0);
          ctx.lineTo(r * 0.38, -r * 0.25);
          ctx.stroke();
        } else if (sp.reactStyle === 'FLAG') {
          const fx = shW * 0.62;
          const fy = -r * (1.05 + 0.16 * armWave);
          ctx.beginPath();
          ctx.moveTo(shW * 0.42, 0);
          ctx.lineTo(fx, fy);
          ctx.stroke();
          ctx.fillStyle = sp.flagColor;
          ctx.beginPath();
          ctx.moveTo(fx, fy);
          ctx.lineTo(fx + r * 1.15, fy - r * (0.28 - 0.25 * armWave));
          ctx.lineTo(fx + r * 0.18, fy + r * 0.45);
          ctx.closePath();
          ctx.fill();
        }
      } else if (sp.isWalker) {
        const ws = Math.sin(sp.walkPhase) * r * 0.42;
        ctx.strokeStyle = sp.shirtColor;
        ctx.lineWidth = Math.max(1.4, r * 0.28);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-shW * 0.42, 0);
        ctx.lineTo(-shW * 0.48, ws);
        ctx.moveTo(shW * 0.42, 0);
        ctx.lineTo(shW * 0.48, -ws);
        ctx.stroke();
      }

      ctx.fillStyle = sp.shirtColor;
      ctx.beginPath();
      ctx.ellipse(0, 0, shW * 0.5, shD * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();

      if (sp.isJersey && sp.accentColor) {
        ctx.strokeStyle = sp.accentColor;
        ctx.lineWidth = Math.max(0.8, r * 0.16);
        ctx.beginPath();
        ctx.moveTo(-shW * 0.36, -r * 0.06);
        ctx.lineTo(-shW * 0.16, -r * 0.06);
        ctx.moveTo(shW * 0.16, -r * 0.06);
        ctx.lineTo(shW * 0.36, -r * 0.06);
        ctx.stroke();
      }

      const hR = r * 0.46;
      ctx.fillStyle = sp.hasHat ? sp.hatColor : sp.hairColor;
      ctx.beginPath();
      ctx.arc(0, 0, hR, 0, Math.PI * 2);
      ctx.fill();
      if (sp.hasHat) {
        ctx.fillStyle = 'rgba(15,23,42,0.45)';
        ctx.beginPath();
        ctx.ellipse(0, -hR * 0.7, hR * 0.72, hR * 0.4, 0, Math.PI, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    };

    const drawStumps = (wy: number, broken: boolean, dark: boolean) => {
      const s = camState.scale;
      ctx.save();
      if (broken) {
        const bp = project(0, wy, 0.2);
        const zg = ctx.createRadialGradient(bp.x, bp.y, 1, bp.x, bp.y, Math.max(10, s * 1.9));
        zg.addColorStop(0, 'rgba(255,75,43,0.75)');
        zg.addColorStop(1, 'rgba(255,75,43,0)');
        ctx.fillStyle = zg;
        ctx.beginPath();
        ctx.arc(bp.x, bp.y, Math.max(10, s * 1.9), 0, Math.PI * 2);
        ctx.fill();
      }

      [-0.36, 0, 0.36].forEach((ox, i) => {
        const base = project(ox, wy, 0);
        const tilt = broken ? (i - 1) * 0.85 : 0;
        const top = project(ox + tilt, wy + (broken ? 0.65 : 0), broken ? 0.45 : 0.88);
        ctx.strokeStyle = 'rgba(15,23,42,0.28)';
        ctx.lineWidth = Math.max(1.8, s * 0.14);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(base.x, base.y);
        ctx.lineTo(base.x + s * 0.55, base.y + s * 0.42);
        ctx.stroke();

        ctx.strokeStyle = broken ? '#ff5f40' : '#f4d9a3';
        ctx.lineWidth = Math.max(2.2, s * 0.16);
        ctx.beginPath();
        ctx.moveTo(base.x, base.y);
        ctx.lineTo(top.x, top.y);
        ctx.stroke();
        ctx.fillStyle = broken ? '#fbbf24' : '#fff3d6';
        ctx.beginPath();
        ctx.arc(top.x, top.y, Math.max(1.6, s * 0.115), 0, Math.PI * 2);
        ctx.fill();
      });

      if (!broken) {
        const bL = project(-0.36, wy, 0.9);
        const bR = project(0.36, wy, 0.9);
        ctx.strokeStyle = dark ? '#fbbf24' : '#d97706';
        ctx.lineWidth = Math.max(1.8, s * 0.11);
        ctx.beginPath();
        ctx.moveTo(bL.x, bL.y);
        ctx.lineTo(bR.x, bR.y);
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawCricketer = (
      wx: number,
      wy: number,
      wz: number,
      dark: boolean,
      opts: Record<string, unknown> = {}
    ) => {
      const groundPt = project(wx, wy, 0);
      const pt = project(wx, wy, wz);
      const bx = pt.x;
      const by = pt.y;
      const s = pt.s;
      const r = Math.max(4.6, s * 0.65);

      const speedVal = (opts.speed as number) || 0;
      const moving = speedVal > 0.28;
      const phase = (opts.phase as number) || 0;
      const strideA = moving ? Math.sin(phase) : 0;
      const strideB = moving ? -Math.sin(phase) : 0;
      const shuffleAmt = opts.shufflePhase ? Math.sin(opts.shufflePhase as number) : 0;
      const latSpd = (opts.latSpeed as number) || 0;
      const isShuffling = (opts.isWK && Math.abs(latSpd) > 0.35) || (!opts.isWK && latSpd > 0.25 && latSpd < 4.5);
      const dive = (opts.dive as number) || 0;
      const crouch = (opts.crouch as number) || (opts.idleMode === 'KNEES' ? 0.48 : 0);
      const facing = opts.facing !== undefined ? (opts.facing as number) : 0;
      const torsoTwist = (opts.torsoTwist as number) || 0;
      const celebrateT = (opts.celebrateT as number) || 0;
      const hs = opts.isLHB ? -1 : 1;
      const seedVal = (opts.seed as number) || 0;
      const breath = Math.sin(camDriftT * 2.4 + seedVal) * (opts.idleMode === 'KNEES' ? 0.044 : 0.028);

      ctx.save();

      if (opts.highlight) {
        const ringR = Math.max(12, r * 2.3);
        ctx.save();
        ctx.strokeStyle = 'rgba(245, 184, 46, 0.22)';
        ctx.lineWidth = 7.5;
        ctx.beginPath();
        ctx.arc(groundPt.x, groundPt.y, ringR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(245, 184, 46, 0.42)';
        ctx.lineWidth = 4.2;
        ctx.beginPath();
        ctx.arc(groundPt.x, groundPt.y, ringR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#f5b82e';
        ctx.lineWidth = 2.0;
        ctx.fillStyle = 'rgba(245, 184, 46, 0.14)';
        ctx.beginPath();
        ctx.arc(groundPt.x, groundPt.y, ringR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      const airFade = clamp(1 - wz * 0.25, 0.4, 1);
      if (dark) {
        [
          [r * 0.34, r * 0.3],
          [-r * 0.34, r * 0.3],
          [r * 0.26, -r * 0.22],
          [-r * 0.26, -r * 0.22],
        ].forEach(([ox, oy]) => {
          ctx.fillStyle = `rgba(0, 0, 0, ${0.14 * airFade})`;
          ctx.beginPath();
          ctx.ellipse(groundPt.x + ox, groundPt.y + oy, r * 1.18, r * 0.92, 0, 0, Math.PI * 2);
          ctx.fill();
        });
      } else {
        ctx.fillStyle = `rgba(10, 42, 24, ${0.28 * airFade})`;
        ctx.beginPath();
        ctx.ellipse(
          groundPt.x + r * (0.48 + wz * 0.45),
          groundPt.y + r * (0.58 + wz * 0.45),
          r * 1.26,
          r * 0.94,
          0.26,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }

      ctx.translate(bx, by);
      ctx.rotate(Math.PI - facing);
      const scaleBody = (1 + breath) * (1 - crouch * 0.08);
      ctx.scale(scaleBody * (1 - dive * 0.08), scaleBody * (1 + dive * 0.36));

      const footOffset = moving ? Math.min(r * 1.22, r * 0.56 + speedVal * 0.068) : r * 0.28;
      const drawFoot = (side: number, stride: number) => {
        const fx = side * r * 0.46 + (isShuffling ? side * Math.abs(shuffleAmt) * r * 0.34 : 0);
        const fy = isShuffling ? side * shuffleAmt * r * 0.22 : stride * footOffset + dive * r * 0.65;
        ctx.fillStyle = opts.hasPads ? '#f8fafc' : (opts.pantsColor as string) || '#f1f5f9';
        ctx.beginPath();
        ctx.ellipse(fx, fy - r * 0.08, r * (opts.hasPads ? 0.28 : 0.23), r * (opts.hasPads ? 0.48 : 0.42), 0, 0, Math.PI * 2);
        ctx.fill();
        if (opts.hasPads) {
          ctx.strokeStyle = 'rgba(148,163,184,0.6)';
          ctx.lineWidth = Math.max(0.7, r * 0.06);
          ctx.beginPath();
          ctx.moveTo(fx - r * 0.22, fy - r * 0.16);
          ctx.lineTo(fx + r * 0.22, fy - r * 0.16);
          ctx.stroke();
        }
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.ellipse(fx, fy - r * 0.36, r * 0.16, r * 0.22, 0, 0, Math.PI * 2);
        ctx.fill();
      };
      drawFoot(-1, strideA);
      drawFoot(1, strideB);

      ctx.save();
      ctx.rotate(torsoTwist);

      const drawArmTop = (
        side: number,
        elX: number,
        elY: number,
        hdX: number,
        hdY: number,
        padded = false
      ) => {
        const shX = side * r * 0.8;
        const shY = -r * 0.04;
        ctx.strokeStyle = (opts.jerseyColor as string) || '#2d4ea2';
        ctx.lineWidth = Math.max(2.7, r * 0.43);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(shX, shY);
        ctx.lineTo(elX, elY);
        ctx.stroke();

        ctx.strokeStyle = padded ? '#f8fafc' : '#d6a47e';
        ctx.lineWidth = Math.max(2.2, r * 0.32);
        ctx.beginPath();
        ctx.moveTo(elX, elY);
        ctx.lineTo(hdX, hdY);
        ctx.stroke();

        const gloveR = padded ? r * 0.32 : r * 0.19;
        ctx.fillStyle = opts.isWK ? '#f5b82e' : padded ? '#ffffff' : '#d6a47e';
        ctx.beginPath();
        ctx.arc(hdX, hdY, gloveR, 0, Math.PI * 2);
        ctx.fill();
        if (opts.isWK) {
          ctx.strokeStyle = '#92400e';
          ctx.lineWidth = Math.max(0.8, r * 0.07);
          ctx.stroke();
        }
      };

      if (opts.hasBat) {
        const swing = (opts.batSwing as number) || 0;
        const reach = (opts.reachBat as number) || 0;
        const shotType = (opts.shotType as string) || 'NONE';
        const tapPhase = (opts.tapPhase as number) || 0;
        const tapJitter = tapPhase && swing < 0.02 && reach < 0.02 ? Math.sin(tapPhase) * 0.12 : 0;
        let batAngle = (-0.36 + tapJitter) * hs;
        let handX = r * 0.78 * hs;
        let handY = -r * 0.62;

        if (((opts.gloveTap as number) || 0) > 0.05) {
          batAngle = -0.5 * hs;
          handX = -r * 0.25 * hs;
          handY = -r * 1.32;
        } else if (reach > 0.05) {
          batAngle = 0;
          handX = r * 0.25 * hs;
          handY = -r * (1.15 + reach * 0.96);
        } else if (celebrateT > 0.1) {
          batAngle = (-0.7 + Math.sin(camDriftT * 9) * 0.16) * hs;
          handX = r * 0.9 * hs;
          handY = -r * 0.7;
        } else if (shotType === 'WINDUP') {
          batAngle = -0.92 * hs;
          handX = r * 0.88 * hs;
          handY = r * 0.25;
        } else if (swing > 0.04) {
          if (shotType === 'SIX') batAngle = (-1.65 + (1 - swing) * 3.3) * hs;
          else if (shotType === 'FOUR') batAngle = (-1.25 + (1 - swing) * 2.55) * hs;
          else if (shotType === 'DOT') batAngle = -0.2 * hs;
          else batAngle = (-0.9 + (1 - swing) * 1.9) * hs;
          handX = Math.sin(batAngle) * r * 1.08;
          handY = -Math.cos(batAngle) * r * 0.98;

          ctx.save();
          const aStart = hs > 0 ? -Math.PI * 0.5 + batAngle - 0.95 : -Math.PI * 0.5 + batAngle;
          const aEnd = hs > 0 ? -Math.PI * 0.5 + batAngle : -Math.PI * 0.5 + batAngle + 0.95;
          ctx.strokeStyle =
            shotType === 'SIX'
              ? `rgba(245,184,46,${Math.min(0.75, swing * 0.92)})`
              : `rgba(255,255,255,${Math.min(0.62, swing * 0.78)})`;
          ctx.lineWidth = Math.max(2.6, r * 0.68);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(0, -r * 0.2, r * 2.45, aStart, aEnd);
          ctx.stroke();
          ctx.strokeStyle =
            shotType === 'SIX'
              ? `rgba(255,255,255,${Math.min(0.55, swing * 0.7)})`
              : `rgba(47,211,150,${Math.min(0.5, swing * 0.6)})`;
          ctx.lineWidth = Math.max(1.2, r * 0.24);
          ctx.beginPath();
          ctx.arc(0, -r * 0.2, r * 2.75, aStart, aEnd);
          ctx.stroke();
          ctx.restore();
        }

        drawArmTop(-1 * hs, -r * 0.45 * hs, -r * 0.35, handX - r * 0.16 * hs, handY + r * 0.08, true);
        drawArmTop(1 * hs, r * 0.92 * hs, -r * 0.22, handX, handY, true);

        ctx.save();
        ctx.translate(handX, handY);
        ctx.rotate(batAngle);
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = Math.max(1.8, r * 0.2);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -r * 0.72);
        ctx.stroke();

        const bW = Math.max(2.7, r * 0.38);
        const bL = Math.max(8, r * 1.62);
        const batGrad = ctx.createLinearGradient(-bW * 0.5, 0, bW * 0.5, 0);
        batGrad.addColorStop(0, '#c89e64');
        batGrad.addColorStop(0.5, '#f5e3ba');
        batGrad.addColorStop(1, '#ba8b52');
        ctx.fillStyle = batGrad;
        ctx.beginPath();
        ctx.roundRect(-bW * 0.5, -r * 0.65 - bL, bW, bL, 2);
        ctx.fill();
        ctx.restore();
      } else if (celebrateT > 0.1) {
        const pump = Math.sin(camDriftT * 10 + seedVal) * r * 0.18;
        drawArmTop(-1, -r * 1.12, -r * 0.55, -r * 1.32, -r * 1.15 + pump, false);
        drawArmTop(1, r * 1.12, -r * 0.55, r * 1.32, -r * 1.15 - pump, false);
      } else if (((opts.bowlAction as number) || 0) > 0) {
        const a = opts.bowlAction as number;
        const rot = a * Math.PI * 1.4;
        drawArmTop(-1, -r * 0.96, -r * 0.55, -r * 0.68, -r * (0.98 - Math.min(1, a) * 0.62), false);
        drawArmTop(1, r * 1.06, Math.sin(rot) * r * 0.42, r * 0.92, -Math.cos(rot) * r * 1.24, false);
      } else if (opts.isWK) {
        const snap = (opts.gloveSnap as number) || 0;
        const gx = r * (0.5 - snap * 0.28);
        drawArmTop(-1, -r * 0.92, -r * 0.48, -gx, -r * 0.98, true);
        drawArmTop(1, r * 0.92, -r * 0.48, gx, -r * 0.98, true);
      } else if (((opts.throwT as number) || 0) > 0) {
        const th = opts.throwT as number;
        drawArmTop(-1, -r * 1.02, -r * 0.42, -r * 0.85, -r * 0.72, false);
        drawArmTop(1, r * 1.06, -r * 0.18, r * 0.52, -r * (0.45 + th * 1.12), false);
      } else if (opts.armUp || opts.armUpR || opts.armSideL || opts.armSideR || opts.isFourWave) {
        const wave = opts.isFourWave ? Math.sin(match.phaseT * 10) * r * 0.55 : 0;
        const lx = opts.armSideL ? -r * 2.02 : opts.armUp ? -r * 1.55 : -r * 1.05;
        const ly = opts.armSideL ? 0 : opts.armUp ? -r * 0.65 : r * 0.08;
        const rx = opts.isFourWave
          ? r * 1.85
          : opts.armSideR
          ? r * 2.02
          : opts.armUpR
          ? r * 1.55
          : r * 1.05;
        const ry = opts.isFourWave ? wave : opts.armSideR ? 0 : opts.armUpR ? -r * 0.65 : r * 0.08;
        drawArmTop(-1, -r * 1.18, ly * 0.35, lx, ly, false);
        drawArmTop(1, r * 1.18, ry * 0.35, rx, ry, false);
      } else if (!moving && opts.idleMode === 'KNEES') {
        drawArmTop(-1, -r * 0.88, -r * 0.38, -r * 0.52, -r * 0.64, false);
        drawArmTop(1, r * 0.88, -r * 0.38, r * 0.52, -r * 0.64, false);
      } else if (!moving && opts.idleMode === 'STRETCH') {
        const sw = Math.sin(camDriftT * 2.6 + seedVal) * r * 0.35;
        drawArmTop(-1, -r * 1.02, -r * 0.1 + sw * 0.5, -r * 1.24, -r * 0.42 + sw, false);
        drawArmTop(1, r * 1.02, -r * 0.1 - sw * 0.5, r * 1.24, -r * 0.42 - sw, false);
      } else {
        const lSwing = dive > 0.15 ? -1.75 : moving ? -strideB * 0.96 : 0.22;
        const rSwing = dive > 0.15 ? -1.75 : moving ? -strideA * 0.96 : 0.22;
        drawArmTop(-1, -r * 0.96, lSwing * r * 0.46, -r * 0.78, lSwing * r * 0.96 - r * 0.1, false);
        drawArmTop(1, r * 0.96, rSwing * r * 0.46, r * 0.78, rSwing * r * 0.96 - r * 0.1, false);
      }

      const shW = r * 2.02;
      const shD = r * 0.98;
      const tGrad = ctx.createLinearGradient(-shW * 0.5, -shD * 0.5, shW * 0.5, shD * 0.5);
      tGrad.addColorStop(0, (opts.jerseyColor as string) || '#2d4ea2');
      tGrad.addColorStop(0.6, (opts.jerseyColor as string) || '#2d4ea2');
      tGrad.addColorStop(1, (opts.jerseyShade as string) || '#1e3a8a');
      ctx.fillStyle = tGrad;
      ctx.beginPath();
      ctx.moveTo(-shW * 0.5, 0);
      ctx.bezierCurveTo(-shW * 0.5, -shD * 0.65, shW * 0.5, -shD * 0.65, shW * 0.5, 0);
      ctx.bezierCurveTo(shW * 0.5, shD * 0.52, -shW * 0.5, shD * 0.52, -shW * 0.5, 0);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = (opts.accentColor as string) || '#f5b82e';
      ctx.lineWidth = Math.max(1.2, r * 0.14);
      ctx.beginPath();
      ctx.moveTo(-shW * 0.39, -r * 0.11);
      ctx.lineTo(-shW * 0.21, -r * 0.11);
      ctx.moveTo(shW * 0.21, -r * 0.11);
      ctx.lineTo(shW * 0.39, -r * 0.11);
      ctx.stroke();

      ctx.strokeStyle = dark ? 'rgba(186,230,253,0.42)' : 'rgba(255,255,255,0.52)';
      ctx.lineWidth = Math.max(0.8, r * 0.08);
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.04, shW * 0.46, shD * 0.4, 0, Math.PI * 1.05, Math.PI * 1.95);
      ctx.stroke();

      if (opts.jerseyNum && r > 6.8) {
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        ctx.font = `900 ${Math.max(5.5, r * 0.42)}px "Outfit", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(opts.jerseyNum), 0, r * 0.25);
      }

      const hR = r * 0.5;
      ctx.fillStyle = 'rgba(15,23,42,0.28)';
      ctx.beginPath();
      ctx.arc(r * 0.06, r * 0.08, hR * 1.05, 0, Math.PI * 2);
      ctx.fill();

      if (opts.isUmpire) {
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.arc(0, 0, hR * 1.68, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = Math.max(0.8, r * 0.08);
        ctx.stroke();
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.arc(0, 0, hR * 0.88, 0, Math.PI * 2);
        ctx.fill();
      } else if (opts.hasHelmet) {
        ctx.save();
        if (opts.headYaw) ctx.rotate(opts.headYaw as number);
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.ellipse(0, -hR * 0.72, hR * 0.84, hR * 0.52, 0, Math.PI, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = Math.max(0.9, r * 0.085);
        ctx.beginPath();
        ctx.arc(0, -hR * 0.26, hR * 0.94, Math.PI * 1.18, Math.PI * 1.82);
        ctx.stroke();
        const hdGrad = ctx.createRadialGradient(-hR * 0.28, -hR * 0.28, hR * 0.1, 0, 0, hR);
        hdGrad.addColorStop(0, '#334155');
        hdGrad.addColorStop(1, (opts.headgearColor as string) || '#0f172a');
        ctx.fillStyle = hdGrad;
        ctx.beginPath();
        ctx.arc(0, 0, hR * 1.04, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = (opts.accentColor as string) || '#f5b82e';
        ctx.fillRect(-hR * 0.14, -hR * 0.9, hR * 0.28, hR * 1.8);
        ctx.restore();
      } else {
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.ellipse(0, -hR * 0.72, hR * 0.78, hR * 0.52, 0, Math.PI, Math.PI * 2);
        ctx.fill();
        const capGrad = ctx.createRadialGradient(-hR * 0.25, -hR * 0.25, hR * 0.08, 0, 0, hR);
        capGrad.addColorStop(0, (opts.jerseyColor as string) || '#2d4ea2');
        capGrad.addColorStop(1, (opts.headgearColor as string) || '#1e3a8a');
        ctx.fillStyle = capGrad;
        ctx.beginPath();
        ctx.arc(0, 0, hR, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.beginPath();
        ctx.arc(0, 0, hR * 0.16, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
      ctx.restore();

    const hitR = Math.max(22, r * 2.4);
    return {
      headX: bx,
      headY: by - r * 1.2,
      hitBox: { x0: bx - hitR, x1: bx + hitR, y0: by - hitR, y1: by + hitR },
    };
    };

    const getOrCreateTagRecord = (playerId: string) => {
      let rec = tagEls.get(playerId);
      if (!rec) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'playground-player-tag';
        el.addEventListener('mouseenter', () => {
          hoveringTagEl = true;
          hoveredPlayerId = playerId;
        });
        el.addEventListener('mouseleave', () => {
          hoveringTagEl = false;
          hoveredPlayerId = null;
        });
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          selectedPlayerId = selectedPlayerId === playerId ? null : playerId;
        });
        tagsLayer.appendChild(el);
        rec = { el };
        tagEls.set(playerId, rec);
      }
      return rec;
    };

    let anyTagVisible = false;

    const updateTagsOverlay = (anchors: Array<{ player: GroundRosterPlayer; x: number; y: number }>) => {
      if (!hoveredPlayerId && !selectedPlayerId && !anyTagVisible) {
        return;
      }
      const activeIds = new Set<string>();
      let svgMarkup = '';
      let nextAnyVisible = false;
      const bottomMargin = isPreview ? 52 : 96;

      for (const a of anchors) {
        const pid = a.player.id;
        activeIds.add(pid);
        const rec = getOrCreateTagRecord(pid);
        if (rec.el.textContent !== a.player.name) {
          rec.el.textContent = a.player.name;
        }
        const isHovered = hoveredPlayerId === pid;
        const isPinned = selectedPlayerId === pid;
        const show = isHovered || isPinned;

        if (show) {
          nextAnyVisible = true;
          const tx = clamp(a.x, 76, cw - 76);
          const ty = clamp(a.y - 16, 36, Math.max(48, ch - bottomMargin));
          const lx = `${tx.toFixed(1)}px`;
          const ly = `${ty.toFixed(1)}px`;
          if (rec.lx !== lx) {
            rec.el.style.left = lx;
            rec.lx = lx;
          }
          if (rec.ly !== ly) {
            rec.el.style.top = ly;
            rec.ly = ly;
          }
          if (!rec.vis) {
            rec.el.classList.add('is-visible');
            rec.vis = true;
          }
          if (rec.pin !== isPinned) {
            rec.el.classList.toggle('is-pinned', isPinned);
            rec.pin = isPinned;
          }

          svgMarkup += `<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${ty.toFixed(1)}" stroke="rgba(245,184,46,0.9)" stroke-width="1.5" stroke-linecap="round" />`;
          svgMarkup += `<circle cx="${a.x.toFixed(1)}" cy="${a.y.toFixed(1)}" r="2.6" fill="#f5b82e" />`;
        } else if (rec.vis) {
          rec.el.classList.remove('is-visible', 'is-pinned');
          rec.vis = false;
          rec.pin = false;
        }
      }

      for (const [pid, rec] of tagEls.entries()) {
        if (!activeIds.has(pid)) {
          rec.el.remove();
          tagEls.delete(pid);
        }
      }
      anyTagVisible = nextAnyVisible;
      if (svgMarkup !== lastTagSvgMarkup) {
        tagSvg.innerHTML = svgMarkup;
        lastTagSvgMarkup = svgMarkup;
      }
    };

    const renderFrame = () => {
      const dark = isDarkRef.current;
      const centerPt = project(0, 0, 0);
      ctx.clearRect(0, 0, cw, ch);

      // 1. Lush Turf Base & Mower Stripes
      const turfGrad = ctx.createRadialGradient(
        centerPt.x,
        centerPt.y,
        12,
        centerPt.x,
        centerPt.y,
        Math.max(cw, ch) * 0.72
      );
      if (dark) {
        turfGrad.addColorStop(0, '#19825c');
        turfGrad.addColorStop(0.55, '#0f593f');
        turfGrad.addColorStop(1, '#072a1d');
      } else {
        turfGrad.addColorStop(0, '#50cf85');
        turfGrad.addColorStop(0.55, '#31a965');
        turfGrad.addColorStop(1, '#1d7544');
      }
      ctx.fillStyle = turfGrad;
      ctx.fillRect(0, 0, cw, ch);

      const halfW = (cw * 0.5) / camState.scale + 16;
      const halfH = (ch * 0.65) / camState.scale + 16;
      const stripeW = 4.6;
      const startK = Math.floor((camState.cx - halfW) / (stripeW * 2)) - 1;
      const endK = Math.ceil((camState.cx + halfW) / (stripeW * 2)) + 1;
      ctx.save();
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.045)' : 'rgba(255,255,255,0.082)';
      for (let k = startK; k <= endK; k += 1) {
        const sx = k * stripeW * 2;
        const p1 = project(sx, camState.cy + halfH, 0);
        const p2 = project(sx + stripeW, camState.cy + halfH, 0);
        const p3 = project(sx + stripeW, camState.cy - halfH, 0);
        const p4 = project(sx, camState.cy - halfH, 0);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineTo(p3.x, p3.y);
        ctx.lineTo(p4.x, p4.y);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      [1.0, 0.84, 0.68, 0.52].forEach((frac, i) => {
        if (i % 2 === 0) {
          drawRingWorld(
            BOUND_R * frac,
            BOUND_R * frac,
            0,
            BOUND_R * (frac - 0.14),
            BOUND_R * (frac - 0.14),
            0,
            dark ? 'rgba(255,255,255,0.024)' : 'rgba(255,255,255,0.044)'
          );
        }
      });

      const pat = dark ? turfPatternDark : turfPatternLight;
      if (pat) {
        ctx.save();
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, cw, ch);
        ctx.restore();
      }

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, cw, ch);
      traceEllipsePath(BOUND_R + 0.9, BOUND_R + 0.9, 0, true);
      ctx.fillStyle = dark ? 'rgba(0, 0, 0, 0.14)' : 'rgba(255, 255, 255, 0.055)';
      ctx.fill('evenodd');
      ctx.restore();

      if (dark) {
        [
          [0, 0],
          [cw, 0],
          [0, ch],
          [cw, ch],
        ].forEach(([gx, gy]) => {
          const cone = ctx.createRadialGradient(
            gx,
            gy,
            8,
            centerPt.x,
            centerPt.y,
            Math.max(cw, ch) * 0.62
          );
          cone.addColorStop(0, 'rgba(224,242,254,0.12)');
          cone.addColorStop(0.45, 'rgba(47,211,150,0.03)');
          cone.addColorStop(1, 'rgba(47,211,150,0)');
          ctx.fillStyle = cone;
          ctx.fillRect(0, 0, cw, ch);
        });
      }

      // 2. Boundary Rope & Wedges + 30-Yard Inner Circle
      const showRopeGlow = match.ledFlashTimer > 0 && !(match.isFreeHit && match.phase === 'RUN_UP');
      const ropeAccent = showRopeGlow
        ? ['BOWLED', 'CATCH_OUT', 'LBW', 'RUN_OUT', 'NO_BALL'].includes(match.outcome)
          ? 'rgba(244,63,94,0.72)'
          : match.outcome === 'SIX'
          ? 'rgba(245,184,46,0.82)'
          : match.outcome === 'FOUR'
          ? 'rgba(47,211,150,0.78)'
          : null
        : null;

      if (ropeAccent) {
        ctx.save();
        ctx.globalAlpha = 0.24;
        drawEllipseWorld(BOUND_R, BOUND_R, 0, null, ropeAccent, 9.5);
        ctx.globalAlpha = 0.5;
        drawEllipseWorld(BOUND_R, BOUND_R, 0, null, ropeAccent, 4.8);
        ctx.globalAlpha = 1;
        drawEllipseWorld(BOUND_R, BOUND_R, 0, null, ropeAccent, 2.5);
        ctx.restore();
      }
      drawEllipseWorld(
        BOUND_R,
        BOUND_R,
        0,
        null,
        dark ? 'rgba(255,255,255,0.11)' : 'rgba(255,255,255,0.18)',
        5.6
      );
      drawEllipseWorld(
        BOUND_R,
        BOUND_R,
        0,
        null,
        dark ? 'rgba(248,250,252,0.68)' : 'rgba(255,255,255,0.62)',
        1.9
      );
      drawEllipseWorld(
        BOUND_R - 0.55,
        BOUND_R - 0.55,
        0,
        null,
        dark ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.34)',
        0.95
      );

      for (let i = 0; i < 24; i += 1) {
        const a = (i / 24) * Math.PI * 2;
        const wx = Math.cos(a) * (BOUND_R + 0.52);
        const wy = Math.sin(a) * (BOUND_R + 0.52);
        const wp = project(wx, wy, 0);
        const tang = Math.atan2(-Math.cos(a), -Math.sin(a));
        ctx.save();
        ctx.translate(wp.x, wp.y);
        ctx.rotate(tang);
        ctx.fillStyle =
          ropeAccent ||
          (i % 2 === 0
            ? dark
              ? 'rgba(241,245,249,0.52)'
              : 'rgba(255,255,255,0.58)'
            : dark
            ? 'rgba(226,232,240,0.32)'
            : 'rgba(236,253,245,0.46)');
        const ww = Math.max(7, wp.s * 2.05);
        const wh = Math.max(1.8, wp.s * 0.34);
        ctx.beginPath();
        ctx.roundRect(-ww * 0.5, -wh * 0.5, ww, wh, wh * 0.5);
        ctx.fill();
        ctx.restore();
      }

      drawFieldingCircleWorld(
        INNER_CIRCLE_R,
        STUMP_Y,
        dark ? 'rgba(248,250,252,0.48)' : 'rgba(255,255,255,0.50)',
        1.35,
        [6, 8]
      );
      [-1, 1].forEach((dir) => {
        for (let k = 0; k < 5; k += 1) {
          const ang = (k / 4) * Math.PI;
          const dp = project(Math.cos(ang) * 10.5, dir * (STUMP_Y + Math.sin(ang) * 10.5), 0);
          ctx.fillStyle = dark ? 'rgba(248,250,252,0.36)' : 'rgba(255,255,255,0.42)';
          ctx.beginPath();
          ctx.arc(dp.x, dp.y, Math.max(1.3, camState.scale * 0.14), 0, Math.PI * 2);
          ctx.fill();
        }
      });

      // 2.5 Cached Static Crowd Atlas + Live Animated Fans + Outer Grass Veil
      drawEllipseWorld(
        CROWD_INNER_R - 0.9,
        CROWD_INNER_R - 0.9,
        0,
        null,
        dark ? 'rgba(255,255,255,0.11)' : 'rgba(255,255,255,0.16)',
        0.95,
        [4, 10]
      );
      const crowdBmp = dark ? crowdBitmapDark : crowdBitmapLight;
      if (crowdBmp) {
        const cTL = project(-CROWD_OUTER_R, -CROWD_OUTER_R, 0);
        const cBR = project(CROWD_OUTER_R, CROWD_OUTER_R, 0);
        ctx.drawImage(crowdBmp, cTL.x, cTL.y, cBR.x - cTL.x, cBR.y - cTL.y);
      }
      for (let i = 0; i < audience.length; i += 1) drawSpectatorSprite(audience[i], dark);
      for (let i = 0; i < audienceWalkers.length; i += 1) drawSpectatorSprite(audienceWalkers[i], dark);

      const hazeInner = (CROWD_INNER_R - 1.4) * camState.scale;
      const hazeOuter = (CROWD_OUTER_R + 6) * camState.scale;
      const haze = ctx.createRadialGradient(
        centerPt.x,
        centerPt.y,
        hazeInner,
        centerPt.x,
        centerPt.y,
        hazeOuter
      );
      haze.addColorStop(0, dark ? 'rgba(7,42,29,0)' : 'rgba(38,136,80,0)');
      haze.addColorStop(0.28, dark ? 'rgba(7,42,29,0.20)' : 'rgba(36,130,76,0.18)');
      haze.addColorStop(0.75, dark ? 'rgba(7,42,29,0.34)' : 'rgba(28,112,64,0.30)');
      haze.addColorStop(1, dark ? 'rgba(7,42,29,0.44)' : 'rgba(24,98,56,0.38)');
      ctx.save();
      ctx.fillStyle = haze;
      ctx.fillRect(0, 0, cw, ch);
      ctx.restore();

      // 3. Multi-Strip Cricket Square & 22-Yard Clay Pitch
      const sqTL = project(-9.2, 12.6, 0);
      const sqTR = project(9.2, 12.6, 0);
      const sqBR = project(9.2, -12.6, 0);
      const sqBL = project(-9.2, -12.6, 0);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(sqTL.x, sqTL.y);
      ctx.lineTo(sqTR.x, sqTR.y);
      ctx.lineTo(sqBR.x, sqBR.y);
      ctx.lineTo(sqBL.x, sqBL.y);
      ctx.closePath();
      ctx.fillStyle = dark ? 'rgba(214,195,150,0.09)' : 'rgba(229,208,165,0.22)';
      ctx.fill();
      [-6.0, -3.1, 3.1, 6.0].forEach((ox) => {
        const a = project(ox, 12.2, 0);
        const b = project(ox, -12.2, 0);
        ctx.strokeStyle = dark ? 'rgba(214,195,150,0.1)' : 'rgba(180,155,110,0.24)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      });
      ctx.restore();

      const pitchTL = project(-2.45, 12.4, 0);
      const pitchTR = project(2.45, 12.4, 0);
      const pitchBR = project(2.45, -12.4, 0);
      const pitchBL = project(-2.45, -12.4, 0);
      ctx.save();
      const pitchGrad = ctx.createLinearGradient(0, pitchTL.y, 0, pitchBR.y);
      if (dark) {
        pitchGrad.addColorStop(0, '#b59a72');
        pitchGrad.addColorStop(0.5, '#c7ae85');
        pitchGrad.addColorStop(1, '#a98e67');
      } else {
        pitchGrad.addColorStop(0, '#e5cc9c');
        pitchGrad.addColorStop(0.5, '#edd7ac');
        pitchGrad.addColorStop(1, '#d8bc8a');
      }
      ctx.beginPath();
      ctx.moveTo(pitchTL.x, pitchTL.y);
      ctx.lineTo(pitchTR.x, pitchTR.y);
      ctx.lineTo(pitchBR.x, pitchBR.y);
      ctx.lineTo(pitchBL.x, pitchBL.y);
      ctx.closePath();
      ctx.fillStyle = pitchGrad;
      ctx.fill();

      [
        [-0.3, -9.2],
        [0.4, 9.1],
        [0.2, 6.2],
      ].forEach(([fx, fy]) => {
        const fp = project(fx, fy, 0);
        ctx.fillStyle = 'rgba(120,85,45,0.18)';
        ctx.beginPath();
        ctx.ellipse(fp.x, fp.y, fp.s * 0.52, fp.s * 0.34, 0, 0, Math.PI * 2);
        ctx.fill();
      });

      ctx.strokeStyle = 'rgba(255,255,255,0.88)';
      ctx.lineWidth = 1.45;
      [10.2, -10.2].forEach((cy) => {
        const cL = project(-2.25, cy, 0);
        const cR = project(2.25, cy, 0);
        ctx.beginPath();
        ctx.moveTo(cL.x, cL.y);
        ctx.lineTo(cR.x, cR.y);
        ctx.stroke();
      });
      [STUMP_Y, -STUMP_Y].forEach((cy) => {
        const cL = project(-1.4, cy, 0);
        const cR = project(1.4, cy, 0);
        ctx.beginPath();
        ctx.moveTo(cL.x, cL.y);
        ctx.lineTo(cR.x, cR.y);
        ctx.stroke();
        [-1.35, 1.35].forEach((rx) => {
          const rA = project(rx, cy, 0);
          const rB = project(rx, cy + (cy > 0 ? 1.0 : -1.0), 0);
          ctx.beginPath();
          ctx.moveTo(rA.x, rA.y);
          ctx.lineTo(rB.x, rB.y);
          ctx.stroke();
        });
      });

      if (match.noBallLineTimer > 0) {
        const nbL = project(-2.4, -10.2, 0);
        const nbR = project(2.4, -10.2, 0);
        ctx.strokeStyle = `rgba(244, 63, 94, ${Math.min(0.95, match.noBallLineTimer)})`;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(nbL.x, nbL.y);
        ctx.lineTo(nbR.x, nbR.y);
        ctx.stroke();
      }
      ctx.restore();

      // 4. Persistent Turf Marks & Impact Rings
      for (const tm of match.turfMarks) {
        const tp = project(tm.x, tm.y, 0);
        ctx.save();
        ctx.translate(tp.x, tp.y);
        ctx.rotate(Math.PI - tm.angle);
        ctx.globalAlpha = clamp(tm.life * 0.52, 0, 0.52);
        if (tm.type === 'skid') {
          ctx.fillStyle = dark ? '#082c1e' : '#1b5d34';
          ctx.fillRect(-tp.s * 0.28, -tp.s * 0.5 * tm.len, tp.s * 0.14, tp.s * tm.len);
          ctx.fillRect(tp.s * 0.14, -tp.s * 0.5 * tm.len, tp.s * 0.14, tp.s * tm.len);
        } else {
          ctx.fillStyle = '#78552d';
          ctx.beginPath();
          ctx.ellipse(
            0,
            0,
            Math.max(1.8, tp.s * 0.28 * tm.len),
            Math.max(1.4, tp.s * 0.2 * tm.len),
            0,
            0,
            Math.PI * 2
          );
          ctx.fill();
        }
        ctx.restore();
      }

      for (const ir of match.impactRings) {
        const ip = project(ir.x, ir.y, ir.z);
        ctx.save();
        ctx.globalAlpha = clamp(ir.life * 0.85, 0, 0.85);
        ctx.strokeStyle = ir.color;
        ctx.lineWidth = Math.max(1.2, ir.life * 2.4);
        ctx.beginPath();
        ctx.arc(ip.x, ip.y, Math.max(2, ir.r * ip.s), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 5. Stumps, 2 Umpires & 13 Active Cricketers
      const tagAnchors: Array<{ player: GroundRosterPlayer; x: number; y: number }> = [];
      const newHitBoxes: HitBox[] = [];

      drawStumps(STUMP_Y, match.stumpsBrokenEnd === 'STRIKER', dark);
      drawStumps(-STUMP_Y, match.stumpsBrokenEnd === 'NON_STRIKER', dark);

      const sig = match.umpireSignal;
      const isOutSig = sig === 'OUT';
      drawCricketer(-1.45, -15.8, 0, dark, {
        jerseyColor: '#f8fafc',
        jerseyShade: '#e2e8f0',
        accentColor: '#cbd5e1',
        pantsColor: '#1e293b',
        isUmpire: true,
        facing: 0,
        seed: 99,
        armUp: sig === 'SIX' || isOutSig || sig === 'BYE' ? 1 : 0,
        armUpR: sig === 'SIX' ? 1 : 0,
        isFourWave: sig === 'FOUR',
        armSideL: sig === 'WIDE' ? 1 : 0,
        armSideR: sig === 'WIDE' || sig === 'NO_BALL' || sig === 'LEG_BYE' ? 1 : 0,
      });

      drawCricketer(match.umpireSq.x, match.umpireSq.y, 0, dark, {
        jerseyColor: '#f8fafc',
        jerseyShade: '#e2e8f0',
        accentColor: '#cbd5e1',
        pantsColor: '#1e293b',
        isUmpire: true,
        facing: match.umpireSq.facing,
        seed: 105,
      });

      fieldSlots.forEach((slot, slotIdx) => {
        const player = getAssignedPlayer(slot.key);
        if (!player) return;
        let pos: { x: number; y: number; z?: number } = { x: slot.base.x, y: slot.base.y, z: 0 };
        let extra: Record<string, unknown> = {
          jerseyNum: player.jersey,
          seed: slotIdx * 1.7,
        };

        if (slot.key === 'STRIKER') {
          pos = match.strikerPos;
          extra = {
            ...extra,
            hasBat: true,
            hasPads: true,
            hasHelmet: true,
            isLHB: match.strikerPos.isLHB,
            headYaw: match.strikerPos.headYaw,
            gloveTap: match.strikerPos.gloveTap,
            batSwing: match.batSwing,
            shotType: match.strikerPos.shotType,
            reachBat: match.strikerPos.reachBat,
            tapPhase: match.strikerPos.tapPhase,
            speed: match.strikerPos.speed,
            phase: match.strikerPos.phase,
            facing: match.strikerPos.facing,
            torsoTwist: match.strikerPos.torsoTwist,
            celebrateT: match.strikerPos.celebrateT,
            jerseyColor: '#14b882',
            jerseyShade: '#0c7c57',
            accentColor: '#f5b82e',
            headgearColor: '#0f172a',
          };
        } else if (slot.key === 'NON_STRIKER') {
          pos = match.nonStrikerPos;
          extra = {
            ...extra,
            hasBat: true,
            hasPads: true,
            hasHelmet: true,
            isLHB: player.hand === 'LHB',
            gloveTap: match.nonStrikerPos.gloveTap,
            reachBat: match.nonStrikerPos.reachBat,
            speed: match.nonStrikerPos.speed,
            phase: match.nonStrikerPos.phase,
            facing: match.nonStrikerPos.facing,
            torsoTwist: match.nonStrikerPos.torsoTwist,
            celebrateT: match.nonStrikerPos.celebrateT,
            jerseyColor: '#14b882',
            jerseyShade: '#0c7c57',
            accentColor: '#f5b82e',
            headgearColor: '#0f172a',
          };
        } else if (slot.key === 'BOWLER') {
          pos = match.bowlerPos;
          extra = {
            ...extra,
            speed: match.bowlerPos.speed,
            phase: match.bowlerPos.phase,
            facing: match.bowlerPos.facing,
            torsoTwist: match.bowlerPos.torsoTwist,
            bowlAction: match.bowlerPos.actionProg,
            celebrateT: match.bowlerPos.celebrateT,
            jerseyColor: '#2d4ea2',
            jerseyShade: '#1d3470',
            accentColor: '#2fd396',
            headgearColor: '#1e3a8a',
          };
        } else if (slot.key === 'WK') {
          pos = { x: match.wkPos.x, y: match.wkPos.y, z: 0 };
          extra = {
            ...extra,
            isWK: true,
            hasPads: true,
            hasHelmet: true,
            crouch: match.wkPos.crouch,
            gloveSnap: match.wkPos.gloveSnap,
            dive: match.wkPos.dive,
            latSpeed: match.wkPos.vx,
            shufflePhase: match.wkPos.shufflePhase,
            facing: Math.PI,
            jerseyColor: '#2d4ea2',
            jerseyShade: '#1d3470',
            accentColor: '#f5b82e',
            headgearColor: '#0f172a',
          };
        } else {
          const f = match.fielders[slot.key];
          if (f) {
            pos = { x: f.x, y: f.y, z: f.hopZ || 0 };
            extra = {
              ...extra,
              speed: f.speed,
              phase: f.phase,
              facing: f.facing,
              latSpeed: f.latSpeed,
              shufflePhase: f.shufflePhase,
              idleMode: f.idleMode,
              torsoTwist: f.torsoTwist,
              dive: f.dive,
              throwT: f.throwT,
              celebrateT: f.celebrateT,
              jerseyColor: '#2d4ea2',
              jerseyShade: '#1d3470',
              accentColor: '#2fd396',
              headgearColor: '#1e3a8a',
            };
          }
        }

        const pt = drawCricketer(pos.x, pos.y, pos.z || 0, dark, {
          ...extra,
          highlight: hoveredPlayerId === player.id || selectedPlayerId === player.id,
        });
        const anchor = { player, x: pt.headX, y: pt.headY };
        tagAnchors.push(anchor);
        newHitBoxes.push({ ...anchor, box: pt.hitBox });
      });
      playerHitBoxes = newHitBoxes;

      // 6. Dust Puffs, Grass Spray & Flying Bails
      for (const d of match.dustPuffs) {
        const dp = project(d.x, d.y, d.z);
        ctx.save();
        ctx.fillStyle = dark
          ? `rgba(226,200,155,${Math.max(0, d.life * 0.34)})`
          : `rgba(180,145,95,${Math.max(0, d.life * 0.32)})`;
        ctx.beginPath();
        ctx.arc(dp.x, dp.y, Math.max(2, d.r * dp.s), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      for (const g of match.grassSpray) {
        const gp = project(g.x, g.y, g.z);
        ctx.save();
        ctx.globalAlpha = clamp(g.life, 0, 1);
        ctx.fillStyle = g.color;
        ctx.fillRect(gp.x, gp.y, Math.max(1.6, gp.s * 0.16), Math.max(1.6, gp.s * 0.16));
        ctx.restore();
      }
      for (const b of match.flyingBails) {
        const bp = project(b.x, b.y, b.z);
        ctx.save();
        ctx.translate(bp.x, bp.y);
        ctx.rotate(b.r);
        ctx.fillStyle = '#f5b82e';
        ctx.fillRect(
          -Math.max(2, bp.s * 0.28),
          -Math.max(1, bp.s * 0.08),
          Math.max(4, bp.s * 0.56),
          Math.max(2, bp.s * 0.16)
        );
        ctx.restore();
      }

      // 7. Tapered Cricket Ball Ribbon, Shadow & Spinning Seam
      if (match.ball.trail.length > 1) {
        ctx.save();
        for (let i = 1; i < match.ball.trail.length; i += 1) {
          const t0 = project(match.ball.trail[i - 1].x, match.ball.trail[i - 1].y, match.ball.trail[i - 1].z);
          const t1 = project(match.ball.trail[i].x, match.ball.trail[i].y, match.ball.trail[i].z);
          const frac = i / match.ball.trail.length;
          ctx.strokeStyle =
            match.outcome === 'SIX'
              ? `rgba(245,184,46,${frac * 0.92})`
              : match.outcome === 'FOUR'
              ? `rgba(47,211,150,${frac * 0.92})`
              : `rgba(255,255,255,${frac * 0.72})`;
          ctx.lineWidth = Math.max(1.2, frac * t1.s * 0.31);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(t0.x, t0.y);
          ctx.lineTo(t1.x, t1.y);
          ctx.stroke();
        }
        ctx.restore();
      }

      const ballGround = project(match.ball.x, match.ball.y, 0);
      const ballPt = project(match.ball.x, match.ball.y, match.ball.z);
      const ballHeightFactor = clamp(1 - match.ball.z / 20, 0.2, 1);
      ctx.save();
      ctx.fillStyle = dark ? `rgba(0,0,0,${0.5 * ballHeightFactor})` : `rgba(10,36,24,${0.34 * ballHeightFactor})`;
      ctx.beginPath();
      ctx.arc(
        ballGround.x + 2,
        ballGround.y + 2,
        Math.max(2.2, ballGround.s * (0.22 + match.ball.z * 0.015)),
        0,
        Math.PI * 2
      );
      ctx.fill();

      const br = Math.max(3.3, ballPt.s * 0.26 * (1 + match.ball.z * 0.055));
      if (match.outcome === 'SIX' && match.phase === 'SHOT' && match.ball.z > 2.2) {
        const halo = ctx.createRadialGradient(ballPt.x, ballPt.y, br * 0.35, ballPt.x, ballPt.y, br * 2.9);
        halo.addColorStop(0, 'rgba(245,184,46,0.58)');
        halo.addColorStop(1, 'rgba(245,184,46,0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(ballPt.x, ballPt.y, br * 2.9, 0, Math.PI * 2);
        ctx.fill();
      }
      const ballGrad = ctx.createRadialGradient(ballPt.x - br * 0.3, ballPt.y - br * 0.3, br * 0.1, ballPt.x, ballPt.y, br);
      ballGrad.addColorStop(0, '#ff4d6d');
      ballGrad.addColorStop(0.65, '#e11d48');
      ballGrad.addColorStop(1, '#881337');
      ctx.fillStyle = ballGrad;
      ctx.beginPath();
      ctx.arc(ballPt.x, ballPt.y, br, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.translate(ballPt.x, ballPt.y);
      ctx.rotate(match.ball.spin || 0);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(0.85, br * 0.22);
      ctx.beginPath();
      ctx.arc(0, 0, br * 0.68, -0.7, 0.85);
      ctx.stroke();
      ctx.restore();
      ctx.restore();

      // 8. Sparks, Ambient Motes & Field Banner
      for (const sp of match.sparks) {
        const spp = project(sp.x, sp.y, sp.z);
        ctx.save();
        ctx.globalAlpha = Math.max(0, sp.life);
        ctx.fillStyle = sp.color;
        ctx.beginPath();
        ctx.arc(spp.x, spp.y, Math.max(1.8, spp.s * 0.34 * sp.life), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      for (const m of match.ambientMotes) {
        const mp = project(m.x, m.y, 0.8);
        ctx.fillStyle = dark ? `rgba(224,242,254,${m.alpha * 0.65})` : `rgba(255,255,255,${m.alpha})`;
        ctx.beginPath();
        ctx.arc(mp.x, mp.y, m.r, 0, Math.PI * 2);
        ctx.fill();
      }

      if (match.ledFlashTimer > 0 && match.ledFlashText) {
        const bannerPt = project(0, 22.5, 0);
        ctx.save();
        ctx.globalAlpha = Math.min(1, match.ledFlashTimer);
        ctx.font = '800 12px "Outfit", sans-serif';
        ctx.textAlign = 'center';
        const tw = ctx.measureText(match.ledFlashText).width + 26;
        const isFreeBanner = match.ledFlashText.startsWith('FREE HIT');
        const isDanger =
          !isFreeBanner && ['BOWLED', 'CATCH_OUT', 'LBW', 'RUN_OUT', 'NO_BALL'].includes(match.outcome);
        ctx.fillStyle = isFreeBanner
          ? '#d97706'
          : isDanger
          ? '#e11d48'
          : match.outcome === 'SIX'
          ? '#f5b82e'
          : match.outcome === 'WIDE'
          ? '#2d4ea2'
          : '#10b981';
        ctx.beginPath();
        ctx.roundRect(bannerPt.x - tw * 0.5, bannerPt.y - 11, tw, 22, 11);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.fillText(match.ledFlashText, bannerPt.x, bannerPt.y + 4);
        ctx.restore();
      }

      const vig = ctx.createRadialGradient(
        cw * 0.5,
        ch * 0.5,
        Math.min(cw, ch) * 0.44,
        cw * 0.5,
        ch * 0.5,
        Math.max(cw, ch) * 0.8
      );
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, dark ? 'rgba(2,6,18,0.22)' : 'rgba(12,48,28,0.06)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, cw, ch);

      updateTagsOverlay(tagAnchors);
    };

    const findPlayerAtPointer = (mx: number, my: number) => {
      let best: HitBox | null = null;
      let bestDist = Infinity;
      for (const h of playerHitBoxes) {
        if (mx >= h.box.x0 && mx <= h.box.x1 && my >= h.box.y0 && my <= h.box.y1) {
          const cx = (h.box.x0 + h.box.x1) * 0.5;
          const cy = (h.box.y0 + h.box.y1) * 0.5;
          const d = Math.hypot(mx - cx, my - cy);
          if (d < bestDist) {
            bestDist = d;
            best = h;
          }
        }
      }
      return best;
    };

    const onMouseMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      const hit = findPlayerAtPointer(e.clientX - rect.left, e.clientY - rect.top);
      hoveredPlayerId = hit ? hit.player.id : null;
      canvas.style.cursor = hit ? 'pointer' : 'default';
    };
    const onMouseLeave = () => {
      if (!hoveringTagEl) hoveredPlayerId = null;
      canvas.style.cursor = 'default';
    };
    const onClick = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      const hit = findPlayerAtPointer(e.clientX - rect.left, e.clientY - rect.top);
      if (hit) {
        selectedPlayerId = selectedPlayerId === hit.player.id ? null : hit.player.id;
      } else {
        selectedPlayerId = null;
      }
    };
    const onTouchStart = (e: TouchEvent) => {
      const touch = e.touches[0];
      if (!touch) return;
      const rect = canvas.getBoundingClientRect();
      const hit = findPlayerAtPointer(touch.clientX - rect.left, touch.clientY - rect.top);
      if (hit) {
        hoveredPlayerId = hit.player.id;
        selectedPlayerId = selectedPlayerId === hit.player.id ? null : hit.player.id;
      } else {
        hoveredPlayerId = null;
        selectedPlayerId = null;
      }
    };

    canvas.addEventListener('mousemove', onMouseMove);
    canvas.addEventListener('mouseleave', onMouseLeave);
    canvas.addEventListener('click', onClick);
    canvas.addEventListener('touchstart', onTouchStart, { passive: true });

    let animId = 0;
    let lastTime = performance.now();
    const loop = (now: number) => {
      const rawDt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000 || 0.016));
      lastTime = now;
      const spdScale = clamp(speedRef.current * 0.45 + 0.55, 0.72, 1.45);
      updateMatch(rawDt * spdScale);
      renderFrame();
      animId = window.requestAnimationFrame(loop);
    };
    animId = window.requestAnimationFrame(loop);

    return () => {
      window.cancelAnimationFrame(animId);
      ro?.disconnect();
      canvas.removeEventListener('mousemove', onMouseMove);
      canvas.removeEventListener('mouseleave', onMouseLeave);
      canvas.removeEventListener('click', onClick);
      canvas.removeEventListener('touchstart', onTouchStart);
      for (const rec of tagEls.values()) {
        rec.el.remove();
      }
      tagEls.clear();
      tagSvg.innerHTML = '';
    };
  }, [isPreview]);

  const dotBg =
    toast.tone === 'amber'
      ? '#fbbf24'
      : toast.tone === 'rose'
      ? '#fb7185'
      : toast.tone === 'brand'
      ? '#38bdf8'
      : toast.tone === 'slate'
      ? '#94a3b8'
      : '#34d399';

  return (
    <div ref={stageRef} className="playground-stage-root">
      <canvas ref={canvasRef} className="playground-canvas" />

      <svg
        ref={tagSvgRef}
        className="absolute inset-0 w-full h-full pointer-events-none z-20"
      />
      <div
        ref={tagsLayerRef}
        className="absolute inset-0 w-full h-full pointer-events-none z-20"
      />

      {/* Subtle Outcome Notification Toast */}
      <div
        className={`playground-outcome-toast absolute top-3.5 left-1/2 -translate-x-1/2 z-30 pointer-events-none ${
          toast.visible ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2'
        }`}
      >
        <div
          className={`px-4 py-1.5 rounded-full bg-slate-900/90 text-white font-extrabold tracking-wide shadow-xl backdrop-blur-md flex items-center gap-2 whitespace-nowrap ${
            isPreview ? 'text-[10px]' : 'text-xs'
          }`}
          style={{ fontFamily: '"Outfit", "Plus Jakarta Sans", sans-serif' }}
        >
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: dotBg }} />
          <span>{toast.msg}</span>
        </div>
      </div>

      {/* Compact Live Score Ticker (Shown cleanly in top-right on Projector) */}
      {!isPreview && (
        <div className="hidden md:flex items-center gap-2 playground-glass-pill rounded-full px-3 py-1 absolute top-3.5 right-3.5 z-30 pointer-events-none">
          <div
            className="flex items-baseline gap-1"
            style={{ fontFamily: '"Outfit", "Plus Jakarta Sans", sans-serif' }}
          >
            <span className="text-xs font-black text-slate-900 dark:text-white tabular-nums-strict">
              {ticker.runs}/{ticker.wickets}
            </span>
            <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 tabular-nums-strict">
              ({Math.floor(ticker.balls / 6)}.{ticker.balls % 6})
            </span>
          </div>
          <div className="flex items-center gap-1">
            {ticker.lastBalls.map((b, i) => {
              let cls = 'bg-slate-200/90 dark:bg-slate-700 text-slate-700 dark:text-slate-200';
              if (b === '6') cls = 'bg-amber-400 text-slate-900';
              else if (b === '4') cls = 'bg-emerald-500 text-white';
              else if (['W', 'C', 'LBW', 'RO', 'NB'].includes(b)) cls = 'bg-rose-500 text-white';
              else if (b === 'WD') cls = 'bg-[#2d4ea2] text-white';
              return (
                <span
                  key={`${i}-${b}`}
                  className={`min-w-[18px] h-[18px] px-1 rounded-full text-[9px] font-black flex items-center justify-center ${cls}`}
                >
                  {b}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* Bottom Controls Stack: Aerial/Wide/Pitch Pill + Enter Live Stage CTA */}
      <div
        className={`absolute left-1/2 -translate-x-1/2 z-30 flex flex-col items-center ${
          isPreview ? 'bottom-2 gap-1.5' : 'bottom-4 gap-2'
        }`}
      >
        <div
          ref={camDockRef}
          role="group"
          aria-label="Camera View"
          className={`playground-cam-dock relative rounded-full flex items-center gap-0.5 ${
            isPreview ? 'scale-90' : ''
          }`}
        >
          <span ref={camThumbRef} className="playground-cam-thumb" aria-hidden="true" />
          {(['aerial', 'wide', 'pitch'] as CameraMode[]).map((mode) => {
            const active = camera === mode;
            const label = mode === 'aerial' ? 'Aerial' : mode === 'wide' ? 'Wide' : 'Pitch';
            return (
              <button
                key={mode}
                type="button"
                data-cam={mode}
                aria-pressed={active}
                onPointerDown={() => setCamera(mode)}
                onClick={() => setCamera(mode)}
                className={`playground-cam-btn cursor-pointer ${active ? 'is-active' : ''}`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onPointerDown={(e) => {
            if (e.button === 0) onEnterStage?.();
          }}
          onClick={() => onEnterStage?.()}
          aria-label="Auction"
          className={`playground-cam-dock playground-auction-pill group relative rounded-full inline-flex items-center justify-center cursor-pointer transition-transform duration-150 ${
            isPreview ? 'scale-90' : ''
          }`}
        >
          <span className="playground-cam-btn is-active inline-flex items-center gap-1.5">
            <span>Auction</span>
            <ArrowRight
              className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
              strokeWidth={2.4}
            />
          </span>
        </button>
      </div>
    </div>
  );
};
