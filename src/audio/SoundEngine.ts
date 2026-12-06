/**
 * Procedural Web Audio synthesizer for Battle for the Shattered Teeth.
 * 100% self-contained with zero external audio assets.
 */

class NavalSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private muted = false;
  private ambientStarted = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.65;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (!this.ambientStarted && this.ctx && this.masterGain) {
      this.startAmbience();
    }
    return this.ctx;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.65, this.ctx.currentTime, 0.08);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    if (!this.muted) {
      this.ensureContext();
      this.playClick();
    }
    return this.muted;
  }

  public unlock(): void {
    this.ensureContext();
  }

  private createNoiseBuffer(ctx: AudioContext, seconds: number, brown = false): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.03 * white) / 1.03;
        data[i] = Math.max(-1, Math.min(1, last * 3.4));
      } else {
        data[i] = white;
      }
    }
    return buffer;
  }

  private startAmbience(): void {
    if (!this.ctx || !this.masterGain || this.ambientStarted) return;
    this.ambientStarted = true;
    const ctx = this.ctx;

    this.ambientGain = ctx.createGain();
    this.ambientGain.gain.value = 0.14;
    this.ambientGain.connect(this.masterGain);

    // Rolling ocean surf
    const surf = ctx.createBufferSource();
    surf.buffer = this.createNoiseBuffer(ctx, 6, true);
    surf.loop = true;

    const surfFilter = ctx.createBiquadFilter();
    surfFilter.type = 'lowpass';
    surfFilter.frequency.value = 280;
    surfFilter.Q.value = 0.7;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.11;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 140;
    lfo.connect(lfoGain);
    lfoGain.connect(surfFilter.frequency);

    surf.connect(surfFilter);
    surfFilter.connect(this.ambientGain);
    surf.start();
    lfo.start();

    // Subtle deep arcane hum of the distant Astrolabe
    const drone = ctx.createOscillator();
    drone.type = 'sine';
    drone.frequency.value = 55;
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.035;
    drone.connect(droneGain);
    droneGain.connect(this.ambientGain);
    drone.start();
  }

  public playClick(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.045);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  public playShipBell(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;
    const freqs = [660, 990, 1480];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now);
      gain.gain.setValueAtTime(0.08 / (idx + 1), now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.55 - idx * 0.1);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now);
      osc.stop(now + 0.6);
    });
  }

  public playMove(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(ctx, 0.7, true);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(220, now);
    filter.frequency.exponentialRampToValueAtTime(520, now + 0.25);
    filter.frequency.exponentialRampToValueAtTime(180, now + 0.65);
    filter.Q.value = 1.2;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.14);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 0.7);
  }

  public playCannonBroadside(hit: boolean, critical = false): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;

    // 3 staggered cannon reports
    [0, 0.065, 0.13].forEach((offset, idx) => {
      const t = now + offset;
      // Low thump
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(135 - idx * 14, t);
      osc.frequency.exponentialRampToValueAtTime(34, t + 0.28);
      oscGain.gain.setValueAtTime(0.24, t);
      oscGain.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
      osc.connect(oscGain);
      oscGain.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 0.34);

      // Crack burst
      const burst = ctx.createBufferSource();
      burst.buffer = this.createNoiseBuffer(ctx, 0.35, false);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1400, t);
      filter.frequency.exponentialRampToValueAtTime(160, t + 0.3);
      const bGain = ctx.createGain();
      bGain.gain.setValueAtTime(0.18, t);
      bGain.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
      burst.connect(filter);
      filter.connect(bGain);
      bGain.connect(this.masterGain!);
      burst.start(t);
      burst.stop(t + 0.34);
    });

    // Delayed impact
    const impactTime = now + 0.52;
    if (hit) {
      const boom = ctx.createBufferSource();
      boom.buffer = this.createNoiseBuffer(ctx, 0.65, true);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(critical ? 1600 : 850, impactTime);
      filter.frequency.exponentialRampToValueAtTime(90, impactTime + 0.58);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(critical ? 0.42 : 0.28, impactTime);
      gain.gain.exponentialRampToValueAtTime(0.001, impactTime + 0.6);
      boom.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      boom.start(impactTime);
      boom.stop(impactTime + 0.62);

      if (critical) {
        const ring = ctx.createOscillator();
        const rGain = ctx.createGain();
        ring.type = 'sawtooth';
        ring.frequency.setValueAtTime(420, impactTime);
        ring.frequency.exponentialRampToValueAtTime(110, impactTime + 0.45);
        rGain.gain.setValueAtTime(0.12, impactTime);
        rGain.gain.exponentialRampToValueAtTime(0.001, impactTime + 0.48);
        ring.connect(rGain);
        rGain.connect(this.masterGain);
        ring.start(impactTime);
        ring.stop(impactTime + 0.5);
      }
    } else {
      // Water splash
      const splash = ctx.createBufferSource();
      splash.buffer = this.createNoiseBuffer(ctx, 0.45, false);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1200, impactTime);
      filter.frequency.exponentialRampToValueAtTime(380, impactTime + 0.4);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.14, impactTime);
      gain.gain.exponentialRampToValueAtTime(0.001, impactTime + 0.42);
      splash.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      splash.start(impactTime);
      splash.stop(impactTime + 0.44);
    }
  }

  public playArcaneAbility(kind: 'lance' | 'ward' | 'disrupt' | 'veil' | 'teleport' | 'repair'): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;

    if (kind === 'lance') {
      const osc = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc2.type = 'sine';
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.14);
      osc.frequency.exponentialRampToValueAtTime(120, now + 0.72);
      osc2.frequency.setValueAtTime(380, now);
      osc2.frequency.exponentialRampToValueAtTime(1140, now + 0.14);
      osc2.frequency.exponentialRampToValueAtTime(240, now + 0.72);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.22, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
      osc.connect(gain);
      osc2.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc2.start(now);
      osc.stop(now + 0.78);
      osc2.stop(now + 0.78);
    } else if (kind === 'ward' || kind === 'repair') {
      const chord = kind === 'ward' ? [330, 495, 660, 990] : [293.66, 440, 587.33];
      chord.forEach((f, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now + i * 0.045);
        gain.gain.setValueAtTime(0.001, now + i * 0.045);
        gain.gain.linearRampToValueAtTime(0.09, now + i * 0.045 + 0.06);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + i * 0.045 + 0.65);
        osc.connect(gain);
        gain.connect(this.masterGain!);
        osc.start(now + i * 0.045);
        osc.stop(now + i * 0.045 + 0.7);
      });
    } else if (kind === 'disrupt' || kind === 'teleport') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(kind === 'teleport' ? 240 : 620, now);
      osc.frequency.exponentialRampToValueAtTime(kind === 'teleport' ? 920 : 85, now + 0.48);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.52);
    } else {
      // Storm veil whisper
      const noise = ctx.createBufferSource();
      noise.buffer = this.createNoiseBuffer(ctx, 0.8, false);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(900, now);
      filter.frequency.exponentialRampToValueAtTime(320, now + 0.75);
      filter.Q.value = 3;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.14, now + 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.78);
      noise.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 0.8);
    }
  }

  public playVictoryHorn(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;
    [146.83, 220, 293.66].forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now + idx * 0.08);
      filter.type = 'lowpass';
      filter.frequency.value = 650;
      gain.gain.setValueAtTime(0.001, now + idx * 0.08);
      gain.gain.linearRampToValueAtTime(0.09, now + idx * 0.08 + 0.25);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 1.8);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now + idx * 0.08);
      osc.stop(now + 1.85);
    });
  }
}

export const soundEngine = new NavalSoundEngine();
