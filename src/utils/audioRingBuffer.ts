/**
 * Rolling Video Audio Ring Buffer & 16-bit Mono RIFF WAV Encoder
 *
 * Continuously buffers the most recent ~35 seconds of live audio from the embedded anime
 * `<webview>` (via Electron 35 WebFrameMain loopback with `enableLocalEcho: true`) or a local
 * `<video>` element, tagged with the exact video playback timeline (`startVideoSec..endVideoSec`).
 *
 * When the user hits Mine (`M`) on a subtitle line that just finished playing, slicing the exact
 * dialogue clip takes < 30ms with zero rewind or external dependencies!
 */

export interface TimedAudioChunk {
  startVideoSec: number;
  endVideoSec: number;
  sampleRate: number;
  samples: Float32Array;
  recordedAt: number;
}

export interface AudioSliceResult {
  available: boolean;
  wavBase64?: string;
  dataUrl?: string;
  durationSec?: number;
  coverageRatio?: number;
  sampleRate?: number;
}

/**
 * Downsample mono Float32 PCM cleanly using linear interpolation when source rate > targetRate.
 */
export function downsampleMono(
  input: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (fromRate <= toRate || input.length === 0) return input;
  const ratio = fromRate / toRate;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

/**
 * Apply short linear fade-in & fade-out (default 12ms) to prevent audible clicks at clip edges.
 */
export function applyEdgeFade(samples: Float32Array, sampleRate: number, fadeMs = 12): Float32Array {
  const out = new Float32Array(samples);
  const fadeSamples = Math.min(Math.floor((sampleRate * fadeMs) / 1000), Math.floor(out.length / 4));
  for (let i = 0; i < fadeSamples; i++) {
    const gain = i / Math.max(1, fadeSamples);
    out[i] *= gain;
    out[out.length - 1 - i] *= gain;
  }
  return out;
}

/**
 * Encode mono Float32 PCM [-1, 1] into a standard 16-bit PCM RIFF/WAVE binary buffer.
 */
export function encodePcmToWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const numChannels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // PCM format = 1
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(offset, int16, true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

export function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + step, bytes.length)));
  }
  return btoa(binary);
}

export class VideoAudioRingBuffer {
  private chunks: TimedAudioChunk[] = [];
  private totalBufferedSec = 0;
  private maxBufferSec: number;
  private targetSampleRate: number;

  // Live Web Audio capture nodes
  private audioCtx: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private silentGain: GainNode | null = null;
  private monoScratch: Float32Array | null = null;
  private active = false;

  constructor(maxBufferSec = 35, targetSampleRate = 24000) {
    this.maxBufferSec = maxBufferSec;
    this.targetSampleRate = targetSampleRate;
  }

  isActive(): boolean {
    return this.active;
  }

  getBufferedSeconds(): number {
    return this.totalBufferedSec;
  }

  clear(): void {
    this.chunks = [];
    this.totalBufferedSec = 0;
  }

  pushChunk(
    monoSamples: Float32Array,
    endVideoSec: number,
    sampleRate: number,
    playbackRate = 1
  ): void {
    if (monoSamples.length === 0 || !Number.isFinite(endVideoSec) || sampleRate <= 0) return;
    const realDurationSec = monoSamples.length / sampleRate;
    const videoSpanSec = realDurationSec * Math.max(0.25, Math.min(4, playbackRate || 1));
    const startVideoSec = Math.max(0, endVideoSec - videoSpanSec);

    const normalized =
      sampleRate > this.targetSampleRate
        ? downsampleMono(monoSamples, sampleRate, this.targetSampleRate)
        : new Float32Array(monoSamples);
    const storedRate = Math.min(sampleRate, this.targetSampleRate);

    this.chunks.push({
      startVideoSec,
      endVideoSec,
      sampleRate: storedRate,
      samples: normalized,
      recordedAt: Date.now(),
    });
    this.totalBufferedSec += realDurationSec;

    while (this.totalBufferedSec > this.maxBufferSec && this.chunks.length > 1) {
      const removed = this.chunks.shift();
      if (removed) {
        this.totalBufferedSec -= removed.samples.length / removed.sampleRate;
      }
    }
  }

