import React, { useMemo, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  PlusCircle,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import type { CompanionMood, GrammarEntryDetail, GrammarPointResult, UiLanguage } from '../types';
import { buildGrammarQuizForEntry } from '../utils/grammarQuiz';
import { SpeakButton } from './SpeakButton';
import {
  katakanaToHiragana,
  normalizeReadingAnswer,
  romajiToHiragana,
} from '../utils/romajiToKana';

interface GrammarQuizPanelProps {
  detail: GrammarEntryDetail;
  pageItem?: GrammarPointResult;
  siblingPool: GrammarPointResult[];
  language: UiLanguage;
  alreadyMined: boolean;
  onAddToDeck: () => void;
  onCompanionReact: (mood: CompanionMood, message?: string) => void;
}

export const GrammarQuizPanel: React.FC<GrammarQuizPanelProps> = ({
  detail,
  pageItem,
  siblingPool,
  language,
  alreadyMined,
  onAddToDeck,
  onCompanionReact,
}) => {
  const isVi = language === 'vi';
  const [seed, setSeed] = useState(0);
  const questions = useMemo(
    () => buildGrammarQuizForEntry(detail, pageItem, siblingPool),
    [detail, pageItem, siblingPool, seed]
  );

  const [qIdx, setQIdx] = useState(0);
  const [selectedChoice, setSelectedChoice] = useState<string | null>(null);
  const [typedInput, setTypedInput] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [isCorrect, setIsCorrect] = useState(false);
  const [score, setScore] = useState(0);

  if (questions.length === 0) {
    return (
      <div className="quiz-empty">
        {isVi
          ? 'Chưa đủ dữ liệu câu ví dụ để tạo quiz cho điểm ngữ pháp này.'
          : 'Not enough example data to generate a quiz for this grammar point.'}
      </div>
    );
  }

  const finished = qIdx >= questions.length;
  const current = !finished ? questions[qIdx] : null;

  const handleSelectChoice = (choice: string) => {
    if (submitted || !current) return;
    setSelectedChoice(choice);
    const ok = choice === current.correctAnswer;
    setIsCorrect(ok);
    setSubmitted(true);
    if (ok) {
      setScore((s) => s + 1);
      onCompanionReact('happy', isVi ? 'Chuẩn rồi! すごい！' : 'Spot on! すごい！');
    } else {
      onCompanionReact('encourage', isVi ? 'Gần đúng rồi, thử nhớ lại nhé!' : 'Almost! Review & add to deck!');
    }
  };

  const handleSubmitTyped = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitted || !current) return;
    const cleanInput = typedInput.trim();
    const normInput = normalizeReadingAnswer(cleanInput);
    const accepted = [
      current.correctAnswer,
      current.headword,
      detail.reading || '',
      ...(current.acceptedAnswers || []),
    ].filter(Boolean);
    const ok = accepted.some(
      (ans) =>
        cleanInput === ans ||
        katakanaToHiragana(cleanInput) === katakanaToHiragana(ans) ||
        (normInput && normInput === katakanaToHiragana(ans))
    );
    setIsCorrect(Boolean(ok));
    setSubmitted(true);
    if (ok) {
      setScore((s) => s + 1);
      onCompanionReact('happy', isVi ? 'Gõ chính xác tuyệt đối!' : 'Perfect active recall!');
    } else {
      onCompanionReact('encourage', isVi ? 'Đừng lo, thêm vào Deck ôn FSRS-6 nhé!' : 'Add to FSRS-6 Deck to master it!');
    }
  };

  const handleNext = () => {
    setQIdx((i) => i + 1);
    setSelectedChoice(null);
    setTypedInput('');
    setSubmitted(false);
    setIsCorrect(false);
  };

  const handleRestart = () => {
    setSeed((s) => s + 1);
    setQIdx(0);
    setSelectedChoice(null);
    setTypedInput('');
    setSubmitted(false);
    setIsCorrect(false);
    setScore(0);
  };

  if (finished) {
    return (
      <div className="quiz-card quiz-complete">
        <Brain size={28} className="quiz-accent-icon" />
        <h3>
          {isVi ? 'Hoàn thành Quiz!' : 'Quiz Complete!'} ({score}/{questions.length})
        </h3>
        <p className="muted-note">
          {score === questions.length
            ? isVi
              ? 'Tuyệt vời! Bạn đã nắm chắc mẫu ngữ pháp này trong ngữ cảnh thực tế.'
              : 'Awesome! You nailed this grammar point in real context.'
            : isVi
              ? 'Thêm ngay mẫu ngữ pháp này vào Deck FSRS-5 để ôn lại đúng điểm quên!'
              : 'Add this grammar point to your FSRS-5 Deck to lock it into long-term memory!'}
        </p>
        <div className="quiz-end-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleRestart}>
            <RotateCcw size={14} />
            <span>{isVi ? 'Làm lại Quiz' : 'Retry Quiz'}</span>
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onAddToDeck}
            disabled={alreadyMined}
          >
            <PlusCircle size={14} />
            <span>
              {alreadyMined
                ? isVi
                  ? 'Đã có trong Deck'
                  : 'In SRS Deck'
                : isVi
                  ? 'Thêm vào Deck FSRS-5'
                  : 'Add to FSRS-5 Deck'}
            </span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="quiz-card">
      <div className="quiz-header-row">
        <span className="quiz-step-pill">
          <Brain size={13} />
          <span>
            Quiz {qIdx + 1}/{questions.length} •{' '}
            {current!.type === 'cloze-mcq'
              ? isVi
                ? 'Điền vào câu thực tế'
                : 'Context Cloze'
              : current!.type === 'meaning-mcq'
                ? isVi
                  ? 'Nhận diện nghĩa'
                  : 'Meaning Recall'
                : isVi
                  ? 'Tự gõ lại mẫu'
                  : 'Active Typed Recall'}
          </span>
        </span>
        {current!.fullSentenceJp && (
          <SpeakButton
            text={current!.fullSentenceJp}
            size={13}
            title={isVi ? 'Nghe / Dừng câu' : 'Listen / Stop sentence'}
          />
        )}
      </div>

      <div className="quiz-prompt-jp">{current!.promptJp}</div>
      {current!.promptHint && <div className="quiz-hint">💡 {current!.promptHint}</div>}
      {current!.sentenceEn && <div className="quiz-hint">🇬🇧 {current!.sentenceEn}</div>}

      {current!.type === 'cloze-type' ? (
        <form onSubmit={handleSubmitTyped} className="quiz-type-form">
          <input
            type="text"
            className="quiz-type-input"
            placeholder={
              isVi
                ? 'Gõ Romaji tự đổi Hiragana (vd: nikakawarazu) hoặc Kanji...'
                : 'Type Romaji (auto-converts to Hiragana) or Japanese...'
            }
            value={typedInput}
            onChange={(e) => setTypedInput(romajiToHiragana(e.target.value, false))}
            disabled={submitted}
            autoFocus
          />
          {!submitted && (
            <button type="submit" className="btn btn-primary btn-sm" disabled={!typedInput.trim()}>
              {isVi ? 'Kiểm tra' : 'Check'}
            </button>
          )}
        </form>
      ) : (
        <div className="quiz-choices">
          {(current!.choices || []).map((ch, idx) => {
            let cls = 'quiz-choice-btn';
            if (submitted) {
              if (ch === current!.correctAnswer) cls += ' correct';
              else if (ch === selectedChoice) cls += ' wrong';
            }
            return (
              <button
                key={`${idx}-${ch}`}
                type="button"
                className={cls}
                onClick={() => handleSelectChoice(ch)}
                disabled={submitted}
              >
                <span className="choice-idx">{idx + 1}</span>
                <span>{ch}</span>
              </button>
            );
          })}
        </div>
      )}

      {submitted && (
        <div className={`quiz-feedback ${isCorrect ? 'ok' : 'fail'}`}>
          <div className="quiz-feedback-head">
            {isCorrect ? <CheckCircle2 size={15} /> : <XCircle size={15} />}
            <strong>
              {isCorrect
                ? isVi
                  ? 'Chính xác!'
                  : 'Correct!'
                : isVi
                  ? `Đáp án đúng: ${current!.correctAnswer}`
                  : `Correct answer: ${current!.correctAnswer}`}
            </strong>
          </div>
          <div className="quiz-explanation">{current!.explanation}</div>
          <div className="quiz-next-row">
            <button type="button" className="btn btn-primary btn-sm" onClick={handleNext}>
              {qIdx + 1 < questions.length
                ? isVi
                  ? 'Câu tiếp theo →'
                  : 'Next Question →'
                : isVi
                  ? 'Xem kết quả'
                  : 'Finish Quiz'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
