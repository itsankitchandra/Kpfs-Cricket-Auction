import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Trophy, User, Users } from 'lucide-react';
import {
  EventProfile,
  Player,
  StageStatus,
  WelcomeAnimationIntensity,
  WelcomeThemeStyleId,
} from '../types/auction';
import { useTheme } from '../context/ThemeContext';
import { CricketPlaygroundView } from './CricketPlaygroundView';

export interface WelcomeStageCounts {
  total: number;
  available: number;
  sold: number;
  unsold: number;
}

export interface WelcomeStageViewProps {
  eventProfile: EventProfile;
  welcomeStyle: WelcomeThemeStyleId;
  players?: Player[];
  intensity?: WelcomeAnimationIntensity;
  speed?: number;
  soundEnabled?: boolean;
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

interface BurstParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  size: number;
  cIdx: number;
}

interface SceneEntities {
  stadium: Array<{ x: number; y: number; r: number; vx: number; vy: number; alpha: number; cIdx: number }>;
  broadcast: Array<{ phase: number }>;
  cricket: Array<{ t: number; speed: number; dir: number; cIdx: number; peak: number }>;
  plexusNodes: Array<{ x: number; y: number; vx: number; vy: number; r: number; cIdx: number }>;
  plexusSignals: Array<{ ax: number; ay: number; bx: number; by: number; t: number }>;
  victory: Array<{
    x: number;
    y: number;
    depth: number;
    vy: number;
    vx: number;
    rot: number;
    vrot: number;
    shape: 'diamond' | 'spark';
    cIdx: number;
  }>;
}

type RGB = [number, number, number];

