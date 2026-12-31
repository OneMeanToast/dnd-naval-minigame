/**
 * Procedural Web Audio synthesizer for Battle for the Shattered Teeth.
 * 100% self-contained with zero external audio assets and cached noise buffers.
 */

class NavalSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private whiteNoise: AudioBuffer | null = null;
  private brownNoise: AudioBuffer | null = null;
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
      // Pre-allocate cached noise buffers once (zero per-shot GC spikes)
      this.whiteNoise = this.buildNoiseBuffer(this.ctx, 2.0, false);
      this.brownNoise = this.buildNoiseBuffer(this.ctx, 6.0, true);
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

  private buildNoiseBuffer(ctx: AudioContext, seconds: number, brown: boolean): AudioBuffer {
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
    if (!this.ctx || !this.masterGain || this.ambientStarted || !this.brownNoise) return;
    this.ambientStarted = true;
    const ctx = this.ctx;

    this.ambientGain = ctx.createGain();
    this.ambientGain.gain.value = 0.14;
    this.ambientGain.connect(this.masterGain);

    // Rolling ocean surf
    const surf = ctx.createBufferSource();
    surf.buffer = this.brownNoise;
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
    droneGain.gain.value = 0.032;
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

  /** Wooden rudder creak + canvas sail snap when pivoting ship heading. */
  public playShipTurn(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.whiteNoise || this.muted) return;
    const now = ctx.currentTime;

    const creak = ctx.createOscillator();
    const cGain = ctx.createGain();
    creak.type = 'sawtooth';
    creak.frequency.setValueAtTime(145, now);
    creak.frequency.exponentialRampToValueAtTime(88, now + 0.22);
    const cFilter = ctx.createBiquadFilter();
    cFilter.type = 'bandpass';
    cFilter.frequency.value = 320;
    cFilter.Q.value = 4.5;
    cGain.gain.setValueAtTime(0.001, now);
    cGain.gain.linearRampToValueAtTime(0.09, now + 0.04);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    creak.connect(cFilter);
    cFilter.connect(cGain);
    cGain.connect(this.masterGain);
    creak.start(now);
    creak.stop(now + 0.26);

    const snap = ctx.createBufferSource();
    snap.buffer = this.whiteNoise;
    const sFilter = ctx.createBiquadFilter();
    sFilter.type = 'bandpass';
    sFilter.frequency.setValueAtTime(680, now + 0.08);
    sFilter.frequency.exponentialRampToValueAtTime(260, now + 0.3);
    const sGain = ctx.createGain();
    sGain.gain.setValueAtTime(0.001, now + 0.08);
    sGain.gain.linearRampToValueAtTime(0.08, now + 0.12);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    snap.connect(sFilter);
    sFilter.connect(sGain);
    sGain.connect(this.masterGain);
    snap.start(now + 0.08, 0, 0.26);
  }

  /** Crisp brass sonar chime for DM Shift+Click tabletop ping. */
  public playPing(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;
    [880, 1320].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + i * 0.05);
      gain.gain.setValueAtTime(0.075 / (i + 1), now + i * 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.65);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now + i * 0.05);
      osc.stop(now + 0.7);
    });
  }

  public playMove(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.brownNoise || this.muted) return;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.brownNoise;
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
    noise.start(now, 0, 0.7);
  }

  public playCannonBroadside(
    hit: boolean,
    critical = false,
    shieldOnly = false,
    destroyed = false,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.whiteNoise || !this.brownNoise || this.muted) return;
    const now = ctx.currentTime;

    // 3 staggered cannon reports
    [0, 0.065, 0.13].forEach((offset, idx) => {
      const t = now + offset;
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

      const burst = ctx.createBufferSource();
      burst.buffer = this.whiteNoise!;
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
      burst.start(t, idx * 0.2, 0.34);
    });

    // Synced delayed impact (t = 0.50s)
    const impactTime = now + 0.5;
    if (hit) {
      const boom = ctx.createBufferSource();
      boom.buffer = this.brownNoise;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(critical || destroyed ? 1600 : 880, impactTime);
      filter.frequency.exponentialRampToValueAtTime(85, impactTime + 0.62);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(critical || destroyed ? 0.44 : 0.28, impactTime);
      gain.gain.exponentialRampToValueAtTime(0.001, impactTime + 0.66);
      boom.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      boom.start(impactTime, 0, 0.68);

      if (shieldOnly) {
        // Crystalline ward resonance
        [740, 1110, 1480].forEach((f, i) => {
          const osc = ctx.createOscillator();
          const rGain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(f, impactTime + i * 0.02);
          osc.frequency.exponentialRampToValueAtTime(f * 0.68, impactTime + 0.34);
          rGain.gain.setValueAtTime(0.075, impactTime + i * 0.02);
          rGain.gain.exponentialRampToValueAtTime(0.001, impactTime + 0.36);
          osc.connect(rGain);
          rGain.connect(this.masterGain!);
          osc.start(impactTime + i * 0.02);
          osc.stop(impactTime + 0.38);
        });
      }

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

      if (destroyed) {
        // Secondary sub-bass magazine detonation
        const sub = ctx.createOscillator();
        const sGain = ctx.createGain();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(92, impactTime + 0.22);
        sub.frequency.exponentialRampToValueAtTime(26, impactTime + 1.15);
        sGain.gain.setValueAtTime(0.38, impactTime + 0.22);
        sGain.gain.exponentialRampToValueAtTime(0.001, impactTime + 1.2);
        sub.connect(sGain);
        sGain.connect(this.masterGain);
        sub.start(impactTime + 0.22);
        sub.stop(impactTime + 1.22);
      }
    } else {
      // Water splash
      const splash = ctx.createBufferSource();
      splash.buffer = this.whiteNoise;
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
      splash.start(impactTime, 0, 0.44);
    }
  }

  public playArcaneAbility(
    kind: 'lance' | 'ward' | 'disrupt' | 'veil' | 'teleport' | 'repair',
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.whiteNoise || this.muted) return;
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
      const noise = ctx.createBufferSource();
      noise.buffer = this.whiteNoise;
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
      noise.start(now, 0, 0.8);
    }
  }

  public playRoundHorn(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;
    [130.81, 196.0].forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now + idx * 0.06);
      filter.type = 'lowpass';
      filter.frequency.value = 480;
      gain.gain.setValueAtTime(0.001, now + idx * 0.06);
      gain.gain.linearRampToValueAtTime(0.07, now + idx * 0.06 + 0.18);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 1.15);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now + idx * 0.06);
      osc.stop(now + 1.2);
    });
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

  /** Somber descending minor brass dirge for defeat or tactical withdrawal. */
  public playDefeatHorn(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;
    [146.83, 174.61, 130.81].forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now + idx * 0.14);
      osc.frequency.exponentialRampToValueAtTime(f * 0.92, now + 1.9);
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.linearRampToValueAtTime(0.085, now + idx * 0.14 + 0.28);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 2.05);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now + idx * 0.14);
      osc.stop(now + 2.1);
    });
  }
  /** Deep volcanic tectonic tremor rumble when Shattered Teeth islands shift. */
  public playTectonicRumble(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.brownNoise || this.muted) return;
    const now = ctx.currentTime;

    const rumble = ctx.createBufferSource();
    rumble.buffer = this.brownNoise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(160, now);
    filter.frequency.exponentialRampToValueAtTime(62, now + 1.4);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.42, now + 0.25);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.55);
    rumble.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    rumble.start(now, 0, 1.6);

    const sub = ctx.createOscillator();
    const sGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(64, now);
    sub.frequency.exponentialRampToValueAtTime(32, now + 1.35);
    sGain.gain.setValueAtTime(0.001, now);
    sGain.gain.linearRampToValueAtTime(0.24, now + 0.18);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 1.4);
    sub.connect(sGain);
    sGain.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 1.45);
  }
}

export const soundEngine = new NavalSoundEngine();
