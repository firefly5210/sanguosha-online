import type { AssetManifest, CardName, DamageElement, GeneralId } from '@sgs/shared';
import { sfxSynth, type SfxName } from './sfxSynth';

/** Built-in Nano Banana generated portraits bundled under `public/art/generals/*.jpg`. */
const BUILTIN_PORTRAIT_IDS = new Set<string>([
  'jie_xusheng',
  'mou_huangzhong',
  'shen_zhaoyun',
  'shen_ganning',
  'xuyou',
  'liuzan',
  'jie_sunquan',
  'jie_huanggai',
  'jie_machao',
  'sp_zhaoyun',
  'jie_caocao',
  'jie_zhangliao',
]);

class AssetManager {
  private manifest: AssetManifest = { generals: {}, cards: {}, audio: {} };
  private loaded = false;
  private loadingPromise: Promise<AssetManifest> | null = null;
  private failedUrls = new Set<string>();
  private lastAudioIndex = new Map<string, number>();
  private listeners = new Set<() => void>();

  public async loadManifest(): Promise<AssetManifest> {
    if (this.loaded) return this.manifest;
    if (this.loadingPromise) return this.loadingPromise;

    this.loadingPromise = fetch('/assets/manifest.json', { cache: 'no-cache' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as Partial<AssetManifest>;
        this.manifest = {
          generals: data.generals ?? {},
          cards: data.cards ?? {},
          audio: data.audio ?? {},
        };
        this.loaded = true;
        this.notify();
        return this.manifest;
      })
      .catch(() => {
        this.manifest = { generals: {}, cards: {}, audio: {} };
        this.loaded = true;
        return this.manifest;
      })
      .finally(() => {
        this.loadingPromise = null;
      });

    return this.loadingPromise;
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const fn of this.listeners) {
      try {
        fn();
      } catch {
        // Ignore subscriber error
      }
    }
  }

  public getManifest(): AssetManifest {
    return this.manifest;
  }

  /**
   * Resolves portrait URL with priority:
   * 1. User custom override in `assets/custom/generals/<id>.*`
   * 2. Bundled built-in Guofeng painting `/art/generals/<id>.jpg`
   * 3. `null` -> bespoke Guofeng illustrated SVG fallback
   */
  public getPortraitUrl(generalId: GeneralId | null | undefined): string | null {
    if (!generalId) return null;
    const customUrl = this.manifest.generals[generalId];
    if (customUrl && !this.failedUrls.has(customUrl)) {
      return customUrl;
    }
    if (BUILTIN_PORTRAIT_IDS.has(generalId)) {
      const builtinUrl = `/art/generals/${generalId}.jpg`;
      if (!this.failedUrls.has(builtinUrl)) {
        return builtinUrl;
      }
    }
    return null;
  }

  /**
   * Resolves optional custom card artwork in `assets/custom/cards/<cardName>.*`
   * (supports `sha_fire`, `sha_thunder`, or base `<cardName>`).
   */
  public getCardArtUrl(
    cardName: CardName,
    element?: DamageElement
  ): string | null {
    const cards = this.manifest.cards;
    if (!cards) return null;
    if (cardName === 'sha' && element && element !== 'normal') {
      const elemUrl = cards[`sha_${element}`];
      if (elemUrl && !this.failedUrls.has(elemUrl)) {
        return elemUrl;
      }
    }
    const baseUrl = cards[cardName];
    if (baseUrl && !this.failedUrls.has(baseUrl)) {
      return baseUrl;
    }
    return null;
  }

  public markPortraitFailed(url: string): void {
    this.markAssetFailed(url);
  }

  public markAssetFailed(url: string): void {
    if (!this.failedUrls.has(url)) {
      this.failedUrls.add(url);
      this.notify();
    }
  }

  public getAudioClips(voiceKey: string | undefined): string[] | null {
    if (!voiceKey) return null;
    const clips = this.manifest.audio[voiceKey];
    return clips && clips.length > 0 ? clips : null;
  }

  public playVoiceOrSfx(voiceKey: string | undefined, fallbackSfx: SfxName): void {
    if (sfxSynth.isMuted()) return;

    if (voiceKey) {
      const clips = this.manifest.audio[voiceKey];
      if (clips && clips.length > 0) {
        let index = Math.floor(Math.random() * clips.length);
        if (clips.length > 1 && this.lastAudioIndex.get(voiceKey) === index) {
          index = (index + 1) % clips.length;
        }
        this.lastAudioIndex.set(voiceKey, index);
        const clipUrl = clips[index];
        if (clipUrl) {
          try {
            const audio = new Audio(clipUrl);
            audio.volume = 0.85;
            const playPromise = audio.play();
            if (playPromise && typeof playPromise.catch === 'function') {
              playPromise.catch(() => {
                sfxSynth.play(fallbackSfx);
              });
            }
            return;
          } catch {
            // Fall through to synthesized SFX
          }
        }
      }
    }

    sfxSynth.play(fallbackSfx);
  }
}

export const assetManager = new AssetManager();
