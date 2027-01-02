import { describe, expect, it, afterEach } from 'vitest';
import http from 'node:http';
import {
  computeOffsetForCue,
  computeOverlayBoxFromPlayerRect,
  decodeSubtitleBuffer,
  filterCuesByExcludedStyles,
  findActiveCues,
  findNextCondensedJump,
  getEpisodeRouteKey,
  isLikelyNonDialogueStyle,
  mergeCueRange,
  parseSubtitleBuffer,
  parseSubtitleContent,
} from '../electron/media/subtitleParser';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  KitsunekkoClient,
  parseKitsunekkoFolderHtml,
  parseKitsunekkoIndexHtml,
} from '../electron/media/kitsunekkoClient';
import {
  encodePcmToWav,
  VideoAudioRingBuffer,
} from '../src/utils/audioRingBuffer';
import {
  isAnimeEpisodeUrl,
  isPersistableAnimeUrl,
  parseAnimeSession,
  serializeAnimeSession,
} from '../src/utils/animeSessionStorage';
import {
  pushCardToAnki,
  type AnkiConnectConfig,
} from '../electron/srs/ankiConnect';
import type { JapaneseAudioEngine, TtsConfig } from '../electron/audio/ttsEngine';

describe('Subtitle Parser (SRT / ASS / VTT + Encoding Auto-Detection)', () => {
  it('parses SRT timestamps, strips HTML/ASS tags, and preserves multiline Japanese dialogue', () => {
    const srt = `1
00:00:01,500 --> 00:00:04,200
{\\an8}<i>放課後の図書館は</i>
とても静かだった。

2
00:00:06,000 --> 00:00:08,500
「約束を破るわけにはいかない！」
`;
    const track = parseSubtitleContent(srt, 'ep01.srt');
    expect(track.format).toBe('srt');
    expect(track.cues).toHaveLength(2);
    expect(track.cues[0].startMs).toBe(1500);
    expect(track.cues[0].endMs).toBe(4200);
    expect(track.cues[0].text).toBe('放課後の図書館は\nとても静かだった。');
    expect(track.cues[1].text).toBe('「約束を破るわけにはいかない！」');
  });

  it('parses ASS events, preserves commas inside text, skips vector drawings, and filters Sign/OP styles', () => {
    const ass = `[Script Info]
Title: Test Anime

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:02.10,0:00:05.50,Default,,0,0,0,,{\\fad(100,100)}待って、置いていかないで！\\Nすぐ行くから。
Dialogue: 0,0:00:03.00,0:00:06.00,Sign,,0,0,0,,{\\pos(100,200)}職員室
Dialogue: 0,0:00:04.00,0:00:06.00,Sign,,0,0,0,,{\\p1}m 0 0 l 100 0 100 100 0 100{\\p0}
Dialogue: 0,0:00:09.00,0:00:12.25,OP_Kanji,,0,0,0,,夢の続きを
`;
    const track = parseSubtitleContent(ass, 'anime_01.ass');
    expect(track.format).toBe('ass');
    // Drawing command {\p1} must be excluded -> 3 valid dialogue/sign cues remain
    expect(track.cues).toHaveLength(3);
    expect(track.cues[0].text).toBe('待って、置いていかないで！\nすぐ行くから。');
    expect(track.styles).toContain('Default');
    expect(track.styles).toContain('Sign');

    const excluded = new Set(track.styles.filter((s) => isLikelyNonDialogueStyle(s)));
    expect(excluded.has('Sign')).toBe(true);
    const dialogueOnly = filterCuesByExcludedStyles(track.cues, excluded);
    expect(dialogueOnly.map((c) => c.style)).toContain('Default');
    expect(dialogueOnly.some((c) => c.style === 'Sign')).toBe(false);
  });

  it('parses WebVTT stripping ruby <rt> tags and cue metadata', () => {
    const vtt = `WEBVTT

NOTE comment block

00:10.500 --> 00:13.000 align:center
<ruby>覚悟<rt>かくご</rt></ruby>はできている。
`;
    const track = parseSubtitleContent(vtt, 'ep01.vtt');
    expect(track.format).toBe('vtt');
    expect(track.cues).toHaveLength(1);
    expect(track.cues[0].startMs).toBe(10500);
    expect(track.cues[0].text).toBe('覚悟はできている。');
  });

  it('auto-decodes UTF-8 BOM, UTF-16LE BOM, and Shift-JIS Japanese buffers cleanly', () => {
    // 1. UTF-8 with BOM
    const utf8Bom = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from('1\n00:00:01,000 --> 00:00:02,000\n日本語テスト\n', 'utf8'),
    ]);
    const tUtf8 = parseSubtitleBuffer(utf8Bom, 'u8.srt');
    expect(tUtf8.encoding).toBe('utf-8-bom');
    expect(tUtf8.cues[0].text).toBe('日本語テスト');

    // 2. UTF-16LE with BOM
    const utf16Le = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from('1\n00:00:01,000 --> 00:00:02,000\n漢字テスト\n', 'utf16le'),
    ]);
    const tUtf16 = parseSubtitleBuffer(utf16Le, 'u16.srt');
    expect(tUtf16.encoding).toBe('utf-16le');
    expect(tUtf16.cues[0].text).toBe('漢字テスト');

    // 3. Shift-JIS ("日本語" = 93 FA 96 7B 8C EA)
    const sjisBytes = Uint8Array.from([0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea]);
    const decoded = decodeSubtitleBuffer(sjisBytes);
    expect(decoded.encoding).toBe('shift_jis');
    expect(decoded.text).toBe('日本語');
  });
});

