import { WeaponId } from '../core/types';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private volume = 0.65;

  public setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(this.volume, this.ctx.currentTime);
    }
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;
      this.masterGain.connect(this.ctx.destination);
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 0.5;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  public playWeaponFire(weapon: WeaponId, distanceFactor = 1.0): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.volume <= 0.01) return;
    if (distanceFactor <= 0.05) return;

    const now = this.ctx.currentTime;
    const gainScale = Math.min(1, distanceFactor);

    if (weapon === 'knife' || weapon === 'zombie_claw') {
      // Fast whoosh
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(weapon === 'zombie_claw' ? 900 : 1600, now);
      filter.frequency.exponentialRampToValueAtTime(350, now + 0.14);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.35 * gainScale, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

      src.connect(filter).connect(g).connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.16);
      return;
    }

    // Gun noise burst
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';

    const noiseGain = this.ctx.createGain();

    // Body punch oscillator
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    const oscGain = this.ctx.createGain();

    if (weapon === 'assault_rifle' || weapon === 'heavy_rifle') {
      const heavy = weapon === 'heavy_rifle';
      filter.frequency.setValueAtTime(heavy ? 2100 : 2400, now);
      filter.frequency.exponentialRampToValueAtTime(300, now + 0.12);
      noiseGain.gain.setValueAtTime((heavy ? 0.52 : 0.45) * gainScale, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

      osc.frequency.setValueAtTime(heavy ? 135 : 160, now);
      osc.frequency.exponentialRampToValueAtTime(44, now + 0.09);
      oscGain.gain.setValueAtTime(0.42 * gainScale, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    } else if (weapon === 'smg') {
      filter.frequency.setValueAtTime(3000, now);
      filter.frequency.exponentialRampToValueAtTime(550, now + 0.07);
      noiseGain.gain.setValueAtTime(0.32 * gainScale, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(80, now + 0.05);
      oscGain.gain.setValueAtTime(0.25 * gainScale, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    } else if (weapon === 'shotgun') {
      filter.frequency.setValueAtTime(1900, now);
      filter.frequency.exponentialRampToValueAtTime(180, now + 0.24);
      noiseGain.gain.setValueAtTime(0.72 * gainScale, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);

      osc.frequency.setValueAtTime(125, now);
      osc.frequency.exponentialRampToValueAtTime(32, now + 0.16);
      oscGain.gain.setValueAtTime(0.6 * gainScale, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    } else if (weapon === 'sniper_rifle') {
      filter.frequency.setValueAtTime(3600, now);
      filter.frequency.exponentialRampToValueAtTime(220, now + 0.28);
      noiseGain.gain.setValueAtTime(0.75 * gainScale, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.18);
      oscGain.gain.setValueAtTime(0.65 * gainScale, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    } else if (weapon === 'revolver') {
      filter.frequency.setValueAtTime(2700, now);
      filter.frequency.exponentialRampToValueAtTime(320, now + 0.16);
      noiseGain.gain.setValueAtTime(0.58 * gainScale, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

      osc.frequency.setValueAtTime(170, now);
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.11);
      oscGain.gain.setValueAtTime(0.48 * gainScale, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    } else {
      // Pistol
      filter.frequency.setValueAtTime(2800, now);
      filter.frequency.exponentialRampToValueAtTime(450, now + 0.09);
      noiseGain.gain.setValueAtTime(0.38 * gainScale, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

      osc.frequency.setValueAtTime(210, now);
      osc.frequency.exponentialRampToValueAtTime(65, now + 0.06);
      oscGain.gain.setValueAtTime(0.32 * gainScale, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    }

    noise.connect(filter).connect(noiseGain).connect(this.masterGain);
    osc.connect(oscGain).connect(this.masterGain);

    noise.start(now);
    noise.stop(now + 0.32);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  public playReload(): void {
    if (!this.ctx || !this.masterGain || this.volume <= 0.01) return;
    const now = this.ctx.currentTime;

    const click = (t: number, freq: number) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.5, t + 0.04);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);

      osc.connect(g).connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.05);
    };

    click(now, 620);
    click(now + 0.35, 880);
  }

  public playHitConfirm(headshot: boolean): void {
    if (!this.ctx || !this.masterGain || this.volume <= 0.01) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = headshot ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(headshot ? 1450 : 780, now);
    osc.frequency.exponentialRampToValueAtTime(headshot ? 1950 : 420, now + 0.07);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(headshot ? 0.35 : 0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (headshot ? 0.14 : 0.065));

    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  public playExplosion(distanceFactor = 1.0): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.volume <= 0.01) return;
    if (distanceFactor <= 0.05) return;
    const now = this.ctx.currentTime;
    const gainScale = Math.min(1, distanceFactor);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1200, now);
    filter.frequency.exponentialRampToValueAtTime(110, now + 0.45);

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.85 * gainScale, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.35);
    const oGain = this.ctx.createGain();
    oGain.gain.setValueAtTime(0.7 * gainScale, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

    noise.connect(filter).connect(nGain).connect(this.masterGain);
    osc.connect(oGain).connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 0.5);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  public playFootstep(quiet = false): void {
    if (!this.ctx || !this.masterGain || this.volume <= 0.01) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(quiet ? 75 : 95, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.055);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(quiet ? 0.035 : 0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  public playC4Beep(distanceFactor = 1.0, pitchMult = 1.0): void {
    if (!this.ctx || !this.masterGain || this.volume <= 0.01) return;
    if (distanceFactor <= 0.04) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(2200 * pitchMult, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.22 * Math.min(1, distanceFactor), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  public playC4KeyBeep(): void {
    if (!this.ctx || !this.masterGain || this.volume <= 0.01) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1400 + Math.random() * 450, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  public playGrenadeBounce(distanceFactor = 1.0): void {
    if (!this.ctx || !this.masterGain || this.volume <= 0.01) return;
    if (distanceFactor <= 0.05) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(120, now + 0.04);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.22 * distanceFactor, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  public playC4Explosion(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.volume <= 0.01) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1400, now);
    filter.frequency.exponentialRampToValueAtTime(75, now + 0.9);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(1.0, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.95);

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(85, now);
    osc.frequency.exponentialRampToValueAtTime(18, now + 0.75);
    const oGain = this.ctx.createGain();
    oGain.gain.setValueAtTime(0.85, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.8);

    noise.connect(filter).connect(nGain).connect(this.masterGain);
    osc.connect(oGain).connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 0.98);
    osc.start(now);
    osc.stop(now + 0.82);
  }

  public playVoiceAnnouncement(phrase: string): void {
    if (this.volume <= 0.01) return;

    // Radio click squelch before voice
    if (this.ctx && this.masterGain && this.noiseBuffer) {
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1900, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      src.connect(filter).connect(g).connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.065);
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(phrase);
        utter.lang = 'en-US';
        utter.rate = 0.94;
        utter.pitch = 0.8;
        utter.volume = Math.min(1, this.volume);
        window.speechSynthesis.speak(utter);
      } catch {
        // Ignore speech synthesis errors in restricted environments
      }
    }
  }
}
