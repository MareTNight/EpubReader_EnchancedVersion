import React, { useEffect, useState } from 'react';
import { Loader2, Square, Volume2 } from 'lucide-react';
import {
  getAudioState,
  subscribeAudioState,
  toggleJapaneseAudio,
  type AudioPlaybackState,
} from '../utils/audioPlayer';
import { cleanTextForSpeech } from '../utils/contextSnippet';

interface SpeakButtonProps {
  text: string;
  reading?: string;
  isSingleWord?: boolean;
  size?: number;
  className?: string;
  style?: React.CSSProperties;
  label?: string;
  stopLabel?: string;
  title?: string;
  language?: 'vi' | 'en';
  stopPropagation?: boolean;
}

export const SpeakButton: React.FC<SpeakButtonProps> = ({
  text,
  reading,
  isSingleWord,
  size = 13,
  className = 'audio-pill-btn',
  style,
  label,
  stopLabel,
  title,
  language,
  stopPropagation = false,
}) => {
  const [audioState, setAudioState] = useState<AudioPlaybackState>(() => getAudioState());

  useEffect(() => subscribeAudioState(setAudioState), []);

  const isVi = (language ?? (typeof document !== 'undefined' ? document.documentElement.lang : 'vi')) === 'vi';
  const clean = cleanTextForSpeech(text);
  const isMine = Boolean(clean) && audioState.text === clean && audioState.status !== 'idle';
  const isLoading = isMine && audioState.status === 'loading';
  const isPlaying = isMine && audioState.status === 'playing';

  const handleClick = (e: React.MouseEvent) => {
    if (stopPropagation) e.stopPropagation();
    toggleJapaneseAudio(clean, { reading, isSingleWord });
  };

  const defaultStopTitle = isVi ? 'Dừng phát âm' : 'Stop pronunciation';
  const defaultPlayTitle = isVi ? 'Đọc phát âm tiếng Nhật' : 'Play Japanese pronunciation';
  const defaultStopLabel = isVi ? 'Dừng' : 'Stop';

  return (
    <button
      type="button"
      className={`${className} ${isPlaying ? 'audio-playing-active' : ''} ${
        isLoading ? 'audio-loading-active' : ''
      }`}
      style={style}
      onClick={handleClick}
      title={isMine ? stopLabel || defaultStopTitle : title || defaultPlayTitle}
      aria-label={isMine ? defaultStopTitle : defaultPlayTitle}
    >
      {isLoading ? (
        <Loader2 size={size} className="spin" />
      ) : isPlaying ? (
        <Square size={Math.max(10, size - 1)} fill="currentColor" />
      ) : (
        <Volume2 size={size} />
      )}
      {(label || (isMine && stopLabel)) && (
        <span>{isMine ? stopLabel || defaultStopLabel : label}</span>
      )}
    </button>
  );
};
