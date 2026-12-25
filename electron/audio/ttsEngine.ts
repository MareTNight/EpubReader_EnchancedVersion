import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { execFile } from 'node:child_process';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

export type VoicePreset =
  | 'anime-female'
  | 'natural-female'
  | 'jp101-first'
  | 'voicevox'
  | 'natural-male';

export interface TtsConfig {
  preset: VoicePreset;
  speed: number; // 0.7 - 1.3 (default 1.0)
  pitchShift: number; // -10 to +20 (%)
  voicevoxUrl?: string; // default http://127.0.0.1:50021
  voicevoxSpeaker?: number; // default 8 (春日部つむぎ) or 3 (ずんだもん) or 2 (四国めたん)
}

export interface AudioSpeakRequest {
  text: string;
  reading?: string;
  isSingleWord?: boolean;
}

export interface AudioSpeakResult {
  dataUrl: string;
  provider: string;
  cached: boolean;
}

// JapanesePod101 returns a fixed 52288-byte "audio unavailable" clip for missing words
const JP101_MISSING_BYTE_LEN = 52288;

function httpGetBuffer(urlStr: string, timeoutMs = 8000): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const lib = parsed.protocol === 'http:' ? http : https;
    const req = lib.get(
      parsed,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        },
        timeout: timeoutMs,
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          httpGetBuffer(res.headers.location, timeoutMs).then(resolve).catch(reject);
          return;
        }
        if (res.statusCode && res.statusCode >= 400) {
          reject(new Error(`HTTP ${res.statusCode}`));
          return;
        }
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => resolve(Buffer.concat(chunks)));
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Audio fetch timed out')));
  });
}

function httpPostBuffer(
  urlStr: string,
  body?: string,
  contentType = 'application/json',
  timeoutMs = 8000
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const lib = parsed.protocol === 'http:' ? http : https;
    const req = lib.request(
      parsed,
      {
        method: 'POST',
        headers: {
          'Content-Type': contentType,
          ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}),
        },
        timeout: timeoutMs,
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 400) {
          reject(new Error(`HTTP ${res.statusCode}`));
          return;
        }
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => resolve(Buffer.concat(chunks)));
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('VOICEVOX timed out')));
    if (body) req.write(body);
    req.end();
  });
}

async function synthesizeVoicevox(
  text: string,
  baseUrl: string,
  speaker: number,
  speed: number
): Promise<Buffer> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const queryBuf = await httpPostBuffer(
    `${cleanBase}/audio_query?text=${encodeURIComponent(text)}&speaker=${speaker}`,
    undefined,
    'application/json',
    3500
  );
  const queryJson = JSON.parse(queryBuf.toString('utf8')) as Record<string, unknown>;
  queryJson.speedScale = speed;
  const wavBuf = await httpPostBuffer(
    `${cleanBase}/synthesis?speaker=${speaker}`,
    JSON.stringify(queryJson),
    'application/json',
    8000
  );
  if (wavBuf.length < 200) throw new Error('Empty VOICEVOX wav');
  return wavBuf;
}

async function fetchJapanesePod101(kanji: string, reading: string): Promise<Buffer> {
  const url = `https://assets.languagepod101.com/dictionary/japanese/audiomp3.php?kanji=${encodeURIComponent(
    kanji
  )}&kana=${encodeURIComponent(reading)}`;
  const buf = await httpGetBuffer(url, 6000);
  if (buf.length < 1500 || buf.length === JP101_MISSING_BYTE_LEN) {
    throw new Error('JapanesePod101 audio unavailable for this word');
  }
  return buf;
}

