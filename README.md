# Ttsu Grammar Reader (`EpubReader_EnchancedVersion`)

An **offline-first Japanese EPUB Reader & Immersion Learning Desktop App** for **Windows (Electron + React + TypeScript)** — inspired by [ッツ Ebook Reader (`reader.ttsu.app`)](https://reader.ttsu.app/).

Read Japanese EPUB novels in vertical or horizontal layout with **page-level offline grammar analysis**, **JLPT vocabulary filtering**, **Yomitan-style Shift+Hover lookup with real Tatoeba examples**, **Vietnamese & English translation**, **Japanese neural pronunciation with Stop control**, **FSRS-5 SRS flashcards**, and an interactive **Live2D Cubism 3/4 companion** with real-time RMS audio lip-sync.

---

## Key Features

### 1. Offline Page-Level Japanese Grammar Analysis & Quizzes
- Powered by **[Bee's Ultimate Grammar Dictionary](https://github.com/bee-san/bees-ultimate-grammar-dictionary)** (17+ grammar references: DoJG, HJGP, NINJAL, IMABI, Bunpro, etc.) + **Kuromoji** morphological analyzer + Japanese conjugation/colloquial deinflector (`〜ちゃう`, `〜なきゃ`, `〜てる`, `〜ざるを得ない`...).
- Automatically scans **every visible page** (~10–25 ms), highlights grammar patterns non-destructively inside the EPUB, groups & filters by **JLPT (`N1`–`N5`)** and mastery status (`Known / Learning / Saved`), and supports importing any custom **Yomitan `.zip`** dictionary.
- **Instant Grammar Recall Quizzes** right inside each grammar entry (Context Cloze MCQ, Meaning Recall, Active Typed Recall).

### 2. Offline JLPT Vocabulary Suite & Yomitan-Style Shift+Hover Lookup
- Bundled offline dataset (`resources/dictionaries/vocab-bundle.json.gz`, 10.3 MB) combining:
  - **219,329** JMdict entries + **28,932** words with real bilingual **Tatoeba** example sentences
  - **8,589** **JLPT N5–N1** tags
  - **242,145** **Kanjium Pitch Accent** downstep entries
  - **10,384** **KANJIDIC2** Kanji breakdowns (On/Kun, meanings, strokes, JLPT)
- Hold **`Shift` + Hover** over any Japanese word for instant deinflected lookup, pitch accent, real example sentences, audio playback, and 1-click SRS mining — with **8-direction drag-to-resize & drag-to-move** (remembers your preferred size).

### 3. Vietnamese, English & Bilingual Translation
- Translate individual paragraphs, highlighted text selections, or the entire visible page into **Vietnamese (`VI`)**, **English (`EN`)**, or **Bilingual (`VI + EN`)** with separate offline disk caches.
- Free built-in **Google Translate** (no API key required) + optional **DeepL** and **OpenAI / Ollama** providers.

### 4. Japanese Pronunciation Audio + Instant Stop Control (`⏹`)
- Multiple Japanese voice options: **Anime-tuned Female Neural (`ja-JP-NanamiNeural`)**, **JapanesePod101 native word studio clips**, local **VOICEVOX**, Google JA TTS, and Web Speech fallback with offline audio caching.
- **Instant Stop Control (`⏹`)**: Every audio button toggles dynamically (`🔊 → ⏳ → ⏹`), accompanied by a floating **Mini Audio Control Bar** so you can stop playback or cancel in-flight synthesis anytime from any screen.

### 5. FSRS-6 Immersion SRS Deck (Anki 25.07+ Compatible) & Native `.apkg` Export
- Official **21-parameter FSRS-6 DSR scheduler** (Difficulty, Stability, Retrievability with personalizable decay `w20` & same-day damping `w17–w19`) supporting custom 21-weight paste from Anki Deck Options, **Undo (`Ctrl+Z`)**, **Bury (`B`)**, **Sentence / Cloze / Word** card modes, **Leech detection**, **True Retention (7d / 30d / All)**, **60-day Heatmap**, **14-day Forecast**, full deck/card editing, and bulk permanent deletion.
- **Native Anki `.apkg` Export (High-Retention Layout)** + **Anki TSV**: Exports ready-to-import `.apkg` packages with custom "Ttsu Immersion Pro" card templates (Active-Recall Front, color-coded Pitch Accent mora contours, Vietnamese & English translations, Tatoeba examples, dark/light CSS, and auto-bundled Japanese audio).
- **1-Click Backup & Restore (`.json`)**: Smart-merge backup/restore for FSRS-6 decks/cards/logs, known Grammar/Vocab statuses, and EPUB reading progress.

### 6. Custom Background & Interactive Live2D Cubism 3/4 Companion
- Supports custom Image/GIF/Video wallpapers and built-in Ambient animations (Sakura petals, Rain, Starry Night).
- Built-in **Hibiki (Live2D Cubism 3/4)** & **Chibi WebGL ArtMesh 2.5D** companion with **zero-delay 60fps Web Audio RMS lip-sync**, pointer eye-tracking, expressions, and custom `.zip` Live2D import.

---

## Getting Started (Build from Source)

### Prerequisites
- **Node.js 20+** & **npm 10+**

### 1. Install & Fetch Bee's Grammar Dictionary
```bash
git clone https://github.com/MareTNight/EpubReader_EnchancedVersion.git
cd EpubReader_EnchancedVersion
npm install
npm run download-dict    # Downloads Bee's Ultimate Grammar Dictionary (~35 MB)
```
*(The 219k JMdict/Tatoeba/JLPT/Pitch/KANJIDIC2 offline bundle is already included in `resources/dictionaries/vocab-bundle.json.gz`.)*

### 2. Run in Development / Run Tests
```bash
npm run dev       # Launch Vite + Electron desktop app in dev mode
npm test          # Run Vitest suite (Grammar, Vocab JLPT, Translation, FSRS-5, Backup Sync)
npm run build     # Build frontend + Electron TypeScript
```

### 3. Package Windows `.exe`
```bash
npm run dist:win
# Outputs:
# - release/win-unpacked/Ttsu Grammar Reader.exe
# - release/Ttsu-Grammar-Reader-Portable-1.0.0.exe
```

---

## License & Third-Party Notices

- Source code is licensed under the **[MIT License](LICENSE)**.
- Third-party dictionaries, linguistic datasets, and Live2D Cubism sample assets are subject to their respective licenses — see **[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)** for full details.
