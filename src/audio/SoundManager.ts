/** Synthesized casino SFX with the Web Audio API. No audio files. Unlocks on the first user gesture. */
type Ctx = AudioContext;

class SoundManagerImpl {
  private ctx: Ctx | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private rollSrc: AudioBufferSourceNode | null = null;
  private rollGain: GainNode | null = null;
  private rollFilter: BiquadFilterNode | null = null;
  private wheelSrc: AudioBufferSourceNode | null = null;
  private wheelGain: GainNode | null = null;
  private _volume = 0.6;
  private _muted = false;
  unlocked = false;
  private seed = 99;
  /** Cosmetic variation for sounds (LCG). Outcomes never use this. */
  private vary() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 2 ** 32;
  }

  get volume() { return this._volume; }
  get muted() { return this._muted; }

  setVolume(v: number) {
    this._volume = Math.min(1, Math.max(0, v));
    this.applyGain();
  }
  setMuted(m: boolean) {
    this._muted = m;
    this.applyGain();
  }
  private applyGain() {
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this._muted ? 0 : this._volume, this.ctx.currentTime, 0.02);
  }

  /** Call from a user gesture (pointerdown/keydown). Safe to call repeatedly. */
  unlock() {
    try {
      if (!this.ctx) {
        const AC: typeof AudioContext | undefined = (window as any).AudioContext ?? (window as any).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this._muted ? 0 : this._volume;
        const comp = this.ctx.createDynamicsCompressor();
        this.master.connect(comp).connect(this.ctx.destination);
        const len = this.ctx.sampleRate * 2;
        this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        // Cosmetic noise only; not used for outcomes.
        let x = 12345;
        for (let i = 0; i < len; i++) {
          x = (Math.imul(x, 1103515245) + 12345) >>> 0;
          d[i] = (x / 2 ** 31 - 1) * 0.9;
        }
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      // iOS: play a silent blip inside the gesture.
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      g.gain.value = 0;
      o.connect(g).connect(this.master!);
      o.start();
      o.stop(this.ctx.currentTime + 0.01);
      this.unlocked = true;
    } catch {
      /* audio unavailable */
    }
  }

  private ok(): Ctx | null {
    if (!this.ctx || !this.master || this._muted) return null;
    if (this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  private tone(freq: number, dur: number, opts: { type?: OscillatorType; gain?: number; at?: number; slide?: number; attack?: number } = {}) {
    const c = this.ok();
    if (!c) return;
    const t = c.currentTime + (opts.at ?? 0);
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = opts.type ?? 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (opts.slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * opts.slide), t + dur);
    const a = opts.attack ?? 0.004;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(opts.gain ?? 0.3, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private burst(dur: number, opts: { freq?: number; q?: number; gain?: number; at?: number; type?: BiquadFilterType } = {}) {
    const c = this.ok();
    if (!c || !this.noise) return;
    const t = c.currentTime + (opts.at ?? 0);
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = opts.type ?? 'bandpass';
    f.frequency.value = opts.freq ?? 3000;
    f.Q.value = opts.q ?? 1.5;
    const g = c.createGain();
    g.gain.setValueAtTime(opts.gain ?? 0.4, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master!);
    s.start(t, this.vary() * 1.5); // offset into the noise buffer (cosmetic)
    s.stop(t + dur + 0.02);
  }

  click() {
    this.tone(1800, 0.04, { type: 'triangle', gain: 0.12 });
  }
  chipPlace() {
    // Two clacks of ceramic chips.
    this.burst(0.05, { freq: 4200, q: 4, gain: 0.5 });
    this.tone(2600, 0.05, { type: 'triangle', gain: 0.12 });
    this.burst(0.04, { freq: 5200, q: 5, gain: 0.3, at: 0.035 });
  }
  chipRemove() {
    this.burst(0.06, { freq: 2600, q: 3, gain: 0.35 });
    this.tone(1500, 0.06, { type: 'triangle', gain: 0.08, slide: 0.7 });
  }
  /** Starts the wheel whoosh and ball roll loops. */
  spinStart() {
    const c = this.ok();
    if (!c || !this.noise) return;
    this.stopLoops();
    this.tone(220, 0.25, { type: 'sine', gain: 0.15, slide: 1.8 });
    this.burst(0.3, { freq: 1200, q: 0.8, gain: 0.2 });
    const ws = c.createBufferSource();
    ws.buffer = this.noise;
    ws.loop = true;
    const wf = c.createBiquadFilter();
    wf.type = 'lowpass';
    wf.frequency.value = 380;
    const wg = c.createGain();
    wg.gain.value = 0.0001;
    wg.gain.exponentialRampToValueAtTime(0.16, c.currentTime + 0.4);
    ws.connect(wf).connect(wg).connect(this.master!);
    ws.start();
    this.wheelSrc = ws;
    this.wheelGain = wg;
    const rs = c.createBufferSource();
    rs.buffer = this.noise;
    rs.loop = true;
    const rf = c.createBiquadFilter();
    rf.type = 'bandpass';
    rf.frequency.value = 2400;
    rf.Q.value = 2.5;
    const rg = c.createGain();
    rg.gain.value = 0.0001;
    rs.connect(rf).connect(rg).connect(this.master!);
    rs.start();
    this.rollSrc = rs;
    this.rollGain = rg;
    this.rollFilter = rf;
  }
  /** level 0..1 from ball speed; pitch follows speed. */
  setRoll(level: number) {
    const c = this.ctx;
    if (!c || !this.rollGain || !this.rollFilter) return;
    const l = Math.max(0, Math.min(1, level));
    this.rollGain.gain.setTargetAtTime(0.0001 + l * 0.22, c.currentTime, 0.05);
    this.rollFilter.frequency.setTargetAtTime(900 + l * 2600, c.currentTime, 0.05);
  }
  setWheel(level: number) {
    const c = this.ctx;
    if (!c || !this.wheelGain) return;
    this.wheelGain.gain.setTargetAtTime(0.0001 + Math.max(0, Math.min(1, level)) * 0.16, c.currentTime, 0.1);
  }
  bounce(strength = 1) {
    this.tone(3200 + this.vary() * 600, 0.03, { type: 'square', gain: 0.07 * strength });
    this.burst(0.03, { freq: 6000, q: 6, gain: 0.35 * strength });
  }
  land() {
    this.burst(0.09, { freq: 1800, q: 2, gain: 0.45 });
    this.tone(420, 0.12, { type: 'sine', gain: 0.25, slide: 0.6 });
    this.setRoll(0);
  }
  stopLoops() {
    const c = this.ctx;
    for (const [src, g] of [[this.rollSrc, this.rollGain], [this.wheelSrc, this.wheelGain]] as const) {
      if (src && g && c) {
        g.gain.setTargetAtTime(0.0001, c.currentTime, 0.12);
        try { src.stop(c.currentTime + 0.6); } catch { /* already stopped */ }
      }
    }
    this.rollSrc = this.wheelSrc = null;
    this.rollGain = this.wheelGain = null;
    this.rollFilter = null;
  }
  reveal() {
    this.tone(660, 0.18, { type: 'triangle', gain: 0.16 });
    this.tone(990, 0.22, { type: 'triangle', gain: 0.12, at: 0.06 });
  }
  win() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, 0.25, { type: 'triangle', gain: 0.16, at: i * 0.07 }));
    for (let i = 0; i < 4; i++) this.burst(0.05, { freq: 5000, q: 5, gain: 0.2, at: 0.3 + i * 0.06 });
  }
  bigWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568];
    notes.forEach((f, i) => this.tone(f, 0.4, { type: 'sawtooth', gain: 0.07, at: i * 0.08 }));
    notes.forEach((f, i) => this.tone(f * 2, 0.3, { type: 'sine', gain: 0.08, at: 0.05 + i * 0.08 }));
    this.tone(130.8, 1.2, { type: 'sine', gain: 0.25, at: 0.0, attack: 0.05 });
    for (let i = 0; i < 14; i++) this.burst(0.06, { freq: 4500 + (i % 3) * 800, q: 5, gain: 0.22, at: 0.4 + i * 0.07 });
  }
  lose() {
    this.tone(300, 0.2, { type: 'sine', gain: 0.08, slide: 0.75 });
  }
}

export const SoundManager = new SoundManagerImpl();
export type { SoundManagerImpl };
