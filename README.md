# Ttsu Grammar Reader (`EpubReader_EnchancedVersion`)

An **offline-first Japanese EPUB Reader & Immersion Learning Suite** for **Windows Desktop (Electron)** and **Android (Capacitor Material 3)** — inspired by [ッツ Ebook Reader (`reader.ttsu.app`)](https://reader.ttsu.app/) and [Fushi (`fushi.moe`)](https://fushi.moe/).

Read Japanese EPUB novels in vertical or horizontal layout with **page-level offline grammar analysis**, **JLPT vocabulary filtering**, **Yomitan-style instant lookup with real Tatoeba examples**, **Vietnamese & English translation**, **Japanese neural pronunciation with Stop control**, **FSRS-5 SRS flashcards**, and an interactive **Live2D Cubism 3/4 companion** with real-time RMS audio lip-sync.

---

## Key Features

### 1. Offline Page-Level Japanese Grammar Analysis & Quizzes
- Powered by **[Bee's Ultimate Grammar Dictionary](https://github.com/bee-san/bees-ultimate-grammar-dictionary)** (17+ grammar references: DoJG, HJGP, NINJAL, IMABI, Bunpro, etc.) + **Kuromoji** morphological analyzer + Japanese conjugation/colloquial deinflector (`〜ちゃう`, `〜なきゃ`, `〜てる`, `〜ざるを得ない`...).
- Automatically scans **every visible page** (~10–25 ms), highlights grammar patterns non-destructively inside the EPUB, groups & filters by **JLPT (`N1`–`N5`)** and mastery status (`Known / Learning / Saved`), and supports importing any custom **Yomitan `.zip`** dictionary.
- **Instant Grammar Recall Quizzes** right inside each grammar entry (Context Cloze MCQ, Meaning Recall, Active Typed Recall).

### 2. Offline JLPT Vocabulary Suite & Yomitan-Style Lookup
- Bundled offline dataset (`resources/dictionaries/vocab-bundle.json.gz`, 10.3 MB) combining:
  - **219,329** JMdict entries + **28,932** words with real bilingual **Tatoeba** example sentences
  - **8,589** **JLPT N5–N1** tags
  - **242,145** **Kanjium Pitch Accent** downstep entries
  - **10,384** **KANJIDIC2** Kanji breakdowns (On/Kun, meanings, strokes, JLPT)
- **Windows Desktop**: Hold **`Shift` + Hover** over any Japanese word for instant deinflected lookup, pitch accent, real example sentences, audio playback, and 1-click SRS mining.
- **Android Mobile (Fushi Material 3 UX)**: Full-screen EPUB reading with **swipe/tap-edge paging**, **One-Tap Word Lookup** opening a draggable **Material 3 Bottom Sheet** (Peek / Expanded detents), plus a **Page Analysis Bottom Sheet** (`Grammar/Quiz | Vocab JLPT | Translate VI/EN`) and Bottom Navigation Bar.

### 3. Vietnamese, English & Bilingual Translation
- Translate individual paragraphs, highlighted text selections, or the entire visible page into **Vietnamese (`VI`)**, **English (`EN`)**, or **Bilingual (`VI + EN`)** with separate offline disk/IndexedDB caches.
- Free built-in **Google Translate** (no API key required, zero-CORS via `CapacitorHttp` on Android) + optional **DeepL** and **OpenAI / Ollama** providers.

### 4. Japanese Pronunciation Audio + Instant Stop Control (`⏹`)
- Multiple Japanese voice options: **Anime-tuned Female Neural (`ja-JP-NanamiNeural`)**, **JapanesePod101 native word studio clips**, local **VOICEVOX**, Google JA TTS, and offline Web Speech fallback with audio caching.
- **Instant Stop Control (`⏹`)**: Every audio button toggles dynamically (`🔊 → ⏳ → ⏹`), accompanied by a floating **Mini Audio Control Bar** so you can stop playback or cancel in-flight synthesis anytime from any screen.

### 5. FSRS-5 Immersion SRS Deck & Cross-Device Sync
- True **19-weight FSRS-5 DSR scheduler** (Difficulty, Stability, Retrievability) with **Sentence / Cloze / Word** card modes, **Leech detection**, **True Retention (7d / 30d / All)**, **60-day Heatmap**, **14-day Forecast**, full deck/card editing, bulk permanent deletion, and **Anki TSV export**.
- **1-Click Backup & Restore (`.json`)**: Smart-merge sync for FSRS-5 decks/cards/logs, known Grammar/Vocab statuses, and EPUB reading progress between **Windows Desktop ↔ Android**.

### 6. Custom Background & Interactive Live2D Cubism 3/4 Companion
- Supports custom Image/GIF/Video wallpapers and built-in Ambient animations (Sakura petals, Rain, Starry Night).
- Built-in **Hibiki (Live2D Cubism 3/4)** & **Chibi WebGL ArtMesh 2.5D** companion with **zero-delay 60fps Web Audio RMS lip-sync**, pointer eye-tracking, expressions, and custom `.zip` Live2D import on Desktop.
- **Context-aware on Android**: Displays full interactive Live2D on Library, SRS Deck, and Quiz screens, and auto-collapses into a compact avatar pill during EPUB reading so text is never obstructed.

---

## Architecture

```mermaid
flowchart TB
    UI["React + TypeScript Shared UI<br/>(Windows Desktop Split-View ↔ Android Fushi Material 3)"]
    Bridge["Platform API Bridge (src/platform/apiBridge.ts)"]

    UI --> Bridge
    Bridge -->|"Windows (Electron)"| Electron["Electron IPC + Node Worker<br/>(fs + msedge-tts + Kuromoji)"]
    Bridge -->|"Android (Capacitor)"| Cap["Capacitor Runtime + Web Worker<br/>(IndexedDB + CapacitorHttp + Browser Kuromoji)"]

    Electron --> Core["Shared Pure-TS Core Engines<br/>(yomitanCore, grammarEngineCore, vocabEngineCore, deinflector, fsrs)"]
    Cap --> Core
```

---

## Getting Started (Build from Source)

### Prerequisites
- **Node.js 20+** & **npm 10+**
- *(Optional for Android `.apk`)* **JDK 21** + **Android SDK** (Platform 37 / Build-Tools 37)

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

### 4. Build Android `.apk` (100% Offline Bundled)
```bash
npm run build:android-web   # Builds Vite + stages offline dictionaries/Kuromoji/Live2D + syncs Capacitor
cd android
./gradlew assembleDebug     # Output: android/app/build/outputs/apk/debug/app-debug.apk
```

---

## License & Third-Party Notices

- Source code is licensed under the **[MIT License](LICENSE)**.
- Third-party dictionaries, linguistic datasets, and Live2D Cubism sample assets are subject to their respective licenses — see **[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)** for full details.
