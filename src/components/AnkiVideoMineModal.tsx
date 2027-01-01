import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Mic,
  Play,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  HoverLookupMatch,
  JlptLevel,
  SubtitleCue,
} from '../types';
import {
  formatTimestampDisplay,
  mergeCueRange,
} from '../../electron/media/subtitleParser';
import { SpeakButton } from './SpeakButton';

export interface VideoMineSeed {
  cueStartIndex: number;
  cueEndIndex: number;
  sentenceJp: string;
  startVideoSec: number;
  endVideoSec: number;
  expression?: string;
  reading?: string;
  meaning?: string;
  jlpt?: JlptLevel;
  pitch?: number[];
  extraExamples?: Array<{ jp: string; en: string }>;
  screenshotBase64?: string | null;
  clipAudioBase64?: string | null;
  clipAudioExt?: 'wav' | 'mp3' | 'webm';
  clipDurationSec?: number;
  sourceTitle: string;
}

interface AnkiVideoMineModalProps {
  seed: VideoMineSeed;
  cues: SubtitleCue[];
  offsetMs: number;
  settings: AppSettings;
  audioPadBeforeMs: number;
  audioPadAfterMs: number;
  defaultAudioMode: 'clip' | 'tts';
  onCaptureScreenshot: () => Promise<string | null>;
  onResliceAudio: (
    startSec: number,
    endSec: number,
    padBeforeMs: number,
    padAfterMs: number
  ) => Promise<{ base64: string; ext: 'wav' | 'mp3'; durationSec?: number } | null>;
  onSeekAndRecordAudio: (
    startSec: number,
    endSec: number,
    padBeforeMs: number,
    padAfterMs: number
  ) => Promise<{ base64: string; ext: 'wav' | 'mp3'; durationSec?: number } | null>;
  onSubmitMine: (payload: {
    kind: 'vocab' | 'grammar';
    sourceKey: string;
    expression: string;
    reading?: string;
    jlpt?: JlptLevel;
    pitch?: number[];
    meaning: string;
    sentenceJp: string;
    extraExamples?: Array<{ jp: string; en: string }>;
    bookTitle?: string;
    screenshotBase64?: string;
    customSentenceAudioBase64?: string;
    customSentenceAudioExt?: 'wav' | 'webm' | 'mp3';
    skipSentenceAudio?: boolean;
    target: 'local' | 'anki' | 'both';
  }) => Promise<void> | void;
  onClose: () => void;
}

