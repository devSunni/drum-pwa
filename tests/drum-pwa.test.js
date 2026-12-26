'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const swJs = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const engineJs = fs.readFileSync(path.join(ROOT, 'drum-engine.js'), 'utf8');
const manifestRaw = fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8');

const DE = require('../drum-engine.js');

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  const sig = buf.subarray(0, 8);
  assert.deepEqual(
    Array.from(sig),
    [137, 80, 78, 71, 13, 10, 26, 10],
    `Invalid PNG signature in ${path.basename(filePath)}`
  );
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20)
  };
}

function createMockAudioContext() {
  const events = [];
  let now = 1.0;

  function makeParam(initialValue) {
    return {
      value: initialValue,
      calls: [],
      setValueAtTime(v, t) {
        assert.ok(Number.isFinite(v) && Number.isFinite(t), 'setValueAtTime received non-finite arg');
        this.value = v;
        this.calls.push(['set', v, t]);
      },
      linearRampToValueAtTime(v, t) {
        assert.ok(Number.isFinite(v) && Number.isFinite(t), 'linearRampToValueAtTime received non-finite arg');
        this.value = v;
        this.calls.push(['lin', v, t]);
      },
      exponentialRampToValueAtTime(v, t) {
        assert.ok(Number.isFinite(v) && Number.isFinite(t), 'exponentialRampToValueAtTime received non-finite arg');
        assert.ok(v > 0, `exponentialRampToValueAtTime target must be > 0 (got ${v})`);
        this.value = v;
        this.calls.push(['exp', v, t]);
      },
      cancelScheduledValues(t) {
        assert.ok(Number.isFinite(t), 'cancelScheduledValues received non-finite time');
        this.calls.push(['cancel', t]);
      }
    };
  }

  function makeNode(type, extra) {
    const node = Object.assign({
      _type: type,
      _connectedTo: [],
      connect(dest) {
        this._connectedTo.push(dest);
        return dest;
      },
      disconnect() {}
    }, extra);
    events.push({ kind: 'create', type, node });
    return node;
  }

  const ctx = {
    state: 'running',
    sampleRate: 44100,
    get currentTime() {
      return now;
    },
    advance(sec) {
      now += sec;
    },
    destination: { _type: 'destination' },
    resume() {
      this.state = 'running';
      return Promise.resolve();
    },
    createGain() {
      return makeNode('GainNode', { gain: makeParam(1) });
    },
    createOscillator() {
      return makeNode('OscillatorNode', {
        type: 'sine',
        frequency: makeParam(440),
        startedAt: null,
        stoppedAt: null,
        start(t) { this.startedAt = t; },
        stop(t) { this.stoppedAt = t; }
      });
    },
    createBiquadFilter() {
      return makeNode('BiquadFilterNode', {
        type: 'lowpass',
        frequency: makeParam(1000),
        Q: makeParam(1),
        gain: makeParam(0)
      });
    },
    createDynamicsCompressor() {
      return makeNode('DynamicsCompressorNode', {
        threshold: makeParam(-24),
        knee: makeParam(30),
        ratio: makeParam(12),
        attack: makeParam(0.003),
        release: makeParam(0.25)
      });
    },
    createWaveShaper() {
      return makeNode('WaveShaperNode', {
        curve: null,
        oversample: 'none'
      });
    },
    createAnalyser() {
      return makeNode('AnalyserNode', {
        fftSize: 256,
        getByteTimeDomainData(arr) {
          arr.fill(128);
        }
      });
    },
    createBuffer(channels, length, sampleRate) {
      const data = new Float32Array(length);
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData() { return data; }
      };
    },
    createBufferSource() {
      return makeNode('AudioBufferSourceNode', {
        buffer: null,
        startedAt: null,
        stoppedAt: null,
        start(t) { this.startedAt = t; },
        stop(t) { this.stoppedAt = t; }
      });
    },
    _events: events
  };

  return ctx;
}

test('JS syntax validity across index.html inline scripts, drum-engine.js, and sw.js', () => {
  const scriptRe = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  let inlineCount = 0;
  while ((match = scriptRe.exec(indexHtml)) !== null) {
    inlineCount++;
    assert.doesNotThrow(() => new Function(match[1]), `Inline script #${inlineCount} has syntax error`);
  }
  assert.ok(inlineCount >= 1, 'Expected at least 1 inline script in index.html');
  assert.doesNotThrow(() => new Function(engineJs), 'drum-engine.js has syntax error');
  assert.doesNotThrow(() => new Function(swJs), 'sw.js has syntax error');
});

