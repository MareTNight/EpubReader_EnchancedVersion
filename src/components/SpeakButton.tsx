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
  stopPropagation = false,
}) => {
  const [audioState, setAudioState] = useState<AudioPlaybackState>(() => getAudioState());

  useEffect(() => subscribeAudioState(setAudioState), []);

  const clean = cleanTextForSpeech(text);
  const isMine = Boolean(clean) && audioState.text === clean && audioState.status !== 'idle';
  const isLoading = isMine && audioState.status === 'loading';
  const isPlaying = isMine && audioState.status === 'playing';

  const handleClick = (e: React.MouseEvent) => {
    if (stopPropagation) e.stopPropagation();
    toggleJapaneseAudio(clean, { reading, isSingleWord });
  };

  return (
    <button
      type="button"
      className={`${className} ${isPlaying ? 'audio-playing-active' : ''} ${
        isLoading ? 'audio-loading-active' : ''
      }`}
      style={style}
      onClick={handleClick}
      title={isMine ? stopLabel || 'Dừng phát âm (Stop)' : title || 'Đọc phát âm tiếng Nhật'}
      aria-label={isMine ? 'Stop pronunciation' : 'Play pronunciation'}
    >
      {isLoading ? (
        <Loader2 size={size} className="spin" />
      ) : isPlaying ? (
        <Square size={Math.max(10, size - 1)} fill="currentColor" />
      ) : (
        <Volume2 size={size} />
      )}
      {(label || (isMine && stopLabel)) && (
        <span>{isMine ? stopLabel || 'Dừng (Stop)' : label}</span>
      )}
    </button>
  );
};
