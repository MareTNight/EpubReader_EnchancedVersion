# Ttsu Grammar Reader (`EpubReader_EnchancedVersion`)

An **offline-first Japanese EPUB Reader & Immersion Learning Desktop App** for **Windows (Electron + React + TypeScript)** — inspired by [ッツ Ebook Reader (`reader.ttsu.app`)](https://reader.ttsu.app/) and **Bunpro**.

Read Japanese EPUB novels in vertical or horizontal layout with **Bunpro-style JLPT N5–N1 grammar explanations & library**, **page-level offline grammar & JLPT vocab analysis**, **Yomitan-style Shift+Hover lookup with real Tatoeba examples**, **Vietnamese & English batched translation**, **Japanese neural pronunciation with Stop control**, **FSRS-6 SRS Deck + AnkiConnect v6**, **5 offline Immersion Mini-Games (including Bunpro Cloze Drill)**, and an interactive **Live2D Cubism 3/4 companion** with real-time RMS lip-sync.

---

## ⚡ Quick Download for Windows (1-Click Setup — No Coding Needed!)

> **[⬇️ Download Latest Windows Installer (`Ttsu-Grammar-Reader-Setup.exe`)](https://github.com/MareTNight/EpubReader_EnchancedVersion/releases/latest)**

1. Open the **[Releases page](https://github.com/MareTNight/EpubReader_EnchancedVersion/releases/latest)** and download **`Ttsu-Grammar-Reader-Setup-x.x.x.exe`** (recommended — fastest launch, auto-creates Desktop & Start Menu shortcuts, 1-click install with no admin prompt).
   - Prefer no installation? Download **`Ttsu-Grammar-Reader-Portable-x.x.x.exe`** instead.
2. Double-click the `.exe` — **everything is pre-bundled 100% offline** (Bee's 17-source Ultimate Grammar Dictionary with Bunpro + DoJG, 219k JMdict + Tatoeba + Kanjium Pitch + KANJIDIC2, Kuromoji, Live2D Hibiki, and sample EPUB).
3. *(If Windows Defender SmartScreen appears on first launch because this is an unsigned free open-source build, click **More info → Run anyway**.)*

---

## Key Features

### 1. Bunpro-Style JLPT N5–N1 Grammar Library & Page Analysis
- Powered by **[Bee's Ultimate Grammar Dictionary](https://github.com/bee-san/bees-ultimate-grammar-dictionary)** (17 references including **Bunpro Grammar Reference**, **DoJG**, **AIUEO JLPT**, **くらべてわかる**, **IMABI**, **NINJAL**) + **Kuromoji** morphological analyzer + Japanese conjugation/colloquial deinflector (`〜ちゃう`, `〜なきゃ`, `〜てる`, `〜ざるを得ない`...).
- **Bunpro-Grade Explanation Cards**: Core Meaning, Structure/Formation rules, About & Usage Nuance, Caution/Restrictions & Nuance Comparison callouts, interactive Example Sentences (Kuromoji Ruby Furigana toggle, audio, hide/show translation, 1-click `+ Deck` / `+ Anki`), Related Grammar chips, and **1-tap cached Vietnamese translation**.
- **Dedicated JLPT N5–N1 Grammar Library**: Track `% Mastery` across N5–N1, filter by study status or `Bunpro Core`, and launch straight into **Bunpro Cloze Drill**.
- Automatically scans **every visible EPUB page** (~10–25 ms), highlights grammar non-destructively, and syncs study status (`Known / Learning / Saved`) everywhere.

### 2. Offline JLPT Vocabulary Suite & Yomitan-Style Shift+Hover Lookup
- Bundled offline dataset (`resources/dictionaries/vocab-bundle.json.gz`, 10.3 MB) combining:
  - **219,329** JMdict entries + **28,932** words with real bilingual **Tatoeba** example sentences
  - **8,589** **JLPT N5–N1** tags
  - **242,145** **Kanjium Pitch Accent** downstep entries
  - **10,384** **KANJIDIC2** Kanji breakdowns (On/Kun, meanings, strokes, JLPT)
- **KanjiVG Stroke Order, Trace Pad & Visual Recognition (`6,587` Kanji + Kana offline)**: Click **`Viết`** or any Kanji chip to watch animated stroke order with stroke numbers & speed controls, practice tracing with mouse/stylus, inspect **Sino-Vietnamese (Âm Hán Việt)** & Kangxi radicals, and compare **visually confusable Kanji** (`待 vs 持 vs 特 vs 時`).
- **Pinned `Shift + Click` Lookup Window**: Drag & resize your lookup window once — it stays pinned in place and swaps words smoothly in-place on `Shift + Click` without ever jumping over your reading text (1-click toggle for `Shift + Hover` or Float mode).

### 3. Immersion Arcade — 6 Offline Mini-Games
- **🎓 Bunpro Cloze Drill (JLPT N5–N1)**: Authentic fill-in-the-blank Japanese sentences from Bunpro & DoJG (`［　　　］`), supporting **live Romaji→Hiragana IME typing** + **4-Choice mode**, **Ghost Retry** for missed items, **Bunpro Orange "Almost there!" near-miss feedback**, live **Kuromoji Furigana**, inline **Formula & Breakdown drawer**, and 1-click sync to JLPT Mastery / SRS Deck / Anki.
- **🔧 Conjugation & Formula Connect Drill**: Practice connecting high-frequency useful words (`食べる`, `行く`, `静か`, `雨`...) into JLPT N5–N1 formulas with smart learner-trap distractors and step-by-step explanations.
- **⚔️ Kanji Reading Blitz**: Falling Kanji reading speed challenge (live Romaji→Hiragana or 4-Choice).
- **🎵 Pitch Accent Dojo**: Tokyo pitch accent ear-training with visual mora curves (`Heiban / Atamadaka / Nakadaka / Odaka`).
- **🧩 Sentence Scramble**: Kuromoji-chunked Japanese sentence builder with audio replay.
- **⚡ Grammar Sniper (60s)**: High-speed JLPT grammar recognition drill with `1–4` hotkeys.

### 4. Vietnamese, English & Bilingual Translation
- Translate individual paragraphs, highlighted selections, or the full visible page into **Vietnamese (`VI`)**, **English (`EN`)**, or **Bilingual (`VI + EN`)** using batched requests (preventing Google rate-limits) with offline disk caching.
- Free built-in **Google Translate** (no API key required) + optional **DeepL** and **OpenAI / Ollama** providers.

### 5. Japanese Pronunciation Audio + Instant Stop Control (`⏹`)
- Multiple Japanese voice options: **Anime-tuned Female Neural (`ja-JP-NanamiNeural`)**, **JapanesePod101 native word studio clips**, local **VOICEVOX**, Google JA TTS, offline Windows **SAPI5**, and Web Speech fallback with offline audio caching.
- **Instant Stop Control (`⏹`)**: Every audio button toggles dynamically (`🔊 → ⏳ → ⏹`) with a floating **Mini Audio Control Bar**.

### 6. FSRS-6 Immersion SRS Deck & External AnkiConnect v6 Bridge
- Official **21-parameter FSRS-6 DSR scheduler** (Anki 25.07+ compatible) with **True Retention**, **PassFail 2**, **Undo (`Ctrl+Z`)**, **Bury (`B`)**, **60-day Heatmap**, **14-day Forecast**, full deck/card editor, and native **`.apkg` export**.
- **AnkiConnect v6 Direct Push**: 1-click add to your external **Anki Desktop** using a sleek Core10k-inspired dark serif template with Kuromoji Furigana and separate **Word + Sentence audio** buttons.
- **1-Click Backup & Restore (`.json`)**: Smart-merge backup/restore across devices.

### 7. Custom Background & Interactive Live2D Cubism 3/4 Companion
- Custom Image/GIF/Video wallpapers and built-in Ambient animations (Sakura petals, Rain, Starry Night).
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
npm test          # Run Vitest suite
npm run build     # Build frontend + Electron TypeScript
```

### 3. Package Windows 1-Click Setup & Portable `.exe`
```bash
npm run dist:setup  # Fast: builds 1-click NSIS installer only
npm run dist:win    # Full: builds NSIS Setup + Portable + win-unpacked
# Outputs:
# - release/Ttsu-Grammar-Reader-Setup-1.3.0.exe
# - release/Ttsu-Grammar-Reader-Portable-1.3.0.exe
# - release/win-unpacked/Ttsu Grammar Reader.exe
```

---

## License & Third-Party Notices

- Source code is licensed under the **[MIT License](LICENSE)**.
- Third-party dictionaries, linguistic datasets, and Live2D Cubism sample assets are subject to their respective licenses — see **[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)** for full details.