describe('Subtitle Timing Sync, Condensed Playback & Cue Merging', () => {
  const cues = [
    { id: 1, startMs: 2000, endMs: 4000, text: '最初のセリフ。' },
    { id: 2, startMs: 5000, endMs: 7000, text: '二番目のセリフ。' },
    { id: 3, startMs: 20000, endMs: 23000, text: '長い沈黙の後のセリフ。' },
  ];

  it('aligns cues with positive/negative offset and computes 1-click sync offset accurately', () => {
    // Video says line 1 at 12.0s while subtitle says 2.0s -> offset = +10000ms
    const offset = computeOffsetForCue(cues[0].startMs, 12000);
    expect(offset).toBe(10000);

    const hit = findActiveCues(cues, 12500, offset);
    expect(hit.primaryIndex).toBe(0);
    expect(hit.activeCues[0].text).toBe('最初のセリフ。');

    const miss = findActiveCues(cues, 3000, offset);
    expect(miss.activeCues).toHaveLength(0);
    expect(miss.nextIndex).toBe(0);
  });

  it('computes Condensed Playback jumps only across silent gaps larger than minGapMs', () => {
    // Inside cue 1 -> no jump
    expect(findNextCondensedJump(cues, 3000, 0, 1500, 250)).toBeNull();
    // Short 1000ms gap between cue 1 (4000) and cue 2 (5000) -> no jump when minGap=1500
    expect(findNextCondensedJump(cues, 4200, 0, 1500, 250)).toBeNull();
    // Long 13000ms gap between cue 2 (7000) and cue 3 (20000) -> jump to 19750ms
    expect(findNextCondensedJump(cues, 7500, 0, 1500, 250)).toBe(19750);
  });

  it('merges contiguous subtitle cues with offset applied for multi-line Anki mining', () => {
    const merged = mergeCueRange(cues, 0, 1, 500);
    expect(merged).not.toBeNull();
    expect(merged!.text).toBe('最初のセリフ。\n二番目のセリフ。');
    expect(merged!.startVideoMs).toBe(2500);
    expect(merged!.endVideoMs).toBe(7500);
  });
});

