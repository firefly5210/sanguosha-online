import { readdir } from 'node:fs/promises';
import path from 'node:path';
import type { AssetManifest } from '@sgs/shared';

const IMAGE_EXT_PRIORITY: readonly string[] = ['.webp', '.png', '.jpg', '.jpeg'];
const IMAGE_EXT_SET = new Set(IMAGE_EXT_PRIORITY);
const AUDIO_EXT_SET = new Set(['.mp3', '.ogg', '.wav']);

const VALID_ID_RE = /^[a-z0-9][a-z0-9_-]*$/i;
const AUDIO_KEY_RE = /^[a-z0-9]+(?:_[a-z0-9]+)+$/i;

export interface CustomAssetScannerOptions {
  /** Absolute path to `<repoRoot>/assets/custom`. */
  customAssetsDir: string;
  /** URL base path serving `customAssetsDir`, defaults to `/assets/custom`. */
  publicBaseUrl?: string;
}

/**
 * Scans `assets/custom/generals`, `assets/custom/cards`, and `assets/custom/audio`
 * on demand to produce an `AssetManifest` matching `@sgs/shared`.
 * Missing directories are handled gracefully.
 */
export class CustomAssetScanner {
  private readonly customAssetsDir: string;
  private readonly publicBaseUrl: string;

  constructor(options: CustomAssetScannerOptions) {
    this.customAssetsDir = options.customAssetsDir;
    this.publicBaseUrl = (options.publicBaseUrl ?? '/assets/custom').replace(/\/+$/, '');
  }

  async scan(): Promise<AssetManifest> {
    const [generals, cards, audio] = await Promise.all([
      this.scanImageFolder('generals'),
      this.scanImageFolder('cards'),
      this.scanAudio(),
    ]);

    return { generals, cards, audio };
  }

  private async scanImageFolder(subDir: 'generals' | 'cards'): Promise<Record<string, string>> {
    const dir = path.join(this.customAssetsDir, subDir);
    const entries = await safeReadDir(dir);

    // Track best matching extension priority per asset ID so deterministic choice
    // is made if both .png and .jpg exist for the same asset.
    const chosen = new Map<string, { fileName: string; priority: number }>();

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (entry.name.startsWith('.')) continue;

      const ext = path.extname(entry.name).toLowerCase();
      if (!IMAGE_EXT_SET.has(ext)) continue;

      const baseName = entry.name.slice(0, entry.name.length - ext.length);
      if (!VALID_ID_RE.test(baseName)) continue;

      const assetId = baseName.toLowerCase();
      const priority = IMAGE_EXT_PRIORITY.indexOf(ext);
      const prev = chosen.get(assetId);

      if (
        !prev ||
        priority < prev.priority ||
        (priority === prev.priority && entry.name.localeCompare(prev.fileName) < 0)
      ) {
        chosen.set(assetId, { fileName: entry.name, priority });
      }
    }

    const result: Record<string, string> = {};
    const sortedIds = [...chosen.keys()].sort();
    for (const assetId of sortedIds) {
      const { fileName } = chosen.get(assetId)!;
      result[assetId] = `${this.publicBaseUrl}/${subDir}/${encodeURIComponent(fileName)}`;
    }

    return result;
  }

  private async scanAudio(): Promise<Record<string, string[]>> {
    const dir = path.join(this.customAssetsDir, 'audio');
    const entries = await safeReadDir(dir);

    const grouped = new Map<string, string[]>();

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (entry.name.startsWith('.')) continue;

      const ext = path.extname(entry.name).toLowerCase();
      if (!AUDIO_EXT_SET.has(ext)) continue;

      const baseName = entry.name.slice(0, entry.name.length - ext.length);
      // Supports `<generalId>_<skillId>_<n>.<ext>`, `<generalId>_<skillId>.<ext>`,
      // `<generalId>_die.<ext>`, and `<generalId>_die_<n>.<ext>`.
      const normalizedKey = baseName.replace(/_\d+$/, '').toLowerCase();
      if (!AUDIO_KEY_RE.test(normalizedKey)) continue;

      const list = grouped.get(normalizedKey);
      if (list) {
        list.push(entry.name);
      } else {
        grouped.set(normalizedKey, [entry.name]);
      }
    }

    const audio: Record<string, string[]> = {};
    const sortedKeys = [...grouped.keys()].sort();
    for (const key of sortedKeys) {
      const files = grouped.get(key)!.sort(naturalCompare);
      audio[key] = files.map(
        (fileName) => `${this.publicBaseUrl}/audio/${encodeURIComponent(fileName)}`
      );
    }

    return audio;
  }
}

async function safeReadDir(dirPath: string) {
  try {
    return await readdir(dirPath, { withFileTypes: true });
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return [];
    }
    throw err;
  }
}

function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}
