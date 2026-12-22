/**
 * Unified Japanese Audio Player with Stop Control & Zero-Delay Web Audio RMS Lip-Sync
 *
 * - Exposes detailed state (`idle` | `loading` | `playing`, `text`) via `subscribeAudioState`
 *   so every SpeakButton can toggle into a Stop (⏹) button and the floating AudioControlBar
 *   can cancel in-flight synthesis or stop active playback immediately.
 * - Mouth stays CLOSED while loading; lip-sync starts strictly on `audio.onplaying`
 *   and drives a live 60fps Web Audio AnalyserNode RMS amplitude envelope.
 */

import { cleanTextForSpeech } from './contextSnippet';

export type AudioPlaybackStatus = 'idle' | 'loading' | 'playing';

export interface AudioPlaybackState {
  status: AudioPlaybackStatus;
  text: string;
}

type SpeakingListener = (speaking: boolean, text?: string) => void;
type AudioLevelListener = (level: number, speaking: boolean) => void;
type AudioStateListener = (state: AudioPlaybackState) => void;

const speakingListeners = new Set<SpeakingListener>();
const levelListeners = new Set<AudioLevelListener>();
const stateListeners = new Set<AudioStateListener>();

let currentAudio: HTMLAudioElement | null = null;
let currentRequestSeq = 0;
let audioCtx: AudioContext | null = null;
let activeRafId = 0;
let smoothedLevel = 0;
let fallbackSpeechTimer = 0;
let currentState: AudioPlaybackState = { status: 'idle', text: '' };

function notifySpeaking(speaking: boolean, text?: string) {
  for (const fn of speakingListeners) fn(speaking, text);
}

function notifyLevel(level: number, speaking: boolean) {
  for (const fn of levelListeners) fn(level, speaking);
}

function setPlaybackState(status: AudioPlaybackStatus, text = '') {
  if (currentState.status === status && currentState.text === text) return;
  currentState = { status, text };
  for (const fn of stateListeners) fn(currentState);
}

export function getAudioState(): AudioPlaybackState {
  return currentState;
}

export function subscribeAudioState(fn: AudioStateListener): () => void {
  stateListeners.add(fn);
  fn(currentState);
  return () => stateListeners.delete(fn);
}

export function subscribeAudioSpeaking(fn: SpeakingListener): () => void {
  speakingListeners.add(fn);
  return () => speakingListeners.delete(fn);
}

export function subscribeAudioLevel(fn: AudioLevelListener): () => void {
  levelListeners.add(fn);
  return () => levelListeners.delete(fn);
}

function stopLevelLoop() {
  if (activeRafId) {
    cancelAnimationFrame(activeRafId);
    activeRafId = 0;
  }
  if (fallbackSpeechTimer) {
    window.clearInterval(fallbackSpeechTimer);
    fallbackSpeechTimer = 0;
  }
  smoothedLevel = 0;
  notifyLevel(0, false);
}

export function stopJapaneseAudio(): void {
  currentRequestSeq++;
  stopLevelLoop();
  if (currentAudio) {
    currentAudio.onplaying = null;
    currentAudio.onwaiting = null;
    currentAudio.onpause = null;
    currentAudio.onended = null;
    currentAudio.onerror = null;
    try {
      currentAudio.pause();
      currentAudio.src = '';
    } catch {
      // ignore teardown errors
    }
    currentAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore WebView speechSynthesis errors
    }
  }
  setPlaybackState('idle', '');
  notifySpeaking(false);
}

function attachAnalyserLoop(audio: HTMLAudioElement): () => void {
  let sourceNode: MediaElementAudioSourceNode | null = null;
  let analyser: AnalyserNode | null = null;

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!audioCtx && AudioCtx) {
      audioCtx = new AudioCtx();
    }
    if (audioCtx) {
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      sourceNode = audioCtx.createMediaElementSource(audio);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.45;
      sourceNode.connect(analyser);
      analyser.connect(audioCtx.destination);
    }
  } catch {
    analyser = null;
  }

  const timeData = analyser ? new Uint8Array(analyser.fftSize) : null;

  const tick = () => {
    if (audio !== currentAudio || audio.paused || audio.ended) {
      stopLevelLoop();
      return;
    }

    let rawLevel = 0;
    if (analyser && timeData) {
      analyser.getByteTimeDomainData(timeData);
      let sumSq = 0;
      for (let i = 0; i < timeData.length; i++) {
        const v = (timeData[i] - 128) / 128;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / timeData.length);
      rawLevel = rms < 0.018 ? 0 : Math.min(1, (rms - 0.018) * 5.6);
    } else {
      rawLevel = 0.35 + 0.45 * Math.abs(Math.sin(performance.now() * 0.015));
    }

    const factor = rawLevel > smoothedLevel ? 0.48 : 0.24;
    smoothedLevel += (rawLevel - smoothedLevel) * factor;
    if (smoothedLevel < 0.015) smoothedLevel = 0;

    notifyLevel(smoothedLevel, true);
    activeRafId = requestAnimationFrame(tick);
  };

  activeRafId = requestAnimationFrame(tick);

  return () => {
    stopLevelLoop();
    try {
      sourceNode?.disconnect();
      analyser?.disconnect();
    } catch {
      // ignore disconnect errors
    }
  };
}

