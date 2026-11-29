import type { Kind } from "@/fidget/pieces";
import { profile, type Tier } from "@/fidget/quality";

type Partial = { ratio: number; gain: number; type?: OscillatorType };

type Timbre = {
  fundamental: number;
  type: OscillatorType;
  partials: Partial[];
  noise: number;
  noiseFreq: number;
  decay: number;
  cutoff: number;
  q: number;
  send: number;
};

const TIMBRE: Record<Kind, Timbre> = {
  milk: {
    fundamental: 880,
    type: "sine",
    partials: [
      { ratio: 1, gain: 0.7 },
      { ratio: 2.76, gain: 0.28 },
      { ratio: 5.04, gain: 0.12 },
      { ratio: 8.1, gain: 0.05 },
    ],
    noise: 0.18,
    noiseFreq: 3200,
    decay: 0.28,
    cutoff: 5200,
    q: 0.6,
    send: 0.45,
  },
  brass: {
    fundamental: 220,
    type: "sawtooth",
    partials: [
      { ratio: 1, gain: 0.45 },
      { ratio: 2, gain: 0.32 },
      { ratio: 3, gain: 0.18 },
      { ratio: 4.2, gain: 0.1 },
      { ratio: 5.6, gain: 0.05 },
    ],
    noise: 0.06,
    noiseFreq: 900,
    decay: 0.34,
    cutoff: 1800,
    q: 0.8,
    send: 0.28,
  },
  bakelite: {
    fundamental: 310,
    type: "triangle",
    partials: [
      { ratio: 1, gain: 0.75 },
      { ratio: 2.01, gain: 0.22 },
      { ratio: 3.4, gain: 0.08 },
    ],
    noise: 0.14,
    noiseFreq: 700,
    decay: 0.2,
    cutoff: 1400,
    q: 0.5,
    send: 0.18,
  },
  neon: {
    fundamental: 540,
    type: "square",
    partials: [
      { ratio: 1, gain: 0.35 },
      { ratio: 3, gain: 0.18 },
      { ratio: 5, gain: 0.08 },
    ],
    noise: 0.08,
    noiseFreq: 1800,
    decay: 0.16,
    cutoff: 2400,
    q: 1.2,
    send: 0.22,
  },
  celadon: {
    fundamental: 480,
    type: "sine",
    partials: [
      { ratio: 1, gain: 0.7 },
      { ratio: 2.4, gain: 0.25 },
      { ratio: 3.9, gain: 0.12 },
      { ratio: 6.2, gain: 0.05 },
    ],
    noise: 0.05,
    noiseFreq: 1600,
    decay: 0.42,
    cutoff: 3600,
    q: 0.4,
    send: 0.4,
  },
  copper: {
    fundamental: 196,
    type: "triangle",
    partials: [
      { ratio: 1, gain: 0.6 },
      { ratio: 1.5, gain: 0.35 },
      { ratio: 2.2, gain: 0.2 },
      { ratio: 3.7, gain: 0.1 },
      { ratio: 5.1, gain: 0.05 },
    ],
    noise: 0.1,
    noiseFreq: 1100,
    decay: 0.3,
    cutoff: 2200,
    q: 0.9,
    send: 0.3,
  },
  rubber: {
    fundamental: 90,
    type: "sine",
    partials: [
      { ratio: 1, gain: 0.9 },
      { ratio: 1.07, gain: 0.2 },
    ],
    noise: 0.35,
    noiseFreq: 240,
    decay: 0.18,
    cutoff: 600,
    q: 0.4,
    send: 0.12,
  },
  chrome: {
    fundamental: 1320,
    type: "sine",
    partials: [
      { ratio: 1, gain: 0.55 },
      { ratio: 2.01, gain: 0.2 },
      { ratio: 4.1, gain: 0.16 },
      { ratio: 8.2, gain: 0.08 },
      { ratio: 11.3, gain: 0.04 },
    ],
    noise: 0.12,
    noiseFreq: 5400,
    decay: 0.22,
    cutoff: 9000,
    q: 0.7,
    send: 0.5,
  },
  jade: {
    fundamental: 392,
    type: "sine",
    partials: [
      { ratio: 1, gain: 0.7 },
      { ratio: 2, gain: 0.28 },
      { ratio: 3, gain: 0.16 },
      { ratio: 4.5, gain: 0.08 },
      { ratio: 6.1, gain: 0.04 },
    ],
    noise: 0.03,
    noiseFreq: 2000,
    decay: 0.7,
    cutoff: 4200,
    q: 0.3,
    send: 0.55,
  },
  amber: {
    fundamental: 660,
    type: "sine",
    partials: [
      { ratio: 1, gain: 0.65 },
      { ratio: 2.5, gain: 0.22 },
      { ratio: 3.2, gain: 0.14 },
      { ratio: 5.7, gain: 0.07 },
    ],
    noise: 0.1,
    noiseFreq: 2600,
    decay: 0.36,
    cutoff: 4800,
    q: 0.55,
    send: 0.42,
  },
  felt: {
    fundamental: 140,
    type: "triangle",
    partials: [{ ratio: 1, gain: 0.25 }],
    noise: 0.85,
    noiseFreq: 420,
    decay: 0.14,
    cutoff: 900,
    q: 0.6,
    send: 0.08,
  },
  porcelain: {
    fundamental: 740,
    type: "sine",
    partials: [
      { ratio: 1, gain: 0.6 },
      { ratio: 2.71, gain: 0.3 },
      { ratio: 4.4, gain: 0.12 },
      { ratio: 6.8, gain: 0.05 },
    ],
    noise: 0.08,
    noiseFreq: 2800,
    decay: 0.38,
    cutoff: 4600,
    q: 0.5,
    send: 0.36,
  },
  flare: {
    fundamental: 1046,
    type: "sine",
    partials: [
      { ratio: 1, gain: 0.32 },
      { ratio: 2.01, gain: 0.42 },
      { ratio: 3.52, gain: 0.22 },
      { ratio: 5.1, gain: 0.12 },
      { ratio: 8.04, gain: 0.06 },
    ],
    noise: 0.28,
    noiseFreq: 4800,
    decay: 0.62,
    cutoff: 7600,
    q: 0.4,
    send: 0.7,
  },
  crystal: {
    fundamental: 990,
    type: "sine",
    partials: [
      { ratio: 1, gain: 0.5 },
      { ratio: 2.76, gain: 0.32 },
      { ratio: 5.4, gain: 0.16 },
      { ratio: 8.2, gain: 0.06 },
    ],
    noise: 0.06,
    noiseFreq: 4200,
    decay: 0.72,
    cutoff: 7200,
    q: 0.35,
    send: 0.62,
  },
  diamond: {
    fundamental: 1480,
    type: "sine",
    partials: [
      { ratio: 1, gain: 0.42 },
      { ratio: 2.4, gain: 0.28 },
      { ratio: 3.8, gain: 0.16 },
      { ratio: 6.3, gain: 0.08 },
    ],
    noise: 0.04,
    noiseFreq: 6400,
    decay: 0.9,
    cutoff: 9800,
    q: 0.25,
    send: 0.7,
  },
  ice: {
    fundamental: 720,
    type: "triangle",
    partials: [
      { ratio: 1, gain: 0.55 },
      { ratio: 2.02, gain: 0.22 },
      { ratio: 5.1, gain: 0.1 },
    ],
    noise: 0.22,
    noiseFreq: 3600,
    decay: 0.24,
    cutoff: 5400,
    q: 0.7,
    send: 0.4,
  },
  ripple: {
    fundamental: 610,
    type: "sine",
    partials: [
      { ratio: 1, gain: 0.6 },
      { ratio: 1.5, gain: 0.24 },
      { ratio: 3.2, gain: 0.12 },
    ],
    noise: 0.08,
    noiseFreq: 1800,
    decay: 0.48,
    cutoff: 3200,
    q: 0.45,
    send: 0.5,
  },
  hammer: {
    fundamental: 440,
    type: "triangle",
    partials: [
      { ratio: 1, gain: 0.5 },
      { ratio: 2.3, gain: 0.2 },
      { ratio: 4.7, gain: 0.08 },
    ],
    noise: 0.2,
    noiseFreq: 2200,
    decay: 0.3,
    cutoff: 2800,
    q: 0.8,
    send: 0.34,
  },
  opal: {
    fundamental: 830,
    type: "sine",
    partials: [
      { ratio: 1, gain: 0.4 },
      { ratio: 1.5, gain: 0.28 },
      { ratio: 2.51, gain: 0.18 },
      { ratio: 3.76, gain: 0.1 },
      { ratio: 5.4, gain: 0.05 },
    ],
    noise: 0.07,
    noiseFreq: 3000,
    decay: 0.55,
    cutoff: 6400,
    q: 0.5,
    send: 0.58,
  },
  prism: {
    fundamental: 1240,
    type: "sine",
    partials: [
      { ratio: 1, gain: 0.36 },
      { ratio: 1.26, gain: 0.3 },
      { ratio: 1.5, gain: 0.22 },
      { ratio: 2, gain: 0.12 },
    ],
    noise: 0.05,
    noiseFreq: 5000,
    decay: 0.66,
    cutoff: 8600,
    q: 0.3,
    send: 0.64,
  },
  mercury: {
    fundamental: 210,
    type: "sine",
    partials: [
      { ratio: 1, gain: 0.7 },
      { ratio: 2.01, gain: 0.16 },
      { ratio: 3.4, gain: 0.06 },
    ],
    noise: 0.04,
    noiseFreq: 800,
    decay: 0.4,
    cutoff: 1600,
    q: 0.4,
    send: 0.36,
  },
  aureole: {
    fundamental: 247,
    type: "triangle",
    partials: [
      { ratio: 1, gain: 0.55 },
      { ratio: 2.76, gain: 0.24 },
      { ratio: 4.1, gain: 0.12 },
      { ratio: 5.6, gain: 0.05 },
    ],
    noise: 0.05,
    noiseFreq: 1400,
    decay: 0.58,
    cutoff: 2400,
    q: 0.55,
    send: 0.46,
  },
  arc: {
    fundamental: 1560,
    type: "sine",
    partials: [
      { ratio: 1, gain: 0.34 },
      { ratio: 2.4, gain: 0.22 },
      { ratio: 3.8, gain: 0.14 },
      { ratio: 6.1, gain: 0.06 },
    ],
    noise: 0.1,
    noiseFreq: 7000,
    decay: 0.34,
    cutoff: 10000,
    q: 0.6,
    send: 0.48,
  },
};