describe('Kitsunekko.net HTML Index & Folder Parsers', () => {
  it('parses anime folders from Kitsunekko root Japanese directory HTML', () => {
    const html = `
      <a href="/">kitsunekko.net</a>
      <a href="/dirlist.php?dir=subtitles%2Fjapanese%2F">Japanese subtitles</a>
      <a href="/dirlist.php?dir=subtitles%2Fjapanese%2F3-gatsu+no+Lion%2F">3-gatsu no Lion</a>
      <a href="/dirlist.php?dir=subtitles%2Fjapanese%2FSousou+no+Frieren%2F">Sousou no Frieren</a>
    `;
    const entries = parseKitsunekkoIndexHtml(html);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      name: '3-gatsu no Lion',
      dirParam: 'subtitles/japanese/3-gatsu no Lion/',
    });
    expect(entries[1].name).toBe('Sousou no Frieren');
  });

  it('parses episode subtitle files (.srt, .ass, .zip, .rar) and sorts playable subs first', () => {
    const html = `
      <table>
        <tr><td><a href="subtitles/japanese/Frieren/Frieren_pack.rar">Frieren_pack.rar</a></td><td>2.1 MB</td><td>2024-01-01</td></tr>
        <tr><td><a href="subtitles/japanese/Frieren/Frieren_S1.zip">Frieren_S1.zip</a></td><td>450 KB</td><td>2024-01-02</td></tr>
        <tr><td><a href="subtitles/japanese/Frieren/Frieren 01.ass">Frieren 01.ass</a></td><td>38 KB</td><td>2024-01-03</td></tr>
      </table>
    `;
    const files = parseKitsunekkoFolderHtml(html, 'subtitles/japanese/Frieren/');
    expect(files).toHaveLength(3);
    expect(files[0].ext).toBe('ass');
    expect(files[0].sizeText).toBe('38 KB');
    expect(files[0].url).toBe('https://kitsunekko.net/subtitles/japanese/Frieren/Frieren%2001.ass');
    expect(files[1].ext).toBe('zip');
    expect(files[2].ext).toBe('rar');
  });
});

describe('VideoAudioRingBuffer & 16-bit RIFF WAV Encoder', () => {
  it('encodes valid RIFF/WAVE PCM headers and slices exact video timestamp ranges', () => {
    const sampleRate = 24000;
    const wav = encodePcmToWav(new Float32Array(2400), sampleRate);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe('WAVE');
    expect(String.fromCharCode(...wav.slice(36, 40))).toBe('data');
    expect(wav.length).toBe(44 + 2400 * 2);

    const ring = new VideoAudioRingBuffer(35, sampleRate);
    // Simulate 5 seconds of playback from videoTime 10.0s to 15.0s in 0.5s chunks
    for (let step = 1; step <= 10; step++) {
      const endSec = 10 + step * 0.5;
      const chunk = new Float32Array(sampleRate * 0.5);
      for (let i = 0; i < chunk.length; i++) {
        chunk[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.3;
      }
      ring.pushChunk(chunk, endSec, sampleRate, 1.0);
    }

    const hit = ring.sliceVideoRange(11.0, 13.0, 100, 100);
    expect(hit.available).toBe(true);
    expect(hit.wavBase64).toBeTruthy();
    expect(hit.durationSec).toBeGreaterThanOrEqual(2.0);
    expect(hit.durationSec).toBeLessThanOrEqual(2.4);

    // Request outside buffered window returns available: false
    const miss = ring.sliceVideoRange(40.0, 43.0, 100, 100);
    expect(miss.available).toBe(false);
  });
});

describe('AnkiConnect Video Mining (Word TTS + Real Video Clip + Screenshot)', () => {
  let server: http.Server | null = null;

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
  });

  it('uploads Word TTS + Real Video Clip WAV + Video Screenshot and wires all fields into addNote', async () => {
    const storedMedia: Array<{ filename: string; data: string }> = [];
    let addedNote: Record<string, unknown> | null = null;

    server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          action: string;
          params: Record<string, unknown>;
        };
        let result: unknown = null;
        if (body.action === 'createDeck') result = 1;
        else if (body.action === 'storeMediaFile') {
          storedMedia.push({
            filename: String(body.params.filename),
            data: String(body.params.data),
          });
          result = body.params.filename;
        } else if (body.action === 'canAddNotes') result = [true];
        else if (body.action === 'addNote') {
          addedNote = body.params.note as Record<string, unknown>;
          result = 987654321;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ result, error: null }));
      });
    });

    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    const url = `http://127.0.0.1:${addr.port}`;

    const mockAudioEngine = {
      speak: async (req: { text: string; isSingleWord?: boolean }) => ({
        dataUrl: `data:audio/mpeg;base64,${Buffer.from(`tts:${req.text}`).toString('base64')}`,
        provider: 'mock',
      }),
    } as unknown as JapaneseAudioEngine;

    const cfg: AnkiConnectConfig = {
      enabled: true,
      url,
      deckName: 'Anime Immersion',
      modelName: 'Core10k',
      fieldMap: {
        Expression: '{expression}',
        WordAudio: '{word_audio}',
        SentenceAudio: '{sentence_audio}',
        Picture: '{screenshot}',
        Meaning: '{meaning}',
      },
      tags: 'anime-studio',
      includeAudio: true,
      autoSyncOnMine: true,
      allowDuplicate: false,
    };

    const ttsCfg = { voicePreset: 'anime-female', speed: 1, pitchShift: 0 } as unknown as TtsConfig;
    const fakeWavB64 = Buffer.from('RIFF_FAKE_ANIME_CLIP').toString('base64');
    const fakeJpgB64 = `data:image/jpeg;base64,${Buffer.from('FAKE_FRAME_JPG').toString('base64')}`;

    const pushRes = await pushCardToAnki(
      {
        kind: 'vocab',
        expression: '覚悟',
        reading: 'かくご',
        meaning: 'readiness; resolution',
        sentenceJp: '覚悟はできている。',
        screenshotBase64: fakeJpgB64,
        customSentenceAudioBase64: fakeWavB64,
        customSentenceAudioExt: 'wav',
      },
      cfg,
      mockAudioEngine,
      ttsCfg
    );

    expect(pushRes.status).toBe('added');
    expect(pushRes.wordAudioFile).toMatch(/^ttsu_w_.*\.mp3$/);
    expect(pushRes.sentenceAudioFile).toMatch(/^ttsu_clip_.*\.wav$/);
    expect(storedMedia).toHaveLength(3);
    expect(storedMedia.some((m) => m.filename.startsWith('ttsu_w_') && m.filename.endsWith('.mp3'))).toBe(true);
    expect(storedMedia.some((m) => m.filename.startsWith('ttsu_clip_') && m.filename.endsWith('.wav'))).toBe(true);
    expect(storedMedia.some((m) => m.filename.startsWith('ttsu_vn_') && m.filename.endsWith('.jpg'))).toBe(true);

    const fields = (addedNote as { fields: Record<string, string> }).fields;
    expect(fields.WordAudio).toMatch(/^\[sound:ttsu_w_.*\.mp3\]$/);
    expect(fields.SentenceAudio).toMatch(/^\[sound:ttsu_clip_.*\.wav\]$/);
    expect(fields.Picture).toMatch(/<img src="ttsu_vn_.*\.jpg"/);
  });
});