export async function playJapaneseAudio(
  text: string,
  options?: { reading?: string; isSingleWord?: boolean }
): Promise<void> {
  const clean = cleanTextForSpeech(text);
  if (!clean) return;

  stopJapaneseAudio();
  const reqSeq = currentRequestSeq;
  setPlaybackState('loading', clean);

  // Mouth stays CLOSED while fetching/synthesizing audio!
  try {
    const res = await window.desktopApi.speakJapanese({
      text: clean,
      reading: options?.reading,
      isSingleWord: options?.isSingleWord,
    });

    if (reqSeq !== currentRequestSeq) return;
    if (!res?.dataUrl) {
      throw new Error('Empty audio payload');
    }

    await new Promise<void>((resolve, reject) => {
      const audio = new Audio(res.dataUrl);
      currentAudio = audio;
      let detachAnalyser: (() => void) | null = null;

      const cleanup = () => {
        if (detachAnalyser) {
          detachAnalyser();
          detachAnalyser = null;
        }
        if (currentAudio === audio) currentAudio = null;
        if (reqSeq === currentRequestSeq) {
          setPlaybackState('idle', '');
          notifySpeaking(false);
          notifyLevel(0, false);
        }
      };

      audio.onplaying = () => {
        if (reqSeq !== currentRequestSeq) return;
        setPlaybackState('playing', clean);
        notifySpeaking(true, clean);
        if (!detachAnalyser) {
          detachAnalyser = attachAnalyserLoop(audio);
        }
      };

      audio.onwaiting = () => {
        notifyLevel(0, false);
      };

      audio.onpause = () => {
        if (!audio.ended && reqSeq === currentRequestSeq) {
          setPlaybackState('idle', '');
          notifySpeaking(false);
          notifyLevel(0, false);
        }
      };

      audio.onended = () => {
        cleanup();
        resolve();
      };

      audio.onerror = () => {
        cleanup();
        reject(new Error('Audio playback error'));
      };

      audio.play().catch((err) => {
        cleanup();
        reject(err);
      });
    });
  } catch {
    if (reqSeq !== currentRequestSeq) return;
    // Graceful offline fallback via Web Speech API (triggers speaking strictly on `onstart`!)
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = 'ja-JP';
      const voices = window.speechSynthesis.getVoices();
      const jaVoice = voices.find((v) => v.lang.toLowerCase().startsWith('ja'));
      if (jaVoice) utter.voice = jaVoice;
      utter.onstart = () => {
        if (reqSeq !== currentRequestSeq) return;
        setPlaybackState('playing', clean);
        notifySpeaking(true, clean);
        if (fallbackSpeechTimer) window.clearInterval(fallbackSpeechTimer);
        fallbackSpeechTimer = window.setInterval(() => {
          notifyLevel(0.2 + Math.random() * 0.65, true);
        }, 90);
      };
      const done = () => {
        if (fallbackSpeechTimer) {
          window.clearInterval(fallbackSpeechTimer);
          fallbackSpeechTimer = 0;
        }
        if (reqSeq === currentRequestSeq) {
          setPlaybackState('idle', '');
          notifySpeaking(false);
          notifyLevel(0, false);
        }
      };
      utter.onend = done;
      utter.onerror = done;
      try {
        window.speechSynthesis.speak(utter);
      } catch {
        done();
      }
    } else {
      setPlaybackState('idle', '');
      notifySpeaking(false);
      notifyLevel(0, false);
    }
  }
}

export function toggleJapaneseAudio(
  text: string,
  options?: { reading?: string; isSingleWord?: boolean }
): void {
  const clean = cleanTextForSpeech(text);
  if (!clean) return;
  if (currentState.status !== 'idle' && currentState.text === clean) {
    stopJapaneseAudio();
  } else {
    playJapaneseAudio(clean, options).catch(() => {});
  }
}
