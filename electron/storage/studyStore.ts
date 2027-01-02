import fs from 'node:fs';
import path from 'node:path';
import type { VoicePreset } from '../audio/ttsEngine';
import { DEFAULT_ANKI_CONNECT_CONFIG, type AnkiConnectConfig } from '../srs/ankiConnect';
import type { VnRegexRule } from '../vn/textCleaner';

export interface VnTexthookerSettings {
  wsPrimaryUrl: string;
  wsSecondaryUrl: string;
  wsSecondaryEnabled: boolean;
  textractorDir: string;
  clickLookupMode: 'click' | 'shift-click' | 'shift-hover';
  showFurigana: boolean;
  autoTranslateNewLine: boolean;
  captureScreenshotOnAnki: boolean;
  removeRepeatedChars: boolean;
  removeRepeatedPhrases: boolean;
  deduplicateConsecutive: boolean;
  requireJapanese: boolean;
  stripWhitespace: boolean;
  afkTimeoutSec: number;
  fontSize: number;
  regexRules: VnRegexRule[];
}

export const DEFAULT_VN_SETTINGS: VnTexthookerSettings = {
  wsPrimaryUrl: 'ws://127.0.0.1:6677',
  wsSecondaryUrl: 'ws://127.0.0.1:9001',
  wsSecondaryEnabled: false,
  textractorDir: '',
  clickLookupMode: 'click',
  showFurigana: true,
  autoTranslateNewLine: false,
  captureScreenshotOnAnki: false,
  removeRepeatedChars: false,
  removeRepeatedPhrases: true,
  deduplicateConsecutive: true,
  requireJapanese: false,
  stripWhitespace: false,
  afkTimeoutSec: 60,
  fontSize: 22,
  regexRules: [],
};

export interface VideoStudioSettings {
  homeUrl: string;
  adPopupGuard: boolean;
  subFontSize: number;
  subBgOpacity: number;
  subBottomPct: number;
  showFurigana: boolean;
  hideNonDialogueStyles: boolean;
  autoPauseOnLookup: boolean;
  autoPauseMode: 'off' | 'end' | 'start';
  condensedMode: boolean;
  condensedMinGapMs: number;
  fastForwardGaps: boolean;
  fastForwardRate: number;
  lookupMode: 'click' | 'shift-click' | 'shift-hover';
  audioPadBeforeMs: number;
  audioPadAfterMs: number;
  defaultSentenceAudioSource: 'clip' | 'tts';
  ffmpegPath: string;
  jimakuApiKey?: string;
  lastSessionUrl?: string;
  lastSessionTitle?: string;
  lastSessionOffsetMs?: number;
}

export const DEFAULT_VIDEO_STUDIO_SETTINGS: VideoStudioSettings = {
  homeUrl: 'https://anikototv.bz/',
  adPopupGuard: true,
  subFontSize: 28,
  subBgOpacity: 0.76,
  subBottomPct: 9,
  showFurigana: true,
  hideNonDialogueStyles: true,
  autoPauseOnLookup: true,
  autoPauseMode: 'off',
  condensedMode: false,
  condensedMinGapMs: 1600,
  fastForwardGaps: false,
  fastForwardRate: 2.25,
  lookupMode: 'click',
  audioPadBeforeMs: 150,
  audioPadAfterMs: 250,
  defaultSentenceAudioSource: 'clip',
  ffmpegPath: '',
  jimakuApiKey: '',
};

export type StudyStatus = 'none' | 'learning' | 'saved' | 'known';
export type TranslationProvider = 'google' | 'deepl' | 'openai';
export type TranslationTargetLang = 'vi' | 'en' | 'both';
export type CustomBgType = 'none' | 'image' | 'video' | 'ambient-sakura' | 'ambient-rain' | 'ambient-stars';
export type L2dMode = 'hibiki-l2d' | 'builtin-sakura' | 'custom-l2d-zip' | 'custom-media' | 'custom-html';

