import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import {
  loadYomitanDictionaryCore,
  type LoadedDictionary,
  type YomitanCachePayload,
} from './yomitanCore';

export type { LoadedDictionary };

export async function loadYomitanDictionary(
  zipPath: string,
  cacheDir: string,
  isCustom: boolean
): Promise<LoadedDictionary> {
  const stat = fs.statSync(zipPath);
  const cacheFile = path.join(cacheDir, 'yomitan-light-index.json');

  let zipInstance: JSZip | null = null;
  const getZip = async (): Promise<JSZip> => {
    if (!zipInstance) {
      const buf = fs.readFileSync(zipPath);
      zipInstance = await JSZip.loadAsync(buf);
    }
    return zipInstance;
  };

  return loadYomitanDictionaryCore({
    sourceFile: zipPath,
    sourceSize: stat.size,
    sourceMtimeMs: stat.mtimeMs,
    isCustom,
    fallbackTitle: path.basename(zipPath),
    getZip,
    readCache: async () => {
      if (!fs.existsSync(cacheFile)) return null;
      return JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as YomitanCachePayload;
    },
    writeCache: async (payload) => {
      fs.mkdirSync(cacheDir, { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(payload), 'utf8');
    },
  });
}