type Voice = { stop: () => void; born: number; gain: GainNode };

class Engine {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  dry: GainNode | null = null;
  wet: GainNode | null = null;
  convolver: ConvolverNode | null = null;
  noise: AudioBuffer | null = null;
  tier: Tier = "high";
  muted = false;
  voices: Voice[] = [];
  lastPair = new Map<string, number>();
  shock = { x: 0, y: 0, z: 0, reach: 0, until: 0, lift: 0 };
  actualRate = 48000;

  configure(tier: Tier) {
    const prev = this.tier;
    this.tier = tier;
    if (!this.ctx) return;
    if (profile(prev).reverbSeconds !== profile(tier).reverbSeconds) this.buildReverb();
  }

  unlock() {
    try {
      const ctx = this.ensure();
      if (!ctx || ctx.state !== "suspended") return;
      void ctx.resume().catch(() => {});
    } catch {
      /* This browser refused a context. The room still runs silent. */
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (!this.master || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(muted ? 0 : 0.85, now, 0.02);
  }

  sampleRate() {
    return this.ctx?.sampleRate ?? this.actualRate;
  }

  thrownId = -1;
  thrownUntil = 0;

  armThrow(id: number) {
    this.unlock();
    this.thrownId = id;
    this.thrownUntil = performance.now() + 5000;
  }

  thrown(id: number) {
    return id === this.thrownId && performance.now() < this.thrownUntil;
  }

  /** One sound for a thing the flicked shape just struck. */
  hit(kind: Kind, radius: number, rel: number, at: { x: number; y: number; z: number }, key: string) {
    if (this.muted || !this.thrown(this.thrownId)) return;
    this.unlock();
    if (!this.ctx) return;
    const nowMs = performance.now();
    const prev = this.lastPair.get(key) ?? 0;
    if (nowMs - prev < 40) return;
    this.lastPair.set(key, nowMs);
    const gain = Math.min(0.85, 0.34 + Math.min(rel, 6) * 0.08);
    this.play(kind, radius, gain, at, 1);
  }

  pop(kind: Kind, radius: number, at: { x: number; y: number; z: number }) {
    this.unlock();
    const reach = 1.3 + radius * 3.6;
    this.shock = { x: at.x, y: at.y, z: at.z, reach, until: performance.now() + 1100, lift: 1.08 };
    this.boom(at, radius, TIMBRE[kind].noiseFreq);
  }

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const wanted = profile(this.tier).sampleRate;
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const attempts = [
      () => new Ctx({ sampleRate: wanted, latencyHint: "balanced" }),
      () => new Ctx({ latencyHint: "balanced" }),
      () => new Ctx(),
    ];
    let ctx: AudioContext | null = null;
    for (const make of attempts) {
      try {
        ctx = make();
        break;
      } catch {
        ctx = null;
      }
    }
    if (!ctx) return null;
    this.ctx = ctx;
    this.actualRate = this.ctx.sampleRate;
    const master = this.ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.85;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 24;
    comp.ratio.value = 2.1;
    comp.attack.value = 0.02;
    comp.release.value = 0.32;
    master.connect(comp);
    comp.connect(this.ctx.destination);
    this.master = master;
    this.dry = this.ctx.createGain();
    this.dry.gain.value = 1;
    this.dry.connect(master);
    this.wet = this.ctx.createGain();
    this.wet.gain.value = 0.34;
    this.wet.connect(master);
    this.buildReverb();
    const noiseLen = Math.floor(this.ctx.sampleRate * 0.8);
    this.noise = this.ctx.createBuffer(1, noiseLen, this.ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < noiseLen; i += 1) data[i] = Math.random() * 2 - 1;
    return this.ctx;
  }

  private buildReverb() {
    if (!this.ctx || !this.wet) return;
    const seconds = profile(this.tier).reverbSeconds;
    if (this.convolver) {
      this.convolver.disconnect();
      this.convolver = null;
    }
    if (seconds <= 0) return;
    const rate = this.ctx.sampleRate;
    const length = Math.floor(rate * seconds);
    const buffer = this.ctx.createBuffer(2, length, rate);
    for (let c = 0; c < 2; c += 1) {
      const channel = buffer.getChannelData(c);
      let prev = 0;
      for (let i = 0; i < length; i += 1) {
        const t = i / length;
        const white = Math.random() * 2 - 1;
        prev += 0.08 * (white - prev);
        const env = Math.exp(-2.6 * t) * (1 - t);
        channel[i] = prev * env * (c === 0 ? 1 : 0.92);
      }
    }
    const conv = this.ctx.createConvolver();
    conv.buffer = buffer;
    conv.connect(this.wet);
    this.convolver = conv;
  }

  private steal() {
    const cap = profile(this.tier).voices;
    const ctx = this.ctx;
    while (this.voices.length >= cap) {
      const oldest = this.voices.shift();
      if (!oldest) break;
      if (ctx) {
        const t = ctx.currentTime;
        try {
          oldest.gain.gain.cancelScheduledValues(t);
          oldest.gain.gain.setTargetAtTime(0.0001, t, 0.045);
        } catch {
          /* already gone */
        }
        window.setTimeout(() => oldest.stop(), 160);
      } else oldest.stop();
    }
  }

  private pitchAt(fundamental: number, radius: number, at: { x: number; y: number; z: number }, lift: number) {
    let pitch = fundamental * Math.sqrt(0.2 / Math.max(radius, 0.03)) * lift;
    const now = performance.now();
    if (now < this.shock.until && this.shock.reach > 0) {
      const dx = at.x - this.shock.x;
      const dy = at.y - this.shock.y;
      const dz = at.z - this.shock.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < this.shock.reach) pitch *= 1 + this.shock.lift * (1 - d / this.shock.reach);
    }
    return pitch;
  }