export interface AppSettings {
  language: 'vi' | 'en';
  theme: 'light' | 'dark' | 'sepia';
  writingMode: 'vertical' | 'horizontal';
  fontSize: number;
  lineHeight: number;
  fontFamily: string;
  showFurigana: boolean;
  showHighlights: boolean;
  hideKnown: boolean;
  hideKnownVocab: boolean;
  showBasicParticles: boolean;
  shiftHoverLookup: boolean;
  sidebarWidth: number;
  sidebarOpen: boolean;
  groupMode: 'grouped' | 'order';
  customDictionaryPath?: string;
  translationProvider: TranslationProvider;
  translationTargetLang: TranslationTargetLang;
  translationApiKey?: string;
  translationEndpoint?: string;
  translationModel?: string;
  // Audio / Pronunciation
  voicePreset: VoicePreset;
  voiceSpeed: number;
  voicePitchShift: number;
  voicevoxUrl: string;
  voicevoxSpeaker: number;
  autoPlaySrsAudio: boolean;
  /** PassFail 2 add-on mode: collapse 4 rating buttons into 2 (Fail / Pass) */
  passFailMode?: boolean;
  // Custom Background & Live2D Companion
  customBgType: CustomBgType;
  customBgUrl: string;
  customBgOpacity: number;
  customBgBlur: number;
  l2dEnabled: boolean;
  l2dMode: L2dMode;
  l2dCustomUrl: string;
  l2dScale: number;
  // SRS Active Deck & External AnkiConnect
  activeDeckId: string;
  ankiConnect?: AnkiConnectConfig;
  // Visual Novel Texthooker Studio
  vnSettings?: VnTexthookerSettings;
  // Anime & Video Immersion Studio (asbplayer-grade)
  videoStudioSettings?: VideoStudioSettings;
}

export const DEFAULT_SETTINGS: AppSettings = {
  language: 'vi',
  theme: 'sepia',
  writingMode: 'vertical',
  fontSize: 22,
  lineHeight: 1.85,
  fontFamily: '"Yu Mincho", "Hiragino Mincho ProN", "Noto Serif JP", "MS PMincho", serif',
  showFurigana: true,
  showHighlights: true,
  hideKnown: true,
  hideKnownVocab: false,
  showBasicParticles: false,
  shiftHoverLookup: true,
  sidebarWidth: 450,
  sidebarOpen: true,
  groupMode: 'grouped',
  translationProvider: 'google',
  translationTargetLang: 'vi',
  translationApiKey: '',
  translationEndpoint: 'https://api.openai.com/v1/chat/completions',
  translationModel: 'gpt-4o-mini',
  voicePreset: 'anime-female',
  voiceSpeed: 1.0,
  voicePitchShift: 0,
  voicevoxUrl: 'http://127.0.0.1:50021',
  voicevoxSpeaker: 8,
  autoPlaySrsAudio: false,
  passFailMode: false,
  customBgType: 'none',
  customBgUrl: '',
  customBgOpacity: 0.28,
  customBgBlur: 2,
  l2dEnabled: true,
  l2dMode: 'hibiki-l2d',
  l2dCustomUrl: '',
  l2dScale: 1.0,
  activeDeckId: 'default-immersion',
  ankiConnect: { ...DEFAULT_ANKI_CONNECT_CONFIG },
  vnSettings: { ...DEFAULT_VN_SETTINGS },
};

export class StudyStore {
  private readonly settingsPath: string;
  private readonly statusesPath: string;
  private readonly vocabStatusesPath: string;
  private settings: AppSettings;
  private statuses: Record<string, StudyStatus>;
  private vocabStatuses: Record<string, StudyStatus>;

