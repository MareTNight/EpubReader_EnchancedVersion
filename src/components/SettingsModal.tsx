import React, { useRef, useState } from 'react';
import {
  BookOpen,
  Database,
  Download,
  ExternalLink,
  FolderUp,
  History,
  Image as ImageIcon,
  Languages,
  Link2,
  RefreshCw,
  RotateCcw,
  Send,
  Sliders,
  Sparkles,
  Upload,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AnkiConnectMetaResult,
  AnkiConnectSettings,
  AppSettings,
  AppUpdateCheckResult,
  CustomBgType,
  DictionaryInfo,
  L2dMode,
  ThemeMode,
  TranslationProvider,
  UpdateDownloadProgress,
  VocabDictionaryInfo,
  VoicePreset,
  WritingMode,
} from '../types';
import { useT } from '../i18n';
import { ANKI_PLACEHOLDERS, autoMapAnkiFields } from '../utils/ankiFieldPresets';
import { SpeakButton } from './SpeakButton';

interface SettingsModalProps {
  settings: AppSettings;
  dictInfo: DictionaryInfo | null;
  vocabDictInfo: VocabDictionaryInfo | null;
  appVersion?: string;
  updateInfo?: AppUpdateCheckResult | null;
  updateChecking?: boolean;
  updateInstalling?: boolean;
  updateProgress?: UpdateDownloadProgress | null;
  onCheckForUpdate?: () => Promise<void> | void;
  onInstallUpdate?: () => Promise<void> | void;
  onOpenChangelog?: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onImportDictionary: () => Promise<void>;
  onResetDictionary: () => Promise<void>;
  onBackupImported?: () => void;
  onClose: () => void;
}

