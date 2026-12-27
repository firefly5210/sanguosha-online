export type SfxName =
  | 'slash'
  | 'dodge'
  | 'peach'
  | 'wine'
  | 'fire'
  | 'thunder'
  | 'chain'
  | 'damage'
  | 'skill'
  | 'judge'
  | 'card_play'
  | 'victory'
  | 'defeat'
  | 'ui_click'
  | 'chat';

const MUTE_STORAGE_KEY = 'sgs_audio_muted';

class SfxSynth {
  private ctx: AudioContext | null = null;
  private muted = false;
  private noiseBuffer: AudioBuffer | null = null;

  constructor() {
    try {
      this.muted = localStorage.getItem(MUTE_STORAGE_KEY) === '1';
    } catch {
      this.muted = false;
    }

    if (typeof window !== 'undefined') {
      const unlock = () => {
        this.ensureContext();
      };
      window.addEventListener('pointerdown', unlock, { once: true, passive: true });
      window.addEventListener('keydown', unlock, { once: true, passive: true });
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
    } catch {
      // Ignore storage failures
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = Math.floor(ctx.sampleRate * 0.6);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  public play(name: SfxName): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    try {
      switch (name) {
        case 'slash':
          this.playSlash(ctx, now);
          break;
        case 'dodge':
          this.playDodge(ctx, now);
          break;
        case 'peach':
          this.playPeach(ctx, now);
          break;
        case 'wine':
          this.playWine(ctx, now);
          break;
        case 'fire':
          this.playFire(ctx, now);
          break;
        case 'thunder':
          this.playThunder(ctx, now);
          break;
        case 'chain':
          this.playChain(ctx, now);
          break;
        case 'damage':
          this.playDamage(ctx, now);
          break;
        case 'skill':
          this.playSkill(ctx, now);
          break;
        case 'judge':
          this.playJudge(ctx, now);
          break;
        case 'card_play':
          this.playCardPlay(ctx, now);
          break;
        case 'victory':
          this.playVictory(ctx, now);
          break;
        case 'defeat':
          this.playDefeat(ctx, now);
          break;
        case 'ui_click':
          this.playUiClick(ctx, now);
          break;
        case 'chat':
          this.playChat(ctx, now);
          break;
      }
    } catch {
      // Never break gameplay on audio synthesis error
    }
  }

  private tone(
    ctx: AudioContext,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    startTime: number,
    duration: number,
    gainPeak: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, endFreq),
        startTime + duration
      );
    }
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + Math.min(0.018, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private noise(
    ctx: AudioContext,
    filterType: BiquadFilterType,
    startFreq: number,
    endFreq: number,
    q: number,
    startTime: number,
    duration: number,
    gainPeak: number
  ): void {
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.setValueAtTime(q, startTime);
    filter.frequency.setValueAtTime(startFreq, startTime);
    if (endFreq !== startFreq) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(40, endFreq),
        startTime + duration
      );
    }
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(startTime);
    src.stop(startTime + duration + 0.02);
  }

  private playSlash(ctx: AudioContext, now: number): void {
    this.noise(ctx, 'bandpass', 2400, 480, 1.8, now, 0.19, 0.22);
    this.tone(ctx, 'sawtooth', 720, 160, now, 0.14, 0.11);
    this.tone(ctx, 'triangle', 1480, 920, now + 0.02, 0.09, 0.08);
  }

  private playDodge(ctx: AudioContext, now: number): void {
    this.noise(ctx, 'highpass', 1400, 3200, 0.9, now, 0.14, 0.12);
    this.tone(ctx, 'sine', 520, 880, now, 0.13, 0.11);
  }

  private playPeach(ctx: AudioContext, now: number): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      this.tone(ctx, 'triangle', f, f * 1.01, now + idx * 0.055, 0.24, 0.1);
    });
  }

  private playWine(ctx: AudioContext, now: number): void {
    this.tone(ctx, 'sine', 220, 330, now, 0.22, 0.15);
    this.tone(ctx, 'triangle', 440, 392, now + 0.08, 0.22, 0.09);
  }

  private playFire(ctx: AudioContext, now: number): void {
    this.noise(ctx, 'bandpass', 650, 220, 0.9, now, 0.36, 0.28);
    this.noise(ctx, 'highpass', 1800, 900, 1.2, now + 0.03, 0.28, 0.12);
    this.tone(ctx, 'sawtooth', 160, 58, now, 0.32, 0.13);
  }

  private playThunder(ctx: AudioContext, now: number): void {
    this.noise(ctx, 'bandpass', 3200, 260, 0.7, now, 0.38, 0.3);
    this.tone(ctx, 'sawtooth', 980, 95, now, 0.14, 0.16);
    this.tone(ctx, 'sine', 120, 38, now + 0.04, 0.36, 0.24);
  }

  private playChain(ctx: AudioContext, now: number): void {
    this.tone(ctx, 'square', 940, 860, now, 0.12, 0.08);
    this.tone(ctx, 'triangle', 1410, 1340, now + 0.05, 0.18, 0.09);
    this.noise(ctx, 'bandpass', 3600, 2400, 4.0, now, 0.15, 0.12);
  }

  private playDamage(ctx: AudioContext, now: number): void {
    this.tone(ctx, 'sine', 150, 42, now, 0.22, 0.28);
    this.noise(ctx, 'lowpass', 900, 180, 0.8, now, 0.16, 0.22);
  }

  private playSkill(ctx: AudioContext, now: number): void {
    // Dramatic pentatonic flourish + subtle gong resonance
    const notes = [392.0, 440.0, 587.33, 783.99];
    notes.forEach((f, idx) => {
      this.tone(ctx, 'triangle', f, f, now + idx * 0.045, 0.28, 0.11);
    });
    this.tone(ctx, 'sine', 196, 130.8, now, 0.42, 0.14);
  }

  private playJudge(ctx: AudioContext, now: number): void {
    this.noise(ctx, 'highpass', 1800, 2600, 1.0, now, 0.06, 0.09);
    this.tone(ctx, 'sine', 784, 1046.5, now + 0.04, 0.22, 0.11);
  }

  private playCardPlay(ctx: AudioContext, now: number): void {
    this.noise(ctx, 'bandpass', 1600, 900, 1.2, now, 0.07, 0.12);
    this.tone(ctx, 'triangle', 340, 240, now, 0.06, 0.06);
  }

  private playVictory(ctx: AudioContext, now: number): void {
    const chord = [523.25, 587.33, 659.25, 783.99, 1046.5];
    chord.forEach((f, idx) => {
      this.tone(ctx, 'triangle', f, f, now + idx * 0.09, 0.45, 0.12);
    });
    this.tone(ctx, 'sine', 261.63, 261.63, now + 0.36, 0.7, 0.14);
  }

  private playDefeat(ctx: AudioContext, now: number): void {
    const notes = [392.0, 349.23, 293.66, 220.0];
    notes.forEach((f, idx) => {
      this.tone(ctx, 'sine', f, f * 0.96, now + idx * 0.14, 0.46, 0.13);
    });
  }

  private playUiClick(ctx: AudioContext, now: number): void {
    this.tone(ctx, 'triangle', 680, 420, now, 0.045, 0.07);
  }

  private playChat(ctx: AudioContext, now: number): void {
    this.tone(ctx, 'sine', 520, 740, now, 0.09, 0.09);
    this.tone(ctx, 'triangle', 784, 1046.5, now + 0.05, 0.14, 0.07);
  }
}

export const sfxSynth = new SfxSynth();