test('PWA manifest, PNG icons, single manifest link, native touch guards, and no kids mode', () => {
  const manifestLinks = indexHtml.match(/<link[^>]+rel=["']manifest["'][^>]*>/gi) || [];
  assert.equal(manifestLinks.length, 1, 'Must have exactly one <link rel="manifest">');
  assert.ok(!indexHtml.includes('data:application/manifest+json'), 'Must never inject data: URI manifest');

  const manifest = JSON.parse(manifestRaw);
  assert.equal(manifest.id, './');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.orientation, 'any', 'manifest orientation must be "any"');
  assert.equal(manifest.display, 'standalone');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);

  const purposes = manifest.icons.map((i) => i.purpose);
  assert.ok(purposes.includes('any'), 'Must include separate "any" icon');
  assert.ok(purposes.includes('maskable'), 'Must include separate "maskable" icon');
  assert.ok(!purposes.some((p) => String(p).includes('any maskable')), 'Never combine "any maskable"');

  for (const icon of manifest.icons) {
    const full = path.join(ROOT, icon.src);
    assert.ok(fs.existsSync(full), `Missing manifest icon on disk: ${icon.src}`);
    const [w, h] = icon.sizes.split('x').map(Number);
    const dims = readPngDimensions(full);
    assert.equal(dims.width, w, `Icon width mismatch for ${icon.src}`);
    assert.equal(dims.height, h, `Icon height mismatch for ${icon.src}`);
  }

  const appleDims = readPngDimensions(path.join(ROOT, 'icons/apple-touch-icon.png'));
  assert.equal(appleDims.width, 180);
  assert.equal(appleDims.height, 180);

  // Native long-press & selection guards
  assert.ok(indexHtml.includes('-webkit-touch-callout: none'), 'Missing -webkit-touch-callout guard');
  assert.ok(indexHtml.includes('touch-action: none'), 'Missing touch-action: none on drum pads');
  assert.ok(indexHtml.includes("addEventListener('contextmenu'"), 'Missing contextmenu guard');
  assert.ok(indexHtml.includes("addEventListener('dragstart'"), 'Missing dragstart guard');

  // Strictly NO kids mode
  const combined = (indexHtml + '\n' + engineJs).toLowerCase();
  assert.ok(!combined.includes('kidsmode') && !combined.includes('어린이'), 'Kids mode must not exist');
});

