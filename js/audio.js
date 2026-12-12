/*
 * Synthesised sound effects (Web Audio) – no audio files needed, works offline.
 */
(function (global) {
  'use strict';
  const B = (global.Billiards = global.Billiards || {});

  class Sound {
    constructor() {
      this.ctx = null;
      this.enabled = true;
      this.noise = null;
      this.last = {};
    }

    unlock() {
      if (!this.enabled) return;
      if (!this.ctx) {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        const len = Math.floor(this.ctx.sampleRate * 0.3);
        this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = this.noise.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
    }

    ready(kind, gap) {
      if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return false;
      const now = this.ctx.currentTime;
      if (this.last[kind] && now - this.last[kind] < gap) return false;
      this.last[kind] = now;
      return true;
    }

    tone(freq, vol, decay, type = 'sine', when = 0) {
      const c = this.ctx;
      const t = c.currentTime + when;
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      o.frequency.exponentialRampToValueAtTime(freq * 0.6, t + decay);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      o.connect(g).connect(c.destination);
      o.start(t);
      o.stop(t + decay + 0.02);
    }

    burst(freq, q, vol, decay, when = 0) {
      const c = this.ctx;
      const t = c.currentTime + when;
      const src = c.createBufferSource();
      src.buffer = this.noise;
      const f = c.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = freq;
      f.Q.value = q;
      const g = c.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      src.connect(f).connect(g).connect(c.destination);
      src.start(t);
      src.stop(t + decay + 0.02);
    }

    /** Ball/ball click, speed in cm/s. */
    hit(speed) {
      if (!this.ready('hit', 0.012)) return;
      const v = Math.min(1, speed / 500);
      if (v < 0.01) return;
      this.tone(2600 + Math.random() * 500, 0.25 * v, 0.035, 'sine');
      this.burst(3800, 1.5, 0.5 * v, 0.03);
    }

    cushion(speed) {
      if (!this.ready('cushion', 0.03)) return;
      const v = Math.min(1, speed / 500);
      if (v < 0.02) return;
      this.tone(140, 0.35 * v, 0.09, 'sine');
      this.burst(500, 0.8, 0.25 * v, 0.06);
    }

    pocket() {
      if (!this.ready('pocket', 0.05)) return;
      this.tone(95, 0.5, 0.18, 'sine');
      this.burst(900, 1, 0.25, 0.08);
      this.burst(1400, 2, 0.12, 0.05, 0.09);
      this.burst(1200, 2, 0.08, 0.05, 0.16);
    }

    cue(power) {
      if (!this.ready('cue', 0.05)) return;
      const v = 0.15 + 0.85 * power;
      this.tone(900, 0.2 * v, 0.05, 'triangle');
      this.burst(2200, 1.2, 0.35 * v, 0.04);
    }
  }

  B.Sound = Sound;
})(typeof globalThis !== 'undefined' ? globalThis : this);
