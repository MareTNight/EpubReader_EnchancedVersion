import React, { useEffect, useState } from 'react';
import { Loader2, Square, Volume2 } from 'lucide-react';
import type { UiLanguage } from '../types';
import {
  getAudioState,
  stopJapaneseAudio,
  subscribeAudioState,
  type AudioPlaybackState,
} from '../utils/audioPlayer';

interface AudioControlBarProps {
  language: UiLanguage;
  bottomOffsetPx?: number;
}

export const AudioControlBar: React.FC<AudioControlBarProps> = ({
  language,
  bottomOffsetPx,
}) => {
  const [state, setState] = useState<AudioPlaybackState>(() => getAudioState());
  const isVi = language === 'vi';

  useEffect(() => subscribeAudioState(setState), []);

  if (state.status === 'idle') return null;

  const snippet = state.text.length > 36 ? `${state.text.slice(0, 36)}…` : state.text;

  return (
    <div
      className="audio-control-bar"
      style={bottomOffsetPx ? { bottom: `${bottomOffsetPx}px` } : undefined}
      role="status"
      aria-live="polite"
    >
      <div className="audio-bar-indicator">
        {state.status === 'loading' ? (
          <Loader2 size={15} className="spin" />
        ) : (
          <div className="audio-eq-bars" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
        )}
      </div>

      <div className="audio-bar-meta">
        <span className="audio-bar-status">
          <Volume2 size={11} />
          <span>
            {state.status === 'loading'
              ? isVi
                ? 'Đang tải giọng đọc...'
                : 'Loading audio...'
              : isVi
                ? 'Đang phát âm'
                : 'Speaking'}
          </span>
        </span>
        <span className="audio-bar-text">{snippet}</span>
      </div>

      <button
        type="button"
        className="audio-bar-stop-btn"
        onClick={stopJapaneseAudio}
        title={isVi ? 'Dừng phát âm ngay' : 'Stop audio immediately'}
      >
        <Square size={12} fill="currentColor" />
        <span>{isVi ? 'Dừng' : 'Stop'}</span>
      </button>
    </div>
  );
};