describe('Episode Route Identity & Video-Locked Subtitle Overlay Geometry', () => {
  it('detects anime/episode switches while keeping subtitles on same-episode server switches', () => {
    const madokaEp1 = getEpisodeRouteKey('https://anikototv.bz/watch/madoka-magica/ep-1');
    const madokaEp1Server2 = getEpisodeRouteKey('https://anikototv.bz/watch/madoka-magica/ep-1?server=hd2#player');
    const madokaEp2 = getEpisodeRouteKey('https://anikototv.bz/watch/madoka-magica/ep-2');
    const blackCloverEp1 = getEpisodeRouteKey('https://anikototv.bz/watch/black-clover-season-2/ep-1');
    const googleSignIn = getEpisodeRouteKey('https://accounts.google.com/v3/signin/identifier');

    expect(madokaEp1).toBe(madokaEp1Server2);
    expect(madokaEp1).not.toBe(madokaEp2);
    expect(madokaEp1).not.toBe(blackCloverEp1);
    expect(madokaEp1).not.toBe(googleSignIn);

    // YouTube tracks `?v=` video ID
    expect(getEpisodeRouteKey('https://www.youtube.com/watch?v=aaa111')).not.toBe(
      getEpisodeRouteKey('https://www.youtube.com/watch?v=bbb222')
    );
  });

  it('hides overlay when no video or player scrolled off-screen, and locks strictly inside playerRect', () => {
    // Bug 2: No video on page (e.g. Google Sign-in) -> MUST hide
    expect(
      computeOverlayBoxFromPlayerRect({
        hasVideo: false,
        sourceMode: 'web',
        cinemaMode: false,
        stageWidth: 1000,
        stageHeight: 800,
        playerRect: { x: 100, y: 60, width: 700, height: 400, visible: true },
        subBottomPct: 12,
      }).visible
    ).toBe(false);

    // Bug 5: Video sits in upper half (y=60..460 on 800px stage) -> overlay stays inside video, NEVER drops to y=700!
    const box = computeOverlayBoxFromPlayerRect({
      hasVideo: true,
      sourceMode: 'web',
      cinemaMode: false,
      stageWidth: 1000,
      stageHeight: 800,
      playerRect: { x: 140, y: 60, width: 680, height: 400, visible: true },
      subBottomPct: 12,
    });
    expect(box.visible).toBe(true);
    expect(box.leftPx).toBeGreaterThanOrEqual(140);
    expect(box.leftPx + box.widthPx).toBeLessThanOrEqual(140 + 680);
    // Overlay bottom edge in stage coordinates = stageHeight - box.bottomPx -> must be <= playerBottom - 54
    const overlayBottomY = 800 - box.bottomPx;
    expect(overlayBottomY).toBeLessThanOrEqual(460 - 54);
    expect(overlayBottomY).toBeGreaterThan(60);

    // Bug 1: Cinema mode expands overlay cleanly across full stage
    const cinemaBox = computeOverlayBoxFromPlayerRect({
      hasVideo: true,
      sourceMode: 'web',
      cinemaMode: true,
      stageWidth: 1440,
      stageHeight: 900,
      playerRect: null,
      subBottomPct: 12,
    });
    expect(cinemaBox.visible).toBe(true);
    expect(cinemaBox.widthPx).toBeGreaterThan(1200);
    expect(cinemaBox.bottomPx).toBeGreaterThanOrEqual(58);
  });
});

