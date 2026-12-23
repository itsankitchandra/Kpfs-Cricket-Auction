import test from 'node:test';
import assert from 'node:assert/strict';
import { SOUND_CUE_PEAKS, SOUND_MASTER_GAIN, soundEngine } from '../src/utils/sound.ts';

function createParamRecorder(initial = 0) {
  const calls: Array<[string, number, number]> = [];
  return {
    value: initial,
    calls,
    setValueAtTime(v: number, t: number) {
      this.value = v;
      calls.push(['setValueAtTime', v, t]);
    },
    linearRampToValueAtTime(v: number, t: number) {
      calls.push(['linearRampToValueAtTime', v, t]);
    },
    exponentialRampToValueAtTime(v: number, t: number) {
      calls.push(['exponentialRampToValueAtTime', v, t]);
    },
  };
}

test('SOUND_MASTER_GAIN and cue peak gains run at maximum clean broadcast levels', () => {
  assert.equal(SOUND_MASTER_GAIN, 1.0);
  assert.equal(SOUND_CUE_PEAKS.bidTickPrimary, 1.0);
  assert.equal(SOUND_CUE_PEAKS.timerWarning, 1.0);
  assert.equal(SOUND_CUE_PEAKS.soldThud, 1.0);
  assert.equal(SOUND_CUE_PEAKS.rouletteTickPrimary, 1.0);
  assert.equal(SOUND_CUE_PEAKS.welcomeChime, 0.95);
  assert.ok(SOUND_CUE_PEAKS.soldChimeNote >= 0.8);
  assert.ok(SOUND_CUE_PEAKS.unsoldTone >= 0.8);
  assert.ok(SOUND_CUE_PEAKS.casinoJackpotNote >= 0.8);
});

test('soundEngine routes cues through compressor + master gain at 1.0 and respects muted toggle', () => {
  const prevWindow = globalThis.window;

  const createdGains: Array<ReturnType<typeof createParamRecorder>> = [];
  let compressorCount = 0;
  let oscStarts = 0;

  class MockAudioContext {
    currentTime = 10;
    state = 'running';
    destination = {};
    resume() {
      return Promise.resolve();
    }
    createDynamicsCompressor() {
      compressorCount += 1;
      return {
        threshold: createParamRecorder(),
        knee: createParamRecorder(),
        ratio: createParamRecorder(),
        attack: createParamRecorder(),
        release: createParamRecorder(),
        connect() {},
      };
    }
    createGain() {
      const gain = createParamRecorder();
      createdGains.push(gain);
      return { gain, connect() {} };
    }
    createOscillator() {
      return {
        type: 'sine',
        frequency: createParamRecorder(),
        connect() {},
        start() {
          oscStarts += 1;
        },
        stop() {},
      };
    }
  }

  Object.assign(globalThis, {
    window: {
      AudioContext: MockAudioContext,
      addEventListener() {},
      removeEventListener() {},
    },
  });

  try {
    // When muted (enabled = false), no oscillators should start
    soundEngine.playBidTick(false);
    soundEngine.playTimerWarning(false);
    soundEngine.playSoldChime(false);
    soundEngine.playUnsoldTone(false);
    soundEngine.playRouletteTick(false);
    soundEngine.playCasinoJackpot(false);
    soundEngine.playWelcomeChime('enter', false);
    assert.equal(oscStarts, 0);

    // When unmuted (enabled = true), all cues play through master compressor with max gain
    soundEngine.playBidTick(true);
    soundEngine.playTimerWarning(true);
    soundEngine.playSoldChime(true);
    soundEngine.playUnsoldTone(true);
    soundEngine.playRouletteTick(true, 1.2);
    soundEngine.playCasinoJackpot(true);
    soundEngine.playWelcomeChime('enter', true);

    assert.equal(compressorCount, 1);
    assert.equal(createdGains[0]?.value, 1.0);
    assert.ok(oscStarts >= 16);
  } finally {
    Object.assign(globalThis, { window: prevWindow });
  }
});