  private play(kind: Kind, radius: number, gain: number, at: { x: number; y: number; z: number }, lift: number) {
    if (this.muted) return;
    const ctx = this.ctx;
    if (!ctx || !this.dry || gain < 0.02) return;
    this.steal();
    const timbre = TIMBRE[kind];
    const now = ctx.currentTime;
    const pitch = this.pitchAt(timbre.fundamental, radius, at, lift);
    const count = profile(this.tier).partials;
    const hold = Math.max(0.22, timbre.decay * 1.45);
    const bus = ctx.createGain();
    const stops: Array<() => void> = [];
    bus.gain.setValueAtTime(0.0001, now);
    bus.gain.exponentialRampToValueAtTime(Math.max(0.001, gain * 0.78), now + 0.04);
    bus.gain.exponentialRampToValueAtTime(0.0001, now + hold);

    for (const partial of timbre.partials.slice(0, count)) {
      const osc = ctx.createOscillator();
      osc.type = partial.type ?? timbre.type;
      const detune = 1 + (Math.random() - 0.5) * 0.012;
      osc.frequency.setValueAtTime(Math.max(28, pitch * partial.ratio * detune), now);
      const g = ctx.createGain();
      g.gain.value = partial.gain;
      osc.connect(g);
      g.connect(bus);
      osc.start(now);
      osc.stop(now + hold + 0.08);
      stops.push(() => {
        try {
          osc.stop();
        } catch {
          /* already stopped */
        }
        osc.disconnect();
        g.disconnect();
      });
    }

    if (timbre.noise > 0 && this.noise) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      const startAt = Math.random() * Math.max(0, this.noise.duration - hold);
      const bp = ctx.createBiquadFilter();
      bp.type = "lowpass";
      bp.frequency.setValueAtTime(Math.max(240, timbre.noiseFreq * 0.45), now);
      bp.frequency.exponentialRampToValueAtTime(Math.max(360, timbre.noiseFreq * 0.7), now + 0.08);
      bp.Q.value = 0.4;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, now);
      ng.gain.exponentialRampToValueAtTime(Math.max(0.001, timbre.noise * 0.55), now + 0.05);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + hold * 0.85);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(bus);
      src.start(now, startAt);
      src.stop(now + hold);
      stops.push(() => {
        try {
          src.stop();
        } catch {
          /* already stopped */
        }
        src.disconnect();
        bp.disconnect();
        ng.disconnect();
      });
    }

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(Math.max(180, timbre.cutoff * 0.42), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(220, timbre.cutoff), now + 0.07);
    filter.Q.value = Math.min(0.7, timbre.q);
    bus.connect(filter);
    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime(Math.max(-1, Math.min(1, at.x / 2.8)), now);
    filter.connect(pan);
    pan.connect(this.dry);
    if (this.convolver && profile(this.tier).reverbSeconds > 0) {
      const send = ctx.createGain();
      send.gain.value = timbre.send;
      pan.connect(send);
      send.connect(this.convolver);
      stops.push(() => send.disconnect());
    }
    stops.push(() => {
      bus.disconnect();
      filter.disconnect();
      pan.disconnect();
    });
    const voice: Voice = {
      born: performance.now(),
      gain: bus,
      stop: () => {
        for (const stop of stops) stop();
      },
    };
    this.voices.push(voice);
    window.setTimeout(() => {
      const i = this.voices.indexOf(voice);
      if (i >= 0) this.voices.splice(i, 1);
    }, hold * 1000 + 120);
  }

  private boom(at: { x: number; y: number; z: number }, radius: number, tone: number) {
    const ctx = this.ctx;
    if (!ctx || !this.dry || !this.noise || this.muted) return;
    const now = ctx.currentTime;
    const dur = 1.15 + Math.min(0.55, radius * 0.4);
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.0001, now);
    bus.gain.exponentialRampToValueAtTime(0.5, now + 0.08);
    bus.gain.exponentialRampToValueAtTime(0.2, now + dur * 0.45);
    bus.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    const f0 = Math.max(46, Math.min(92, 70 - radius * 18));
    const sub = ctx.createOscillator();
    sub.type = "sine";
    sub.frequency.setValueAtTime(f0 * 1.35, now);
    sub.frequency.exponentialRampToValueAtTime(Math.max(32, f0 * 0.55), now + dur * 0.9);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.0001, now);
    subGain.gain.exponentialRampToValueAtTime(0.95, now + 0.05);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    sub.connect(subGain);
    subGain.connect(bus);
    sub.start(now);
    sub.stop(now + dur + 0.06);

    const body = ctx.createOscillator();
    body.type = "sine";
    body.frequency.setValueAtTime(f0 * 2.02, now);
    body.frequency.exponentialRampToValueAtTime(Math.max(48, f0), now + dur * 0.72);
    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.22, now + 0.09);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + dur * 0.66);
    body.connect(bodyGain);
    bodyGain.connect(bus);
    body.start(now);
    body.stop(now + dur);

    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const air = ctx.createBiquadFilter();
    air.type = "lowpass";
    air.Q.value = 0.35;
    const airStart = Math.max(220, Math.min(720, tone * 0.22));
    air.frequency.setValueAtTime(airStart, now);
    air.frequency.exponentialRampToValueAtTime(90, now + dur);
    const airGain = ctx.createGain();
    airGain.gain.setValueAtTime(0.0001, now);
    airGain.gain.exponentialRampToValueAtTime(0.16, now + 0.12);
    airGain.gain.exponentialRampToValueAtTime(0.0001, now + dur * 0.92);
    src.connect(air);
    air.connect(airGain);
    airGain.connect(bus);
    src.start(now, 0);
    src.stop(now + dur);

    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime(Math.max(-1, Math.min(1, at.x / 3.4)), now);
    bus.connect(pan);
    pan.connect(this.dry);
    const send = this.convolver ? ctx.createGain() : null;
    if (send && this.convolver) {
      send.gain.value = 0.55;
      pan.connect(send);
      send.connect(this.convolver);
    }
    src.onended = () => {
      sub.disconnect();
      subGain.disconnect();
      body.disconnect();
      bodyGain.disconnect();
      src.disconnect();
      air.disconnect();
      airGain.disconnect();
      bus.disconnect();
      pan.disconnect();
      send?.disconnect();
    };
  }

  listen(x: number, y: number, z: number, fx: number, fy: number, fz: number, ux: number, uy: number, uz: number) {
    const ctx = this.ctx;
    if (!ctx || !profile(this.tier).hrtf) return;
    const l = ctx.listener;
    const now = ctx.currentTime;
    const set = (param: AudioParam, value: number) => {
      param.setTargetAtTime(value, now, 0.03);
    };
    set(l.positionX, x);
    set(l.positionY, y);
    set(l.positionZ, z);
    set(l.forwardX, fx);
    set(l.forwardY, fy);
    set(l.forwardZ, fz);
    set(l.upX, ux);
    set(l.upY, uy);
    set(l.upZ, uz);
  }
}

export const audio = new Engine();

export function timbreName(kind: Kind): string {
  return TIMBRE[kind] ? kind : "milk";
}
