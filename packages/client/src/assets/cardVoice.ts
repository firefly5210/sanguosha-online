import type { CardName, DamageElement } from '@sgs/shared';
import { assetManager } from './assetManager';
import { sfxSynth } from './sfxSynth';

const CARD_VOICE_STORAGE_KEY = 'sgs_card_voice_enabled';

/**
 * Only Basic & Trick cards are voiced (per user preference — equip cards keep SFX only).
 * Every key maps to a pre-generated static MP3 at `/audio/cards/<key>.mp3`
 * AND can be overridden via `assets/custom/audio/card_<key>.*`.
 */
const VOICED_CARD_KEYS = new Set<string>([
  'sha',
  'sha_fire',
  'sha_thunder',
  'shan',
  'tao',
  'jiu',
  'guohe_chaiqiao',
  'shunshou_qianyang',
  'wuzhong_shengyou',
  'juedou',
  'jiedao_sharen',
  'nanman_ruqin',
  'wanjian_qifa',
  'taoyuan_jieyi',
  'wugu_fengdeng',
  'huogong',
  'tiesuo_lianhuan',
  'wuxie_keji',
  'lebu_sishu',
  'bingliang_cunduan',
  'shandian',
]);

class CardVoicePlayer {
  private enabled = true;
  private activeAudio: HTMLAudioElement | null = null;
  private lastPlayedAt = 0;
  private readonly audioCache = new Map<string, HTMLAudioElement>();
  private readonly missingUrls = new Set<string>();

  constructor() {
    try {
      const saved = localStorage.getItem(CARD_VOICE_STORAGE_KEY);
      if (saved === '0') this.enabled = false;
    } catch {
      this.enabled = true;
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    try {
      localStorage.setItem(CARD_VOICE_STORAGE_KEY, enabled ? '1' : '0');
    } catch {
      // Ignore storage error
    }
    if (!enabled && this.activeAudio) {
      try {
        this.activeAudio.pause();
        this.activeAudio.currentTime = 0;
      } catch {
        // Ignore pause error
      }
      this.activeAudio = null;
    }
  }

  public toggleEnabled(): boolean {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  /**
   * Plays card-name voice for basic & trick cards only.
   * Resolution order:
   * 1. Custom override in `assets/custom/audio/card_<key>.*` (from manifest)
   * 2. Bundled static MP3 at `/audio/cards/<key>.mp3`
   */
  public announceCardUse(cardName: CardName, element?: DamageElement): void {
    if (!this.enabled || sfxSynth.isMuted()) return;
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return;

    const baseKey =
      cardName === 'sha' && element && element !== 'normal'
        ? `sha_${element}`
        : cardName;
    if (!VOICED_CARD_KEYS.has(baseKey)) return;

    const now = Date.now();
    // Short debounce to avoid harsh double-cutoff during simultaneous FX bursts
    if (now - this.lastPlayedAt < 90) return;
    this.lastPlayedAt = now;

    // 1. Check custom override in manifest (`card_<baseKey>`)
    const customClips = assetManager.getAudioClips(`card_${baseKey}`);
    const fallbackUrl = `/audio/cards/${baseKey}.mp3?v=2`;
    const targetUrl =
      customClips && customClips.length > 0
        ? customClips[Math.floor(Math.random() * customClips.length)]
        : fallbackUrl;

    if (!targetUrl || this.missingUrls.has(targetUrl)) return;

    // Stop previous card voice so rapid play doesn't overlap into mush
    if (this.activeAudio) {
      try {
        this.activeAudio.pause();
        this.activeAudio.currentTime = 0;
      } catch {
        // Ignore
      }
    }

    let audio = this.audioCache.get(targetUrl);
    if (!audio) {
      audio = new Audio(targetUrl);
      audio.preload = 'auto';
      audio.volume = 0.92;
      audio.onerror = () => {
        this.missingUrls.add(targetUrl);
      };
      this.audioCache.set(targetUrl, audio);
    } else {
      try {
        audio.currentTime = 0;
      } catch {
        // Ignore seek error before metadata loads
      }
    }

    this.activeAudio = audio;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Browser autoplay policy or interrupted play — fail silently (SFX still plays)
      });
    }
  }

  /** Plays Victory / Defeat voice cue with optional custom override (`fx_victory` / `fx_defeat`). */
  public announceOutcome(outcome: 'victory' | 'defeat'): void {
    if (!this.enabled || sfxSynth.isMuted()) return;
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return;

    const customClips = assetManager.getAudioClips(`fx_${outcome}`);
    const targetUrl =
      customClips && customClips.length > 0
        ? customClips[Math.floor(Math.random() * customClips.length)]
        : `/audio/fx/${outcome}.mp3?v=1`;
    if (!targetUrl || this.missingUrls.has(targetUrl)) return;

    let audio = this.audioCache.get(targetUrl);
    if (!audio) {
      audio = new Audio(targetUrl);
      audio.preload = 'auto';
      audio.volume = 0.95;
      audio.onerror = () => {
        this.missingUrls.add(targetUrl);
      };
      this.audioCache.set(targetUrl, audio);
    } else {
      try {
        audio.currentTime = 0;
      } catch {
        // Ignore seek error
      }
    }

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {});
    }
  }
}

export const cardVoice = new CardVoicePlayer();