const FONT_OPTIONS = [
  {
    label: 'Mincho / Serif (Yu Mincho)',
    value: '"Yu Mincho", "Hiragino Mincho ProN", "Noto Serif JP", "MS PMincho", serif',
  },
  {
    label: 'Gothic / Sans (Meiryo / Yu Gothic)',
    value: '"Meiryo", "Yu Gothic", "Hiragino Sans", "Noto Sans JP", sans-serif',
  },
  {
    label: 'BIZ UDMincho / Classic Serif',
    value: '"BIZ UDMincho", "Yu Mincho", "MS PMincho", serif',
  },
  {
    label: 'BIZ UDGothic / Clean UI Sans',
    value: '"BIZ UDPGothic", "Meiryo", "Yu Gothic", sans-serif',
  },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  dictInfo,
  vocabDictInfo,
  appVersion,
  updateInfo,
  updateChecking,
  updateInstalling,
  updateProgress,
  onCheckForUpdate,
  onInstallUpdate,
  onOpenChangelog,
  onUpdateSettings,
  onImportDictionary,
  onResetDictionary,
  onBackupImported,
  onClose,
}) => {
  const t = useT(settings.language);
  const isVi = settings.language === 'vi';
  const [tab, setTab] = useState<
    'reading' | 'audio' | 'ankiconnect' | 'appearance' | 'dictionary' | 'translation' | 'general'
  >('reading');
  const [ankiMeta, setAnkiMeta] = useState<AnkiConnectMetaResult | null>(null);
  const [ankiBusy, setAnkiBusy] = useState(false);
  const [ankiMsg, setAnkiMsg] = useState<string | null>(null);

  const ankiCfg: AnkiConnectSettings = {
    enabled: false,
    url: 'http://127.0.0.1:8765',
    apiKey: '',
    deckName: '',
    modelName: '',
    fieldMap: {},
    tags: 'ttsu-reader',
    includeAudio: true,
    autoSyncOnMine: false,
    allowDuplicate: false,
    ...(settings.ankiConnect || {}),
  };

  const patchAnki = (patch: Partial<AnkiConnectSettings>) => {
    onUpdateSettings({
      ankiConnect: {
        ...ankiCfg,
        ...patch,
      },
    });
  };

  const handleLoadAnkiMeta = async (overrideModel?: string) => {
    setAnkiBusy(true);
    setAnkiMsg(null);
    try {
      const meta = await window.desktopApi.ankiGetMeta(
        ankiCfg.url,
        ankiCfg.apiKey,
        overrideModel ?? ankiCfg.modelName
      );
      setAnkiMeta(meta);
      if (meta.connected) {
        const nextDeck =
          ankiCfg.deckName && meta.decks.includes(ankiCfg.deckName)
            ? ankiCfg.deckName
            : meta.decks[0] || '';
        const nextModel =
          overrideModel && meta.models.includes(overrideModel)
            ? overrideModel
            : ankiCfg.modelName && meta.models.includes(ankiCfg.modelName)
              ? ankiCfg.modelName
              : meta.models[0] || '';
        const shouldAutoMap =
          Boolean(overrideModel) ||
          !ankiCfg.fieldMap ||
          Object.keys(ankiCfg.fieldMap).length === 0 ||
          !meta.fields.some((f) => f in ankiCfg.fieldMap);
        patchAnki({
          enabled: true,
          deckName: nextDeck,
          modelName: nextModel,
          ...(shouldAutoMap ? { fieldMap: autoMapAnkiFields(meta.fields) } : {}),
        });
        setAnkiMsg(
          isVi
            ? `🟢 Đã kết nối AnkiConnect v${meta.version}! Tìm thấy ${meta.decks.length} Deck và ${meta.models.length} Note Type.`
            : `🟢 Connected to AnkiConnect v${meta.version}! Found ${meta.decks.length} decks and ${meta.models.length} note types.`
        );
      } else {
        setAnkiMsg(
          meta.error ||
            (isVi
              ? 'Không thể kết nối tới AnkiConnect. Hãy mở Anki Desktop trên máy trước.'
              : 'Could not connect to AnkiConnect. Make sure Anki Desktop is running.')
        );
      }
    } catch (err) {
      setAnkiMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setAnkiBusy(false);
    }
  };
  const [busyDict, setBusyDict] = useState(false);
  const [dictMsg, setDictMsg] = useState<string | null>(null);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [busySync, setBusySync] = useState(false);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);
  const [vvStatus, setVvStatus] = useState<{
    checked: boolean;
    available: boolean;
    speakers: Array<{ id: number; name: string }>;
  }>({ checked: false, available: false, speakers: [] });
  const [uiMsg, setUiMsg] = useState<string | null>(null);

  const handleImport = async () => {
    setBusyDict(true);
    setDictMsg(null);
    try {
      await onImportDictionary();
      setDictMsg(t('importSuccess'));
    } catch (err) {
      setDictMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyDict(false);
    }
  };

  const handleReset = async () => {
    setBusyDict(true);
    setDictMsg(null);
    try {
      await onResetDictionary();
      setDictMsg(t('importSuccess'));
    } catch (err) {
      setDictMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyDict(false);
    }
  };

  const handleCheckVoicevox = async () => {
    const res = await window.desktopApi.checkVoicevox(settings.voicevoxUrl);
    setVvStatus({ checked: true, ...res });
  };

  const handlePickBackground = async () => {
    setUiMsg(null);
    const res = await window.desktopApi.pickBackgroundDialog();
    if (res) {
      onUpdateSettings({ customBgType: res.type, customBgUrl: res.url });
      setUiMsg(isVi ? 'Đã áp dụng hình nền mới!' : 'Applied custom wallpaper!');
    }
  };

  const handlePickL2dZip = async () => {
    setUiMsg(null);
    try {
      const res = await window.desktopApi.pickL2dZipDialog();
      if (res) {
        onUpdateSettings({ l2dEnabled: true, l2dMode: 'custom-l2d-zip', l2dCustomUrl: res.url });
        setUiMsg(
          isVi
            ? `Đã nạp nhân vật Live2D "${res.name}" từ file .zip thành công!`
            : `Imported Live2D model "${res.name}" from .zip!`
        );
      }
    } catch (err) {
      setUiMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handlePickL2dMedia = async () => {
    setUiMsg(null);
    const res = await window.desktopApi.pickL2dMediaDialog();
    if (res) {
      onUpdateSettings({ l2dEnabled: true, l2dMode: 'custom-media', l2dCustomUrl: res.url });
      setUiMsg(isVi ? 'Đã nạp nhân vật động thành công!' : 'Loaded custom animated character!');
    }
  };

  const handlePickL2dFolder = async () => {
    setUiMsg(null);
    try {
      const res = await window.desktopApi.pickL2dHtmlFolderDialog();
      if (res) {
        onUpdateSettings({ l2dEnabled: true, l2dMode: 'custom-html', l2dCustomUrl: res.url });
        setUiMsg(isVi ? 'Đã nạp thư mục Live2D WebGL thành công!' : 'Loaded custom Live2D HTML/WebGL widget!');
      }
    } catch (err) {
      setUiMsg(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-card-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>{t('settingsTitle')}</h2>
          <button type="button" className="icon-btn" onClick={onClose} title={t('close')}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-tabs modal-tabs-wrap">
          <button
            type="button"
            className={`modal-tab ${tab === 'reading' ? 'active' : ''}`}
            onClick={() => setTab('reading')}
          >
            <BookOpen size={14} />
            <span>{t('tabReading')}</span>
          </button>
          <button
            type="button"
            className={`modal-tab ${tab === 'audio' ? 'active' : ''}`}
            onClick={() => setTab('audio')}
          >
            <Volume2 size={14} />
            <span>{isVi ? 'Phát âm & Giọng Anime' : 'Voice & Audio'}</span>
          </button>
          <button
            type="button"
            className={`modal-tab ${tab === 'ankiconnect' ? 'active' : ''}`}
            onClick={() => {
              setTab('ankiconnect');
              if (!ankiMeta) handleLoadAnkiMeta().catch(() => {});
            }}
          >
            <Link2 size={14} />
            <span>AnkiConnect</span>
          </button>
          <button
            type="button"
            className={`modal-tab ${tab === 'appearance' ? 'active' : ''}`}
            onClick={() => setTab('appearance')}
          >
            <ImageIcon size={14} />
            <span>{isVi ? 'Nền & Live2D' : 'Wallpaper & Live2D'}</span>
          </button>
          <button
            type="button"
            className={`modal-tab ${tab === 'dictionary' ? 'active' : ''}`}
            onClick={() => setTab('dictionary')}
          >
            <Database size={14} />
            <span>{t('tabDictionary')}</span>
          </button>
          <button
            type="button"
            className={`modal-tab ${tab === 'translation' ? 'active' : ''}`}
            onClick={() => setTab('translation')}
          >
            <Languages size={14} />
            <span>{t('tabTranslation')}</span>
          </button>
          <button
            type="button"
            className={`modal-tab ${tab === 'general' ? 'active' : ''}`}
            onClick={() => setTab('general')}
          >
            <Sliders size={14} />
            <span>{t('tabGeneral')}</span>
          </button>
        </div>

        <div className="modal-body">
          {tab === 'reading' && (
            <div className="settings-stack">
              <div className="setting-row">
                <label>{t('themeLabel')}</label>
                <div className="segmented">
                  {(['light', 'sepia', 'dark'] as ThemeMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      className={settings.theme === mode ? 'active' : ''}
                      onClick={() => onUpdateSettings({ theme: mode })}
                    >
                      {mode === 'light'
                        ? t('themeLight')
                        : mode === 'sepia'
                          ? t('themeSepia')
                          : t('themeDark')}
                    </button>
                  ))}
                </div>
              </div>

              <div className="setting-row">
                <label>{t('writingModeLabel')}</label>
                <div className="segmented">
                  {(['vertical', 'horizontal'] as WritingMode[]).map((wm) => (
                    <button
                      key={wm}
                      type="button"
                      className={settings.writingMode === wm ? 'active' : ''}
                      onClick={() => onUpdateSettings({ writingMode: wm })}
                    >
                      {wm === 'vertical' ? t('writingVertical') : t('writingHorizontal')}
                    </button>
                  ))}
                </div>
              </div>

              <div className="setting-row">
                <label>{t('fontFamilyLabel')}</label>
                <select
                  className="select-input"
                  value={settings.fontFamily}
                  onChange={(e) => onUpdateSettings({ fontFamily: e.target.value })}
                >
                  {FONT_OPTIONS.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="setting-row">
                <label>
                  {t('fontSizeLabel')}: <strong>{settings.fontSize}px</strong>
                </label>
                <input
                  type="range"
                  min={14}
                  max={36}
                  step={1}
                  value={settings.fontSize}
                  onChange={(e) => onUpdateSettings({ fontSize: Number(e.target.value) })}
                />
              </div>

              <div className="setting-row">
                <label>
                  {t('lineHeightLabel')}: <strong>{settings.lineHeight.toFixed(2)}</strong>
                </label>
                <input
                  type="range"
                  min={1.4}
                  max={2.4}
                  step={0.05}
                  value={settings.lineHeight}
                  onChange={(e) => onUpdateSettings({ lineHeight: Number(e.target.value) })}
                />
              </div>

              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={settings.showFurigana}
                  onChange={(e) => onUpdateSettings({ showFurigana: e.target.checked })}
                />
                <span>{t('showFuriganaLabel')}</span>
              </label>

              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={settings.showHighlights}
                  onChange={(e) => onUpdateSettings({ showHighlights: e.target.checked })}
                />
                <span>{t('showHighlightsLabel')}</span>
              </label>

              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={settings.shiftHoverLookup}
                  onChange={(e) => onUpdateSettings({ shiftHoverLookup: e.target.checked })}
                />
                <span>{t('shiftHoverLookupLabel')}</span>
              </label>
            </div>
          )}

          {tab === 'audio' && (
            <div className="settings-stack">
              <div className="setting-row">
                <label>
                  {isVi ? 'Chế độ giọng đọc tiếng Nhật chuẩn Pitch/Tone' : 'Japanese Pronunciation Voice'}
                </label>
                <select
                  className="select-input"
                  value={settings.voicePreset}
                  onChange={(e) =>
                    onUpdateSettings({ voicePreset: e.target.value as VoicePreset })
                  }
                >
                  <option value="anime-female">
                    {isVi
                      ? '🌸 Giọng Nữ Anime Trẻ Trung (Edge Neural Nanami Anime-Tuned — chuẩn Tokyo)'
                      : '🌸 Anime Female Voice (Edge Neural Nanami Anime-Tuned — Tokyo Accent)'}
                  </option>
                  <option value="jp101-first">
                    {isVi
                      ? '🎙️ JapanesePod101 Studio bản xứ (từ đơn) + Nanami Neural (cả câu)'
                      : '🎙️ JapanesePod101 Native Studio (words) + Nanami Neural (sentences)'}
                  </option>
                  <option value="natural-female">
                    {isVi
                      ? '👩 Giọng Nữ Tokyo Tự Nhiên (ja-JP-NanamiNeural)'
                      : '👩 Natural Tokyo Female (ja-JP-NanamiNeural)'}
                  </option>
                  <option value="voicevox">
                    {isVi
                      ? '🎀 VOICEVOX Engine cục bộ (ずんだもん / 四国めたん / 春日部つむぎ...)'
                      : '🎀 Local VOICEVOX Anime Engine (Zundamon / Shikoku Metan / Tsumugi...)'}
                  </option>
                  <option value="natural-male">
                    {isVi
                      ? '👨 Giọng Nam Tokyo Tự Nhiên (ja-JP-KeitaNeural)'
                      : '👨 Natural Tokyo Male (ja-JP-KeitaNeural)'}
                  </option>
                </select>
              </div>

              <div className="setting-row">
                <label>
                  {isVi ? 'Tốc độ đọc' : 'Speaking Speed'}: <strong>{settings.voiceSpeed.toFixed(2)}x</strong>
                </label>
                <input
                  type="range"
                  min={0.7}
                  max={1.35}
                  step={0.05}
                  value={settings.voiceSpeed}
                  onChange={(e) => onUpdateSettings({ voiceSpeed: Number(e.target.value) })}
                />
              </div>

              <div className="setting-row">
                <label>
                  {isVi ? 'Tinh chỉnh cao độ giọng (Pitch Tone)' : 'Voice Pitch Shift'}:{' '}
                  <strong>
                    {settings.voicePitchShift >= 0 ? '+' : ''}
                    {settings.voicePitchShift} Hz
                  </strong>
                </label>
                <input
                  type="range"
                  min={-20}
                  max={40}
                  step={2}
                  value={settings.voicePitchShift}
                  onChange={(e) => onUpdateSettings({ voicePitchShift: Number(e.target.value) })}
                />
              </div>

              {settings.voicePreset === 'voicevox' && (
                <div className="dict-info-card">
                  <div className="setting-row">
                    <label>VOICEVOX Engine URL</label>
                    <input
                      type="text"
                      className="select-input"
                      value={settings.voicevoxUrl}
                      onChange={(e) => onUpdateSettings({ voicevoxUrl: e.target.value })}
                    />
                  </div>
                  <div className="dict-actions" style={{ marginTop: 8 }}>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={handleCheckVoicevox}>
                      {isVi ? 'Kiểm tra kết nối VOICEVOX' : 'Detect Local VOICEVOX'}
                    </button>
                  </div>
                  {vvStatus.checked && (
                    <div className="muted-note" style={{ marginTop: 8 }}>
                      {vvStatus.available ? (
                        <select
                          className="select-input"
                          value={settings.voicevoxSpeaker}
                          onChange={(e) =>
                            onUpdateSettings({ voicevoxSpeaker: Number(e.target.value) })
                          }
                        >
                          {vvStatus.speakers.map((sp) => (
                            <option key={sp.id} value={sp.id}>
                              [{sp.id}] {sp.name}
                            </option>
                          ))}
                        </select>
                      ) : isVi ? (
                        'Chưa phát hiện VOICEVOX chạy ở cổng 50021 (App sẽ tự dùng giọng nữ Edge Neural thay thế).'
                      ) : (
                        'VOICEVOX not detected on port 50021 (will automatically fall back to Edge Neural female).'
                      )}
                    </div>
                  )}
                </div>
              )}

              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={Boolean(settings.passFailMode)}
                  onChange={(e) => onUpdateSettings({ passFailMode: e.target.checked })}
                />
                <span>
                  {isVi
                    ? 'Chế độ PassFail 2 trong SRS Deck (chỉ hiện 2 nút Fail / Pass như Add-on Anki)'
                    : 'PassFail 2 mode in SRS Deck (show only Fail / Pass buttons like Anki Add-on)'}
                </span>
              </label>

              <div>
                <SpeakButton
                  text="日本語の勉強、一緒に頑張りましょうね！"
                  size={15}
                  className="btn btn-primary"
                  label={isVi ? 'Nghe thử giọng đọc tiếng Nhật' : 'Test Japanese Voice'}
                  stopLabel={isVi ? 'Dừng giọng đọc thử' : 'Stop Voice Preview'}
                />
              </div>
            </div>
          )}

          {tab === 'ankiconnect' && (
            <div className="settings-stack">
              <div className="dict-info-card">
                <div className="dict-info-head">
                  <strong>
                    {isVi
                      ? '🔗 Kết nối trực tiếp Anki Desktop (AnkiConnect v6)'
                      : '🔗 External Anki Desktop Bridge (AnkiConnect v6)'}
                  </strong>
                  <span className={`anki-status-dot ${ankiMeta?.connected ? 'ok' : ''}`}>
                    {ankiMeta?.connected
                      ? `🟢 Connected v${ankiMeta.version}`
                      : ankiCfg.enabled
                        ? isVi
                          ? '🟡 Chưa kiểm tra'
                          : '🟡 Not tested'
                        : isVi
                          ? '⚪ Đang tắt'
                          : '⚪ Off'}
                  </span>
                </div>
                <p className="muted-note" style={{ margin: '6px 0 10px' }}>
                  {isVi
                    ? 'Kết nối thẳng từ tiến trình Electron tới http://127.0.0.1:8765 — không cần sửa webCorsOriginList trong Anki! Chỉ cần mở sẵn Anki Desktop có bật AnkiConnect.'
                    : 'Connects directly from Electron Main to http://127.0.0.1:8765 — zero CORS setup required! Just keep Anki Desktop running with AnkiConnect enabled.'}
                </p>

                <label className="toggle-row" style={{ marginBottom: 10 }}>
                  <input
                    type="checkbox"
                    checked={ankiCfg.enabled}
                    onChange={(e) => patchAnki({ enabled: e.target.checked })}
                  />
                  <span>
                    {isVi
                      ? 'Bật tích hợp AnkiConnect (hiện nút + Anki khi tra từ & trong SRS Deck)'
                      : 'Enable AnkiConnect integration (show + Anki button in Reader & SRS Deck)'}
                  </span>
                </label>

                <div className="edit-grid-2">
                  <div className="setting-row">
                    <label>AnkiConnect URL</label>
                    <input
                      type="text"
                      className="select-input"
                      value={ankiCfg.url}
                      onChange={(e) => patchAnki({ url: e.target.value })}
                      placeholder="http://127.0.0.1:8765"
                    />
                  </div>
                  <div className="setting-row">
                    <label>{isVi ? 'API Key (bỏ trống nếu null)' : 'API Key (blank if null)'}</label>
                    <input
                      type="password"
                      className="select-input"
                      value={ankiCfg.apiKey || ''}
                      onChange={(e) => patchAnki({ apiKey: e.target.value })}
                      placeholder="null"
                    />
                  </div>
                </div>

                <div className="dict-actions" style={{ marginTop: 10 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={ankiBusy}
                    onClick={() => handleLoadAnkiMeta()}
                  >
                    <RefreshCw size={14} className={ankiBusy ? 'spin' : ''} />
                    <span>
                      {isVi ? 'Kết nối & Tải Deck từ Anki' : 'Connect & Load Anki Decks'}
                    </span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={ankiBusy}
                    onClick={async () => {
                      setAnkiBusy(true);
                      setAnkiMsg(null);
                      try {
                        const res = await window.desktopApi.ankiInstallTtsuModel(
                          ankiCfg.url,
                          ankiCfg.apiKey
                        );
                        await handleLoadAnkiMeta(res.modelName);
                        patchAnki({
                          enabled: true,
                          modelName: res.modelName,
                          fieldMap: autoMapAnkiFields(res.fields),
                        });
                        setAnkiMsg(
                          res.created
                            ? isVi
                              ? `✨ Đã cài xong mẫu thẻ "${res.modelName}" (giao diện Core10k Mincho + Furigana + 2 nút Audio Từ & Câu) vào Anki!`
                              : `✨ Installed "${res.modelName}" Core10k-style Note Type into Anki!`
                            : isVi
                              ? `✓ Đã cập nhật mẫu thẻ "${res.modelName}" sang giao diện Core10k mới nhất (Furigana + 2 nút Audio Từ & Câu)!`
                              : `✓ Updated "${res.modelName}" to latest Core10k-style template (Furigana + Word & Sentence Audio)!`
                        );
                      } catch (err) {
                        setAnkiMsg(err instanceof Error ? err.message : String(err));
                      } finally {
                        setAnkiBusy(false);
                      }
                    }}
                  >
                    <Wand2 size={14} />
                    <span>
                      {isVi ? 'Cài mẫu "Ttsu Immersion Pro" vào Anki' : 'Install "Ttsu Immersion Pro" Model'}
                    </span>
                  </button>
                </div>

                {ankiMsg && (
                  <div className="dict-msg" style={{ marginTop: 8 }}>
                    {ankiMsg}
                  </div>
                )}
              </div>

              {ankiMeta?.connected && (
                <>
                  <div className="edit-grid-2">
                    <div className="setting-row">
                      <label>{isVi ? 'Deck đích trong Anki' : 'Target Anki Deck'}</label>
                      <select
                        className="select-input"
                        value={ankiCfg.deckName}
                        onChange={(e) => patchAnki({ deckName: e.target.value })}
                      >
                        {ankiMeta.decks.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="setting-row">
                      <label>{isVi ? 'Loại thẻ (Note Type)' : 'Anki Note Type'}</label>
                      <select
                        className="select-input"
                        value={ankiCfg.modelName}
                        onChange={(e) => handleLoadAnkiMeta(e.target.value)}
                      >
                        {ankiMeta.models.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="dict-info-card">
                    <div className="dict-info-head">
                      <strong>
                        {isVi
                          ? `Ánh xạ trường (Field Mapping — ${ankiCfg.modelName})`
                          : `Field Mapping (${ankiCfg.modelName})`}
                      </strong>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() =>
                          patchAnki({ fieldMap: autoMapAnkiFields(ankiMeta.fields) })
                        }
                      >
                        <Wand2 size={13} />
                        <span>Auto-Map</span>
                      </button>
                    </div>

                    <div className="anki-field-map-grid">
                      {ankiMeta.fields.map((fieldName) => {
                        const val = ankiCfg.fieldMap?.[fieldName] ?? '';
                        const isPreset = ANKI_PLACEHOLDERS.some((p) => p.token === val);
                        return (
                          <div key={fieldName} className="anki-field-map-row">
                            <span className="anki-field-name">{fieldName}</span>
                            <select
                              className="select-input"
                              value={isPreset ? val : '__custom__'}
                              onChange={(e) => {
                                if (e.target.value === '__custom__') return;
                                patchAnki({
                                  fieldMap: {
                                    ...(ankiCfg.fieldMap || {}),
                                    [fieldName]: e.target.value,
                                  },
                                });
                              }}
                            >
                              {ANKI_PLACEHOLDERS.map((p) => (
                                <option key={p.token || 'empty'} value={p.token}>
                                  {isVi ? p.vi : p.en}
                                </option>
                              ))}
                              {!isPreset && (
                                <option value="__custom__">{val}</option>
                              )}
                            </select>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="edit-grid-2">
                    <div className="setting-row">
                      <label>{isVi ? 'Tags tự động' : 'Auto Tags'}</label>
                      <input
                        type="text"
                        className="select-input"
                        value={ankiCfg.tags}
                        onChange={(e) => patchAnki({ tags: e.target.value })}
                        placeholder="ttsu-reader light-novel"
                      />
                    </div>
                    <div className="setting-row" style={{ justifyContent: 'flex-end' }}>
                      <div className="dict-actions">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={ankiBusy}
                          onClick={async () => {
                            setAnkiBusy(true);
                            setAnkiMsg(null);
                            try {
                              const res = await window.desktopApi.ankiAddCard({
                                kind: 'vocab',
                                expression: '放課後',
                                reading: 'ほうかご',
                                jlpt: 'N4',
                                pitch: [3],
                                meaning: 'after school (tan học)',
                                sentenceJp: '放課後、職員室に来なさいと言われた。',
                                sentenceVi: 'Tôi được bảo hãy đến phòng giáo viên sau giờ học.',
                                sentenceEn: 'I was told to come to the staff room after school.',
                                bookTitle: 'Ttsu AnkiConnect Test',
                              });
                              if (res.status === 'added') {
                                setAnkiMsg(
                                  isVi
                                    ? `✅ Đã gửi thẻ thử nghiệm「放課後」vào Deck "${ankiCfg.deckName}" (ID: ${res.noteId})${res.audioFile ? ' + kèm MP3!' : ''}!`
                                    : `✅ Sent test card "放課後" to "${ankiCfg.deckName}" (ID: ${res.noteId})!`
                                );
                              } else if (res.status === 'duplicate') {
                                setAnkiMsg(
                                  isVi
                                    ? 'ℹ️ Thẻ thử nghiệm「放課後」đã tồn tại sẵn trong Deck Anki này.'
                                    : 'ℹ️ Test card "放課後" already exists in this Anki deck.'
                                );
                              } else {
                                setAnkiMsg(`❌ ${res.error}`);
                              }
                            } finally {
                              setAnkiBusy(false);
                            }
                          }}
                        >
                          <Send size={13} />
                          <span>{isVi ? 'Gửi thẻ thử' : 'Send Test Card'}</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            window.desktopApi.ankiOpenBrowser(`deck:"${ankiCfg.deckName}"`)
                          }
                        >
                          <ExternalLink size={13} />
                          <span>{isVi ? 'Mở trong Anki' : 'Open Anki'}</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  <label className="toggle-row">
                    <input
                      type="checkbox"
                      checked={ankiCfg.includeAudio}
                      onChange={(e) => patchAnki({ includeAudio: e.target.checked })}
                    />
                    <span>
                      {isVi
                        ? 'Tự động đính kèm file phát âm tiếng Nhật (.mp3) vào thẻ Anki'
                        : 'Attach Japanese pronunciation audio (.mp3) via storeMediaFile'}
                    </span>
                  </label>

                  <label className="toggle-row">
                    <input
                      type="checkbox"
                      checked={ankiCfg.autoSyncOnMine}
                      onChange={(e) => patchAnki({ autoSyncOnMine: e.target.checked })}
                    />
                    <span>
                      {isVi
                        ? 'Tự động đẩy sang Anki mỗi khi bấm "+ Deck" lúc đọc sách'
                        : 'Auto-push to external Anki whenever clicking "+ Deck" while reading'}
                    </span>
                  </label>

                  <label className="toggle-row">
                    <input
                      type="checkbox"
                      checked={ankiCfg.allowDuplicate}
                      onChange={(e) => patchAnki({ allowDuplicate: e.target.checked })}
                    />
                    <span>
                      {isVi ? 'Cho phép thêm thẻ trùng trong cùng Deck' : 'Allow duplicate notes in deck'}
                    </span>
                  </label>
                </>
              )}
            </div>
          )}

          {tab === 'appearance' && (
            <div className="settings-stack">
              <div className="setting-row">
                <label>{isVi ? 'Hình nền & Hiệu ứng động giao diện' : 'Custom Background & Ambient Effects'}</label>
                <select
                  className="select-input"
                  value={settings.customBgType}
                  onChange={(e) =>
                    onUpdateSettings({ customBgType: e.target.value as CustomBgType })
                  }
                >
                  <option value="none">{isVi ? 'Mặc định (Không hình nền)' : 'None (Clean Solid Theme)'}</option>
                  <option value="ambient-sakura">
                    {isVi ? '🌸 Hoa Anh Đào rơi (Ambient Animation)' : '🌸 Drifting Sakura Petals (Ambient)'}
                  </option>
                  <option value="ambient-rain">
                    {isVi ? '🌧️ Mưa bên cửa sổ thư viện (Ambient Animation)' : '🌧️ Rainy Library Window (Ambient)'}
                  </option>
                  <option value="ambient-stars">
                    {isVi ? '✨ Bầu trời đêm lấp lánh (Ambient Animation)' : '✨ Starry Night Sky (Ambient)'}
                  </option>
                  {settings.customBgUrl && (
                    <option value={settings.customBgType === 'video' ? 'video' : 'image'}>
                      {isVi ? '🖼️ Hình nền / Video tùy chỉnh đang chọn' : '🖼️ Selected Custom Image/Video'}
                    </option>
                  )}
                </select>
              </div>

              <div className="dict-actions">
                <button type="button" className="btn btn-primary btn-sm" onClick={handlePickBackground}>
                  <ImageIcon size={15} />
                  <span>
                    {isVi
                      ? 'Chọn Ảnh / GIF / Video (.mp4, .webm) làm nền'
                      : 'Upload Image / GIF / Video Wallpaper'}
                  </span>
                </button>
                {settings.customBgType !== 'none' && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onUpdateSettings({ customBgType: 'none', customBgUrl: '' })}
                  >
                    {isVi ? 'Xóa hình nền' : 'Clear Wallpaper'}
                  </button>
                )}
              </div>

              <div className="setting-row">
                <label>
                  {isVi ? 'Độ rõ hình nền (Opacity)' : 'Background Opacity'}:{' '}
                  <strong>{Math.round(settings.customBgOpacity * 100)}%</strong>
                </label>
                <input
                  type="range"
                  min={0.05}
                  max={0.85}
                  step={0.05}
                  value={settings.customBgOpacity}
                  onChange={(e) => onUpdateSettings({ customBgOpacity: Number(e.target.value) })}
                />
              </div>

              <div className="setting-row">
                <label>
                  {isVi ? 'Độ làm mờ nền (Blur)' : 'Background Blur'}:{' '}
                  <strong>{settings.customBgBlur}px</strong>
                </label>
                <input
                  type="range"
                  min={0}
                  max={18}
                  step={1}
                  value={settings.customBgBlur}
                  onChange={(e) => onUpdateSettings({ customBgBlur: Number(e.target.value) })}
                />
              </div>

              <hr className="divider" />

              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={settings.l2dEnabled}
                  onChange={(e) => onUpdateSettings({ l2dEnabled: e.target.checked })}
                />
                <span>
                  <Sparkles size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                  {isVi
                    ? 'Hiển thị nhân vật Live2D / Anime Companion tương tác (nhìn theo chuột & nhép môi khi đọc!)'
                    : 'Show Interactive Live2D / Anime Companion (eye-tracking & audio lip-sync!)'}
                </span>
              </label>

              {settings.l2dEnabled && (
                <>
                  <div className="setting-row">
                    <label>{isVi ? 'Chế độ nhân vật Live2D' : 'Live2D Companion Mode'}</label>
                    <select
                      className="select-input"
                      value={settings.l2dMode}
                      onChange={(e) => onUpdateSettings({ l2dMode: e.target.value as L2dMode })}
                    >
                      <option value="hibiki-l2d">
                        {isVi
                          ? '🌸 Hibiki (Live2D Cubism 3/4 thực thụ — vật lý tóc/áo, biểu cảm & lip-sync RMS)'
                          : '🌸 Hibiki (Native Live2D Cubism 3/4 — Physics, Expressions & RMS Lip-Sync)'}
                      </option>
                      <option value="builtin-sakura">
                        {isVi
                          ? '🎀 Chibi Anime (WebGL ArtMesh 2.5D)'
                          : '🎀 Chibi Anime Companion (WebGL ArtMesh 2.5D)'}
                      </option>
                      <option value="custom-l2d-zip">
                        {isVi
                          ? '📦 Nhân vật Live2D Cubism tùy chỉnh từ file .zip (.model3.json)'
                          : '📦 Custom Live2D Cubism Model from .zip (.model3.json)'}
                      </option>
                      <option value="custom-media">
                        {isVi
                          ? '🎬 Nhân vật động tùy chỉnh (.webm nền trong suốt / .gif / .webp)'
                          : '🎬 Custom Animated Character (.webm alpha / .gif / .webp)'}
                      </option>
                      <option value="custom-html">
                        {isVi
                          ? '✨ Thư mục Live2D HTML tùy chỉnh (chứa index.html)'
                          : '✨ Custom Live2D HTML Folder (index.html)'}
                      </option>
                    </select>
                  </div>

                  <div className="dict-actions">
                    <button type="button" className="btn btn-primary btn-sm" onClick={handlePickL2dZip}>
                      <FolderUp size={14} />
                      <span>
                        {isVi ? 'Import file Live2D .zip (.model3.json)' : 'Import Live2D .zip (.model3.json)'}
                      </span>
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={handlePickL2dMedia}>
                      <FolderUp size={14} />
                      <span>{isVi ? 'Nạp nhân vật .webm / .gif' : 'Upload .webm / .gif'}</span>
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={handlePickL2dFolder}>
                      <FolderUp size={14} />
                      <span>{isVi ? 'Nạp thư mục HTML' : 'Load HTML Folder'}</span>
                    </button>
                  </div>

                  <div className="setting-row">
                    <label>
                      {isVi ? 'Kích thước nhân vật (Scale)' : 'Companion Scale'}:{' '}
                      <strong>{Math.round(settings.l2dScale * 100)}%</strong>
                    </label>
                    <input
                      type="range"
                      min={0.6}
                      max={1.5}
                      step={0.05}
                      value={settings.l2dScale}
                      onChange={(e) => onUpdateSettings({ l2dScale: Number(e.target.value) })}
                    />
                  </div>
                </>
              )}

              {uiMsg && <div className="dict-feedback">{uiMsg}</div>}
            </div>
          )}

          {tab === 'dictionary' && (
            <div className="settings-stack">
              <div className="dict-info-card">
                <div className="dict-info-label">{t('currentDictionary')}</div>
                <div className="dict-info-title">{dictInfo?.title || t('dictLoading')}</div>
                {dictInfo?.loaded && (
                  <div className="dict-info-meta">
                    <span>
                      {t('revisionLabel')}: <strong>{dictInfo.revision}</strong>
                    </span>
                    <span>
                      {t('entriesLabel')}: <strong>{dictInfo.entryCount.toLocaleString()}</strong>
                    </span>
                    <span>
                      {t('patternsLabel')}: <strong>{dictInfo.patternCount.toLocaleString()}</strong>
                    </span>
                  </div>
                )}
              </div>

              <div className="dict-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleImport}
                  disabled={busyDict}
                >
                  <FolderUp size={16} />
                  <span>{busyDict ? t('importingDict') : t('importYomitanZip')}</span>
                </button>
                {dictInfo?.isCustom && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleReset}
                    disabled={busyDict}
                  >
                    <RotateCcw size={16} />
                    <span>{t('resetBundledDict')}</span>
                  </button>
                )}
              </div>

              {dictMsg && <div className="dict-feedback">{dictMsg}</div>}

              <div className="dict-info-card">
                <div className="dict-info-label">{t('vocabDictBundleLabel')}</div>
                <div className="dict-info-title">{vocabDictInfo?.title || t('dictLoading')}</div>
                {vocabDictInfo?.loaded && (
                  <>
                    <div className="dict-info-meta">
                      <span>
                        {t('entriesLabel')}:{' '}
                        <strong>{vocabDictInfo.entryCount.toLocaleString()}</strong>
                      </span>
                      <span>
                        {t('jlptTaggedLabel')}:{' '}
                        <strong>{vocabDictInfo.jlptEntryCount.toLocaleString()}</strong>
                      </span>
                      <span>
                        {t('examplesTaggedLabel')}:{' '}
                        <strong>{vocabDictInfo.exampleWordCount.toLocaleString()}</strong>
                      </span>
                    </div>
                    <ul className="dict-source-list">
                      {vocabDictInfo.sources.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </>
                )}
              </div>

              <hr className="divider" />

              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={settings.hideKnown}
                  onChange={(e) => onUpdateSettings({ hideKnown: e.target.checked })}
                />
                <span>{t('hideKnownLabel')}</span>
              </label>

              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={settings.showBasicParticles}
                  onChange={(e) => onUpdateSettings({ showBasicParticles: e.target.checked })}
                />
                <span>{t('showBasicParticlesLabel')}</span>
              </label>
            </div>
          )}

          {tab === 'translation' && (
            <div className="settings-stack">
              <div className="setting-row">
                <label>{isVi ? 'Ngôn ngữ đích mặc định khi dịch' : 'Default Target Language'}</label>
                <div className="segmented">
                  <button
                    type="button"
                    className={(settings.translationTargetLang || 'vi') === 'vi' ? 'active' : ''}
                    onClick={() => onUpdateSettings({ translationTargetLang: 'vi' })}
                  >
                    🇻🇳 Tiếng Việt
                  </button>
                  <button
                    type="button"
                    className={settings.translationTargetLang === 'en' ? 'active' : ''}
                    onClick={() => onUpdateSettings({ translationTargetLang: 'en' })}
                  >
                    🇬🇧 English
                  </button>
                  <button
                    type="button"
                    className={settings.translationTargetLang === 'both' ? 'active' : ''}
                    onClick={() => onUpdateSettings({ translationTargetLang: 'both' })}
                  >
                    VI + EN
                  </button>
                </div>
              </div>

              <div className="setting-row">
                <label>{t('translationProviderLabel')}</label>
                <select
                  className="select-input"
                  value={settings.translationProvider}
                  onChange={(e) =>
                    onUpdateSettings({ translationProvider: e.target.value as TranslationProvider })
                  }
                >
                  <option value="google">{t('providerGoogle')}</option>
                  <option value="deepl">{t('providerDeepL')}</option>
                  <option value="openai">{t('providerOpenAI')}</option>
                </select>
              </div>

              {settings.translationProvider !== 'google' && (
                <div className="setting-row">
                  <label>{t('apiKeyLabel')}</label>
                  <input
                    type="password"
                    className="select-input"
                    value={settings.translationApiKey || ''}
                    onChange={(e) => onUpdateSettings({ translationApiKey: e.target.value })}
                    placeholder="sk-... / DeepL key..."
                  />
                </div>
              )}

              {settings.translationProvider === 'openai' && (
                <>
                  <div className="setting-row">
                    <label>{t('customEndpointLabel')}</label>
                    <input
                      type="text"
                      className="select-input"
                      value={settings.translationEndpoint || ''}
                      onChange={(e) => onUpdateSettings({ translationEndpoint: e.target.value })}
                      placeholder="https://api.openai.com/v1/chat/completions"
                    />
                  </div>
                  <div className="setting-row">
                    <label>{t('customModelLabel')}</label>
                    <input
                      type="text"
                      className="select-input"
                      value={settings.translationModel || ''}
                      onChange={(e) => onUpdateSettings({ translationModel: e.target.value })}
                      placeholder="gpt-4o-mini"
                    />
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'general' && (
            <div className="settings-stack">
              <div className="setting-row">
                <label>{t('languageLabel')}</label>
                <div className="segmented">
                  <button
                    type="button"
                    className={settings.language === 'vi' ? 'active' : ''}
                    onClick={() => onUpdateSettings({ language: 'vi' })}
                  >
                    Tiếng Việt
                  </button>
                  <button
                    type="button"
                    className={settings.language === 'en' ? 'active' : ''}
                    onClick={() => onUpdateSettings({ language: 'en' })}
                  >
                    English
                  </button>
                </div>
              </div>

              <hr className="divider" />

              <div className="dict-info-card">
                <div className="dict-info-head">
                  <strong>
                    {isVi ? '🚀 Cập nhật ứng dụng (GitHub Releases)' : '🚀 App Updates (GitHub Releases)'}
                  </strong>
                  <span className="pill-badge">
                    v{appVersion || updateInfo?.currentVersion || '1.7.5'}
                  </span>
                </div>
                <p className="muted-note" style={{ margin: '6px 0 10px' }}>
                  {updateInfo?.error
                    ? isVi
                      ? `Không kiểm tra được lúc này (${updateInfo.error}).`
                      : `Could not check for updates right now (${updateInfo.error}).`
                    : updateInfo?.hasUpdate
                      ? isVi
                        ? `🎉 Có bản mới v${updateInfo.latestVersion}! Bấm cập nhật 1-Click để tự tải và cài đè — toàn bộ sách EPUB, tiến độ và thẻ SRS được giữ nguyên 100%.`
                        : `🎉 Version v${updateInfo.latestVersion} is available! Click to download & install in-place — all EPUB books, progress & SRS cards stay intact.`
                      : updateInfo
                        ? isVi
                          ? `✓ Bạn đang sử dụng phiên bản mới nhất (v${updateInfo.currentVersion}).`
                          : `✓ You are running the latest version (v${updateInfo.currentVersion}).`
                        : isVi
                          ? 'Kiểm tra phiên bản mới nhất trực tiếp từ GitHub Releases (dữ liệu cá nhân luôn được giữ nguyên khi cập nhật).'
                          : 'Check GitHub Releases for the latest version (your library & SRS data are always preserved).'}
                </p>

                {updateInstalling && updateProgress && (
                  <div className="settings-update-progress">
                    <div className="app-update-progress-track">
                      <div
                        className="app-update-progress-fill"
                        style={{ width: `${Math.max(4, updateProgress.percent)}%` }}
                      />
                    </div>
                    <span className="muted-note">
                      {updateProgress.phase === 'launching'
                        ? isVi
                          ? 'Đang chạy bộ cài đặt & khởi động lại app...'
                          : 'Launching installer & restarting...'
                        : `${updateProgress.percent}% (${(updateProgress.receivedBytes / 1048576).toFixed(1)} / ${(Math.max(updateProgress.totalBytes, 1) / 1048576).toFixed(1)} MB)`}
                    </span>
                  </div>
                )}

                <div className="dict-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={updateChecking || updateInstalling}
                    onClick={() => onCheckForUpdate?.()}
                  >
                    <RefreshCw size={14} className={updateChecking ? 'spin' : ''} />
                    <span>
                      {updateChecking
                        ? isVi
                          ? 'Đang kiểm tra...'
                          : 'Checking...'
                        : isVi
                          ? 'Kiểm tra cập nhật'
                          : 'Check for Updates'}
                    </span>
                  </button>

                  {updateInfo?.hasUpdate && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={updateInstalling}
                      onClick={() => onInstallUpdate?.()}
                    >
                      <Download size={14} />
                      <span>
                        {updateInstalling
                          ? isVi
                            ? 'Đang tải...'
                            : 'Downloading...'
                          : updateInfo.isPortableRuntime
                            ? isVi
                              ? `Tải Portable v${updateInfo.latestVersion}`
                              : `Download Portable v${updateInfo.latestVersion}`
                            : isVi
                              ? `Cập nhật 1-Click lên v${updateInfo.latestVersion}`
                              : `1-Click Update to v${updateInfo.latestVersion}`}
                      </span>
                    </button>
                  )}

                  {onOpenChangelog && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        onClose();
                        onOpenChangelog();
                      }}
                    >
                      <History size={14} />
                      <span>{isVi ? 'Nhật ký cập nhật' : 'Update Logs'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => window.desktopApi.openReleasePage?.(updateInfo?.releaseUrl)}
                  >
                    <ExternalLink size={14} />
                    <span>GitHub Releases</span>
                  </button>
                </div>
              </div>

              <hr className="divider" />

              <div className="dict-info-card">
                <div className="dict-info-head">
                  <strong>
                    {isVi
                      ? '🔄 Sao lưu & Khôi phục dữ liệu (.json)'
                      : '🔄 Backup & Restore Data (.json)'}
                  </strong>
                </div>
                <p className="muted-note" style={{ margin: '6px 0 10px' }}>
                  {isVi
                    ? 'Xuất/nhập 1 file .json để sao lưu hoặc chuyển toàn bộ thẻ FSRS-5 SRS, lịch sử ôn tập, trạng thái Grammar/Vocab đã học và tiến độ đọc sách sang máy tính khác (gộp thông minh không ghi đè dữ liệu mới).'
                    : 'Export or import a single .json backup to save or transfer FSRS-5 SRS decks/cards/logs, known Grammar/Vocab statuses, and book reading progress across machines (smart merge preserves newest progress).'}
                </p>
                <div className="dict-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busySync}
                    onClick={async () => {
                      setBusySync(true);
                      setSyncMsg(null);
                      try {
                        const out = await window.desktopApi.exportBackupDialog();
                        if (out) {
                          setSyncMsg(
                            isVi
                              ? `Đã xuất file sao lưu thành công: ${out}`
                              : `Backup exported successfully: ${out}`
                          );
                        }
                      } catch (err) {
                        setSyncMsg(err instanceof Error ? err.message : String(err));
                      } finally {
                        setBusySync(false);
                      }
                    }}
                  >
                    <Download size={14} />
                    <span>{isVi ? 'Xuất Backup (.json)' : 'Export Backup (.json)'}</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busySync}
                    onClick={() => backupFileInputRef.current?.click()}
                  >
                    <Upload size={14} />
                    <span>{isVi ? 'Nhập & Gộp Backup (.json)' : 'Import & Merge (.json)'}</span>
                  </button>

                  <input
                    ref={backupFileInputRef}
                    type="file"
                    accept=".json,application/json"
                    style={{ display: 'none' }}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      setBusySync(true);
                      setSyncMsg(null);
                      try {
                        const text = await file.text();
                        const res = await window.desktopApi.importBackupJson(text);
                        setSyncMsg(
                          isVi
                            ? `Đồng bộ xong! +${res.addedCards} thẻ mới, cập nhật ${res.updatedCards} thẻ, +${res.addedLogs} lượt ôn, +${res.mergedGrammar} grammar, +${res.mergedVocab} vocab, ${res.updatedBooks} sách.`
                            : `Synced! +${res.addedCards} cards, ${res.updatedCards} updated, +${res.addedLogs} logs, +${res.mergedGrammar} grammar, +${res.mergedVocab} vocab, ${res.updatedBooks} books.`
                        );
                        onBackupImported?.();
                      } catch (err) {
                        setSyncMsg(err instanceof Error ? err.message : String(err));
                      } finally {
                        setBusySync(false);
                      }
                    }}
                  />
                </div>
                {syncMsg && <div className="dict-msg" style={{ marginTop: 8 }}>{syncMsg}</div>}
              </div>

              <div className="shortcuts-box">
                <p>{t('keyboardHints')}</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
