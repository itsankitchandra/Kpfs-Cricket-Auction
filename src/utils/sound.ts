export const SOUND_MASTER_GAIN = 1.0;

export const SOUND_CUE_PEAKS = {
  bidTickPrimary: 1.0,
  bidTickHarmonic: 0.45,
  timerWarning: 1.0,
  soldThud: 1.0,
  soldChimeNote: 0.85,
  unsoldTone: 0.82,
  rouletteTickPrimary: 1.0,
  rouletteTickClick: 0.5,
  casinoJackpotNote: 0.85,
  welcomeChime: 0.95,
} as const;

/**
 * Web Audio API sound generator for broadcast auction cues at maximum clean output level.
 * Uses a master DynamicsCompressorNode limiter so loud layered chords never clip digitally.
 */
class AuctionSoundEngine {
  private ctx: AudioContext | null = null;
  private masterOut: GainNode | null = null;
  private unlockBound = false;

  private bindUnlockListeners(): void {
    if (this.unlockBound || typeof window === 'undefined') return;
    this.unlockBound = true;
    const resumeCtx = () => {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', resumeCtx, { passive: true, capture: true });
    window.addEventListener('touchstart', resumeCtx, { passive: true, capture: true });
    window.addEventListener('keydown', resumeCtx, { passive: true, capture: true });
  }

  private getContext(): { ctx: AudioContext; output: AudioNode } | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    this.bindUnlockListeners();
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (!this.masterOut) {
      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-4, this.ctx.currentTime);
      compressor.knee.setValueAtTime(6, this.ctx.currentTime);
      compressor.ratio.setValueAtTime(12, this.ctx.currentTime);
      compressor.attack.setValueAtTime(0.002, this.ctx.currentTime);
      compressor.release.setValueAtTime(0.12, this.ctx.currentTime);

      const masterGain = this.ctx.createGain();
      masterGain.gain.setValueAtTime(SOUND_MASTER_GAIN, this.ctx.currentTime);

      compressor.connect(this.ctx.destination);
      masterGain.connect(compressor);
      this.masterOut = masterGain;
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return { ctx: this.ctx, output: this.masterOut };
  }

  playBidTick(enabled: boolean): void {
    if (!enabled) return;
    const audio = this.getContext();
    if (!audio) return;
    const { ctx, output } = audio;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.06);

    gain.gain.setValueAtTime(SOUND_CUE_PEAKS.bidTickPrimary, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    osc.connect(gain);
    gain.connect(output);

    osc.start(now);
    osc.stop(now + 0.12);

    const overtone = ctx.createOscillator();
    const overtoneGain = ctx.createGain();
    overtone.type = 'sine';
    overtone.frequency.setValueAtTime(1320, now);
    overtone.frequency.exponentialRampToValueAtTime(1960, now + 0.055);
    overtoneGain.gain.setValueAtTime(SOUND_CUE_PEAKS.bidTickHarmonic, now);
    overtoneGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    overtone.connect(overtoneGain);
    overtoneGain.connect(output);
    overtone.start(now);
    overtone.stop(now + 0.09);
  }

  playTimerWarning(enabled: boolean): void {
    if (!enabled) return;
    const audio = this.getContext();
    if (!audio) return;
    const { ctx, output } = audio;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.setValueAtTime(740, now + 0.065);

    gain.gain.setValueAtTime(SOUND_CUE_PEAKS.timerWarning, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

    osc.connect(gain);
    gain.connect(output);

    osc.start(now);
    osc.stop(now + 0.18);
  }

  playSoldChime(enabled: boolean): void {
    if (!enabled) return;
    const audio = this.getContext();
    if (!audio) return;
    const { ctx, output } = audio;

    const now = ctx.currentTime;

    // 1. Gavel impact thud
    const thudOsc = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thudOsc.type = 'sine';
    thudOsc.frequency.setValueAtTime(175, now);
    thudOsc.frequency.exponentialRampToValueAtTime(48, now + 0.18);
    thudGain.gain.setValueAtTime(SOUND_CUE_PEAKS.soldThud, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    thudOsc.connect(thudGain);
    thudGain.connect(output);
    thudOsc.start(now);
    thudOsc.stop(now + 0.21);

    // 2. Celebratory broadcast major triad chime (C5 - E5 - G5 - C6)
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const start = now + 0.08 + idx * 0.075;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(SOUND_CUE_PEAKS.soldChimeNote, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.45);

      osc.connect(gain);
      gain.connect(output);
      osc.start(start);
      osc.stop(start + 0.47);
    });
  }

  playUnsoldTone(enabled: boolean): void {
    if (!enabled) return;
    const audio = this.getContext();
    if (!audio) return;
    const { ctx, output } = audio;

    const now = ctx.currentTime;
    const freqs = [330, 247];
    freqs.forEach((freq, i) => {
      const start = now + i * 0.11;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(SOUND_CUE_PEAKS.unsoldTone, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.2);

      osc.connect(gain);
      gain.connect(output);
      osc.start(start);
      osc.stop(start + 0.22);
    });
  }

  /** Crisp ivory-ball-on-fret click as the Casino Roulette wheel spins past pockets. */
  playRouletteTick(enabled: boolean, pitchMultiplier = 1): void {
    if (!enabled) return;
    const audio = this.getContext();
    if (!audio) return;
    const { ctx, output } = audio;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const baseFreq = Math.max(420, Math.min(1300, 920 * pitchMultiplier));
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.028);

    gain.gain.setValueAtTime(SOUND_CUE_PEAKS.rouletteTickPrimary, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);

    osc.connect(gain);
    gain.connect(output);
    osc.start(now);
    osc.stop(now + 0.035);

    const clickOsc = ctx.createOscillator();
    const clickGain = ctx.createGain();
    clickOsc.type = 'sine';
    clickOsc.frequency.setValueAtTime(Math.min(2400, baseFreq * 1.8), now);
    clickOsc.frequency.exponentialRampToValueAtTime(620, now + 0.014);
    clickGain.gain.setValueAtTime(SOUND_CUE_PEAKS.rouletteTickClick, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.018);
    clickOsc.connect(clickGain);
    clickGain.connect(output);
    clickOsc.start(now);
    clickOsc.stop(now + 0.02);
  }

  /** Celebratory brass-like arpeggio when a player lands on the Casino Roulette wheel. */
  playCasinoJackpot(enabled: boolean): void {
    if (!enabled) return;
    const audio = this.getContext();
    if (!audio) return;
    const { ctx, output } = audio;

    const now = ctx.currentTime;
    const notes = [587.33, 739.99, 880, 1174.66];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(SOUND_CUE_PEAKS.casinoJackpotNote, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.4);

      osc.connect(gain);
      gain.connect(output);
      osc.start(start);
      osc.stop(start + 0.42);
    });
  }

  /** Max-volume stage transition chime used on the Welcome Stage screen. */
  playWelcomeChime(type: 'soft' | 'enter', enabled: boolean): void {
    if (!enabled) return;
    const audio = this.getContext();
    if (!audio) return;
    const { ctx, output } = audio;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(type === 'enter' ? 587.33 : 440, now);
    osc.frequency.exponentialRampToValueAtTime(type === 'enter' ? 880 : 554.37, now + 0.14);

    gain.gain.setValueAtTime(SOUND_CUE_PEAKS.welcomeChime, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);

    osc.connect(gain);
    gain.connect(output);
    osc.start(now);
    osc.stop(now + 0.34);
  }
}

export const soundEngine = new AuctionSoundEngine();
