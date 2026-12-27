export type SfxName =
  | 'slash'
  | 'dodge'
  | 'peach'
  | 'wine'
  | 'fire'
  | 'fire_heavy'
  | 'thunder'
  | 'thunder_heavy'
  | 'chain'
  | 'damage'
  | 'damage_heavy'
  | 'death_gong'
  | 'skill'
  | 'judge'
  | 'card_play'
  | 'victory'
  | 'defeat'
  | 'ui_click'
  | 'chat';

const MUTE_STORAGE_KEY = 'sgs_audio_muted';

const BUNDLED_SFX_MP3: Partial<Record<SfxName, string>> = {
  damage: '/audio/sfx/damage.mp3?v=1',
  damage_heavy: '/audio/sfx/damage_heavy.mp3?v=1',
  fire: '/audio/sfx/fire.mp3?v=1',
  fire_heavy: '/audio/sfx/fire_heavy.mp3?v=1',
  thunder: '/audio/sfx/thunder.mp3?v=1',
  thunder_heavy: '/audio/sfx/thunder_heavy.mp3?v=1',
  peach: '/audio/sfx/heal.mp3?v=1',
  death_gong: '/audio/sfx/death_gong.mp3?v=1',
};

class SfxSynth {
  private ctx: AudioContext | null = null;
  private muted = false;
  private noiseBuffer: AudioBuffer | null = null;
  private readonly mp3Missing = new Set<string>();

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