function getPalette(isDark: boolean) {
  const indigo: RGB = isDark ? [91, 123, 255] : [50, 72, 168];
  const cyan: RGB = isDark ? [34, 195, 216] : [25, 147, 168];
  const emerald: RGB = isDark ? [44, 229, 168] : [29, 201, 146];
  const amber: RGB = isDark ? [251, 191, 36] : [217, 119, 6];
  return {
    dark: isDark,
    indigo,
    cyan,
    emerald,
    amber,
    rgba: (rgb: RGB, a: number) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`,
  };
}

function getIntensityMultiplier(intensity: WelcomeAnimationIntensity): number {
  if (intensity === 'subtle') return 0.58;
  if (intensity === 'vivid') return 1.38;
  return 1.0;
}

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

function playWelcomeChime(type: 'soft' | 'enter', enabled: boolean) {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(type === 'enter' ? 587.33 : 440, now);
    osc.frequency.exponentialRampToValueAtTime(type === 'enter' ? 880 : 554.37, now + 0.14);
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.3);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 350);
  } catch {
    // ignore WebAudio restrictions
  }
}

export const WelcomeStageView: React.FC<WelcomeStageViewProps> = ({
  eventProfile,
  welcomeStyle,
  players,
  intensity = 'balanced',
  speed = 1.0,
  soundEnabled = false,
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

  const isPlaygroundTheme = welcomeStyle === 'playground';
  const effectiveCanvasStyle: WelcomeThemeStyleId = isPlaygroundTheme ? 'cricket' : welcomeStyle;
  const [introPhase, setIntroPhase] = useState<'cricket_intro' | 'crossfading' | 'live_playground'>(
    () => (welcomeStyle === 'playground' ? 'cricket_intro' : 'live_playground')
  );

  useEffect(() => {
    if (!isPlaygroundTheme) {
      setIntroPhase('live_playground');
      return;
    }
    setIntroPhase('cricket_intro');
    const holdMs = Math.round(2200 / Math.max(0.75, Math.min(1.4, speed * 0.4 + 0.6)));
    const fadeDurationMs = 960;
    const t1 = window.setTimeout(() => setIntroPhase('crossfading'), holdMs);
    const t2 = window.setTimeout(() => setIntroPhase('live_playground'), holdMs + fadeDurationMs);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [isPlaygroundTheme, replayKey, speed]);

  const canvasActive = !isPlaygroundTheme || introPhase !== 'live_playground';

  const sectionRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const heroTiltRef = useRef<HTMLDivElement | null>(null);
  const mouseRef = useRef({ px: -999, py: -999, active: false });
  const burstsRef = useRef<BurstParticle[]>([]);
  const sizeRef = useRef({ width: 960, height: 540 });
  const [ripples, setRipples] = useState<RippleCircle[]>([]);

  const spawnBurst = useCallback((cx: number, cy: number, count = 36) => {
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.3;
      const spd = 110 + Math.random() * 230;
      burstsRef.current.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - 60,
        life: 1,
        size: Math.random() * 3.5 + 1.8,
        cIdx: i % 4,
      });
    }
  }, []);

  useEffect(() => {
    if (!canvasActive) return;
    const section = sectionRef.current;
    const canvas = canvasRef.current;
    if (!section || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const m = getIntensityMultiplier(intensity);
    const scaleFactor = isPreview ? 0.65 : 1;
    let width = Math.max(1, section.clientWidth);
    let height = Math.max(1, section.clientHeight);
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let animFrameId = 0;
    let lastTime = performance.now();
    let elapsed = 0;

    const entities: SceneEntities = {
      stadium: [],
      broadcast: [],
      cricket: [],
      plexusNodes: [],
      plexusSignals: [],
      victory: [],
    };

    const initScene = () => {
      entities.stadium = [];
      entities.broadcast = [];
      entities.cricket = [];
      entities.plexusNodes = [];
      entities.plexusSignals = [];
      entities.victory = [];

      if (effectiveCanvasStyle === 'stadium') {
        const count = Math.round(34 * m * scaleFactor);
        for (let i = 0; i < count; i += 1) {
          entities.stadium.push({
            x: Math.random() * width,
            y: Math.random() * height,
            r: Math.random() * 4.5 + 1.5,
            vx: (Math.random() - 0.5) * 16,
            vy: -(Math.random() * 14 + 6),
            alpha: Math.random() * 0.4 + 0.12,
            cIdx: i % 4,
          });
        }
      } else if (effectiveCanvasStyle === 'broadcast') {
        for (let i = 0; i < 3; i += 1) {
          entities.broadcast.push({ phase: i / 3 });
        }
      } else if (effectiveCanvasStyle === 'cricket') {
        const count = Math.max(2, Math.round(3 * m));
        for (let i = 0; i < count; i += 1) {
          entities.cricket.push({
            t: i / count,
            speed: 0.18 + Math.random() * 0.08,
            dir: i % 2 === 0 ? 1 : -1,
            cIdx: i % 3,
            peak: 0.12 + Math.random() * 0.14,
          });
        }
      } else if (effectiveCanvasStyle === 'plexus') {
        const count = Math.min(72, Math.round(44 * m * scaleFactor));
        for (let i = 0; i < count; i += 1) {
          entities.plexusNodes.push({
            x: Math.random() * width,
            y: Math.random() * height,
            vx: (Math.random() - 0.5) * 26,
            vy: (Math.random() - 0.5) * 26,
            r: Math.random() * 2 + 1.4,
            cIdx: i % 3,
          });
        }
      } else if (effectiveCanvasStyle === 'victory') {
        const count = Math.round(70 * m * scaleFactor);
        for (let i = 0; i < count; i += 1) {
          entities.victory.push({
            x: Math.random() * width,
            y: Math.random() * height,
            depth: Math.random() * 0.8 + 0.3,
            vy: -(Math.random() * 48 + 18),
            vx: (Math.random() - 0.5) * 22,
            rot: Math.random() * Math.PI * 2,
            vrot: (Math.random() - 0.5) * 3,
            shape: i % 3 === 0 ? 'diamond' : 'spark',
            cIdx: i % 4,
          });
        }
      }
    };

    const resizeCanvas = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, section.clientWidth);
      height = Math.max(1, section.clientHeight);
      sizeRef.current = { width, height };
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      initScene();
    };

    resizeCanvas();
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => resizeCanvas())
        : null;
    ro?.observe(section);

    const drawFrame = (now: number) => {
      const rawDt = Math.min(0.05, (now - lastTime) / 1000 || 0.016);
      lastTime = now;
      const dt = rawDt * speed;
      elapsed += dt;

      ctx.clearRect(0, 0, width, height);
      const pal = getPalette(isDark);
      const cols: RGB[] = [pal.indigo, pal.cyan, pal.emerald, pal.amber];
      const mouse = mouseRef.current;

      switch (effectiveCanvasStyle) {
        case 'stadium': {
          const sweep = Math.sin(elapsed * 0.45) * 0.16;
          const beamAlpha = (pal.dark ? 0.16 : 0.085) * m;

          const gL = ctx.createRadialGradient(0, 0, 10, width * 0.25, height * 0.35, width * 0.72);
          gL.addColorStop(0, pal.rgba(pal.indigo, beamAlpha * 1.4));
          gL.addColorStop(0.5, pal.rgba(pal.cyan, beamAlpha * 0.6));
          gL.addColorStop(1, pal.rgba(pal.indigo, 0));
          ctx.save();
          ctx.rotate(sweep);
          ctx.fillStyle = gL;
          ctx.fillRect(-width * 0.2, -height * 0.2, width * 1.2, height * 1.4);
          ctx.restore();

          const gR = ctx.createRadialGradient(width, height, 10, width * 0.75, height * 0.65, width * 0.7);
          gR.addColorStop(0, pal.rgba(pal.emerald, beamAlpha * 1.4));
          gR.addColorStop(0.55, pal.rgba(pal.cyan, beamAlpha * 0.5));
          gR.addColorStop(1, pal.rgba(pal.emerald, 0));
          ctx.fillStyle = gR;
          ctx.fillRect(0, 0, width, height);

          for (const p of entities.stadium) {
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            if (p.y < -12) {
              p.y = height + 12;
              p.x = Math.random() * width;
            }
            if (p.x < -12) p.x = width + 12;
            if (p.x > width + 12) p.x = -12;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
            ctx.fillStyle = pal.rgba(cols[p.cIdx], p.alpha * (pal.dark ? 1.15 : 0.72) * Math.min(1.2, m));
            ctx.fill();
          }
          break;
        }

        case 'minimal': {
          const gap = 44;
          const cx = width * 0.5;
          const cy = height * 0.5;
          const maxR = Math.hypot(cx, cy) || 1;
          for (let x = gap / 2; x < width; x += gap) {
            for (let y = gap / 2; y < height; y += gap) {
              const dist = Math.hypot(x - cx, y - cy);
              const wave = 0.5 + 0.5 * Math.sin(dist * 0.012 - elapsed * 1.4);
              const fade = Math.max(0, 1 - dist / maxR);
              const alpha = (pal.dark ? 0.14 : 0.11) * (0.35 + 0.65 * wave) * (0.25 + 0.75 * fade) * m;
              ctx.beginPath();
              ctx.arc(x, y, 1.35 + wave * 0.6, 0, Math.PI * 2);
              ctx.fillStyle = pal.rgba((x + y) % 2 === 0 ? pal.indigo : pal.emerald, alpha);
              ctx.fill();
            }
          }
          break;
        }

        case 'broadcast': {
          const cx = width * 0.5;
          const cy = height * 0.36;
          const maxRad = Math.min(width, height) * 0.68;
          ctx.lineWidth = 1.5;
          for (const ring of entities.broadcast) {
            ring.phase = (ring.phase + dt * 0.22) % 1;
            const r = 48 + ring.phase * maxRad;
            const alpha = (1 - ring.phase) * (pal.dark ? 0.34 : 0.22) * m;
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.strokeStyle = pal.rgba(ring.phase < 0.5 ? pal.cyan : pal.emerald, alpha);
            ctx.stroke();
          }
          const tickCount = 24;
          const step = width / (tickCount + 1);
          for (let i = 1; i <= tickCount; i += 1) {
            const h = 4 + 8 * Math.abs(Math.sin(elapsed * 2.2 + i * 0.55));
            ctx.fillStyle = pal.rgba(i % 3 === 0 ? pal.amber : pal.cyan, (pal.dark ? 0.3 : 0.22) * m);
            ctx.fillRect(i * step - 1, height - h - 18, 2, h);
          }
          break;
        }

        case 'aurora': {
          const layers = [
            { y: 0.78, amp: 46, freq: 0.0028, spd: 0.75, color: pal.indigo, alpha: pal.dark ? 0.28 : 0.12, top: false },
            { y: 0.84, amp: 38, freq: 0.0036, spd: -0.95, color: pal.cyan, alpha: pal.dark ? 0.25 : 0.11, top: false },
            { y: 0.89, amp: 32, freq: 0.0042, spd: 1.15, color: pal.emerald, alpha: pal.dark ? 0.26 : 0.12, top: false },
            { y: 0.14, amp: 28, freq: 0.003, spd: 0.65, color: pal.emerald, alpha: pal.dark ? 0.14 : 0.06, top: true },
          ];
          for (const l of layers) {
            ctx.beginPath();
            ctx.moveTo(0, l.top ? 0 : height);
            for (let x = 0; x <= width; x += 18) {
              const wy =
                height * l.y +
                Math.sin(x * l.freq + elapsed * l.spd) * l.amp +
                Math.cos(x * l.freq * 1.6 - elapsed * l.spd * 0.7) * (l.amp * 0.35);
              ctx.lineTo(x, wy);
            }
            ctx.lineTo(width, l.top ? 0 : height);
            ctx.closePath();
            ctx.fillStyle = pal.rgba(l.color, l.alpha * m);
            ctx.fill();

            if (!l.top) {
              ctx.beginPath();
              for (let x = 0; x <= width; x += 22) {
                const wy =
                  height * l.y +
                  Math.sin(x * l.freq + elapsed * l.spd) * l.amp +
                  Math.cos(x * l.freq * 1.6 - elapsed * l.spd * 0.7) * (l.amp * 0.35);
                if (x === 0) ctx.moveTo(x, wy);
                else ctx.lineTo(x, wy);
              }
              ctx.strokeStyle = pal.rgba(pal.amber, (pal.dark ? 0.22 : 0.14) * m);
              ctx.lineWidth = 1.1;
              ctx.stroke();
            }
          }
          break;
        }

        case 'cricket': {
          const horizonY = height * 0.66;
          const cx = width * 0.5;
          const lineA = (pal.dark ? 0.2 : 0.12) * m;
          ctx.lineWidth = 1;
          for (let i = -8; i <= 8; i += 1) {
            ctx.beginPath();
            ctx.moveTo(cx + i * 26, horizonY);
            ctx.lineTo(cx + i * 165, height);
            ctx.strokeStyle = pal.rgba(pal.indigo, lineA * (1 - Math.abs(i) / 10));
            ctx.stroke();
          }
          for (let j = 0; j < 7; j += 1) {
            const prog = (j / 7 + elapsed * 0.12) % 1;
            const py = horizonY + Math.pow(prog, 2.2) * (height - horizonY);
            ctx.beginPath();
            ctx.moveTo(0, py);
            ctx.lineTo(width, py);
            ctx.strokeStyle = pal.rgba(pal.emerald, lineA * prog);
            ctx.stroke();
          }

          ctx.beginPath();
          ctx.arc(cx, height * 0.34, Math.min(width, height) * 0.26, Math.PI * 1.1, Math.PI * 1.9);
          ctx.strokeStyle = pal.rgba(pal.cyan, (pal.dark ? 0.2 : 0.12) * m);
          ctx.setLineDash([6, 8]);
          ctx.stroke();
          ctx.setLineDash([]);

          for (const arc of entities.cricket) {
            arc.t += dt * arc.speed;
            if (arc.t > 1) arc.t -= 1;
            const sx = arc.dir > 0 ? width * 0.06 : width * 0.94;
            const ex = arc.dir > 0 ? width * 0.94 : width * 0.06;
            const sy = height * 0.72;
            const cpx = width * 0.5;
            const cpy = height * arc.peak;
            const t1 = arc.t;
            const t0 = Math.max(0, t1 - 0.22);
            const pt = (t: number) => ({
              x: (1 - t) * (1 - t) * sx + 2 * (1 - t) * t * cpx + t * t * ex,
              y: (1 - t) * (1 - t) * sy + 2 * (1 - t) * t * cpy + t * t * sy,
            });
            const p0 = pt(t0);
            const p1 = pt(t1);
            const grad = ctx.createLinearGradient(p0.x, p0.y, p1.x, p1.y);
            grad.addColorStop(0, pal.rgba(cols[arc.cIdx], 0));
            grad.addColorStop(1, pal.rgba(cols[arc.cIdx], (pal.dark ? 0.85 : 0.65) * m));
            ctx.beginPath();
            for (let s = 0; s <= 12; s += 1) {
              const sp = pt(t0 + ((t1 - t0) * s) / 12);
              if (s === 0) ctx.moveTo(sp.x, sp.y);
              else ctx.lineTo(sp.x, sp.y);
            }
            ctx.strokeStyle = grad;
            ctx.lineWidth = 2.4;
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(p1.x, p1.y, 4.2, 0, Math.PI * 2);
            ctx.fillStyle = pal.rgba(pal.amber, 0.95);
            ctx.fill();
          }
          break;
        }

        case 'kinetic': {
          const step = 90;
          ctx.lineWidth = 1;
          const offset = (elapsed * 18) % step;
          for (let x = -height; x < width + height; x += step) {
            ctx.beginPath();
            ctx.moveTo(x + offset, 0);
            ctx.lineTo(x + offset - height * 0.4, height);
            ctx.strokeStyle = pal.rgba(pal.indigo, (pal.dark ? 0.08 : 0.045) * m);
            ctx.stroke();
          }
          break;
        }

        case 'plexus': {
          const maxDist = Math.min(145, width * 0.16);
          const cx = width * 0.5;
          const cy = height * 0.48;
          const clearR = Math.min(width, height) * 0.23;

          for (const n of entities.plexusNodes) {
            n.x += n.vx * dt;
            n.y += n.vy * dt;
            if (n.x < 0 || n.x > width) n.vx *= -1;
            if (n.y < 0 || n.y > height) n.vy *= -1;

            const dCenter = Math.hypot(n.x - cx, n.y - cy);
            const cFade = dCenter < clearR ? 0.35 + 0.65 * (dCenter / clearR) : 1;

            ctx.beginPath();
            ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
            ctx.fillStyle = pal.rgba(cols[n.cIdx], (pal.dark ? 0.68 : 0.48) * cFade * m);
            ctx.fill();
          }

          ctx.lineWidth = 0.9;
          for (let i = 0; i < entities.plexusNodes.length; i += 1) {
            const a = entities.plexusNodes[i];
            for (let j = i + 1; j < entities.plexusNodes.length; j += 1) {
              const b = entities.plexusNodes[j];
              const d = Math.hypot(a.x - b.x, a.y - b.y);
              if (d < maxDist) {
                const alpha = (1 - d / maxDist) * (pal.dark ? 0.3 : 0.19) * m;
                ctx.beginPath();
                ctx.moveTo(a.x, a.y);
                ctx.lineTo(b.x, b.y);
                ctx.strokeStyle = pal.rgba(pal.cyan, alpha);
                ctx.stroke();

                if (entities.plexusSignals.length < 8 && Math.random() < 0.00055 * dt * 60) {
                  entities.plexusSignals.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, t: 0 });
                }
              }
            }
            if (mouse.active) {
              const md = Math.hypot(a.x - mouse.px, a.y - mouse.py);
              if (md < maxDist * 1.15) {
                ctx.beginPath();
                ctx.moveTo(a.x, a.y);
                ctx.lineTo(mouse.px, mouse.py);
                ctx.strokeStyle = pal.rgba(pal.amber, (1 - md / (maxDist * 1.15)) * 0.45);
                ctx.stroke();
              }
            }
          }

          for (let i = entities.plexusSignals.length - 1; i >= 0; i -= 1) {
            const s = entities.plexusSignals[i];
            s.t += dt * 1.6;
            if (s.t >= 1) {
              entities.plexusSignals.splice(i, 1);
              continue;
            }
            const sx = s.ax + (s.bx - s.ax) * s.t;
            const sy = s.ay + (s.by - s.ay) * s.t;
            ctx.beginPath();
            ctx.arc(sx, sy, 2.8, 0, Math.PI * 2);
            ctx.fillStyle = pal.rgba(pal.amber, 0.95);
            ctx.fill();
          }
          break;
        }

        case 'orbital': {
          const g = ctx.createRadialGradient(
            width * 0.5,
            height * 0.52,
            20,
            width * 0.5,
            height * 0.52,
            width * 0.36
          );
          g.addColorStop(0, pal.rgba(pal.indigo, (pal.dark ? 0.2 : 0.08) * m));
          g.addColorStop(0.55, pal.rgba(pal.emerald, (pal.dark ? 0.1 : 0.04) * m));
          g.addColorStop(1, 'transparent');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, width, height);
          break;
        }

        case 'victory': {
          for (const p of entities.victory) {
            p.y += p.vy * p.depth * dt;
            p.x += p.vx * dt + Math.sin(elapsed * 2 + p.rot) * 14 * dt;
            p.rot += p.vrot * dt;
            if (p.y < -16) {
              p.y = height + 16;
              p.x = Math.random() * width;
            }
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot);
            const alpha = (pal.dark ? 0.72 : 0.52) * p.depth * Math.min(1.25, m);
            ctx.fillStyle = pal.rgba(cols[p.cIdx], alpha);
            if (p.shape === 'diamond') {
              const s = 3.2 * p.depth;
              ctx.beginPath();
              ctx.moveTo(0, -s);
              ctx.lineTo(s * 0.75, 0);
              ctx.lineTo(0, s);
              ctx.lineTo(-s * 0.75, 0);
              ctx.closePath();
              ctx.fill();
            } else {
              ctx.beginPath();
              ctx.arc(0, 0, 2.2 * p.depth, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();
          }
          break;
        }
      }

      // Celebratory burst particles
      const bursts = burstsRef.current;
      for (let i = bursts.length - 1; i >= 0; i -= 1) {
        const b = bursts[i];
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.vy += 260 * dt;
        b.life -= dt * 0.85;
        if (b.life <= 0) {
          bursts.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.size * b.life, 0, Math.PI * 2);
        ctx.fillStyle = pal.rgba(cols[b.cIdx], b.life);
        ctx.fill();
      }

      animFrameId = window.requestAnimationFrame(drawFrame);
    };

    animFrameId = window.requestAnimationFrame(drawFrame);

    return () => {
      window.cancelAnimationFrame(animFrameId);
      ro?.disconnect();
    };
  }, [effectiveCanvasStyle, canvasActive, intensity, speed, isDark, isPreview]);

  useEffect(() => {
    if (effectiveCanvasStyle !== 'orbital' && heroTiltRef.current) {
      heroTiltRef.current.style.transform = '';
    }
  }, [effectiveCanvasStyle]);

  useEffect(() => {
    if (effectiveCanvasStyle === 'victory') {
      const { width, height } = sizeRef.current;
      spawnBurst(width * 0.5, height * 0.52, 42);
    }
    if (replayKey > 0) {
      playWelcomeChime('soft', soundEnabled);
    }
  }, [effectiveCanvasStyle, replayKey, spawnBurst, soundEnabled]);

  const handleMouseMove = (e: React.MouseEvent<HTMLElement>) => {
    const el = sectionRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    mouseRef.current = { px, py, active: true };
    if (effectiveCanvasStyle === 'orbital' && heroTiltRef.current) {
      const nx = px / Math.max(1, rect.width);
      const ny = py / Math.max(1, rect.height);
      const rx = (0.5 - ny) * 9;
      const ry = (nx - 0.5) * 9;
      heroTiltRef.current.style.transform = `perspective(900px) rotateX(${rx}deg) rotateY(${ry}deg)`;
    }
  };

  const handleMouseLeave = () => {
    mouseRef.current.active = false;
    if (heroTiltRef.current) {
      heroTiltRef.current.style.transform = '';
    }
  };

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

    const { width, height } = sizeRef.current;
    spawnBurst(width * 0.5, height * 0.55, 48);
    playWelcomeChime('enter', soundEnabled);
    onEnterStage?.();
  };

  const stageStatusMeta = getLiveStageLabel(stageStatus, rouletteOpen);
  const teamsText = `${teamsCount} ${teamsCount === 1 ? 'Team' : 'Teams'}`;
  const playersText = getLivePlayerSummary(counts);

  // Fit Event Name strictly on a single horizontal line across mobile, admin preview & 4K projector
  const trimmedName = eventProfile.eventName.trim();
  const estimatedEm = Math.max(10, trimmedName.length * 0.71);
  const maxCqw = Math.min(isPreview ? 4.3 : 4.6, 86 / estimatedEm);
  const titleFontSize = isPreview
    ? `clamp(0.75rem, ${maxCqw.toFixed(2)}cqw, 2.35rem)`
    : `clamp(0.85rem, ${maxCqw.toFixed(2)}cqw, 3.85rem)`;

  const isMinimal = effectiveCanvasStyle === 'minimal';
  const isBroadcast = effectiveCanvasStyle === 'broadcast';

  const renderArenaContent = () => (
    <>
      {/* Traveling Gradient Laser Perimeter Border (Kinetic Frame & Orbital Halo) */}
      <div className="welcome-kinetic-laser" />

      {/* Broadcast Pulse Vertical Scanline Sweep */}
      <div className="welcome-scanline-sweep absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-transparent via-[#1993A8]/12 dark:via-[#2CE5A8]/14 to-transparent z-[2]" />

      {/* Victory Embers Horizon Floor Glow */}
      <div
        className="welcome-victory-floor absolute inset-x-0 bottom-0 h-44 pointer-events-none z-[1]"
        style={{
          background:
            'radial-gradient(ellipse 75% 100% at 50% 100%, rgba(29,201,146,0.22) 0%, rgba(50,72,168,0.16) 45%, rgba(245,158,11,0.1) 68%, transparent 82%)',
        }}
      />

      {/* DPR-Scaled Canvas 2D Engine */}
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none z-[1]" />

      {/* Hero Centerpiece Content */}
      <div
        key={`${effectiveCanvasStyle}-${replayKey}`}
        className={`relative z-10 w-full max-w-[1440px] mx-auto flex flex-col items-center justify-center text-center ${
          isPreview ? 'px-4 py-6' : 'px-4 sm:px-8 py-12'
        }`}
      >
        <div
          ref={heroTiltRef}
          className={`welcome-hero-tilt relative flex flex-col items-center justify-center w-full ${
            isPreview ? 'py-4 px-3' : 'py-6 px-4 sm:px-10'
          }`}
        >
          {/* Kinetic Frame Corner Brackets */}
          <span className="welcome-kinetic-bracket top-0 left-0 border-t-2 border-l-2 rounded-tl-md pointer-events-none" />
          <span className="welcome-kinetic-bracket top-0 right-0 border-t-2 border-r-2 rounded-tr-md pointer-events-none" />
          <span className="welcome-kinetic-bracket bottom-0 left-0 border-b-2 border-l-2 rounded-bl-md pointer-events-none" />
          <span className="welcome-kinetic-bracket bottom-0 right-0 border-b-2 border-r-2 rounded-br-md pointer-events-none" />

          {/* Trophy Emblem with Amber Halo, Kinetic Diamond & 3D Orbital Rings */}
          <div
            className={`welcome-reveal relative flex items-center justify-center ${
              isPreview ? 'mb-4' : 'mb-6'
            }`}
            style={{ animationDelay: '0.05s' }}
          >
            <div className="welcome-trophy-halo absolute w-28 h-28 rounded-full bg-gradient-to-tr from-[#C25B0A]/25 via-[#F59E0B]/30 to-[#D97706]/15 blur-xl pointer-events-none" />

            <div className="welcome-trophy-diamond absolute w-[88px] h-[88px] rounded-xl border border-[#1993A8]/50 dark:border-[#2CE5A8]/60 pointer-events-none" />

            <div
              className="welcome-orbital-rings absolute inset-0 flex items-center justify-center"
              style={{ perspective: '420px' }}
            >
              <div
                className="welcome-orbit-1 absolute w-36 h-36 rounded-full border-[1.5px] border-transparent"
                style={{
                  borderTopColor: 'var(--w-accent-3)',
                  borderRightColor: 'var(--w-brand-3)',
                }}
              />
              <div
                className="welcome-orbit-2 absolute w-44 h-44 rounded-full border-[1.5px] border-transparent"
                style={{
                  borderBottomColor: 'var(--w-brand-1)',
                  borderLeftColor: 'var(--w-brand-2)',
                }}
              />
            </div>

            <div
              className={`welcome-trophy-float relative flex items-center justify-center rounded-full border backdrop-blur-sm shadow-lg shadow-amber-700/10 ${
                isDark
                  ? 'bg-[#0f172a]/85 border-amber-400/30'
                  : 'bg-white/85 border-amber-500/25'
              } ${isPreview ? 'w-16 h-16' : 'w-20 h-20'}`}
            >
              <Trophy
                className={`drop-shadow-sm ${isPreview ? 'w-8 h-8' : 'w-11 h-11'} ${
                  isDark ? 'text-amber-400' : 'text-[#D97706]'
                }`}
                strokeWidth={2}
              />
            </div>
          </div>

          {/* Eyebrow: WELCOME TO (with Broadcast equalizer bars) */}
          <div
            className={`welcome-reveal flex items-center justify-center gap-3 ${
              isPreview ? 'mb-2' : 'mb-3'
            }`}
            style={{ animationDelay: '0.16s' }}
          >
            {isBroadcast && (
              <div className="flex items-end gap-1 h-4">
                <span className="welcome-eq-bar" />
                <span className="welcome-eq-bar" />
                <span className="welcome-eq-bar" />
              </div>
            )}
            <p
              className={`font-geo font-extrabold tracking-[0.28em] uppercase ${
                isPreview ? 'text-[10px]' : 'text-xs sm:text-sm'
              } ${isDark ? 'text-[#2CE5A8]' : 'text-[#3248A8]'}`}
            >
              WELCOME TO
            </p>
            {isBroadcast && (
              <div className="flex items-end gap-1 h-4">
                <span className="welcome-eq-bar" />
                <span className="welcome-eq-bar" />
                <span className="welcome-eq-bar" />
              </div>
            )}
          </div>

          {/* Clean Minimal Drawing Center Rule */}
          {isMinimal && (
            <div className="welcome-minimal-rule h-[1.5px] bg-gradient-to-r from-transparent via-[#1993A8] to-transparent mb-4 rounded-full" />
          )}

          {/* Dynamic Live Event Title (Always single horizontal line) */}
          <h1
            data-text={trimmedName}
            className={`welcome-reveal welcome-reveal-title welcome-gradient-title font-black uppercase w-full whitespace-nowrap px-2 ${
              isMinimal ? 'welcome-title-shimmer' : ''
            } ${isPreview ? 'mb-3' : 'mb-4'}`}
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
              isPreview ? 'mb-2.5' : 'mb-3.5'
            }`}
            style={{ animationDelay: '0.42s' }}
          >
            <span
              className={`h-[1.5px] w-8 sm:w-14 rounded-full bg-gradient-to-r from-transparent ${
                isDark ? 'to-[#22C3D8]/60' : 'to-[#3248A8]/45'
              }`}
            />
            <p
              className={`font-geo font-bold tracking-[0.24em] uppercase ${
                isPreview ? 'text-[10px]' : 'text-[11px] sm:text-xs md:text-sm'
              } ${isDark ? 'text-slate-400' : 'text-slate-500'}`}
            >
              {eventProfile.subtitle}
            </p>
            <span
              className={`h-[1.5px] w-8 sm:w-14 rounded-full bg-gradient-to-l from-transparent ${
                isDark ? 'to-[#2CE5A8]/60' : 'to-[#1DC992]/60'
              }`}
            />
          </div>

          {/* Dynamic Organizer */}
          <p
            className={`welcome-reveal font-medium ${
              isPreview ? 'text-xs mb-6' : 'text-sm sm:text-base mb-9'
            } ${isDark ? 'text-slate-300' : 'text-slate-600'}`}
            style={{ animationDelay: '0.54s' }}
          >
            Managed By{' '}
            <span className={`font-bold ${isDark ? 'text-[#FBBF24]' : 'text-[#C25B0A]'}`}>
              {eventProfile.managedBy}
            </span>
          </p>

          {/* CTA Button */}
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
      </div>

      {/* Live Stage Telemetry Bar (100% Real Match Data Only) */}
      <div
        className={`relative z-10 w-full flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 ${
          isPreview ? 'px-4 pb-4 pt-1' : 'px-6 pb-6 pt-2'
        }`}
      >
        <div
          className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full border text-[11px] font-semibold backdrop-blur-md shadow-sm ${
            isDark
              ? 'bg-slate-800/75 border-slate-700/70 text-slate-300'
              : 'bg-white/85 border-slate-200/90 text-slate-600'
          }`}
        >
          <span className={`w-2 h-2 rounded-full ${stageStatusMeta.dotClass}`} />
          {stageStatusMeta.label}
        </div>
        <div
          className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full border text-[11px] font-semibold backdrop-blur-md shadow-sm tabular-nums-strict ${
            isDark
              ? 'bg-slate-800/75 border-slate-700/70 text-slate-300'
              : 'bg-white/85 border-slate-200/90 text-slate-600'
          }`}
        >
          <Users className={`w-3.5 h-3.5 ${isDark ? 'text-[#5B7BFF]' : 'text-[#3248A8]'}`} />
          {teamsText}
        </div>
        <div
          className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full border text-[11px] font-semibold backdrop-blur-md shadow-sm tabular-nums-strict ${
            isDark
              ? 'bg-slate-800/75 border-slate-700/70 text-slate-300'
              : 'bg-white/85 border-slate-200/90 text-slate-600'
          }`}
        >
          <User className={`w-3.5 h-3.5 ${isDark ? 'text-[#FBBF24]' : 'text-[#C25B0A]'}`} />
          {playersText}
        </div>
      </div>
    </>
  );

  if (isPlaygroundTheme) {
    return (
      <div
        style={{ containerType: 'inline-size' } as React.CSSProperties}
        className={`relative w-full overflow-hidden flex flex-col ${
          isPreview
            ? 'h-[390px] min-h-[390px] rounded-2xl'
            : 'flex-1 min-h-[calc(100vh-92px)] rounded-[28px]'
        }`}
      >
        <div
          className={`welcome-playground-underlay absolute inset-0 ${
            introPhase === 'cricket_intro' ? 'is-staging' : 'is-live'
          }`}
        >
          <CricketPlaygroundView
            players={players}
            soundEnabled={soundEnabled}
            speed={speed}
            isPreview={isPreview}
            isActive={introPhase !== 'cricket_intro'}
            onEnterStage={onEnterStage}
          />
        </div>

        {introPhase !== 'live_playground' && (
          <section
            ref={sectionRef}
            data-welcome-style="cricket"
            onMouseMove={handleMouseMove}
            onMouseLeave={handleMouseLeave}
            style={{ '--speed-mult': String(speed) } as React.CSSProperties}
            className={`welcome-stage-card welcome-arena-overlay absolute inset-0 w-full h-full overflow-hidden flex flex-col items-center justify-center z-40 ${
              introPhase === 'crossfading' ? 'is-exiting' : ''
            }`}
          >
            {renderArenaContent()}
          </section>
        )}
      </div>
    );
  }

  return (
    <section
      ref={sectionRef}
      data-welcome-style={effectiveCanvasStyle}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={
        {
          containerType: 'inline-size',
          '--speed-mult': String(speed),
        } as React.CSSProperties
      }
      className={`welcome-stage-card relative w-full overflow-hidden flex flex-col items-center justify-center ${
        isPreview
          ? 'min-h-[390px] rounded-2xl'
          : 'flex-1 min-h-[calc(100vh-92px)] rounded-[28px]'
      }`}
    >
      {renderArenaContent()}
    </section>
  );
};
