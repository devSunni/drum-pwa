(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.DrumEngine = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MIN_BPM = 40;
  const MAX_BPM = 220;
  const DEFAULT_BPM = 110;
  const MIN_GAIN = 0.0001;
  const MASTER_HEADROOM = 0.78;
  const MAX_GLOBAL_VOICES = 24;
  const CHOKE_FADE_SEC = 0.018;

  // 10-pad ergonomic studio drum kit (5x2 on landscape/desktop, 3x3 + wide Kick on portrait)
  const PAD_DEFINITIONS = Object.freeze([
    {
      id: 'crash',
      name: 'Crash',
      sub: 'Cymbal',
      key: 'Q',
      code: 'KeyQ',
      altCodes: ['KeyU'],
      category: 'cymbal',
      chokeGroup: 'crash',
      maxVoices: 2,
      accent: 'amber',
      row: 1
    },
    {
      id: 'hihat-open',
      name: 'Open HH',
      sub: 'Hi-Hat',
      key: 'W',
      code: 'KeyW',
      altCodes: ['KeyI'],
      category: 'hihat',
      chokeGroup: 'hihat',
      maxVoices: 1,
      accent: 'amber',
      row: 1
    },
    {
      id: 'tom-high',
      name: 'High Tom',
      sub: 'Tom 1',
      key: 'E',
      code: 'KeyE',
      altCodes: ['KeyO'],
      category: 'tom',
      chokeGroup: null,
      maxVoices: 2,
      accent: 'sky',
      row: 1
    },
    {
      id: 'tom-mid',
      name: 'Mid Tom',
      sub: 'Tom 2',
      key: 'R',
      code: 'KeyR',
      altCodes: ['KeyP'],
      category: 'tom',
      chokeGroup: null,
      maxVoices: 2,
      accent: 'sky',
      row: 1
    },
    {
      id: 'ride',
      name: 'Ride',
      sub: 'Cymbal',
      key: 'T',
      code: 'KeyT',
      altCodes: ['BracketLeft'],
      category: 'cymbal',
      chokeGroup: null,
      maxVoices: 2,
      accent: 'amber',
      row: 1
    },
    {
      id: 'hihat-closed',
      name: 'Closed HH',
      sub: 'Chokes Open',
      key: 'A',
      code: 'KeyA',
      altCodes: ['KeyJ'],
      category: 'hihat',
      chokeGroup: 'hihat',
      maxVoices: 1,
      accent: 'amber',
      row: 2
    },
    {
      id: 'snare',
      name: 'Snare',
      sub: 'Center',
      key: 'S',
      code: 'KeyS',
      altCodes: ['KeyK'],
      category: 'snare',
      chokeGroup: null,
      maxVoices: 3,
      accent: 'white',
      row: 2
    },
    {
      id: 'kick',
      name: 'Kick',
      sub: 'Bass Drum',
      key: 'Space',
      code: 'Space',
      altCodes: ['KeyD', 'KeyB', 'KeyV'],
      category: 'kick',
      chokeGroup: null,
      maxVoices: 2,
      accent: 'coral',
      row: 2
    },
    {
      id: 'rimshot',
      name: 'Rimshot',
      sub: 'Sidestick',
      key: 'F',
      code: 'KeyF',
      altCodes: ['KeyL'],
      category: 'snare',
      chokeGroup: null,
      maxVoices: 2,
      accent: 'white',
      row: 2
    },
    {
      id: 'tom-floor',
      name: 'Floor Tom',
      sub: 'Tom 3',
      key: 'G',
      code: 'KeyG',
      altCodes: ['Semicolon'],
      category: 'tom',
      chokeGroup: null,
      maxVoices: 2,
      accent: 'sky',
      row: 2
    }
  ]);

  const PAD_MAP = Object.freeze(
    PAD_DEFINITIONS.reduce((acc, pad) => {
      acc[pad.id] = pad;
      return acc;
    }, {})
  );

  // Build keyboard code -> padId lookup table
  const KEY_CODE_TO_PAD = Object.freeze(
    PAD_DEFINITIONS.reduce((acc, pad) => {
      acc[pad.code] = pad.id;
      for (const alt of pad.altCodes) {
        acc[alt] = pad.id;
      }
      return acc;
    }, {})
  );

  // Classic inharmonic metallic ratios (6-oscillator cluster)
  const METAL_RATIOS = Object.freeze([205.3, 296.1, 369.6, 415.3, 543.0, 800.0]);

  const KIT_PRESETS = Object.freeze({
    acoustic: {
      id: 'acoustic',
      name: 'Acoustic Studio',
      shortName: 'Acoustic',
      description: 'Maple shells & bright bronze cymbals',
      voices: {
        kick: {
          startHz: 152, midHz: 52, endHz: 36, pitchTime: 0.042, decay: 0.34,
          clickHz: 1900, clickGain: 0.24, clickDecay: 0.018, bodyGain: 0.56,
          wave: 'sine', lpHz: 2800, attack: 0.002
        },
        snare: {
          bodyStartHz: 205, bodyEndHz: 142, bodyDecay: 0.115, bodyGain: 0.34,
          noiseHpHz: 1200, noiseBpHz: 3100, noiseBpQ: 0.85, noiseDecay: 0.21, noiseGain: 0.38,
          snapHz: 4200, snapGain: 0.14, snapDecay: 0.022, noiseType: 'white', attack: 0.0018
        },
        rimshot: {
          f1: 440, f2: 985, f3: 1780, toneDecay: 0.068, toneGain: 0.32,
          clickBpHz: 2650, clickQ: 2.2, clickDecay: 0.032, clickGain: 0.24, attack: 0.0015
        },
        'hihat-closed': {
          metalScale: 1.12, metalGain: 0.16, hpHz: 7200, lpHz: 15500,
          noiseGain: 0.26, decay: 0.058, attack: 0.0015
        },
        'hihat-open': {
          metalScale: 1.12, metalGain: 0.18, hpHz: 6800, lpHz: 15500,
          noiseGain: 0.28, decay: 0.48, attack: 0.0025
        },
        crash: {
          metalScale: 0.94, metalGain: 0.16, bpHz: 4100, hpHz: 6800, lpHz: 15000,
          noiseGain: 0.30, decay: 1.55, attack: 0.008
        },
        ride: {
          bellFreqs: [587, 845, 1215, 2720], bellGain: 0.18,
          pingHz: 4600, pingQ: 3.4, pingGain: 0.20, pingDecay: 0.045,
          washHpHz: 5600, washGain: 0.15, decay: 1.05, attack: 0.002
        },
        'tom-high': {
          startHz: 235, endHz: 162, overtoneRatio: 1.58, decay: 0.29,
          bodyGain: 0.44, overtoneGain: 0.12, clickHz: 2200, clickGain: 0.12, attack: 0.002
        },
        'tom-mid': {
          startHz: 175, endHz: 118, overtoneRatio: 1.58, decay: 0.35,
          bodyGain: 0.46, overtoneGain: 0.12, clickHz: 1850, clickGain: 0.11, attack: 0.002
        },
        'tom-floor': {
          startHz: 120, endHz: 76, overtoneRatio: 1.56, decay: 0.44,
          bodyGain: 0.48, overtoneGain: 0.11, clickHz: 1450, clickGain: 0.10, attack: 0.002
        }
      }
    },
    electronic: {
      id: 'electronic',
      name: 'Electronic 808',
      shortName: '808',
      description: 'Deep sub bass & crisp analog synth percussion',
      voices: {
        kick: {
          startHz: 128, midHz: 48, endHz: 33, pitchTime: 0.055, decay: 0.56,
          clickHz: 2400, clickGain: 0.18, clickDecay: 0.012, bodyGain: 0.58,
          wave: 'sine', lpHz: 2200, attack: 0.002
        },
        snare: {
          bodyStartHz: 225, bodyEndHz: 158, bodyDecay: 0.095, bodyGain: 0.32,
          noiseHpHz: 1850, noiseBpHz: 3900, noiseBpQ: 0.7, noiseDecay: 0.185, noiseGain: 0.40,
          snapHz: 5200, snapGain: 0.16, snapDecay: 0.018, noiseType: 'white', attack: 0.0015
        },
        rimshot: {
          f1: 525, f2: 1190, f3: 2150, toneDecay: 0.052, toneGain: 0.34,
          clickBpHz: 3200, clickQ: 2.8, clickDecay: 0.025, clickGain: 0.22, attack: 0.0015
        },
        'hihat-closed': {
          metalScale: 1.0, metalGain: 0.22, hpHz: 8200, lpHz: 16500,
          noiseGain: 0.22, decay: 0.048, attack: 0.0015
        },
        'hihat-open': {
          metalScale: 1.0, metalGain: 0.24, hpHz: 7800, lpHz: 16500,
          noiseGain: 0.24, decay: 0.44, attack: 0.002
        },
        crash: {
          metalScale: 1.08, metalGain: 0.20, bpHz: 5200, hpHz: 7800, lpHz: 16500,
          noiseGain: 0.28, decay: 1.35, attack: 0.006
        },
        ride: {
          bellFreqs: [640, 962, 1485, 3120], bellGain: 0.20,
          pingHz: 5200, pingQ: 3.8, pingGain: 0.18, pingDecay: 0.038,
          washHpHz: 6800, washGain: 0.14, decay: 0.85, attack: 0.0018
        },
        'tom-high': {
          startHz: 270, endHz: 142, overtoneRatio: 1.5, decay: 0.26,
          bodyGain: 0.46, overtoneGain: 0.08, clickHz: 2500, clickGain: 0.10, attack: 0.0018
        },
        'tom-mid': {
          startHz: 192, endHz: 98, overtoneRatio: 1.5, decay: 0.32,
          bodyGain: 0.48, overtoneGain: 0.08, clickHz: 2000, clickGain: 0.09, attack: 0.0018
        },
        'tom-floor': {
          startHz: 132, endHz: 66, overtoneRatio: 1.48, decay: 0.40,
          bodyGain: 0.50, overtoneGain: 0.08, clickHz: 1600, clickGain: 0.09, attack: 0.0018
        }
      }
    },
    lofi: {
      id: 'lofi',
      name: 'Lo-Fi Jazz',
      shortName: 'Lo-Fi',
      description: 'Warm brushed vintage tone & woody resonance',
      voices: {
        kick: {
          startHz: 122, midHz: 50, endHz: 40, pitchTime: 0.036, decay: 0.27,
          clickHz: 1150, clickGain: 0.14, clickDecay: 0.022, bodyGain: 0.52,
          wave: 'sine', lpHz: 920, attack: 0.003
        },
        snare: {
          bodyStartHz: 174, bodyEndHz: 128, bodyDecay: 0.13, bodyGain: 0.30,
          noiseHpHz: 900, noiseBpHz: 2250, noiseBpQ: 0.9, noiseDecay: 0.24, noiseGain: 0.34,
          snapHz: 2600, snapGain: 0.09, snapDecay: 0.026, noiseType: 'pink', attack: 0.003
        },
        rimshot: {
          f1: 388, f2: 792, f3: 1420, toneDecay: 0.072, toneGain: 0.30,
          clickBpHz: 1850, clickQ: 2.0, clickDecay: 0.034, clickGain: 0.18, attack: 0.002
        },
        'hihat-closed': {
          metalScale: 0.88, metalGain: 0.13, hpHz: 5200, lpHz: 9600,
          noiseGain: 0.24, decay: 0.065, attack: 0.0025
        },
        'hihat-open': {
          metalScale: 0.88, metalGain: 0.15, hpHz: 4900, lpHz: 9600,
          noiseGain: 0.25, decay: 0.42, attack: 0.004
        },
        crash: {
          metalScale: 0.84, metalGain: 0.14, bpHz: 3200, hpHz: 4800, lpHz: 8800,
          noiseGain: 0.26, decay: 1.45, attack: 0.012
        },
        ride: {
          bellFreqs: [512, 742, 1085, 2240], bellGain: 0.16,
          pingHz: 3450, pingQ: 2.8, pingGain: 0.17, pingDecay: 0.055,
          washHpHz: 4200, washGain: 0.16, decay: 1.15, attack: 0.003
        },
        'tom-high': {
          startHz: 212, endHz: 164, overtoneRatio: 1.58, decay: 0.30,
          bodyGain: 0.42, overtoneGain: 0.10, clickHz: 1500, clickGain: 0.08, attack: 0.003
        },
        'tom-mid': {
          startHz: 158, endHz: 118, overtoneRatio: 1.58, decay: 0.36,
          bodyGain: 0.44, overtoneGain: 0.10, clickHz: 1250, clickGain: 0.08, attack: 0.003
        },
        'tom-floor': {
          startHz: 110, endHz: 80, overtoneRatio: 1.55, decay: 0.44,
          bodyGain: 0.46, overtoneGain: 0.09, clickHz: 1050, clickGain: 0.07, attack: 0.003
        }
      }
    }
  });

  const KIT_ORDER = Object.freeze(['acoustic', 'electronic', 'lofi']);

  const VIEW_MODES = Object.freeze(['kit', 'pad']);
  const DEFAULT_VIEW_MODE = 'kit';

  // Overhead drummer's-view circular drum kit coordinates (guaranteed zero overlap)
  const KIT_LAYOUT_LANDSCAPE = Object.freeze({
    width: 1000,
    height: 617,
    items: Object.freeze([
      { id: 'crash', cx: 165, cy: 145, r: 104, kind: 'cymbal', lugs: 0 },
      { id: 'tom-high', cx: 392, cy: 165, r: 82, kind: 'tom', lugs: 6 },
      { id: 'tom-mid', cx: 596, cy: 165, r: 88, kind: 'tom', lugs: 6 },
      { id: 'ride', cx: 832, cy: 154, r: 112, kind: 'cymbal', lugs: 0 },
      { id: 'hihat-open', cx: 108, cy: 362, r: 72, kind: 'hihat', lugs: 0 },
      { id: 'hihat-closed', cx: 176, cy: 518, r: 72, kind: 'hihat', lugs: 0 },
      { id: 'snare', cx: 334, cy: 372, r: 94, kind: 'snare', lugs: 8 },
      { id: 'rimshot', cx: 346, cy: 540, r: 58, kind: 'rimshot', lugs: 4 },
      { id: 'kick', cx: 562, cy: 466, r: 112, kind: 'kick', lugs: 8 },
      { id: 'tom-floor', cx: 804, cy: 424, r: 104, kind: 'tom', lugs: 8 }
    ])
  });

  const KIT_LAYOUT_PORTRAIT = Object.freeze({
    width: 620,
    height: 1000,
    items: Object.freeze([
      { id: 'crash', cx: 126, cy: 118, r: 98, kind: 'cymbal', lugs: 0 },
      { id: 'ride', cx: 488, cy: 124, r: 104, kind: 'cymbal', lugs: 0 },
      { id: 'tom-high', cx: 216, cy: 326, r: 82, kind: 'tom', lugs: 6 },
      { id: 'tom-mid', cx: 408, cy: 326, r: 86, kind: 'tom', lugs: 6 },
      { id: 'hihat-open', cx: 98, cy: 496, r: 76, kind: 'hihat', lugs: 0 },
      { id: 'hihat-closed', cx: 108, cy: 676, r: 76, kind: 'hihat', lugs: 0 },
      { id: 'snare', cx: 298, cy: 542, r: 98, kind: 'snare', lugs: 8 },
      { id: 'tom-floor', cx: 510, cy: 566, r: 94, kind: 'tom', lugs: 8 },
      { id: 'rimshot', cx: 176, cy: 846, r: 68, kind: 'rimshot', lugs: 4 },
      { id: 'kick', cx: 404, cy: 836, r: 122, kind: 'kick', lugs: 8 }
    ])
  });

  // 16-step groove patterns (steps 0..15 = 1 bar of 16th notes)
  const GROOVE_PATTERNS = Object.freeze({
    rock: {
      id: 'rock',
      name: 'Rock 8',
      defaultBpm: 112,
      steps: [
        [{ pad: 'kick', v: 1.0 }, { pad: 'hihat-closed', v: 0.78 }],
        [],
        [{ pad: 'hihat-closed', v: 0.58 }],
        [],
        [{ pad: 'snare', v: 0.96 }, { pad: 'hihat-closed', v: 0.76 }],
        [],
        [{ pad: 'hihat-closed', v: 0.58 }],
        [{ pad: 'kick', v: 0.78 }],
        [{ pad: 'kick', v: 0.94 }, { pad: 'hihat-closed', v: 0.76 }],
        [],
        [{ pad: 'kick', v: 0.82 }, { pad: 'hihat-closed', v: 0.62 }],
        [],
        [{ pad: 'snare', v: 0.98 }, { pad: 'hihat-closed', v: 0.78 }],
        [],
        [{ pad: 'hihat-open', v: 0.68 }],
        []
      ]
    },
    funk: {
      id: 'funk',
      name: 'Funk',
      defaultBpm: 104,
      steps: [
        [{ pad: 'kick', v: 1.0 }, { pad: 'hihat-closed', v: 0.8 }],
        [{ pad: 'hihat-closed', v: 0.45 }],
        [{ pad: 'hihat-closed', v: 0.68 }],
        [{ pad: 'kick', v: 0.76 }],
        [{ pad: 'snare', v: 0.96 }, { pad: 'hihat-closed', v: 0.78 }],
        [{ pad: 'hihat-closed', v: 0.45 }],
        [{ pad: 'hihat-closed', v: 0.68 }],
        [{ pad: 'rimshot', v: 0.52 }],
        [{ pad: 'hihat-closed', v: 0.74 }],
        [{ pad: 'snare', v: 0.44 }],
        [{ pad: 'kick', v: 0.92 }, { pad: 'hihat-closed', v: 0.72 }],
        [{ pad: 'hihat-closed', v: 0.48 }],
        [{ pad: 'snare', v: 0.98 }, { pad: 'hihat-closed', v: 0.8 }],
        [],
        [{ pad: 'hihat-open', v: 0.65 }],
        [{ pad: 'kick', v: 0.68 }]
      ]
    },
    lofi: {
      id: 'lofi',
      name: 'Lo-Fi',
      defaultBpm: 84,
      steps: [
        [{ pad: 'kick', v: 0.92 }, { pad: 'hihat-closed', v: 0.62 }],
        [],
        [{ pad: 'hihat-closed', v: 0.48 }],
        [],
        [{ pad: 'snare', v: 0.84 }, { pad: 'hihat-closed', v: 0.58 }],
        [],
        [{ pad: 'hihat-closed', v: 0.45 }],
        [{ pad: 'kick', v: 0.68 }],
        [{ pad: 'hihat-closed', v: 0.6 }],
        [{ pad: 'rimshot', v: 0.46 }],
        [{ pad: 'kick', v: 0.85 }, { pad: 'hihat-closed', v: 0.5 }],
        [],
        [{ pad: 'snare', v: 0.88 }, { pad: 'hihat-closed', v: 0.58 }],
        [],
        [{ pad: 'hihat-open', v: 0.46 }],
        []
      ]
    },
    house: {
      id: 'house',
      name: 'House',
      defaultBpm: 122,
      steps: [
        [{ pad: 'kick', v: 1.0 }, { pad: 'hihat-closed', v: 0.52 }],
        [],
        [{ pad: 'hihat-open', v: 0.68 }],
        [],
        [{ pad: 'kick', v: 0.96 }, { pad: 'snare', v: 0.86 }, { pad: 'hihat-closed', v: 0.62 }],
        [],
        [{ pad: 'hihat-open', v: 0.68 }],
        [{ pad: 'rimshot', v: 0.44 }],
        [{ pad: 'kick', v: 0.98 }, { pad: 'hihat-closed', v: 0.58 }],
        [],
        [{ pad: 'hihat-open', v: 0.68 }],
        [],
        [{ pad: 'kick', v: 0.96 }, { pad: 'snare', v: 0.88 }, { pad: 'hihat-closed', v: 0.62 }],
        [],
        [{ pad: 'hihat-open', v: 0.72 }],
        [{ pad: 'hihat-closed', v: 0.5 }]
      ]
    },
    jazz: {
      id: 'jazz',
      name: 'Jazz',
      defaultBpm: 126,
      steps: [
        [{ pad: 'ride', v: 0.85 }, { pad: 'kick', v: 0.72 }],
        [],
        [],
        [],
        [{ pad: 'ride', v: 0.78 }, { pad: 'hihat-closed', v: 0.66 }],
        [],
        [],
        [{ pad: 'ride', v: 0.62 }, { pad: 'rimshot', v: 0.48 }],
        [{ pad: 'ride', v: 0.84 }],
        [],
        [{ pad: 'kick', v: 0.58 }],
        [],
        [{ pad: 'ride', v: 0.78 }, { pad: 'hihat-closed', v: 0.68 }],
        [],
        [{ pad: 'snare', v: 0.54 }],
        [{ pad: 'ride', v: 0.64 }]
      ]
    }
  });

  function clamp(value, min, max) {
    if (!Number.isFinite(value)) return min;
    return Math.min(max, Math.max(min, value));
  }

  function clampBpm(bpm) {
    return Math.round(clamp(Number(bpm), MIN_BPM, MAX_BPM));
  }

  /**
   * Smooth, monotonically increasing soft-clipper transfer curve.
   * Linear near 0 (preserves acoustic clarity) and strictly bounded within [-0.96, +0.96]
   * so digital hard-clipping is mathematically impossible under extreme polyphony.
   */
  function makeSoftClipCurve(samples, ceiling) {
    const n = Math.max(256, samples || 2048);
    const maxAmp = clamp(ceiling == null ? 0.96 : ceiling, 0.5, 0.99);
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / (n - 1) - 1;
      // Exact unity gain at x=0 (f'(0) = 1) with smooth asymptotic saturation < maxAmp
      curve[i] = maxAmp * Math.tanh(x / maxAmp);
    }
    return curve;
  }

  /**
   * Pure-JS envelope evaluator matching the Web Audio click-free AR envelope.
   * Useful for deterministic DSP verification in automated tests.
   */
  function computeEnvelopeGain(elapsedSec, peakGain, attackSec, decaySec) {
    if (elapsedSec < 0) return 0;
    const atk = Math.max(0.001, attackSec);
    const dec = Math.max(0.01, decaySec);
    if (elapsedSec <= atk) {
      return MIN_GAIN + (peakGain - MIN_GAIN) * (elapsedSec / atk);
    }
    const tDec = elapsedSec - atk;
    if (tDec >= dec + 0.005) return 0;
    if (tDec >= dec) {
      const tailRatio = 1 - (tDec - dec) / 0.005;
      return MIN_GAIN * Math.max(0, tailRatio);
    }
    const ratio = tDec / dec;
    return peakGain * Math.pow(MIN_GAIN / Math.max(MIN_GAIN, peakGain), ratio);
  }

  /**
   * Simulates worst-case peak output across simultaneous triggers through
   * master headroom + soft-clipper curve for automated anti-clipping verification.
   */
  function simulateMixPeak(kitId, padIds, velocity) {
    const kit = KIT_PRESETS[kitId] || KIT_PRESETS.acoustic;
    const vel = clamp(velocity == null ? 1.0 : velocity, 0.05, 1.0);
    const curve = makeSoftClipCurve(2048, 0.96);

    function sampleSoftClip(x) {
      const clamped = clamp(x, -1, 1);
      const idx = Math.round(((clamped + 1) * 0.5) * (curve.length - 1));
      return curve[idx];
    }

    let rawPeak = 0;
    for (const padId of padIds) {
      const v = kit.voices[padId];
      if (!v) continue;
      const voiceSum =
        (v.bodyGain || 0) +
        (v.clickGain || 0) +
        (v.noiseGain || 0) +
        (v.snapGain || 0) +
        (v.toneGain || 0) +
        (v.metalGain || 0) +
        (v.bellGain || 0) +
        (v.pingGain || 0) +
        (v.washGain || 0) +
        (v.overtoneGain || 0);
      rawPeak += voiceSum * vel * MASTER_HEADROOM;
    }

    // Apply compressor-like 6:1 reduction above -10dB (~0.316 linear)
    const threshold = 0.316;
    const compressed = rawPeak > threshold
      ? threshold + (rawPeak - threshold) / 6.0
      : rawPeak;

    const limited = sampleSoftClip(compressed);
    return {
      rawPeak,
      compressed,
      limitedPeak: Math.abs(limited)
    };
  }

  /**
   * TapTempo calculator: averages recent tap intervals with automatic reset after inactivity.
   */
  class TapTempo {
    constructor(options) {
      const opts = options || {};
      this.maxWindow = opts.maxWindow || 6;
      this.resetMs = opts.resetMs || 2000;
      this.taps = [];
    }

    tap(nowMs) {
      const t = Number.isFinite(nowMs) ? nowMs : Date.now();
      if (this.taps.length > 0 && t - this.taps[this.taps.length - 1] > this.resetMs) {
        this.taps = [];
      }
      this.taps.push(t);
      if (this.taps.length > this.maxWindow + 1) {
        this.taps.shift();
      }
      if (this.taps.length < 2) {
        return null;
      }
      let total = 0;
      let count = 0;
      for (let i = 1; i < this.taps.length; i++) {
        const dt = this.taps[i] - this.taps[i - 1];
        if (dt > 50) {
          total += dt;
          count++;
        }
      }
      if (count === 0) return null;
      const avgMs = total / count;
      return clampBpm(60000 / avgMs);
    }

    reset() {
      this.taps = [];
    }
  }

  /**
   * LoopRecorder: records live hits with precise millisecond offsets and computes
   * a musical beat-aligned loop duration for clean groove looping.
   */
  class LoopRecorder {
    constructor() {
      this.isRecording = false;
      this.isPlaying = false;
      this.startTimeMs = 0;
      this.events = [];
      this.loopDurationMs = 0;
      this._timers = [];
    }

    startRecording(nowMs) {
      this.stopPlayback();
      this.events = [];
      this.loopDurationMs = 0;
      this.isRecording = true;
      this.startTimeMs = Number.isFinite(nowMs) ? nowMs : 0;
    }

    recordHit(padId, velocity, nowMs) {
      if (!this.isRecording) return false;
      const t = Number.isFinite(nowMs) ? nowMs : 0;
      if (this.events.length === 0 && this.startTimeMs === 0) {
        this.startTimeMs = t;
      }
      const offsetMs = Math.max(0, t - this.startTimeMs);
      this.events.push({
        padId,
        velocity: clamp(velocity == null ? 0.9 : velocity, 0.1, 1.0),
        offsetMs
      });
      return true;
    }

    stopRecording(nowMs, bpm) {
      if (!this.isRecording) return { count: this.events.length, loopDurationMs: this.loopDurationMs };
      this.isRecording = false;
      if (this.events.length === 0) {
        this.loopDurationMs = 0;
        return { count: 0, loopDurationMs: 0 };
      }
      const endMs = Number.isFinite(nowMs) ? nowMs : this.startTimeMs;
      const beatMs = 60000 / clampBpm(bpm || DEFAULT_BPM);
      const barMs = beatMs * 4;
      const rawSpan = Math.max(
        endMs - this.startTimeMs,
        this.events[this.events.length - 1].offsetMs + beatMs * 0.25
      );
      // Snap cleanly to whole beats (minimum 1 bar) so the loop feels musical
      const beats = Math.max(4, Math.ceil(rawSpan / beatMs));
      this.loopDurationMs = Math.max(barMs, beats * beatMs);
      return { count: this.events.length, loopDurationMs: this.loopDurationMs };
    }

    hasEvents() {
      return this.events.length > 0 && this.loopDurationMs > 0;
    }

    startPlayback(onHit) {
      if (!this.hasEvents() || typeof onHit !== 'function') return false;
      this.stopPlayback();
      this.isPlaying = true;

      const scheduleCycle = () => {
        if (!this.isPlaying) return;
        for (const ev of this.events) {
          const id = setTimeout(() => {
            if (!this.isPlaying) return;
            onHit(ev.padId, ev.velocity);
          }, Math.round(ev.offsetMs));
          this._timers.push(id);
        }
        const cycleId = setTimeout(() => {
          this._timers = [];
          scheduleCycle();
        }, Math.round(this.loopDurationMs));
        this._timers.push(cycleId);
      };

      scheduleCycle();
      return true;
    }

    stopPlayback() {
      this.isPlaying = false;
      for (const id of this._timers) {
        clearTimeout(id);
      }
      this._timers = [];
    }

    clear() {
      this.stopPlayback();
      this.isRecording = false;
      this.events = [];
      this.loopDurationMs = 0;
      this.startTimeMs = 0;
    }
  }

  /**
   * StudioDrumAudio: Zero-noise, zero-clipping Web Audio drum synthesizer.
   * Supports real hi-hat choke groups, voice stealing, 3 studio kit presets,
   * DC-blocking filter, master DynamicsCompressorNode, and soft-clipping limiter.
   */
  class StudioDrumAudio {
    constructor(options) {
      const opts = options || {};
      this.AudioContextCtor = opts.AudioContextCtor || null;
      this.ctx = opts.context || null;
      this.kitId = KIT_PRESETS[opts.kitId] ? opts.kitId : 'acoustic';
      this.volume = clamp(opts.volume == null ? 0.9 : opts.volume, 0, 1);

      this.masterInput = null;
      this.dcBlocker = null;
      this.compressor = null;
      this.limiter = null;
      this.masterGain = null;
      this.analyser = null;

      this.whiteNoiseBuffer = null;
      this.pinkNoiseBuffer = null;

      // Active voices for choke groups & polyphony voice-stealing
      this.activeVoices = [];
      this.isInitialized = false;
    }

    ensureContext() {
      if (this.ctx && this.isInitialized) {
        if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
          this.ctx.resume().catch(() => {});
        }
        return this.ctx;
      }

      if (!this.ctx) {
        const Ctor =
          this.AudioContextCtor ||
          (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext));
        if (!Ctor) return null;
        try {
          this.ctx = new Ctor({ latencyHint: 'interactive' });
        } catch (_) {
          this.ctx = new Ctor();
        }
      }

      if (!this.isInitialized) {
        this._buildMasterBus();
        this._buildNoiseBuffers();
        this.isInitialized = true;
      }

      if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
        this.ctx.resume().catch(() => {});
      }

      return this.ctx;
    }

    unlock() {
      const ctx = this.ensureContext();
      if (!ctx) return false;
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        ctx.resume().catch(() => {});
      }
      // iOS Safari zero-amplitude 1-sample unlock kick
      try {
        const buf = ctx.createBuffer(1, 1, ctx.sampleRate || 44100);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        src.start(0);
      } catch (_) {
        // Ignore on minimal mock contexts
      }
      return true;
    }

    _buildMasterBus() {
      const ctx = this.ctx;
      const now = ctx.currentTime || 0;

      this.masterInput = ctx.createGain();
      this.masterInput.gain.setValueAtTime(MASTER_HEADROOM, now);

      this.dcBlocker = ctx.createBiquadFilter();
      this.dcBlocker.type = 'highpass';
      this.dcBlocker.frequency.setValueAtTime(24, now);
      this.dcBlocker.Q.setValueAtTime(0.707, now);

      this.compressor = ctx.createDynamicsCompressor();
      this.compressor.threshold.setValueAtTime(-10, now);
      this.compressor.knee.setValueAtTime(12, now);
      this.compressor.ratio.setValueAtTime(6, now);
      this.compressor.attack.setValueAtTime(0.002, now);
      this.compressor.release.setValueAtTime(0.12, now);

      this.limiter = ctx.createWaveShaper();
      this.limiter.curve = makeSoftClipCurve(2048, 0.96);
      this.limiter.oversample = '2x';

      this.masterGain = ctx.createGain();
      this.masterGain.gain.setValueAtTime(this.volume, now);

      this.masterInput.connect(this.dcBlocker);
      this.dcBlocker.connect(this.compressor);
      this.compressor.connect(this.limiter);
      this.limiter.connect(this.masterGain);

      if (typeof ctx.createAnalyser === 'function') {
        this.analyser = ctx.createAnalyser();
        this.analyser.fftSize = 256;
        this.masterGain.connect(this.analyser);
        this.analyser.connect(ctx.destination);
      } else {
        this.masterGain.connect(ctx.destination);
      }
    }

    _buildNoiseBuffers() {
      const ctx = this.ctx;
      const sr = ctx.sampleRate || 44100;
      const length = Math.floor(sr * 2.0);
      const fadeSamples = Math.min(256, Math.floor(length * 0.01));

      // Deterministic PRNG for clean, repeatable noise texture without spikes
      let seed = 0x5f3759df;
      const nextRand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return (seed / 0xffffffff) * 2 - 1;
      };

      const whiteBuf = ctx.createBuffer(1, length, sr);
      const whiteData = whiteBuf.getChannelData(0);
      for (let i = 0; i < length; i++) {
        let s = nextRand() * 0.88;
        if (i < fadeSamples) s *= i / fadeSamples;
        else if (i > length - fadeSamples) s *= (length - i) / fadeSamples;
        whiteData[i] = s;
      }
      this.whiteNoiseBuffer = whiteBuf;

      // Paul Kellet pink noise approximation (normalized to <= 0.88 peak)
      const pinkBuf = ctx.createBuffer(1, length, sr);
      const pinkData = pinkBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      let maxAbs = 0.001;
      for (let i = 0; i < length; i++) {
        const w = nextRand();
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        const p = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
        b6 = w * 0.115926;
        pinkData[i] = p;
        const ap = Math.abs(p);
        if (ap > maxAbs) maxAbs = ap;
      }
      const norm = 0.86 / maxAbs;
      for (let i = 0; i < length; i++) {
        let s = pinkData[i] * norm;
        if (i < fadeSamples) s *= i / fadeSamples;
        else if (i > length - fadeSamples) s *= (length - i) / fadeSamples;
        pinkData[i] = s;
      }
      this.pinkNoiseBuffer = pinkBuf;
    }

    setKit(kitId) {
      if (!KIT_PRESETS[kitId]) return false;
      this.kitId = kitId;
      return true;
    }

    setVolume(vol) {
      this.volume = clamp(vol, 0, 1);
      if (this.masterGain && this.ctx) {
        const now = this.ctx.currentTime || 0;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
        this.masterGain.gain.linearRampToValueAtTime(this.volume, now + 0.015);
      }
      return this.volume;
    }

    getKit() {
      return KIT_PRESETS[this.kitId];
    }

    _pruneVoices(now) {
      this.activeVoices = this.activeVoices.filter((v) => !v.choked && v.endTime > now);
    }

    _chokeVoice(voice, now, fadeSec) {
      if (!voice || voice.choked) return;
      voice.choked = true;
      const fade = Math.max(0.012, fadeSec || CHOKE_FADE_SEC);
      const t = Math.max(now, voice.startTime);
      try {
        const param = voice.gainNode.gain;
        const curVal = Number.isFinite(param.value) ? Math.max(MIN_GAIN, param.value) : MIN_GAIN;
        param.cancelScheduledValues(t);
        param.setValueAtTime(curVal, t);
        param.linearRampToValueAtTime(MIN_GAIN, t + fade);
        param.linearRampToValueAtTime(0, t + fade + 0.004);
        for (const src of voice.sources) {
          try {
            src.stop(t + fade + 0.008);
          } catch (_) {}
        }
      } catch (_) {}
      voice.endTime = t + fade + 0.01;
    }

    chokeGroup(groupName, when) {
      if (!groupName || !this.ctx) return 0;
      const t = when != null ? when : (this.ctx.currentTime || 0);
      this._pruneVoices(t);
      let count = 0;
      for (const v of this.activeVoices) {
        if (v.chokeGroup === groupName && !v.choked) {
          this._chokeVoice(v, t, CHOKE_FADE_SEC);
          count++;
        }
      }
      return count;
    }

    _enforcePolyphony(padDef, t) {
      this._pruneVoices(t);

      // 1. Choke group handling (e.g. hihat-closed chokes hihat-open immediately!)
      if (padDef.chokeGroup) {
        if (padDef.chokeGroup === 'hihat') {
          this.chokeGroup('hihat', t);
        } else if (padDef.chokeGroup === 'crash') {
          // Gentle duck/choke oldest crash if exceeding maxVoices
          const groupVoices = this.activeVoices.filter((v) => v.chokeGroup === 'crash' && !v.choked);
          while (groupVoices.length >= padDef.maxVoices) {
            const oldest = groupVoices.shift();
            this._chokeVoice(oldest, t, 0.045);
          }
        }
      }

      // 2. Per-pad max overlapping voices (prevents gain stacking on rapid rolls)
      const samePad = this.activeVoices.filter((v) => v.padId === padDef.id && !v.choked);
      while (samePad.length >= (padDef.maxVoices || 2)) {
        const oldest = samePad.shift();
        this._chokeVoice(oldest, t, 0.014);
      }

      // 3. Global voice ceiling
      const live = this.activeVoices.filter((v) => !v.choked);
      while (live.length >= MAX_GLOBAL_VOICES) {
        const oldest = live.shift();
        this._chokeVoice(oldest, t, 0.016);
      }
    }

    _applyClickFreeEnvelope(gainParam, peakGain, startTime, attackSec, decaySec) {
      const peak = Math.max(MIN_GAIN * 2, peakGain);
      const atk = Math.max(0.0015, attackSec || 0.002);
      const dec = Math.max(0.012, decaySec || 0.1);
      const tPeak = startTime + atk;
      const tEnd = tPeak + dec;

      gainParam.setValueAtTime(MIN_GAIN, startTime);
      gainParam.linearRampToValueAtTime(peak, tPeak);
      gainParam.exponentialRampToValueAtTime(MIN_GAIN, tEnd);
      gainParam.linearRampToValueAtTime(0, tEnd + 0.005);
      return tEnd + 0.012;
    }

    _createNoiseSource(type, startTime) {
      const src = this.ctx.createBufferSource();
      src.buffer = type === 'pink' ? this.pinkNoiseBuffer : this.whiteNoiseBuffer;
      // Vary start offset slightly so repeated snare/hat hits never phase-lock
      const dur = src.buffer ? (src.buffer.duration || 1.0) : 1.0;
      const offset = (startTime * 0.373) % Math.max(0.05, dur * 0.45);
      return { src, offset };
    }

    /**
     * Trigger any studio drum pad with velocity in [0.1, 1.0] and optional scheduled time.
     */
    triggerPad(padId, velocity, when) {
      const padDef = PAD_MAP[padId];
      if (!padDef) return null;

      const ctx = this.ensureContext();
      if (!ctx) return null;

      const now = ctx.currentTime || 0;
      const t0 = when != null ? Math.max(now, when) : now;
      const vel = clamp(velocity == null ? 0.92 : velocity, 0.12, 1.0);
      // Musical velocity curve
      const velGain = Math.pow(vel, 1.25);

      this._enforcePolyphony(padDef, t0);

      const kit = KIT_PRESETS[this.kitId] || KIT_PRESETS.acoustic;
      const params = kit.voices[padId];
      if (!params) return null;

      const voiceGain = ctx.createGain();
      voiceGain.gain.setValueAtTime(1.0, t0);
      voiceGain.connect(this.masterInput);

      const sources = [];
      let endTime = t0 + 0.25;

      if (padId === 'kick') {
        endTime = this._synthKick(params, velGain, t0, voiceGain, sources);
      } else if (padId === 'snare') {
        endTime = this._synthSnare(params, velGain, t0, voiceGain, sources);
      } else if (padId === 'rimshot') {
        endTime = this._synthRimshot(params, velGain, t0, voiceGain, sources);
      } else if (padId === 'hihat-closed' || padId === 'hihat-open') {
        endTime = this._synthHiHat(params, velGain, t0, voiceGain, sources);
      } else if (padId === 'crash') {
        endTime = this._synthCrash(params, velGain, t0, voiceGain, sources);
      } else if (padId === 'ride') {
        endTime = this._synthRide(params, velGain, t0, voiceGain, sources);
      } else if (padId === 'tom-high' || padId === 'tom-mid' || padId === 'tom-floor') {
        endTime = this._synthTom(params, velGain, t0, voiceGain, sources);
      }

      const voiceRecord = {
        padId,
        chokeGroup: padDef.chokeGroup,
        gainNode: voiceGain,
        sources,
        startTime: t0,
        endTime,
        choked: false
      };
      this.activeVoices.push(voiceRecord);

      return voiceRecord;
    }

    _synthKick(p, vel, t0, dest, sources) {
      const ctx = this.ctx;

      // Body oscillator with 2-stage punchy pitch drop
      const osc = ctx.createOscillator();
      osc.type = p.wave || 'sine';
      osc.frequency.setValueAtTime(p.startHz, t0);
      osc.frequency.exponentialRampToValueAtTime(p.midHz, t0 + p.pitchTime);
      osc.frequency.exponentialRampToValueAtTime(p.endHz, t0 + p.decay);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(p.lpHz || 2400, t0);

      const bodyGain = ctx.createGain();
      const bodyEnd = this._applyClickFreeEnvelope(bodyGain.gain, p.bodyGain * vel, t0, p.attack, p.decay);

      osc.connect(lp);
      lp.connect(bodyGain);
      bodyGain.connect(dest);
      osc.start(t0);
      osc.stop(bodyEnd);
      sources.push(osc);

      // Beater transient click (band-limited triangle + brief filtered noise)
      const clickOsc = ctx.createOscillator();
      clickOsc.type = 'triangle';
      clickOsc.frequency.setValueAtTime(p.clickHz, t0);
      clickOsc.frequency.exponentialRampToValueAtTime(p.clickHz * 0.28, t0 + p.clickDecay);

      const clickGain = ctx.createGain();
      const clickEnd = this._applyClickFreeEnvelope(clickGain.gain, p.clickGain * vel, t0, 0.0015, p.clickDecay);

      clickOsc.connect(clickGain);
      clickGain.connect(dest);
      clickOsc.start(t0);
      clickOsc.stop(clickEnd);
      sources.push(clickOsc);

      return Math.max(bodyEnd, clickEnd);
    }

    _synthSnare(p, vel, t0, dest, sources) {
      const ctx = this.ctx;

      // Resonant drum shell body
      const bodyOsc = ctx.createOscillator();
      bodyOsc.type = 'triangle';
      bodyOsc.frequency.setValueAtTime(p.bodyStartHz, t0);
      bodyOsc.frequency.exponentialRampToValueAtTime(p.bodyEndHz, t0 + p.bodyDecay);

      const bodyGain = ctx.createGain();
      const bodyEnd = this._applyClickFreeEnvelope(bodyGain.gain, p.bodyGain * vel, t0, p.attack, p.bodyDecay);

      bodyOsc.connect(bodyGain);
      bodyGain.connect(dest);
      bodyOsc.start(t0);
      bodyOsc.stop(bodyEnd);
      sources.push(bodyOsc);

      // Snare wire noise layer (HP + BP shaped)
      const { src: noiseSrc, offset } = this._createNoiseSource(p.noiseType || 'white', t0);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(p.noiseHpHz, t0);

      const bp = ctx.createBiquadFilter();
      bp.type = 'peaking';
      bp.frequency.setValueAtTime(p.noiseBpHz, t0);
      bp.Q.setValueAtTime(p.noiseBpQ || 0.9, t0);
      bp.gain.setValueAtTime(4.5, t0);

      const noiseGain = ctx.createGain();
      const noiseEnd = this._applyClickFreeEnvelope(noiseGain.gain, p.noiseGain * vel, t0, p.attack, p.noiseDecay);

      noiseSrc.connect(hp);
      hp.connect(bp);
      bp.connect(noiseGain);
      noiseGain.connect(dest);
      noiseSrc.start(t0, offset);
      noiseSrc.stop(noiseEnd);
      sources.push(noiseSrc);

      // Crisp stick transient snap
      const { src: snapSrc, offset: snapOff } = this._createNoiseSource('white', t0 + 0.11);
      const snapBp = ctx.createBiquadFilter();
      snapBp.type = 'bandpass';
      snapBp.frequency.setValueAtTime(p.snapHz, t0);
      snapBp.Q.setValueAtTime(1.6, t0);

      const snapGain = ctx.createGain();
      const snapEnd = this._applyClickFreeEnvelope(snapGain.gain, p.snapGain * vel, t0, 0.0015, p.snapDecay);

      snapSrc.connect(snapBp);
      snapBp.connect(snapGain);
      snapGain.connect(dest);
      snapSrc.start(t0, snapOff);
      snapSrc.stop(snapEnd);
      sources.push(snapSrc);

      return Math.max(bodyEnd, noiseEnd, snapEnd);
    }

    _synthRimshot(p, vel, t0, dest, sources) {
      const ctx = this.ctx;
      const toneGain = ctx.createGain();
      const toneEnd = this._applyClickFreeEnvelope(toneGain.gain, p.toneGain * vel, t0, p.attack, p.toneDecay);
      toneGain.connect(dest);

      const freqs = [p.f1, p.f2, p.f3];
      const weights = [0.55, 0.30, 0.15];
      for (let i = 0; i < freqs.length; i++) {
        const osc = ctx.createOscillator();
        osc.type = i === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freqs[i], t0);
        const subGain = ctx.createGain();
        subGain.gain.setValueAtTime(weights[i], t0);
        osc.connect(subGain);
        subGain.connect(toneGain);
        osc.start(t0);
        osc.stop(toneEnd);
        sources.push(osc);
      }

      const { src: clickSrc, offset } = this._createNoiseSource('white', t0);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(p.clickBpHz, t0);
      bp.Q.setValueAtTime(p.clickQ || 2.2, t0);

      const clickGain = ctx.createGain();
      const clickEnd = this._applyClickFreeEnvelope(clickGain.gain, p.clickGain * vel, t0, 0.0015, p.clickDecay);

      clickSrc.connect(bp);
      bp.connect(clickGain);
      clickGain.connect(dest);
      clickSrc.start(t0, offset);
      clickSrc.stop(clickEnd);
      sources.push(clickSrc);

      return Math.max(toneEnd, clickEnd);
    }

    _synthHiHat(p, vel, t0, dest, sources) {
      const ctx = this.ctx;

      // Filter stage shared by metallic cluster + air noise
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(p.hpHz, t0);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(p.lpHz || 15500, t0);

      const envGain = ctx.createGain();
      const endTime = this._applyClickFreeEnvelope(envGain.gain, 1.0 * vel, t0, p.attack, p.decay);

      hp.connect(lp);
      lp.connect(envGain);
      envGain.connect(dest);

      // 6-oscillator inharmonic metallic shimmer
      const metalBus = ctx.createGain();
      metalBus.gain.setValueAtTime(p.metalGain / METAL_RATIOS.length, t0);
      metalBus.connect(hp);

      const scale = p.metalScale || 1.0;
      for (const baseFreq of METAL_RATIOS) {
        const osc = ctx.createOscillator();
        osc.type = 'square';
        osc.frequency.setValueAtTime(baseFreq * scale, t0);
        osc.connect(metalBus);
        osc.start(t0);
        osc.stop(endTime);
        sources.push(osc);
      }

      // Airy high-frequency sizzle noise
      const { src: noiseSrc, offset } = this._createNoiseSource('white', t0);
      const noiseLevel = ctx.createGain();
      noiseLevel.gain.setValueAtTime(p.noiseGain, t0);
      noiseSrc.connect(noiseLevel);
      noiseLevel.connect(hp);
      noiseSrc.start(t0, offset);
      noiseSrc.stop(endTime);
      sources.push(noiseSrc);

      return endTime;
    }

    _synthCrash(p, vel, t0, dest, sources) {
      const ctx = this.ctx;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(p.hpHz * 0.55, t0);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(p.lpHz || 14800, t0);
      // Gentle natural cymbal darkening over tail
      lp.frequency.exponentialRampToValueAtTime(Math.max(3200, (p.lpHz || 14800) * 0.48), t0 + p.decay);

      const envGain = ctx.createGain();
      const endTime = this._applyClickFreeEnvelope(envGain.gain, 1.0 * vel, t0, p.attack, p.decay);

      hp.connect(lp);
      lp.connect(envGain);
      envGain.connect(dest);

      // Metallic shimmer oscillators
      const metalBus = ctx.createGain();
      metalBus.gain.setValueAtTime(p.metalGain / METAL_RATIOS.length, t0);
      metalBus.connect(hp);

      const scale = p.metalScale || 0.94;
      for (const baseFreq of METAL_RATIOS) {
        const osc = ctx.createOscillator();
        osc.type = 'square';
        osc.frequency.setValueAtTime(baseFreq * scale, t0);
        osc.connect(metalBus);
        osc.start(t0);
        osc.stop(endTime);
        sources.push(osc);
      }

      // Lush bandpass + highpass wash noise
      const { src: noiseSrc, offset } = this._createNoiseSource('white', t0);
      const bp = ctx.createBiquadFilter();
      bp.type = 'peaking';
      bp.frequency.setValueAtTime(p.bpHz || 4200, t0);
      bp.Q.setValueAtTime(0.8, t0);
      bp.gain.setValueAtTime(3.5, t0);

      const noiseLevel = ctx.createGain();
      noiseLevel.gain.setValueAtTime(p.noiseGain, t0);

      noiseSrc.connect(bp);
      bp.connect(noiseLevel);
      noiseLevel.connect(hp);
      noiseSrc.start(t0, offset);
      noiseSrc.stop(endTime);
      sources.push(noiseSrc);

      return endTime;
    }

    _synthRide(p, vel, t0, dest, sources) {
      const ctx = this.ctx;

      // Bell harmonic cluster
      const bellGain = ctx.createGain();
      const bellEnd = this._applyClickFreeEnvelope(bellGain.gain, p.bellGain * vel, t0, p.attack, p.decay);
      bellGain.connect(dest);

      const freqs = p.bellFreqs || [587, 845, 1215, 2720];
      const weights = [0.34, 0.28, 0.22, 0.16];
      for (let i = 0; i < freqs.length; i++) {
        const osc = ctx.createOscillator();
        osc.type = i < 2 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freqs[i], t0);
        const w = ctx.createGain();
        w.gain.setValueAtTime(weights[i] || 0.2, t0);
        osc.connect(w);
        w.connect(bellGain);
        osc.start(t0);
        osc.stop(bellEnd);
        sources.push(osc);
      }

      // Crisp stick ping transient
      const { src: pingSrc, offset: pingOff } = this._createNoiseSource('white', t0);
      const pingBp = ctx.createBiquadFilter();
      pingBp.type = 'bandpass';
      pingBp.frequency.setValueAtTime(p.pingHz, t0);
      pingBp.Q.setValueAtTime(p.pingQ || 3.2, t0);

      const pingGain = ctx.createGain();
      const pingEnd = this._applyClickFreeEnvelope(pingGain.gain, p.pingGain * vel, t0, 0.0015, p.pingDecay);

      pingSrc.connect(pingBp);
      pingBp.connect(pingGain);
      pingGain.connect(dest);
      pingSrc.start(t0, pingOff);
      pingSrc.stop(pingEnd);
      sources.push(pingSrc);

      // Subtle bronze wash sustain
      const { src: washSrc, offset: washOff } = this._createNoiseSource('white', t0 + 0.17);
      const washHp = ctx.createBiquadFilter();
      washHp.type = 'highpass';
      washHp.frequency.setValueAtTime(p.washHpHz, t0);

      const washGain = ctx.createGain();
      const washEnd = this._applyClickFreeEnvelope(washGain.gain, p.washGain * vel, t0, 0.006, p.decay * 0.92);

      washSrc.connect(washHp);
      washHp.connect(washGain);
      washGain.connect(dest);
      washSrc.start(t0, washOff);
      washSrc.stop(washEnd);
      sources.push(washSrc);

      return Math.max(bellEnd, pingEnd, washEnd);
    }

    _synthTom(p, vel, t0, dest, sources) {
      const ctx = this.ctx;

      // Fundamental membrane oscillator with smooth pitch bend
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.startHz, t0);
      osc.frequency.exponentialRampToValueAtTime(p.endHz, t0 + p.decay * 0.65);

      const bodyGain = ctx.createGain();
      const bodyEnd = this._applyClickFreeEnvelope(bodyGain.gain, p.bodyGain * vel, t0, p.attack, p.decay);

      osc.connect(bodyGain);
      bodyGain.connect(dest);
      osc.start(t0);
      osc.stop(bodyEnd);
      sources.push(osc);

      // Circular membrane 1.58x overtone
      const overOsc = ctx.createOscillator();
      overOsc.type = 'triangle';
      overOsc.frequency.setValueAtTime(p.startHz * p.overtoneRatio, t0);
      overOsc.frequency.exponentialRampToValueAtTime(p.endHz * p.overtoneRatio, t0 + p.decay * 0.45);

      const overGain = ctx.createGain();
      const overEnd = this._applyClickFreeEnvelope(overGain.gain, p.overtoneGain * vel, t0, p.attack, p.decay * 0.55);

      overOsc.connect(overGain);
      overGain.connect(dest);
      overOsc.start(t0);
      overOsc.stop(overEnd);
      sources.push(overOsc);

      // Subtle stick attack
      const { src: clickSrc, offset } = this._createNoiseSource('white', t0);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(p.clickHz, t0);
      bp.Q.setValueAtTime(1.8, t0);

      const clickGain = ctx.createGain();
      const clickEnd = this._applyClickFreeEnvelope(clickGain.gain, p.clickGain * vel, t0, 0.0015, 0.022);

      clickSrc.connect(bp);
      bp.connect(clickGain);
      clickGain.connect(dest);
      clickSrc.start(t0, offset);
      clickSrc.stop(clickEnd);
      sources.push(clickSrc);

      return Math.max(bodyEnd, overEnd, clickEnd);
    }

    /**
     * Studio metronome click (click-free, clean wood/digital ping).
     */
    triggerMetronomeClick(accent, when) {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime || 0;
      const t0 = when != null ? Math.max(now, when) : now;

      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(accent ? 1560 : 1040, t0);
      osc.frequency.exponentialRampToValueAtTime(accent ? 1120 : 780, t0 + 0.028);

      const g = ctx.createGain();
      const end = this._applyClickFreeEnvelope(g.gain, accent ? 0.28 : 0.16, t0, 0.0015, 0.032);

      osc.connect(g);
      g.connect(this.masterInput);
      osc.start(t0);
      osc.stop(end);
    }

    /**
     * Returns current output level [0..1] for minimal studio meter.
     */
    getPeakLevel() {
      if (!this.analyser) return 0;
      if (!this._meterBuf) {
        this._meterBuf = new Uint8Array(this.analyser.fftSize);
      }
      this.analyser.getByteTimeDomainData(this._meterBuf);
      let maxDev = 0;
      for (let i = 0; i < this._meterBuf.length; i++) {
        const dev = Math.abs(this._meterBuf[i] - 128) / 128;
        if (dev > maxDev) maxDev = dev;
      }
      return clamp(maxDev, 0, 1);
    }
  }

  /**
   * StudioTransport: Precision Web Audio lookahead scheduler driving both
   * the metronome and 16-step groove patterns in rock-solid phase lock.
   */
  class StudioTransport {
    constructor(audioEngine, callbacks) {
      this.audio = audioEngine;
      this.callbacks = callbacks || {};
      this.bpm = DEFAULT_BPM;
      this.metronomeOn = false;
      this.grooveId = null;

      this._timerId = null;
      this._nextStepTime = 0;
      this._currentStep = 0;
      this._lookaheadMs = 25;
      this._scheduleAheadSec = 0.09;
      this._uiTimers = [];
    }

    setBpm(bpm) {
      this.bpm = clampBpm(bpm);
      return this.bpm;
    }

    isRunning() {
      return this.metronomeOn || Boolean(this.grooveId);
    }

    setMetronome(enabled) {
      this.metronomeOn = Boolean(enabled);
      this._syncClock();
      return this.metronomeOn;
    }

    setGroove(grooveId) {
      this.grooveId = grooveId && GROOVE_PATTERNS[grooveId] ? grooveId : null;
      this._syncClock();
      return this.grooveId;
    }

    stopAll() {
      this.metronomeOn = false;
      this.grooveId = null;
      this._stopClock();
    }

    _syncClock() {
      if (this.isRunning()) {
        if (!this._timerId) {
          this._startClock();
        }
      } else {
        this._stopClock();
      }
    }

    _startClock() {
      const ctx = this.audio.ensureContext();
      if (!ctx) return;
      this._currentStep = 0;
      this._nextStepTime = (ctx.currentTime || 0) + 0.02;
      this._schedule();
      this._timerId = setInterval(() => this._schedule(), this._lookaheadMs);
    }

    _stopClock() {
      if (this._timerId) {
        clearInterval(this._timerId);
        this._timerId = null;
      }
      for (const id of this._uiTimers) {
        clearTimeout(id);
      }
      this._uiTimers = [];
      this._currentStep = 0;
      if (typeof this.callbacks.onStop === 'function') {
        this.callbacks.onStop();
      }
    }

    _schedule() {
      if (!this.audio.ctx || !this.isRunning()) return;
      const now = this.audio.ctx.currentTime || 0;
      const sixteenthDur = 60.0 / this.bpm / 4.0;

      while (this._nextStepTime < now + this._scheduleAheadSec) {
        const step = this._currentStep;
        const t = this._nextStepTime;
        const delayMs = Math.max(0, Math.round((t - now) * 1000));

        // Beat indicator & metronome on quarter notes (steps 0, 4, 8, 12)
        if (step % 4 === 0) {
          const beatIndex = Math.floor(step / 4);
          if (this.metronomeOn) {
            this.audio.triggerMetronomeClick(beatIndex === 0, t);
          }
          if (typeof this.callbacks.onBeat === 'function') {
            const beatTimer = setTimeout(() => {
              if (this.isRunning()) this.callbacks.onBeat(beatIndex, step);
            }, delayMs);
            this._uiTimers.push(beatTimer);
          }
        }

        // Groove pattern playback
        if (this.grooveId && GROOVE_PATTERNS[this.grooveId]) {
          const events = GROOVE_PATTERNS[this.grooveId].steps[step] || [];
          for (const ev of events) {
            this.audio.triggerPad(ev.pad, ev.v, t);
            if (typeof this.callbacks.onPadTrigger === 'function') {
              const padTimer = setTimeout(() => {
                if (this.grooveId) this.callbacks.onPadTrigger(ev.pad, ev.v);
              }, delayMs);
              this._uiTimers.push(padTimer);
            }
          }
        }

        this._nextStepTime += sixteenthDur;
        this._currentStep = (this._currentStep + 1) % 16;
      }

      // Keep UI timer list bounded
      if (this._uiTimers.length > 64) {
        this._uiTimers = this._uiTimers.slice(-32);
      }
    }
  }

  return {
    MIN_BPM,
    MAX_BPM,
    DEFAULT_BPM,
    MIN_GAIN,
    MASTER_HEADROOM,
    MAX_GLOBAL_VOICES,
    CHOKE_FADE_SEC,
    PAD_DEFINITIONS,
    PAD_MAP,
    KEY_CODE_TO_PAD,
    KIT_PRESETS,
    KIT_ORDER,
    VIEW_MODES,
    DEFAULT_VIEW_MODE,
    KIT_LAYOUT_LANDSCAPE,
    KIT_LAYOUT_PORTRAIT,
    GROOVE_PATTERNS,
    clamp,
    clampBpm,
    makeSoftClipCurve,
    computeEnvelopeGain,
    simulateMixPeak,
    TapTempo,
    LoopRecorder,
    StudioDrumAudio,
    StudioTransport
  };
});