async function synthesizeEdgeNeural(
  text: string,
  voiceName: string,
  ratePct: number,
  pitchPct: number
): Promise<Buffer> {
  const tts = new MsEdgeTTS();
  try {
    await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const rate = `${ratePct >= 0 ? '+' : ''}${Math.round(ratePct)}%`;
    const pitch = `${pitchPct >= 0 ? '+' : ''}${Math.round(pitchPct)}Hz`;
    const { audioStream } = tts.toStream(text, { rate, pitch });
    const buf = await new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      const timer = setTimeout(() => reject(new Error('Edge Neural TTS timed out')), 12_000);
      audioStream.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
      audioStream.on('end', () => {
        clearTimeout(timer);
        resolve(Buffer.concat(chunks));
      });
      audioStream.on('error', (err: Error) => {
        clearTimeout(timer);
        reject(err);
      });
    });
    if (buf.length < 200) throw new Error('Empty Edge TTS audio');
    return buf;
  } finally {
    try {
      tts.close();
    } catch {
      // ignore
    }
  }
}

async function fetchGoogleJapaneseTts(text: string): Promise<Buffer> {
  const slice = text.slice(0, 190);
  const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=ja&client=tw-ob&q=${encodeURIComponent(
    slice
  )}`;
  const buf = await httpGetBuffer(url, 8000);
  if (buf.length < 200) throw new Error('Empty Google TTS audio');
  return buf;
}

/**
 * 100% offline Windows SAPI5 Japanese TTS fallback so word/sentence audio
 * NEVER comes back empty even when internet or online TTS endpoints fail.
 */
async function synthesizeWindowsOfflineJapaneseTts(text: string): Promise<Buffer> {
  if (process.platform !== 'win32') {
    throw new Error('Windows offline TTS is only available on win32');
  }
  const tmpWav = path.join(os.tmpdir(), `ttsu-sapi-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.wav`);
  const safeText = text.slice(0, 180).replace(/'/g, "''");
  const psScript = [
    'Add-Type -AssemblyName System.Speech;',
    '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;',
    '$v = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -like "ja*" } | Select-Object -First 1;',
    'if ($v) { $s.SelectVoice($v.VoiceInfo.Name) };',
    `$s.SetOutputToWaveFile('${tmpWav.replace(/'/g, "''")}');`,
    `$s.Speak('${safeText}');`,
    '$s.Dispose();',
  ].join(' ');

  await new Promise<void>((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { timeout: 8000 },
      (err) => {
        if (err) reject(err);
        else resolve();
      }
    );
  });

  try {
    const buf = fs.readFileSync(tmpWav);
    if (buf.length < 500) throw new Error('Empty Windows SAPI wav');
    return buf;
  } finally {
    try {
      fs.unlinkSync(tmpWav);
    } catch {
      // ignore cleanup
    }
  }
}

export class JapaneseAudioEngine {
  private readonly cacheDir: string;

  constructor(userDataDir: string) {
    this.cacheDir = path.join(userDataDir, 'audio-cache');
    fs.mkdirSync(this.cacheDir, { recursive: true });
  }

  async checkVoicevoxAvailable(baseUrl = 'http://127.0.0.1:50021'): Promise<{
    available: boolean;
    speakers: Array<{ id: number; name: string }>;
  }> {
    try {
      const buf = await httpGetBuffer(`${baseUrl.replace(/\/+$/, '')}/speakers`, 1500);
      const parsed = JSON.parse(buf.toString('utf8')) as Array<{
        name: string;
        styles: Array<{ id: number; name: string }>;
      }>;
      const speakers: Array<{ id: number; name: string }> = [];
      for (const char of parsed) {
        for (const st of char.styles || []) {
          speakers.push({ id: st.id, name: `${char.name} (${st.name})` });
        }
      }
      return { available: true, speakers: speakers.slice(0, 40) };
    } catch {
      return { available: false, speakers: [] };
    }
  }