describe('Kitsunekko HTTP 503 Auto-Retry, Caching & Jimaku.cc Official API', () => {
  it('automatically retries transient HTTP 503 responses and caches the loaded folder', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-503-'));
    try {
      const client = new KitsunekkoClient(tmpDir, {
        retryDelaysMs: [10, 15, 20],
        minRequestGapMs: 0,
      });

      let calls = 0;
      const fakeFetch = (async () => {
        calls++;
        if (calls <= 2) {
          return new Response('Service Temporarily Unavailable', { status: 503 });
        }
        return new Response(
          `<table><tr><td><a href="subtitles/japanese/07-Ghost/ep01.ass">ep01.ass</a></td><td>24 KB</td><td>2024-06-02</td></tr></table>`,
          { status: 200 }
        );
      }) as unknown as typeof fetch;

      const files = await client.listFolder('subtitles/japanese/07-Ghost/', fakeFetch);
      expect(calls).toBe(3); // 2x 503 retried automatically -> succeeded on attempt #3
      expect(files).toHaveLength(1);
      expect(files[0].name).toBe('ep01.ass');

      // Second call hits 30-min folder cache -> 0 extra network requests!
      const cachedFiles = await client.listFolder('subtitles/japanese/07-Ghost/', fakeFetch);
      expect(calls).toBe(3);
      expect(cachedFiles).toHaveLength(1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('falls back to stale cached index when forceRefresh encounters persistent HTTP 503', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-stale-'));
    try {
      const client = new KitsunekkoClient(tmpDir, {
        retryDelaysMs: [5, 5],
        minRequestGapMs: 0,
      });

      const okFetch = (async () =>
        new Response(
          `<a href="/dirlist.php?dir=subtitles%2Fjapanese%2F07-Ghost%2F">07-Ghost</a>`,
          { status: 200 }
        )) as unknown as typeof fetch;
      const first = await client.getIndex(okFetch, true);
      expect(first.entries).toHaveLength(1);
      expect(first.fromCache).toBe(false);

      const fail503Fetch = (async () =>
        new Response('503 Service Unavailable', { status: 503 })) as unknown as typeof fetch;
      const fallback = await client.getIndex(fail503Fetch, true);
      expect(fallback.fromCache).toBe(true);
      expect(fallback.entries[0].name).toBe('07-Ghost');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('queries Jimaku.cc Official API with Authorization + User-Agent and auto-retries HTTP 429', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jimaku-api-'));
    try {
      const client = new KitsunekkoClient(tmpDir, {
        retryDelaysMs: [10, 15],
        minRequestGapMs: 0,
      });

      let searchCalls = 0;
      let capturedAuth = '';
      const fakeFetch = (async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        const hdrs = (init?.headers || {}) as Record<string, string>;
        capturedAuth = hdrs.Authorization || '';

        if (url.includes('/api/entries/search')) {
          searchCalls++;
          if (searchCalls === 1) {
            return new Response(JSON.stringify({ code: 429, error: 'Rate limited' }), {
              status: 429,
              headers: { 'x-ratelimit-reset-after': '0.01' },
            });
          }
          return new Response(
            JSON.stringify([
              {
                id: 607,
                name: '07-Ghost',
                english_name: '07-Ghost',
                japanese_name: 'セブンゴースト',
                last_modified: '2024-06-02T22:16:40Z',
                anilist_id: 5525,
              },
            ]),
            { status: 200 }
          );
        }

        if (url.includes('/api/entries/607/files')) {
          return new Response(
            JSON.stringify([
              {
                name: '[POPGO] 07-GHOST E01.jp.ass',
                url: '/entry/607/download/%5BPOPGO%5D%2007-GHOST%20E01.jp.ass',
                size: 22597,
                last_modified: '2024-06-02T22:16:40Z',
              },
            ]),
            { status: 200 }
          );
        }

        return new Response('Not Found', { status: 404 });
      }) as unknown as typeof fetch;

      const entries = await client.jimakuSearch('07-Ghost', 'test-api-key', fakeFetch);
      expect(searchCalls).toBe(2);
      expect(capturedAuth).toBe('test-api-key');
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({ id: 607, name: '07-Ghost', japaneseName: 'セブンゴースト' });

      const files = await client.jimakuListFiles(607, 'test-api-key', fakeFetch);
      expect(files).toHaveLength(1);
      expect(files[0].ext).toBe('ass');
      expect(files[0].url).toBe('https://jimaku.cc/entry/607/download/%5BPOPGO%5D%2007-GHOST%20E01.jp.ass');
      expect(files[0].sizeText).toBe('22.1 KB');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('AnikotoTV / Anime Studio Persistent Session Storage', () => {
  it('validates persistable anime URLs and distinguishes episode pages from homepage', () => {
    expect(isPersistableAnimeUrl('https://anikototv.bz/watch/frieren/ep-12')).toBe(true);
    expect(isPersistableAnimeUrl('https://accounts.google.com/v3/signin')).toBe(false);
    expect(isPersistableAnimeUrl('about:blank')).toBe(false);

    expect(isAnimeEpisodeUrl('https://anikototv.bz/watch/frieren/ep-12')).toBe(true);
    expect(isAnimeEpisodeUrl('https://anikototv.bz/')).toBe(false);
    expect(isAnimeEpisodeUrl('https://anikototv.bz/home')).toBe(false);
  });

  it('serializes and restores URL, title, subtitles, and offset while handling corrupt payloads safely', () => {
    const track = parseSubtitleContent(
      '1\n00:00:01,000 --> 00:00:03,500\nフリーレン、行くよ！\n',
      'frieren_12.srt'
    );
    const raw = serializeAnimeSession({
      url: 'https://anikototv.bz/watch/frieren/ep-12',
      title: 'Sousou no Frieren EP 12',
      offsetMs: -400,
      primaryTrack: track,
      secondaryTrack: null,
    });
    expect(raw).toBeTruthy();

    const restored = parseAnimeSession(raw);
    expect(restored).not.toBeNull();
    expect(restored!.url).toBe('https://anikototv.bz/watch/frieren/ep-12');
    expect(restored!.title).toBe('Sousou no Frieren EP 12');
    expect(restored!.offsetMs).toBe(-400);
    expect(restored!.primaryTrack?.fileName).toBe('frieren_12.srt');
    expect(restored!.primaryTrack?.cues).toHaveLength(1);

    expect(parseAnimeSession('{invalid json')).toBeNull();
    expect(parseAnimeSession(JSON.stringify({ url: 'javascript:alert(1)' }))).toBeNull();
  });
});
