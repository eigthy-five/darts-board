/**
 * Web Audio sound effects + macOS Web Speech API voice announcer.
 * Zero external audio assets required.
 */

export class DartsAudio {
  constructor() {
    this.muted = false;
    this.voiceEnabled = true;
    this.ctx = null;
  }

  _ensureCtx() {
    if (!this.ctx && typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  playDartSound(dart) {
    if (this.muted) return;
    const ctx = this._ensureCtx();
    if (!ctx) return;

    const now = ctx.currentTime;

    if (dart.ring === 'miss') {
      // Soft low thud
      this._tone(ctx, 110, 75, 0.12, 'triangle', 0.18, now);
      return;
    }

    if (dart.ring === 'inner-bull') {
      // Crisp celebratory triad
      this._tone(ctx, 523.25, 523.25, 0.12, 'sine', 0.2, now);
      this._tone(ctx, 659.25, 659.25, 0.14, 'sine', 0.2, now + 0.08);
      this._tone(ctx, 783.99, 783.99, 0.25, 'sine', 0.22, now + 0.16);
      return;
    }

    if (dart.ring === 'treble') {
      // Bright double chime
      this._tone(ctx, 587.33, 587.33, 0.09, 'sine', 0.18, now);
      this._tone(ctx, 880, 880, 0.18, 'sine', 0.2, now + 0.07);
      return;
    }

    if (dart.ring === 'double' || dart.ring === 'outer-bull') {
      this._tone(ctx, 493.88, 659.25, 0.14, 'sine', 0.16, now);
      return;
    }

    // Standard single pop
    this._tone(ctx, 260, 180, 0.08, 'sine', 0.16, now);
  }

  playTurnComplete(turnTotal) {
    if (this.muted) return;
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (turnTotal === 180) {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        this._tone(ctx, freq, freq, 0.22, 'triangle', 0.24, now + i * 0.09);
      });
    } else if (turnTotal >= 100) {
      this._tone(ctx, 523.25, 523.25, 0.12, 'sine', 0.16, now);
      this._tone(ctx, 783.99, 783.99, 0.2, 'sine', 0.18, now + 0.1);
    }
  }

  playWinnerFanfare() {
    if (this.muted) return;
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      this._tone(ctx, f, f, 0.28, 'triangle', 0.22, now + idx * 0.11);
    });
  }

  _tone(ctx, fStart, fEnd, duration, type, gainVal, startTime) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(fStart, startTime);
    if (fEnd !== fStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, fEnd), startTime + duration);
    }
    gain.gain.setValueAtTime(gainVal, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  }

  announceDart(dart) {
    if (this.muted || !this.voiceEnabled) return;
    let text = '';
    if (dart.ring === 'miss') text = 'Miss';
    else if (dart.ring === 'inner-bull') text = 'Bullseye! Fifty!';
    else if (dart.ring === 'outer-bull') text = 'Twenty five';
    else if (dart.ring === 'treble') text = `Treble ${dart.sector}`;
    else if (dart.ring === 'double') text = `Double ${dart.sector}`;
    else text = `${dart.sector}`;
    this.speak(text);
  }

  announceTurnTotal(total) {
    if (this.muted || !this.voiceEnabled) return;
    if (total === 180) {
      this.speak('One hundred and eighty!');
    } else if (total >= 100) {
      this.speak(`Ton! ${total}!`);
    } else {
      this.speak(`${total}`);
    }
  }

  speak(text) {
    if (this.muted || !this.voiceEnabled) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.08;
      utter.pitch = 1.0;
      utter.volume = 0.9;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore speech synthesis errors
    }
  }
}