test('Service Worker precache assets exist and offline handlers are configured', () => {
  const verMatch = swJs.match(/const\s+VERSION\s*=\s*["']([^"']+)["']/);
  assert.ok(verMatch && verMatch[1].startsWith('drum-pwa-v'), 'SW VERSION missing');
  assert.notEqual(verMatch[1], 'drum-pwa-v1', 'SW VERSION must be bumped beyond drum-pwa-v1');

  const assetsMatch = swJs.match(/const\s+ASSETS\s*=\s*\[([\s\S]*?)\]/);
  assert.ok(assetsMatch, 'ASSETS array missing in sw.js');
  const assets = [...assetsMatch[1].matchAll(/["']([^"']+)["']/g)].map((m) => m[1]);

  for (const required of ['./', './index.html', './manifest.webmanifest']) {
    assert.ok(assets.includes(required), `SW must precache ${required}`);
  }
  assert.ok(assets.some((a) => a.startsWith('./drum-engine.js')), 'SW must precache drum-engine.js');

  for (const a of assets) {
    if (a === './') continue;
    const clean = a.replace(/^\.\//, '').split('?')[0];
    const p = path.join(ROOT, clean);
    assert.ok(fs.existsSync(p), `SW cached asset missing on disk: ${a}`);
  }

  assert.ok(swJs.includes('skipWaiting'), 'SW should support skipWaiting');
  assert.ok(swJs.includes('clients.claim'), 'SW should claim clients on activate');
});

test('DSP parameters, soft-clipper limiter bounds, click-free envelope, and worst-case anti-clipping', () => {
  assert.equal(DE.PAD_DEFINITIONS.length, 10, 'Expected 10 studio drum pads');
  assert.deepEqual(DE.KIT_ORDER, ['acoustic', 'electronic', 'lofi']);

  // Soft-clipper curve verification: finite, monotonic, unity slope near 0, bounded <= 0.96
  const curve = DE.makeSoftClipCurve(2048, 0.96);
  assert.equal(curve.length, 2048);
  for (let i = 0; i < curve.length; i++) {
    assert.ok(Number.isFinite(curve[i]), `Non-finite soft-clipper value at ${i}`);
    assert.ok(Math.abs(curve[i]) <= 0.96 + 1e-6, `Soft-clipper exceeded ceiling at ${i}: ${curve[i]}`);
    if (i > 0) {
      assert.ok(curve[i] >= curve[i - 1], `Soft-clipper must be monotonically non-decreasing at ${i}`);
    }
  }
  // Unity gain near zero
  const mid = Math.floor(curve.length / 2);
  const dx = 2 / (curve.length - 1);
  const slope = (curve[mid + 1] - curve[mid - 1]) / (2 * dx);
  assert.ok(Math.abs(slope - 1.0) < 0.02, `Expected unity slope near 0, got ${slope}`);

  // Envelope click-free checks
  const startG = DE.computeEnvelopeGain(0, 0.5, 0.002, 0.2);
  const peakG = DE.computeEnvelopeGain(0.002, 0.5, 0.002, 0.2);
  const endG = DE.computeEnvelopeGain(0.21, 0.5, 0.002, 0.2);
  assert.equal(startG, DE.MIN_GAIN);
  assert.ok(Math.abs(peakG - 0.5) < 1e-6);
  assert.equal(endG, 0);

  // Every kit preset & pad voice check + simultaneous 10-pad slam peak verification
  const allPadIds = DE.PAD_DEFINITIONS.map((p) => p.id);
  for (const kitId of DE.KIT_ORDER) {
    const kit = DE.KIT_PRESETS[kitId];
    assert.ok(kit, `Missing kit ${kitId}`);
    for (const padId of allPadIds) {
      const v = kit.voices[padId];
      assert.ok(v, `Missing voice ${padId} in kit ${kitId}`);
      assert.ok(v.attack >= 0.0015, `Attack too short (click risk) in ${kitId}.${padId}`);
    }

    const singleSlam = DE.simulateMixPeak(kitId, allPadIds, 1.0);
    assert.ok(Number.isFinite(singleSlam.limitedPeak));
    assert.ok(singleSlam.limitedPeak <= 0.96, `Clipping detected on 10-pad slam (${kitId}): ${singleSlam.limitedPeak}`);

    const doubleSlam = DE.simulateMixPeak(kitId, allPadIds.concat(allPadIds), 1.0);
    assert.ok(doubleSlam.limitedPeak <= 0.96, `Clipping detected on 20-voice slam (${kitId}): ${doubleSlam.limitedPeak}`);
  }
});

test('Web Audio engine master bus, all kits/pads trigger cleanly, real hi-hat choke, and rapid-hit voice stealing', () => {
  const ctx = createMockAudioContext();
  const audio = new DE.StudioDrumAudio({ context: ctx, kitId: 'acoustic', volume: 0.9 });
  audio.ensureContext();

  // Verify master bus safety chain
  assert.equal(audio.dcBlocker.type, 'highpass');
  assert.equal(audio.dcBlocker.frequency.value, 24);
  assert.ok(audio.compressor._type === 'DynamicsCompressorNode');
  assert.ok(audio.limiter._type === 'WaveShaperNode');
  assert.equal(audio.limiter.oversample, '2x');
  assert.ok(audio.masterInput._connectedTo.includes(audio.dcBlocker));
  assert.ok(audio.dcBlocker._connectedTo.includes(audio.compressor));
  assert.ok(audio.compressor._connectedTo.includes(audio.limiter));
  assert.ok(audio.limiter._connectedTo.includes(audio.masterGain));

  // Verify noise buffers have bounded amplitude <= 0.9 (zero clipping in source buffers)
  const wData = audio.whiteNoiseBuffer.getChannelData(0);
  const pData = audio.pinkNoiseBuffer.getChannelData(0);
  let wMax = 0, pMax = 0;
  for (let i = 0; i < wData.length; i++) {
    if (Math.abs(wData[i]) > wMax) wMax = Math.abs(wData[i]);
    if (Math.abs(pData[i]) > pMax) pMax = Math.abs(pData[i]);
  }
  assert.ok(wMax > 0.5 && wMax <= 0.9, `White noise buffer peak out of range: ${wMax}`);
  assert.ok(pMax > 0.5 && pMax <= 0.9, `Pink noise buffer peak out of range: ${pMax}`);

  // Trigger all 10 pads across all 3 kits
  for (const kitId of DE.KIT_ORDER) {
    assert.equal(audio.setKit(kitId), true);
    for (const pad of DE.PAD_DEFINITIONS) {
      ctx.advance(0.05);
      const voice = audio.triggerPad(pad.id, 0.95);
      assert.ok(voice, `Failed to trigger ${kitId}/${pad.id}`);
      assert.ok(voice.sources.length >= 2, `Expected multi-layer synthesis for ${pad.id}`);
    }
  }

  // Real Hi-Hat Choke Group test: Closed HH immediately chokes active Open HH
  ctx.advance(2.0);
  const openVoice = audio.triggerPad('hihat-open', 1.0);
  assert.equal(openVoice.choked, false);
  ctx.advance(0.06);
  const closedVoice = audio.triggerPad('hihat-closed', 0.95);
  assert.equal(openVoice.choked, true, 'Closed HH must immediately choke active Open HH');
  assert.equal(closedVoice.choked, false);
  // Ensure smooth fade ramp was scheduled on the choked voice's gain node
  const calls = openVoice.gainNode.gain.calls;
  assert.ok(calls.some((c) => c[0] === 'cancel'), 'Choke must cancel prior scheduled values');
  assert.ok(calls.some((c) => c[0] === 'lin' && c[1] === 0), 'Choke must ramp smoothly to 0');

  // Re-hitting Open HH also chokes previous Open HH
  ctx.advance(0.05);
  const open1 = audio.triggerPad('hihat-open', 0.9);
  ctx.advance(0.05);
  const open2 = audio.triggerPad('hihat-open', 0.9);
  assert.equal(open1.choked, true, 'Re-triggering Open HH must choke prior Open HH');
  assert.equal(open2.choked, false);

  // Rapid 40-hit machine-gun stress test: voice count remains strictly bounded
  ctx.advance(2.0);
  for (let i = 0; i < 40; i++) {
    ctx.advance(0.015);
    audio.triggerPad(i % 2 === 0 ? 'snare' : 'kick', 1.0);
  }
  const liveSnare = audio.activeVoices.filter((v) => v.padId === 'snare' && !v.choked);
  const liveKick = audio.activeVoices.filter((v) => v.padId === 'kick' && !v.choked);
  const liveTotal = audio.activeVoices.filter((v) => !v.choked);
  assert.ok(liveSnare.length <= DE.PAD_MAP.snare.maxVoices, `Snare voice count exceeded cap: ${liveSnare.length}`);
  assert.ok(liveKick.length <= DE.PAD_MAP.kick.maxVoices, `Kick voice count exceeded cap: ${liveKick.length}`);
  assert.ok(liveTotal.length <= DE.MAX_GLOBAL_VOICES, `Global voice count exceeded cap: ${liveTotal.length}`);

  // Metronome click synthesis works cleanly
  assert.doesNotThrow(() => {
    audio.triggerMetronomeClick(true);
    audio.triggerMetronomeClick(false);
  });
});

test('BPM clamping, TapTempo, Groove pattern schema, and LoopRecorder logic', () => {
  assert.equal(DE.clampBpm(10), DE.MIN_BPM);
  assert.equal(DE.clampBpm(500), DE.MAX_BPM);
  assert.equal(DE.clampBpm(115.6), 116);

  // TapTempo at 120 BPM (500ms intervals)
  const tapper = new DE.TapTempo();
  assert.equal(tapper.tap(1000), null);
  assert.equal(tapper.tap(1500), 120);
  assert.equal(tapper.tap(2000), 120);
  // Gap > 2000ms resets window
  assert.equal(tapper.tap(5000), null);
  assert.equal(tapper.tap(5600), 100);

  // Groove patterns validation
  const grooveIds = Object.keys(DE.GROOVE_PATTERNS);
  assert.ok(grooveIds.length >= 5, 'Expected at least 5 studio groove patterns');
  for (const gid of grooveIds) {
    const g = DE.GROOVE_PATTERNS[gid];
    assert.equal(g.steps.length, 16, `Groove ${gid} must have 16 steps`);
    assert.ok(g.defaultBpm >= DE.MIN_BPM && g.defaultBpm <= DE.MAX_BPM);
    for (const step of g.steps) {
      for (const ev of step) {
        assert.ok(DE.PAD_MAP[ev.pad], `Unknown pad "${ev.pad}" in groove ${gid}`);
        assert.ok(ev.v > 0 && ev.v <= 1, `Invalid velocity ${ev.v} in groove ${gid}`);
      }
    }
  }

  // LoopRecorder record / snap / clear lifecycle
  const rec = new DE.LoopRecorder();
  rec.startRecording(0);
  assert.equal(rec.isRecording, true);
  assert.equal(rec.recordHit('kick', 1.0, 1000), true);
  assert.equal(rec.recordHit('snare', 0.9, 1500), true);
  assert.equal(rec.events[0].offsetMs, 0);
  assert.equal(rec.events[1].offsetMs, 500);
  const res = rec.stopRecording(2800, 120);
  assert.equal(res.count, 2);
  // At 120 BPM, 1 beat = 500ms, 1 bar = 2000ms -> 1800ms span snaps to 4 beats (2000ms)
  assert.equal(res.loopDurationMs, 2000);
  assert.equal(rec.hasEvents(), true);

  rec.clear();
  assert.equal(rec.hasEvents(), false);
  assert.equal(rec.events.length, 0);
});

test('Top view switcher tabs, default circular drumkit startup, and zero-overlap 10-piece circular kit layouts', () => {
  assert.deepEqual(DE.VIEW_MODES, ['kit', 'pad']);
  assert.equal(DE.DEFAULT_VIEW_MODE, 'kit', 'App must default to circular drumkit view');

  // Verify top view switcher markup & clean default startup (no localStorage tab persistence)
  assert.ok(indexHtml.includes('id="viewSwitcher"'), 'Missing top viewSwitcher tablist');
  assert.ok(indexHtml.includes('data-view="kit">드럼킷</button>'), 'Missing 드럼킷 tab button');
  assert.ok(indexHtml.includes('data-view="pad">패드</button>'), 'Missing 패드 tab button');
  assert.ok(!/\blocalStorage\s*\./.test(indexHtml), 'Must not persist or restore stale tab state via localStorage');

  const expectedIds = new Set(DE.PAD_DEFINITIONS.map((p) => p.id));

  for (const [label, layout] of [
    ['landscape', DE.KIT_LAYOUT_LANDSCAPE],
    ['portrait', DE.KIT_LAYOUT_PORTRAIT]
  ]) {
    assert.equal(layout.items.length, 10, `${label} kit layout must contain all 10 instruments`);
    const seen = new Set();

    for (const item of layout.items) {
      assert.ok(expectedIds.has(item.id), `Unknown instrument ${item.id} in ${label} layout`);
      assert.ok(!seen.has(item.id), `Duplicate instrument ${item.id} in ${label} layout`);
      seen.add(item.id);

      // Must stay strictly inside bounds
      assert.ok(item.cx - item.r >= 0, `${label}.${item.id} overflows left`);
      assert.ok(item.cy - item.r >= 0, `${label}.${item.id} overflows top`);
      assert.ok(item.cx + item.r <= layout.width, `${label}.${item.id} overflows right`);
      assert.ok(item.cy + item.r <= layout.height, `${label}.${item.id} overflows bottom`);
    }

    // Pairwise non-overlap guarantee (clean touch clearance >= 12 logical units)
    for (let i = 0; i < layout.items.length; i++) {
      for (let j = i + 1; j < layout.items.length; j++) {
        const a = layout.items[i];
        const b = layout.items[j];
        const dist = Math.hypot(a.cx - b.cx, a.cy - b.cy);
        const minDist = a.r + b.r + 12;
        assert.ok(
          dist >= minDist,
          `${label} circular pieces overlap/too close: ${a.id} vs ${b.id} (dist=${dist.toFixed(1)}, min=${minDist})`
        );
      }
    }
  }
});