  async speak(req: AudioSpeakRequest, config: TtsConfig): Promise<AudioSpeakResult> {
    const text = req.text.trim();
    if (!text) throw new Error('Empty text for Japanese pronunciation');

    const reading = (req.reading || '').trim();
    const speed = Math.max(0.7, Math.min(1.4, config.speed || 1.0));
    const ratePct = Math.round((speed - 1) * 100);
    const voicevoxUrl = config.voicevoxUrl || 'http://127.0.0.1:50021';
    const voicevoxSpeaker = config.voicevoxSpeaker ?? 8; // 春日部つむぎ (bright anime female)

    const cacheKey = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          text,
          reading,
          isSingleWord: Boolean(req.isSingleWord),
          preset: config.preset,
          speed,
          pitchShift: config.pitchShift,
          voicevoxSpeaker: config.preset === 'voicevox' ? voicevoxSpeaker : 0,
        })
      )
      .digest('hex')
      .slice(0, 28);

    const cachedMp3 = path.join(this.cacheDir, `${cacheKey}.mp3`);
    const cachedWav = path.join(this.cacheDir, `${cacheKey}.wav`);

    if (fs.existsSync(cachedMp3)) {
      const b64 = fs.readFileSync(cachedMp3).toString('base64');
      return { dataUrl: `data:audio/mpeg;base64,${b64}`, provider: 'cache', cached: true };
    }
    if (fs.existsSync(cachedWav)) {
      const b64 = fs.readFileSync(cachedWav).toString('base64');
      return { dataUrl: `data:audio/wav;base64,${b64}`, provider: 'cache', cached: true };
    }

    const speakTarget = text;
    let buf: Buffer | null = null;
    let mime: 'audio/mpeg' | 'audio/wav' = 'audio/mpeg';
    let provider = '';

    // 1. If VOICEVOX preset (or anime-female with VOICEVOX locally running), try VOICEVOX first
    if (config.preset === 'voicevox') {
      try {
        buf = await synthesizeVoicevox(speakTarget, voicevoxUrl, voicevoxSpeaker, speed);
        mime = 'audio/wav';
        provider = 'VOICEVOX';
      } catch {
        // fallback cleanly below
      }
    }

    // 2. If jp101-first and single word with reading, try native studio JapanesePod101 recording!
    if (!buf && config.preset === 'jp101-first' && req.isSingleWord && reading) {
      try {
        buf = await fetchJapanesePod101(text, reading);
        mime = 'audio/mpeg';
        provider = 'JapanesePod101 Native';
      } catch {
        // fallback to Edge Neural
      }
    }

    // 3. Microsoft Edge Neural Japanese Voice (Tokyo pitch-accurate!)
    if (!buf) {
      const voiceName =
        config.preset === 'natural-male' ? 'ja-JP-KeitaNeural' : 'ja-JP-NanamiNeural';
      // Anime-female preset adds a bright +22Hz anime voice tone shift (plus user's custom pitchShift)
      const basePitchHz = config.preset === 'anime-female' ? 22 : 0;
      const totalPitchHz = basePitchHz + (config.pitchShift || 0);

      try {
        buf = await synthesizeEdgeNeural(speakTarget, voiceName, ratePct, totalPitchHz);
        mime = 'audio/mpeg';
        provider =
          config.preset === 'anime-female'
            ? 'Edge Neural (Nanami Anime-Tuned)'
            : `Edge Neural (${voiceName})`;
      } catch {
        // fallback to Google JA TTS
      }
    }

    // 3b. Native JapanesePod101 fallback for single words if Edge Neural failed
    if (!buf && req.isSingleWord && reading) {
      try {
        buf = await fetchJapanesePod101(text, reading);
        mime = 'audio/mpeg';
        provider = 'JapanesePod101 Native';
      } catch {
        // continue to Google TTS
      }
    }

    // 4. Google Japanese TTS fallback
    if (!buf) {
      try {
        buf = await fetchGoogleJapaneseTts(speakTarget);
        mime = 'audio/mpeg';
        provider = 'Google Japanese TTS';
      } catch {
        // continue to Windows offline SAPI5
      }
    }

    // 5. 100% Offline Windows Japanese SAPI5 fallback (never returns empty audio!)
    if (!buf) {
      buf = await synthesizeWindowsOfflineJapaneseTts(reading && req.isSingleWord ? reading : speakTarget);
      mime = 'audio/wav';
      provider = 'Windows Offline Japanese TTS';
    }

    const outPath = mime === 'audio/wav' ? cachedWav : cachedMp3;
    try {
      fs.writeFileSync(outPath, buf);
    } catch {
      // ignore cache write issue
    }

    return {
      dataUrl: `data:${mime};base64,${buf.toString('base64')}`,
      provider,
      cached: false,
    };
  }
}
