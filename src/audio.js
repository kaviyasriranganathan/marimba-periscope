(function (global) {
  'use strict';

  const MP = (global.MP = global.MP || {});

  // Pentatonic-friendly frequencies grouped by pitch tier (0: LOW, 1: MID, 2: HIGH)
  const PITCH_FREQS = {
    0: [196.0, 220.0, 261.63], // G3, A3, C4 (warm bass marimba)
    1: [329.63, 392.0, 440.0], // E4, G4, A4 (rich tenor marimba)
    2: [523.25, 587.33, 659.25, 783.99], // C5, D5, E5, G5 (bright soprano)
  };

  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.reverb = null;
      this.muted = false;
      this.noteCursor = [0, 0, 0];
    }

    unlock() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        return;
      }
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return;

      try {
        this.ctx = new AudioCtx();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.42;

        // Warm soft-clipping compressor so multi-beam chords never distort
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -16;
        comp.knee.value = 18;
        comp.ratio.value = 5;
        comp.attack.value = 0.005;
        comp.release.value = 0.18;

        this.master.connect(comp);
        comp.connect(this.ctx.destination);

        // Simple synthetic amphitheater impulse response for warm acoustic tail
        this.reverb = this._createAmphitheaterReverb();
        if (this.reverb) {
          const wet = this.ctx.createGain();
          wet.gain.value = 0.24;
          this.reverb.connect(wet);
          wet.connect(this.master);
        }
      } catch (_err) {
        this.ctx = null;
      }
    }

    _createAmphitheaterReverb() {
      if (!this.ctx) return null;
      const sampleRate = this.ctx.sampleRate;
      const duration = 1.15;
      const len = Math.floor(sampleRate * duration);
      const buffer = this.ctx.createBuffer(2, len, sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const data = buffer.getChannelData(ch);
        for (let i = 0; i < len; i++) {
          const t = i / len;
          // Early canyon reflections + smooth warm decay
          const env = Math.pow(1 - t, 2.7);
          const reflection = i === 1800 || i === 4200 || i === 7600 ? 0.35 : 0;
          data[i] = ((Math.random() * 2 - 1) * 0.42 + reflection) * env;
        }
      }
      const convolver = this.ctx.createConvolver();
      convolver.buffer = buffer;
      return convolver;
    }

    setMuted(muted) {
      this.muted = !!muted;
      if (this.master && this.ctx) {
        this.master.gain.setTargetAtTime(this.muted ? 0 : 0.42, this.ctx.currentTime, 0.02);
      }
    }

    toggleMute() {
      this.setMuted(!this.muted);
      return this.muted;
    }

    _send(node, useReverb = true) {
      if (!this.master) return;
      node.connect(this.master);
      if (useReverb && this.reverb) {
        node.connect(this.reverb);
      }
    }

    // Authentic rosewood marimba bar hit: fundamental + 4th harmonic + woody mallet thud
    playMarimba(pitchTier = 1, power = 1, variant = null, delay = 0) {
      if (this.muted || !this.ctx || !this.master) return;
      const now = this.ctx.currentTime + delay;
      const tier = Math.max(0, Math.min(2, pitchTier | 0));
      const pool = PITCH_FREQS[tier];
      const idx = variant !== null ? Math.abs(variant) % pool.length : this.noteCursor[tier]++ % pool.length;
      const freq = pool[idx];
      const gainScale = Math.min(1.25, 0.42 + power * 0.22);

      // Fundamental sine wave (warm resonator tube)
      const osc1 = this.ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(freq, now);

      const g1 = this.ctx.createGain();
      const decay1 = tier === 0 ? 0.95 : tier === 1 ? 0.68 : 0.52;
      g1.gain.setValueAtTime(0.0001, now);
      g1.gain.linearRampToValueAtTime(0.42 * gainScale, now + 0.005);
      g1.gain.exponentialRampToValueAtTime(0.0008, now + decay1);

      osc1.connect(g1);
      this._send(g1, true);
      osc1.start(now);
      osc1.stop(now + decay1 + 0.04);

      // Classic marimba 4th harmonic overtone (fast decay gives woody knock!)
      const osc2 = this.ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(freq * (power > 1 ? 3.99 : 4.0), now);

      const g2 = this.ctx.createGain();
      const decay2 = tier === 0 ? 0.14 : 0.09;
      g2.gain.setValueAtTime(0.0001, now);
      g2.gain.linearRampToValueAtTime(0.16 * gainScale, now + 0.002);
      g2.gain.exponentialRampToValueAtTime(0.0008, now + decay2);

      osc2.connect(g2);
      this._send(g2, false);
      osc2.start(now);
      osc2.stop(now + decay2 + 0.03);

      // Amplified beams add a warm octave shimmer
      if (power > 1) {
        const osc3 = this.ctx.createOscillator();
        osc3.type = 'sine';
        osc3.frequency.setValueAtTime(freq * 2, now);
        const g3 = this.ctx.createGain();
        g3.gain.setValueAtTime(0.0001, now);
        g3.gain.linearRampToValueAtTime(0.12 * gainScale, now + 0.01);
        g3.gain.exponentialRampToValueAtTime(0.0008, now + decay1 * 0.85);
        osc3.connect(g3);
        this._send(g3, true);
        osc3.start(now);
        osc3.stop(now + decay1 + 0.03);
      }
    }

    // Soft hollow bamboo "tok" when a beam bounces off a mirror stalk
    playMirrorTok(pitchTier = 1, delay = 0) {
      if (this.muted || !this.ctx || !this.master) return;
      const now = this.ctx.currentTime + delay;
      const base = pitchTier === 0 ? 290 : pitchTier === 1 ? 420 : 590;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(base * 1.45, now);
      osc.frequency.exponentialRampToValueAtTime(base, now + 0.035);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.18, now + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.1);

      osc.connect(g);
      this._send(g, true);
      osc.start(now);
      osc.stop(now + 0.12);
    }

    // Shimmering crystal chime for Pitch Prism shifts
    playPrismShift(newPitch = 1, delay = 0) {
      if (this.muted || !this.ctx || !this.master) return;
      const now = this.ctx.currentTime + delay;
      const base = PITCH_FREQS[newPitch][0];
      [base, base * 1.5].forEach((f, i) => {
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now + i * 0.025);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, now + i * 0.025);
        g.gain.linearRampToValueAtTime(0.13, now + i * 0.025 + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0008, now + i * 0.025 + 0.42);
        osc.connect(g);
        this._send(g, true);
        osc.start(now + i * 0.025);
        osc.stop(now + i * 0.025 + 0.45);
      });
    }

    // Bright glass double-ping for Splitter stalks
    playSplit(pitchTier = 1, delay = 0) {
      if (this.muted || !this.ctx || !this.master) return;
      const now = this.ctx.currentTime + delay;
      const f = PITCH_FREQS[pitchTier][1];
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f * 2, now);
      osc.frequency.exponentialRampToValueAtTime(f * 2.5, now + 0.08);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.11, now + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.28);
      osc.connect(g);
      this._send(g, true);
      osc.start(now);
      osc.stop(now + 0.3);
    }

    // Celebratory chord arpeggio when 2+ or 3 pitches ring in one measure
    playChordFanfare(pitchCount = 2) {
      if (this.muted || !this.ctx || !this.master) return;
      const notes = pitchCount >= 3 ? [261.63, 329.63, 392.0, 523.25, 659.25] : [261.63, 329.63, 392.0];
      notes.forEach((freq, i) => {
        const now = this.ctx.currentTime + i * 0.055;
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.16, now + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 0.9);
        osc.connect(g);
        this._send(g, true);
        osc.start(now);
        osc.stop(now + 0.94);
      });
    }

    // Soft tactile click for UI / rotating stalks
    playClick(pitch = 480) {
      if (this.muted || !this.ctx || !this.master) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(pitch, now);
      osc.frequency.exponentialRampToValueAtTime(pitch * 0.72, now + 0.045);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.14, now + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.06);
      osc.connect(g);
      this._send(g, false);
      osc.start(now);
      osc.stop(now + 0.07);
    }

    // Warm bamboo thud when planting a new stalk
    playPlace() {
      if (this.muted || !this.ctx || !this.master) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.08);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.24, now + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.14);
      osc.connect(g);
      this._send(g, true);
      osc.start(now);
      osc.stop(now + 0.16);
    }

    // Soft bell when completing a goal pill
    playGoalComplete() {
      if (this.muted || !this.ctx || !this.master) return;
      [523.25, 659.25, 783.99].forEach((f, i) => {
        const now = this.ctx.currentTime + i * 0.07;
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.15, now + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 0.7);
        osc.connect(g);
        this._send(g, true);
        osc.start(now);
        osc.stop(now + 0.74);
      });
    }

    // Soft wooden strike launch whoosh + bass tap
    playStrikeLaunch(pitchTier = 0) {
      if (this.muted || !this.ctx || !this.master) return;
      this.playMarimba(pitchTier, 1.0, 0, 0);
    }

    // Gentle muted tap when an action can't be performed
    playNope() {
      if (this.muted || !this.ctx || !this.master) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(165, now);
      osc.frequency.linearRampToValueAtTime(132, now + 0.09);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.11, now + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.11);
      osc.connect(g);
      this._send(g, false);
      osc.start(now);
      osc.stop(now + 0.12);
    }

    // Full amphitheater victory flourish
    playVictory() {
      if (this.muted || !this.ctx || !this.master) return;
      const melody = [261.63, 329.63, 392.0, 523.25, 659.25, 783.99, 1046.5];
      melody.forEach((f, i) => {
        const now = this.ctx.currentTime + i * 0.085;
        const osc = this.ctx.createOscillator();
        osc.type = i === melody.length - 1 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(f, now);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.16, now + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0008, now + (i === melody.length - 1 ? 1.4 : 0.75));
        osc.connect(g);
        this._send(g, true);
        osc.start(now);
        osc.stop(now + 1.45);
      });
    }
  }

  MP.Audio = new AudioEngine();
  MP.PITCH_FREQS = PITCH_FREQS;
})(window);