  /**
   * Slice exact dialogue audio matching video timeline `[startVideoSec, endVideoSec]`
   * (with optional padding in milliseconds) into an Anki-ready 16-bit WAV base64 string.
   */
  sliceVideoRange(
    startVideoSec: number,
    endVideoSec: number,
    padBeforeMs = 150,
    padAfterMs = 250
  ): AudioSliceResult {
    const reqStart = Math.max(0, startVideoSec - padBeforeMs / 1000);
    const reqEnd = Math.max(reqStart + 0.25, endVideoSec + padAfterMs / 1000);
    const reqSpan = reqEnd - reqStart;

    // Select chunks overlapping [reqStart, reqEnd]; if user replayed a section, keep newest chunks
    const overlapping = this.chunks.filter(
      (c) => c.endVideoSec > reqStart && c.startVideoSec < reqEnd
    );
    if (overlapping.length === 0) {
      return { available: false };
    }

    // Group into contiguous playback runs (detect seeks/replays by > 1.2s jump or backwards time)
    const runs: TimedAudioChunk[][] = [];
    for (const chunk of overlapping) {
      const lastRun = runs[runs.length - 1];
      if (!lastRun) {
        runs.push([chunk]);
      } else {
        const prev = lastRun[lastRun.length - 1];
        const gap = chunk.startVideoSec - prev.endVideoSec;
        if (gap < -0.35 || gap > 1.5) {
          runs.push([chunk]);
        } else {
          lastRun.push(chunk);
        }
      }
    }

    // Prefer the latest run that has highest overlap with [reqStart, reqEnd]
    let bestRun = runs[runs.length - 1];
    let bestCoverage = 0;
    for (const run of runs) {
      const rStart = Math.max(reqStart, run[0].startVideoSec);
      const rEnd = Math.min(reqEnd, run[run.length - 1].endVideoSec);
      const cov = Math.max(0, rEnd - rStart) / reqSpan;
      if (cov >= bestCoverage - 0.05) {
        bestCoverage = cov;
        bestRun = run;
      }
    }

    if (bestCoverage < 0.28) {
      return { available: false, coverageRatio: bestCoverage };
    }

    const rate = bestRun[0].sampleRate;
    const pieces: Float32Array[] = [];
    let totalSamples = 0;

    for (const c of bestRun) {
      const span = Math.max(0.001, c.endVideoSec - c.startVideoSec);
      const fromRatio = Math.max(0, (reqStart - c.startVideoSec) / span);
      const toRatio = Math.min(1, (reqEnd - c.startVideoSec) / span);
      if (toRatio <= fromRatio) continue;
      const fromIdx = Math.floor(fromRatio * c.samples.length);
      const toIdx = Math.ceil(toRatio * c.samples.length);
      const part = c.samples.subarray(fromIdx, toIdx);
      if (part.length > 0) {
        pieces.push(part);
        totalSamples += part.length;
      }
    }

    if (totalSamples < rate * 0.15) {
      return { available: false, coverageRatio: bestCoverage };
    }

    const merged = new Float32Array(totalSamples);
    let writePos = 0;
    for (const p of pieces) {
      merged.set(p, writePos);
      writePos += p.length;
    }

    const faded = applyEdgeFade(merged, rate, 12);
    const wavBytes = encodePcmToWav(faded, rate);
    const wavBase64 = uint8ToBase64(wavBytes);
    return {
      available: true,
      wavBase64,
      dataUrl: `data:audio/wav;base64,${wavBase64}`,
      durationSec: Number((totalSamples / rate).toFixed(2)),
      coverageRatio: Number(bestCoverage.toFixed(2)),
      sampleRate: rate,
    };
  }

  /**
   * Attach a live MediaStream (from Electron getDisplayMedia tab loopback or video.captureStream)
   * and continuously record audio while the video is playing.
   */
  async startFromStream(
    stream: MediaStream,
    getClock: () => { currentTime: number; paused: boolean; playbackRate: number }
  ): Promise<void> {
    this.stop();

    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) {
      stream.getTracks().forEach((t) => t.stop());
      const isVi = typeof document !== 'undefined' && document.documentElement.lang === 'vi';
      throw new Error(
        isVi
          ? 'Không tìm thấy luồng âm thanh (audio track) từ tab video.'
          : 'No audio track found from the video tab.'
      );
    }
    // We only need audio; stop video track immediately to save CPU/GPU!
    stream.getVideoTracks().forEach((t) => t.stop());

    const audioOnlyStream = new MediaStream(audioTracks);
    const ctx = new AudioContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const source = ctx.createMediaStreamSource(audioOnlyStream);
    // 4096 samples at 48kHz = ~85ms chunks (super low CPU overhead, clean timestamp resolution)
    const processor = ctx.createScriptProcessor(4096, 2, 1);
    const silent = ctx.createGain();
    silent.gain.value = 0; // Mute AudioContext output so we NEVER double-echo over enableLocalEcho!

    processor.onaudioprocess = (ev) => {
      const clock = getClock();
      if (clock.paused) return;
      const inBuf = ev.inputBuffer;
      const ch0 = inBuf.getChannelData(0);
      const ch1 = inBuf.numberOfChannels > 1 ? inBuf.getChannelData(1) : null;
      if (!this.monoScratch || this.monoScratch.length !== ch0.length) {
        this.monoScratch = new Float32Array(ch0.length);
      }
      const mono = this.monoScratch;
      if (ch1) {
        for (let i = 0; i < ch0.length; i++) {
          mono[i] = (ch0[i] + ch1[i]) * 0.5;
        }
      } else {
        mono.set(ch0);
      }
      this.pushChunk(mono, clock.currentTime, inBuf.sampleRate, clock.playbackRate);
    };

    source.connect(processor);
    processor.connect(silent);
    silent.connect(ctx.destination);

    this.mediaStream = audioOnlyStream;
    this.audioCtx = ctx;
    this.sourceNode = source;
    this.processorNode = processor;
    this.silentGain = silent;
    this.active = true;

    audioTracks[0].addEventListener('ended', () => {
      this.stop();
    });
  }

  stop(): void {
    this.active = false;
    try {
      this.processorNode?.disconnect();
      this.sourceNode?.disconnect();
      this.silentGain?.disconnect();
    } catch {
      // ignore
    }
    this.processorNode = null;
    this.sourceNode = null;
    this.silentGain = null;

    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      this.mediaStream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }
}