  constructor(userDataDir: string) {
    fs.mkdirSync(userDataDir, { recursive: true });
    this.settingsPath = path.join(userDataDir, 'settings.json');
    this.statusesPath = path.join(userDataDir, 'grammar-statuses.json');
    this.vocabStatusesPath = path.join(userDataDir, 'vocab-statuses.json');
    this.settings = this.loadSettings();
    this.statuses = this.loadRecord(this.statusesPath);
    this.vocabStatuses = this.loadRecord(this.vocabStatusesPath);
  }

  private loadSettings(): AppSettings {
    if (!fs.existsSync(this.settingsPath)) return { ...DEFAULT_SETTINGS };
    try {
      const parsed = JSON.parse(fs.readFileSync(this.settingsPath, 'utf8'));
      return {
        ...DEFAULT_SETTINGS,
        ...parsed,
        ankiConnect: {
          ...DEFAULT_ANKI_CONNECT_CONFIG,
          ...(parsed.ankiConnect || {}),
        },
        vnSettings: {
          ...DEFAULT_VN_SETTINGS,
          ...(parsed.vnSettings || {}),
        },
      };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  private loadRecord(filePath: string): Record<string, StudyStatus> {
    if (!fs.existsSync(filePath)) return {};
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  getSettings(): AppSettings {
    return { ...this.settings };
  }

  saveSettings(patch: Partial<AppSettings>): AppSettings {
    const mergedAnki = patch.ankiConnect
      ? {
          ...DEFAULT_ANKI_CONNECT_CONFIG,
          ...(this.settings.ankiConnect || {}),
          ...patch.ankiConnect,
        }
      : this.settings.ankiConnect;
    this.settings = {
      ...this.settings,
      ...patch,
      ...(mergedAnki ? { ankiConnect: mergedAnki } : {}),
    };
    fs.writeFileSync(this.settingsPath, JSON.stringify(this.settings, null, 2), 'utf8');
    return this.getSettings();
  }

  getStatuses(): Record<string, StudyStatus> {
    return { ...this.statuses };
  }

  setStatus(grammarKey: string, status: StudyStatus): Record<string, StudyStatus> {
    if (status === 'none') delete this.statuses[grammarKey];
    else this.statuses[grammarKey] = status;
    fs.writeFileSync(this.statusesPath, JSON.stringify(this.statuses, null, 2), 'utf8');
    return this.getStatuses();
  }

  getVocabStatuses(): Record<string, StudyStatus> {
    return { ...this.vocabStatuses };
  }

  setVocabStatus(vocabId: string, status: StudyStatus): Record<string, StudyStatus> {
    if (status === 'none') delete this.vocabStatuses[vocabId];
    else this.vocabStatuses[vocabId] = status;
    fs.writeFileSync(this.vocabStatusesPath, JSON.stringify(this.vocabStatuses, null, 2), 'utf8');
    return this.getVocabStatuses();
  }

  mergeStatuses(
    incomingGrammar?: Record<string, StudyStatus>,
    incomingVocab?: Record<string, StudyStatus>
  ): { mergedGrammar: number; mergedVocab: number } {
    let mergedGrammar = 0;
    let mergedVocab = 0;

    if (incomingGrammar && typeof incomingGrammar === 'object') {
      for (const [k, v] of Object.entries(incomingGrammar)) {
        if (v && v !== 'none' && this.statuses[k] !== v) {
          this.statuses[k] = v;
          mergedGrammar++;
        }
      }
      if (mergedGrammar > 0) {
        fs.writeFileSync(this.statusesPath, JSON.stringify(this.statuses, null, 2), 'utf8');
      }
    }

    if (incomingVocab && typeof incomingVocab === 'object') {
      for (const [k, v] of Object.entries(incomingVocab)) {
        if (v && v !== 'none' && this.vocabStatuses[k] !== v) {
          this.vocabStatuses[k] = v;
          mergedVocab++;
        }
      }
      if (mergedVocab > 0) {
        fs.writeFileSync(
          this.vocabStatusesPath,
          JSON.stringify(this.vocabStatuses, null, 2),
          'utf8'
        );
      }
    }

    return { mergedGrammar, mergedVocab };
  }
}