    // Prefer loudness-normalized bundled MP3 SFX for punchy speaker reproduction
    const mp3Url = BUNDLED_SFX_MP3[name];
    if (
      mp3Url &&
      !this.mp3Missing.has(mp3Url) &&
      typeof window !== 'undefined' &&
      typeof Audio !== 'undefined'
    ) {
      try {
        const audio = new Audio(mp3Url);
        audio.volume = 1.0;
        audio.onerror = () => {
          this.mp3Missing.add(mp3Url);
        };
        const p = audio.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            this.playSynthFallback(name);
          });
        }
        return;
      } catch {
        // Fall through to Web Audio synthesis
      }
    }

    this.playSynthFallback(name);
  }

  private playSynthFallback(name: SfxName): void {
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
          this.playFire(ctx, now, false);
          break;
        case 'fire_heavy':
          this.playFire(ctx, now, true);
          break;
        case 'thunder':
          this.playThunder(ctx, now, false);
          break;
        case 'thunder_heavy':
          this.playThunder(ctx, now, true);
          break;
        case 'chain':
          this.playChain(ctx, now);
          break;
        case 'damage':
          this.playDamage(ctx, now, false);
          break;
        case 'damage_heavy':
          this.playDamage(ctx, now, true);
          break;
        case 'death_gong':
          this.playDeathGong(ctx, now);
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

  /** Classic Shousha "登-登-丁" three-step bright healing chime. */
  private playPeach(ctx: AudioContext, now: number): void {
    // 登 (D5) -> 登 (G5) -> 丁 (D6, bright lingering overtone)
    this.tone(ctx, 'triangle', 587.33, 587.33, now, 0.14, 0.14);
    this.tone(ctx, 'sine', 1174.66, 1174.66, now, 0.12, 0.05);

    this.tone(ctx, 'triangle', 783.99, 783.99, now + 0.11, 0.15, 0.15);
    this.tone(ctx, 'sine', 1567.98, 1567.98, now + 0.11, 0.13, 0.05);

    this.tone(ctx, 'sine', 1174.66, 1174.66, now + 0.23, 0.62, 0.18);
    this.tone(ctx, 'triangle', 1760.0, 1760.0, now + 0.23, 0.42, 0.06);
  }

  private playWine(ctx: AudioContext, now: number): void {
    this.tone(ctx, 'sine', 220, 330, now, 0.22, 0.15);
    this.tone(ctx, 'triangle', 440, 392, now + 0.08, 0.22, 0.09);
  }

  /** Fire damage: crisp blaze (1hp) vs roaring explosion + deep rumble (>=2hp). */
  private playFire(ctx: AudioContext, now: number, heavy: boolean): void {
    if (heavy) {
      this.noise(ctx, 'bandpass', 520, 160, 0.65, now, 0.52, 0.36);
      this.noise(ctx, 'highpass', 2000, 750, 1.0, now + 0.02, 0.44, 0.18);
      this.tone(ctx, 'sawtooth', 150, 42, now, 0.44, 0.2);
      this.tone(ctx, 'sine', 110, 34, now, 0.48, 0.32);
    } else {
      this.noise(ctx, 'bandpass', 760, 260, 0.9, now, 0.32, 0.25);
      this.noise(ctx, 'highpass', 1900, 1000, 1.2, now + 0.02, 0.24, 0.11);
      this.tone(ctx, 'sawtooth', 175, 65, now, 0.24, 0.11);
    }
  }

  /** Thunder damage: sharp arc snap (1hp) vs piercing thunderclap + sub roll (>=2hp). */
  private playThunder(ctx: AudioContext, now: number, heavy: boolean): void {
    if (heavy) {
      this.noise(ctx, 'highpass', 2400, 420, 0.6, now, 0.14, 0.34);
      this.noise(ctx, 'bandpass', 2800, 160, 0.55, now + 0.03, 0.56, 0.36);
      this.tone(ctx, 'sawtooth', 1240, 80, now, 0.16, 0.2);
      this.tone(ctx, 'sine', 128, 30, now + 0.04, 0.52, 0.34);
    } else {
      this.noise(ctx, 'bandpass', 3200, 320, 0.75, now, 0.28, 0.26);
      this.tone(ctx, 'sawtooth', 980, 120, now, 0.11, 0.14);
      this.tone(ctx, 'sine', 130, 46, now + 0.03, 0.26, 0.2);
    }
  }

  private playChain(ctx: AudioContext, now: number): void {
    this.tone(ctx, 'square', 940, 860, now, 0.12, 0.08);
    this.tone(ctx, 'triangle', 1410, 1340, now + 0.05, 0.18, 0.09);
    this.noise(ctx, 'bandpass', 3600, 2400, 4.0, now, 0.15, 0.12);
  }

  /**
   * Normal damage:
   * - 1 HP: classic Shousha crisp "tua!" slap transient + tight mid-low thump.
   * - >=2 HP: heavy double-layered impact + metallic crack + deep sub punch.
   */
  private playDamage(ctx: AudioContext, now: number, heavy: boolean): void {
    if (heavy) {
      // Heavy multi-point blow
      this.noise(ctx, 'bandpass', 1750, 320, 1.1, now, 0.16, 0.36);
      this.noise(ctx, 'lowpass', 720, 110, 0.7, now + 0.02, 0.32, 0.3);
      this.tone(ctx, 'triangle', 220, 42, now, 0.24, 0.32);
      this.tone(ctx, 'sine', 145, 32, now + 0.01, 0.34, 0.36);
    } else {
      // Iconic crisp "tua!" 1-HP hit
      this.noise(ctx, 'bandpass', 2100, 520, 1.6, now, 0.095, 0.3);
      this.tone(ctx, 'triangle', 320, 62, now, 0.12, 0.26);
      this.tone(ctx, 'sine', 185, 52, now, 0.15, 0.24);
    }
  }

  /** Iconic Shousha death high-pitched resonant bell/gong "登！". */
  private playDeathGong(ctx: AudioContext, now: number): void {
    // Crisp high bell fundamental + harmonic overtones + subtle low drum weight
    this.tone(ctx, 'sine', 880.0, 874.0, now, 1.35, 0.24);
    this.tone(ctx, 'triangle', 1318.5, 1310.0, now, 1.05, 0.12);
    this.tone(ctx, 'sine', 1760.0, 1748.0, now, 0.85, 0.07);
    this.noise(ctx, 'bandpass', 3400, 1800, 2.5, now, 0.05, 0.14);
    this.tone(ctx, 'sine', 146.83, 98.0, now, 0.65, 0.18);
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
