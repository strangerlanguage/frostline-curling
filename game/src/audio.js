// WebAudio synthesizer: ice scrape, stone collisions, brush hiss, UI chimes and end fanfare.
// No audio files or network requests; the context is created on the first user gesture.

export class SoundKit {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.slideGain = null;
    this.brushGain = null;
    this.noiseBuf = null;
  }

  ensure() {
    if (this.muted) return null;
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    this.ctx = new AC();
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    // Continuous low ice rumble for a sliding stone.
    const slide = this.ctx.createBufferSource();
    slide.buffer = buf; slide.loop = true;
    const slideFilter = this.ctx.createBiquadFilter();
    slideFilter.type = 'bandpass'; slideFilter.frequency.value = 480; slideFilter.Q.value = 1.1;
    const slideGain = this.ctx.createGain(); slideGain.gain.value = 0;
    slide.connect(slideFilter).connect(slideGain).connect(this.ctx.destination);
    slide.start();
    this.slideGain = slideGain;
    this.slideFilter = slideFilter;

    // Continuous sweeping hiss.
    const brush = this.ctx.createBufferSource();
    brush.buffer = buf; brush.loop = true;
    const brushFilter = this.ctx.createBiquadFilter();
    brushFilter.type = 'highpass'; brushFilter.frequency.value = 1900;
    const brushGain = this.ctx.createGain(); brushGain.gain.value = 0;
    brush.connect(brushFilter).connect(brushGain).connect(this.ctx.destination);
    brush.start();
    this.brushGain = brushGain;
    return this.ctx;
  }

  setMuted(m) {
    this.muted = m;
    if (this.slideGain) this.slideGain.gain.value = 0;
    if (this.brushGain) this.brushGain.gain.value = 0;
  }

  loopLevels(slideSpeed, sweep) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const s = Math.min(1, slideSpeed / 3.2);
    this.slideGain.gain.setTargetAtTime(s * 0.040, t, 0.05);
    this.slideFilter.frequency.setTargetAtTime(340 + s * 420 + sweep * 320, t, 0.05);
    this.brushGain.gain.setTargetAtTime(sweep * s * 0.045, t, 0.04);
  }

  tone(freq, dur, gain = 0.08, type = 'sine', delay = 0) {
    if (this.muted) return;
    const ctx = this.ensure();
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }

  clack(strength = 1) {
    if (this.muted) return;
    const ctx = this.ensure();
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 1400 + strength * 600; f.Q.value = 3.2;
    const g = ctx.createGain();
    const amp = Math.min(0.22, 0.04 + strength * 0.09);
    g.gain.setValueAtTime(amp, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    n.connect(f).connect(g).connect(ctx.destination);
    n.start(t); n.stop(t + 0.13);
    this.tone(180 + strength * 90, 0.09, amp * 0.45, 'triangle');
  }

  release() { this.tone(420, 0.12, 0.05, 'triangle'); }
  tick() { this.tone(880, 0.04, 0.025, 'sine'); }
  score(points, win) {
    const notes = win ? [523.25, 659.25, 783.99, 1046.5] : [392, 330];
    notes.forEach((f, i) => this.tone(f, 0.28, 0.075, 'triangle', i * 0.09));
  }
}