export const AnkiVideoMineModal: React.FC<AnkiVideoMineModalProps> = ({
  seed,
  cues,
  offsetMs,
  settings,
  audioPadBeforeMs,
  audioPadAfterMs,
  defaultAudioMode,
  onCaptureScreenshot,
  onResliceAudio,
  onSeekAndRecordAudio,
  onSubmitMine,
  onClose,
}) => {
  const isVi = settings.language === 'vi';

  const [cueStartIdx, setCueStartIdx] = useState(seed.cueStartIndex);
  const [cueEndIdx, setCueEndIdx] = useState(seed.cueEndIndex);
  const [sentenceJp, setSentenceJp] = useState(seed.sentenceJp);
  const [startSec, setStartSec] = useState(seed.startVideoSec);
  const [endSec, setEndSec] = useState(seed.endVideoSec);

  const [expression, setExpression] = useState(seed.expression || '');
  const [reading, setReading] = useState(seed.reading || '');
  const [meaning, setMeaning] = useState(seed.meaning || '');
  const [jlpt, setJlpt] = useState<JlptLevel>(seed.jlpt || 'other');
  const [pitch, setPitch] = useState<number[]>(seed.pitch || []);
  const [extraExamples, setExtraExamples] = useState<Array<{ jp: string; en: string }>>(
    seed.extraExamples || []
  );

  // Screenshot state
  const [includeScreenshot, setIncludeScreenshot] = useState(true);
  const [screenshotBase64, setScreenshotBase64] = useState<string | null>(
    seed.screenshotBase64 || null
  );
  const [capturingShot, setCapturingShot] = useState(false);

  // Audio clip state (User A3: Word TTS + Real Anime Clip by default, with 1-click TTS toggle)
  const [sentenceAudioMode, setSentenceAudioMode] = useState<'clip' | 'tts' | 'none'>(
    defaultAudioMode
  );
  const [padBeforeMs, setPadBeforeMs] = useState(audioPadBeforeMs);
  const [padAfterMs, setPadAfterMs] = useState(audioPadAfterMs);
  const [clipBase64, setClipBase64] = useState<string | null>(seed.clipAudioBase64 || null);
  const [clipExt, setClipExt] = useState<'wav' | 'mp3' | 'webm'>(seed.clipAudioExt || 'wav');
  const [clipDurationSec, setClipDurationSec] = useState<number | undefined>(seed.clipDurationSec);
  const [recordingClip, setRecordingClip] = useState(false);
  const [playingPreview, setPlayingPreview] = useState(false);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  // Word lookup suggestions inside the modal
  const [lookupInput, setLookupInput] = useState(seed.expression || '');
  const [lookupMatches, setLookupMatches] = useState<HoverLookupMatch[]>([]);
  const [searchingWord, setSearchingWord] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submittedOk, setSubmittedOk] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
    };
  }, []);

  const applyHoverMatch = (m: HoverLookupMatch) => {
    setExpression(m.headword || m.reading);
    setReading(m.reading || '');
    const glosses = m.senses.flatMap((s) => s.glosses || []).slice(0, 4);
    setMeaning(glosses.join('; '));
    setJlpt(m.jlpt || 'other');
    setPitch(m.pitch || []);
    setExtraExamples(m.examples?.slice(0, 2) || []);
    setLookupInput(m.headword || m.reading);
    setLookupMatches([]);
  };

  const runWordLookup = async (textSlice: string) => {
    const clean = textSlice.trim();
    if (!clean) return;
    setSearchingWord(true);
    try {
      const res = await window.desktopApi.hoverLookup(clean, sentenceJp);
      if (res && res.matches.length > 0) {
        setLookupMatches(res.matches.slice(0, 5));
        if (!expression.trim()) {
          applyHoverMatch(res.matches[0]);
        }
      } else {
        setLookupMatches([]);
      }
    } catch {
      setLookupMatches([]);
    } finally {
      setSearchingWord(false);
    }
  };

  const handleExpandCue = async (dir: 'prev' | 'next') => {
    if (cues.length === 0) return;
    const nextStart = dir === 'prev' ? Math.max(0, cueStartIdx - 1) : cueStartIdx;
    const nextEnd = dir === 'next' ? Math.min(cues.length - 1, cueEndIdx + 1) : cueEndIdx;
    const merged = mergeCueRange(cues, nextStart, nextEnd, offsetMs);
    if (!merged) return;

    setCueStartIdx(merged.startIndex);
    setCueEndIdx(merged.endIndex);
    setSentenceJp(merged.text);
    const sSec = merged.startVideoMs / 1000;
    const eSec = merged.endVideoMs / 1000;
    setStartSec(sSec);
    setEndSec(eSec);

    const fresh = await onResliceAudio(sSec, eSec, padBeforeMs, padAfterMs);
    if (fresh) {
      setClipBase64(fresh.base64);
      setClipExt(fresh.ext);
      setClipDurationSec(fresh.durationSec);
    }
  };

  const handleReslice = async (newPadBefore: number, newPadAfter: number) => {
    setPadBeforeMs(newPadBefore);
    setPadAfterMs(newPadAfter);
    const fresh = await onResliceAudio(startSec, endSec, newPadBefore, newPadAfter);
    if (fresh) {
      setClipBase64(fresh.base64);
      setClipExt(fresh.ext);
      setClipDurationSec(fresh.durationSec);
    }
  };

  const handleRecordFromVideo = async () => {
    setRecordingClip(true);
    setErrorMsg(null);
    try {
      const recorded = await onSeekAndRecordAudio(startSec, endSec, padBeforeMs, padAfterMs);
      if (recorded) {
        setClipBase64(recorded.base64);
        setClipExt(recorded.ext);
        setClipDurationSec(recorded.durationSec);
        setSentenceAudioMode('clip');
      } else {
        setErrorMsg(
          isVi
            ? 'Không ghi được âm thanh từ video (hãy chắc chắn video đang phát và chưa bị tắt tiếng). Bạn có thể chuyển sang giọng TTS bên cạnh.'
            : 'Could not record video audio (ensure video can play with sound). You can switch to TTS right next to it.'
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setRecordingClip(false);
    }
  };

  const togglePlayClipPreview = () => {
    if (playingPreview && previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current = null;
      setPlayingPreview(false);
      return;
    }
    if (!clipBase64) return;
    const mime = clipExt === 'mp3' ? 'audio/mpeg' : clipExt === 'webm' ? 'audio/webm' : 'audio/wav';
    const dataUrl = clipBase64.startsWith('data:')
      ? clipBase64
      : `data:${mime};base64,${clipBase64}`;
    const audio = new Audio(dataUrl);
    previewAudioRef.current = audio;
    setPlayingPreview(true);
    audio.onended = () => {
      setPlayingPreview(false);
      previewAudioRef.current = null;
    };
    audio.onerror = () => {
      setPlayingPreview(false);
      previewAudioRef.current = null;
    };
    audio.play().catch(() => {
      setPlayingPreview(false);
      previewAudioRef.current = null;
    });
  };

  const handleRecaptureScreenshot = async () => {
    setCapturingShot(true);
    try {
      const shot = await onCaptureScreenshot();
      if (shot) setScreenshotBase64(shot);
    } finally {
      setCapturingShot(false);
    }
  };

  const effectiveExpression = useMemo(
    () => expression.trim() || sentenceJp.split('\n')[0]?.slice(0, 24) || 'Video Line',
    [expression, sentenceJp]
  );

  const handleSend = async (target: 'local' | 'anki' | 'both') => {
    if (!sentenceJp.trim() && !expression.trim()) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const sourceKey = `video:${effectiveExpression}:${reading || ''}`;
      const useClip = sentenceAudioMode === 'clip' && Boolean(clipBase64);
      await onSubmitMine({
        kind: 'vocab',
        sourceKey,
        expression: effectiveExpression,
        reading: reading.trim() || undefined,
        jlpt,
        pitch,
        meaning: meaning.trim() || sentenceJp.trim(),
        sentenceJp: sentenceJp.trim(),
        extraExamples,
        bookTitle: seed.sourceTitle,
        screenshotBase64: includeScreenshot && screenshotBase64 ? screenshotBase64 : undefined,
        customSentenceAudioBase64: useClip ? clipBase64 || undefined : undefined,
        customSentenceAudioExt: useClip ? clipExt : undefined,
        skipSentenceAudio: sentenceAudioMode === 'none',
        target,
      });
      setSubmittedOk(true);
      setTimeout(() => {
        onClose();
      }, 450);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const ankiEnabled = Boolean(settings.ankiConnect?.enabled && settings.ankiConnect?.deckName);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card asb-modal-card asb-mine-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="asb-modal-title-group">
            <Sparkles size={18} />
            <div>
              <h3>{isVi ? 'Tạo Thẻ Anime → Anki / Thẻ SRS' : 'Mine Anime Card → Anki / FSRS-6'}</h3>
              <p className="asb-modal-sub">
                {seed.sourceTitle} • {formatTimestampDisplay(startSec * 1000)} →{' '}
                {formatTimestampDisplay(endSec * 1000)}
              </p>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="asb-mine-body">
          {/* Top row: Screenshot + Target Word Quick Fill */}
          <div className="asb-mine-top-grid">
            <div className="asb-mine-shot-box">
              <div className="asb-mine-shot-preview">
                {screenshotBase64 ? (
                  <img
                    src={screenshotBase64}
                    alt="Anime Frame"
                    style={{ opacity: includeScreenshot ? 1 : 0.35 }}
                  />
                ) : (
                  <div className="asb-mine-shot-empty">
                    <Camera size={24} />
                    <span>{isVi ? 'Chưa có ảnh khung hình' : 'No frame captured'}</span>
                  </div>
                )}
              </div>
              <div className="asb-mine-shot-controls">
                <label className="asb-check-inline">
                  <input
                    type="checkbox"
                    checked={includeScreenshot}
                    onChange={(e) => setIncludeScreenshot(e.target.checked)}
                  />
                  <span>{isVi ? 'Gắn ảnh khung hình' : 'Attach screenshot'}</span>
                </label>
                <button
                  type="button"
                  className="btn btn-subtle btn-xs"
                  onClick={handleRecaptureScreenshot}
                  disabled={capturingShot}
                >
                  <Camera size={12} />
                  <span>{capturingShot ? '...' : isVi ? 'Chụp lại' : 'Recapture'}</span>
                </button>
              </div>
            </div>

            <div className="asb-mine-word-fields">
              <div className="asb-mine-quick-lookup">
                <input
                  value={lookupInput}
                  onChange={(e) => setLookupInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      runWordLookup(lookupInput);
                    }
                  }}
                  placeholder={
                    isVi ? 'Tra nhanh từ trong câu (219k JMdict)...' : 'Quick lookup word (219k JMdict)...'
                  }
                />
                <button
                  type="button"
                  className="btn btn-subtle btn-xs"
                  onClick={() => runWordLookup(lookupInput)}
                  disabled={searchingWord}
                >
                  {searchingWord ? <Loader2 size={13} className="spin" /> : <Search size={13} />}
                  <span>{isVi ? 'Tra' : 'Lookup'}</span>
                </button>
              </div>

              {lookupMatches.length > 0 && (
                <div className="asb-mine-lookup-picks">
                  {lookupMatches.map((m) => (
                    <button
                      key={`${m.id}:${m.matchedSurface}`}
                      type="button"
                      className="asb-mine-pick-chip"
                      onClick={() => applyHoverMatch(m)}
                    >
                      <strong>{m.headword || m.reading}</strong>
                      {m.reading && m.reading !== m.headword && <span>【{m.reading}】</span>}
                      <small>{m.senses[0]?.glosses?.[0] || ''}</small>
                    </button>
                  ))}
                </div>
              )}

              <div className="asb-mine-field-row">
                <label>
                  <span>{isVi ? 'Từ vựng' : 'Expression'}</span>
                  <div className="asb-mine-expr-wrap">
                    <input
                      value={expression}
                      onChange={(e) => setExpression(e.target.value)}
                      placeholder={isVi ? 'VD: 覚悟' : 'e.g. 覚悟'}
                    />
                    {expression.trim() && (
                      <SpeakButton
                        text={expression.trim()}
                        reading={reading.trim() || undefined}
                        isSingleWord
                        size={13}
                      />
                    )}
                  </div>
                </label>
                <label>
                  <span>{isVi ? 'Cách đọc' : 'Reading'}</span>
                  <input
                    value={reading}
                    onChange={(e) => setReading(e.target.value)}
                    placeholder="かくご"
                  />
                </label>
              </div>

              <label className="asb-mine-field-full">
                <span>{isVi ? 'Nghĩa' : 'Meaning'}</span>
                <input
                  value={meaning}
                  onChange={(e) => setMeaning(e.target.value)}
                  placeholder={isVi ? 'Nghĩa tiếng Việt / tiếng Anh...' : 'Definition...'}
                />
              </label>
            </div>
          </div>

          {/* Dialogue Sentence + Expand Prev/Next Cue */}
          <div className="asb-mine-sentence-section">
            <div className="asb-mine-section-head">
              <span>{isVi ? 'Câu thoại (bôi chọn từ bất kỳ để tra nhanh)' : 'Dialogue Sentence (highlight any word to look up)'}</span>
              <div className="asb-mine-expand-btns">
                <button
                  type="button"
                  className="btn btn-subtle btn-xs"
                  disabled={cueStartIdx <= 0}
                  onClick={() => handleExpandCue('prev')}
                >
                  <ChevronLeft size={13} /> {isVi ? 'Gộp câu trước' : 'Include Prev'}
                </button>
                <button
                  type="button"
                  className="btn btn-subtle btn-xs"
                  disabled={cueEndIdx >= cues.length - 1}
                  onClick={() => handleExpandCue('next')}
                >
                  {isVi ? 'Gộp câu sau' : 'Include Next'} <ChevronRight size={13} />
                </button>
              </div>
            </div>
            <textarea
              rows={2}
              value={sentenceJp}
              onChange={(e) => setSentenceJp(e.target.value)}
              onMouseUp={(e) => {
                const ta = e.currentTarget;
                const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd).trim();
                if (sel && sel.length <= 20) {
                  setLookupInput(sel);
                  runWordLookup(sel);
                }
              }}
            />
          </div>

          {/* Audio Source Control: Word TTS + Sentence Real Anime Clip vs TTS */}
          <div className="asb-mine-audio-panel">
            <div className="asb-mine-audio-head">
              <strong>
                {isVi
                  ? '🎙️ Cấu hình Âm thanh Mặt sau (Từ vựng: TTS chuẩn từ điển + Câu: tùy chọn)'
                  : '🎙️ Back Card Audio (Word: Dictionary TTS + Sentence: Choose Source)'}
              </strong>
              <div className="asb-audio-mode-pills">
                <button
                  type="button"
                  className={sentenceAudioMode === 'clip' ? 'active' : ''}
                  onClick={() => setSentenceAudioMode('clip')}
                >
                  <Mic size={13} />
                  <span>{isVi ? 'Giọng anime gốc' : 'Original Video Clip'}</span>
                </button>
                <button
                  type="button"
                  className={sentenceAudioMode === 'tts' ? 'active' : ''}
                  onClick={() => setSentenceAudioMode('tts')}
                >
                  <Volume2 size={13} />
                  <span>{isVi ? 'Giọng TTS đọc câu' : 'TTS Sentence'}</span>
                </button>
                <button
                  type="button"
                  className={sentenceAudioMode === 'none' ? 'active' : ''}
                  onClick={() => setSentenceAudioMode('none')}
                >
                  <VolumeX size={13} />
                  <span>{isVi ? 'Tắt' : 'None'}</span>
                </button>
              </div>
            </div>

            {sentenceAudioMode === 'clip' && (
              <div className="asb-mine-clip-bar">
                <div className="asb-mine-clip-status">
                  {clipBase64 ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-primary btn-xs"
                        onClick={togglePlayClipPreview}
                      >
                        {playingPreview ? <Square size={12} /> : <Play size={12} />}
                        <span>
                          {playingPreview
                            ? isVi
                              ? 'Dừng'
                              : 'Stop'
                            : isVi
                              ? `Nghe thử (${clipDurationSec?.toFixed(1) || '?'}s)`
                              : `Play Clip (${clipDurationSec?.toFixed(1) || '?'}s)`}
                        </span>
                      </button>
                      <span className="asb-clip-ready-badge">
                        <Check size={12} />{' '}
                        {isVi
                          ? `Đã cắt sẵn .${clipExt.toUpperCase()} từ video`
                          : `Ready (.${clipExt.toUpperCase()} clip)`}
                      </span>
                    </>
                  ) : (
                    <span className="asb-clip-missing-badge">
                      {isVi
                        ? 'Câu này chưa nằm trong bộ đệm 35s gần nhất — bấm Ghi lại từ video hoặc chuyển sang TTS.'
                        : 'Not in the recent 35s audio ring buffer — click Record from Video or switch to TTS.'}
                    </span>
                  )}
                </div>

                <div className="asb-mine-clip-actions">
                  <div className="asb-pad-controls">
                    <span>{isVi ? 'Đệm đầu/cuối:' : 'Pad:'}</span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => handleReslice(Math.max(0, padBeforeMs - 100), padAfterMs)}
                    >
                      -{padBeforeMs}ms
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => handleReslice(Math.min(1000, padBeforeMs + 150), Math.min(1200, padAfterMs + 150))}
                    >
                      +150ms
                    </button>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    disabled={recordingClip}
                    onClick={handleRecordFromVideo}
                  >
                    {recordingClip ? (
                      <Loader2 size={13} className="spin" />
                    ) : (
                      <RefreshCw size={13} />
                    )}
                    <span>
                      {recordingClip
                        ? isVi
                          ? 'Đang ghi từ video...'
                          : 'Recording...'
                        : isVi
                          ? 'Ghi lại từ video'
                          : 'Record from Video'}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {sentenceAudioMode === 'tts' && (
              <div className="asb-mine-tts-note">
                <SpeakButton text={sentenceJp} size={13} />
                <span>
                  {isVi
                    ? 'Sẽ dùng giọng TTS (Anime/Natural/VOICEVOX) cho cả từ vựng lẫn câu ví dụ.'
                    : 'Will generate TTS audio for both vocabulary word and example sentence.'}
                </span>
              </div>
            )}
          </div>

          {errorMsg && <div className="asb-alert-error">{errorMsg}</div>}
        </div>

        <div className="asb-mine-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {isVi ? 'Hủy' : 'Cancel'}
          </button>
          <div className="asb-mine-submit-group">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={submitting}
              onClick={() => handleSend('local')}
            >
              {isVi ? '+ Lưu vào Thẻ SRS' : '+ Save to FSRS-6 Deck'}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={submitting}
              onClick={() => handleSend(ankiEnabled ? 'anki' : 'local')}
              title={
                ankiEnabled
                  ? `AnkiConnect → ${settings.ankiConnect?.deckName}`
                  : isVi
                    ? 'Bật AnkiConnect trong Cài đặt để gửi trực tiếp sang Anki Desktop'
                    : 'Enable AnkiConnect in Settings to push straight to Anki Desktop'
              }
            >
              {submitting ? (
                <Loader2 size={15} className="spin" />
              ) : submittedOk ? (
                <Check size={15} />
              ) : (
                <Send size={15} />
              )}
              <span>
                {submittedOk
                  ? isVi
                    ? 'Đã thêm xong!'
                    : 'Added!'
                  : ankiEnabled
                    ? isVi
                      ? `Gửi Anki (${settings.ankiConnect?.deckName})`
                      : `Send to Anki (${settings.ankiConnect?.deckName})`
                    : isVi
                      ? 'Lưu thẻ'
                      : 'Save Card'}
              </span>
            </button>
            {ankiEnabled && (
              <button
                type="button"
                className="btn btn-subtle"
                disabled={submitting}
                onClick={() => handleSend('both')}
              >
                {isVi ? 'Cả Anki + Deck' : 'Both'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
