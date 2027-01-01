<div align="center">

# 文 Ttsu Grammar Reader

### Offline-First Japanese EPUB Reader, Anime & Video Studio (`asbplayer`), Visual Novel Texthooker & Offline Jisho Pro Dictionary for Windows

*Inspired by [ッツ Ebook Reader](https://reader.ttsu.app/), [asbplayer](https://app.asbplayer.dev/), [Jisho.org](https://jisho.org/), [Bunpro](https://bunpro.jp/) & [TheMoeWay VN Guide (`learnjapanese.moe`)](https://learnjapanese.moe/vn/) — built with Electron, React & TypeScript*

[![GitHub Release](https://img.shields.io/github/v/release/MareTNight/EpubReader_EnchancedVersion?style=for-the-badge&color=14b8a6&label=Download%20Windows)](https://github.com/MareTNight/EpubReader_EnchancedVersion/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-0ea5e9?style=for-the-badge&logo=windows)](https://github.com/MareTNight/EpubReader_EnchancedVersion/releases/latest)
[![Offline Dictionaries](https://img.shields.io/badge/Offline%20Data-219k%20JMdict%20%E2%80%A2%206.5k%20KanjiVG-6366f1?style=for-the-badge)](#pre-bundled-offline-datasets)
[![SRS](https://img.shields.io/badge/SRS-FSRS--6%20%2B%20AnkiConnect-f59e0b?style=for-the-badge)](#4-fsrs-6-immersion-srs-deck--ankiconnect-v6)
[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e?style=for-the-badge)](LICENSE)

[**⚡ 1-Click Windows Download**](#-quick-download-for-windows-1-click-setup) • [**📸 Visual Showcase**](#-visual-feature-showcase) • [**📚 Offline Datasets**](#-pre-bundled-offline-datasets) • [**⌨️ Shortcuts**](#️-reader-shortcuts) • [**🛠️ Build from Source**](#️-build-from-source)

<br />

<img src="docs/screenshots/01-reader-kanji-studio.png" alt="Ttsu Grammar Reader — Japanese EPUB Reader with Pinned Shift+Click Lookup and KanjiVG Stroke Order Studio" width="100%" />

*Read Japanese EPUB novels with automatic JLPT grammar highlights, a pinned `Shift + Click` dictionary window that never blocks your text, and an interactive KanjiVG stroke-order, Hán Việt & confusable-Kanji studio — 100% offline.*

</div>

---

## ⚡ Quick Download for Windows (1-Click Setup)

> **[⬇️ Download Latest Windows Installer (`Ttsu-Grammar-Reader-Setup.exe`)](https://github.com/MareTNight/EpubReader_EnchancedVersion/releases/latest)**

1. Open the **[Releases page](https://github.com/MareTNight/EpubReader_EnchancedVersion/releases/latest)** and download **`Ttsu-Grammar-Reader-Setup-x.x.x.exe`** *(recommended — 1-click install, no admin prompt, auto-creates Desktop & Start Menu shortcuts, fastest launch)*.
   - Prefer zero installation? Download **`Ttsu-Grammar-Reader-Portable-x.x.x.exe`** instead.
2. Double-click the `.exe` — **all dictionaries & sample EPUB are pre-bundled 100% offline** (no API keys or manual dictionary imports required).
3. **Built-in 1-Click In-App Updates**: From `v1.4.2` onward, the app automatically checks GitHub Releases on launch (and anytime via **Settings → General → Check for Updates**) and lets you download & install updates in 1 click while preserving 100% of your EPUB library, reading progress, and SRS deck.
4. *(If Windows Defender SmartScreen appears on first launch because this is an unsigned free open-source build, click **More info → Run anyway**.)*

---

## 📸 Visual Feature Showcase

### 1. EPUB Reader, Pinned `Shift + Click` Lookup & KanjiVG Stroke Studio

- **Vertical (`縦書き`) & Horizontal (`横書き`) Reading**: Smooth paginated EPUB layout with Ruby Furigana toggle, JLPT color-coded highlights, `Ctrl + Scroll` zoom for both reading pane & sidebar, and a clutter-free footer with a dedicated **`?`** Shortcuts Guide.
- **Pinned `Shift + Click` Lookup Window**: Drag & resize the lookup panel once — it stays pinned in place and swaps word entries seamlessly on `Shift + Click` without ever jumping over the sentence you're reading *(1-click toggle for `Shift + Hover` or Float mode)*.
- **KanjiVG Stroke Order & Recognition Studio (`6,587` Kanji + Kana offline)**:
  - **Animated stroke-order player** with stroke numbers, step controls (`◀` / `▶`), and speed controls (`0.6x` / `1x` / `1.6x`).
  - **Interactive Trace Practice Canvas** with faint guide toggle, undo & clear.
  - **Visual Recognition Breakdown**: **Sino-Vietnamese (`Âm Hán Việt`)** including Japanese Shinjitai readings (`図 → ĐỒ`, `学 → HỌC`), Kangxi radical & component decomposition, and clickable **visually confusable Kanji peers** (`待` vs `持 / 特 / 時 / 侍`) highlighting the exact differing radical.

---

### 2. Bunpro-Grade JLPT N5–N1 Grammar Breakdown, Visual Formulas & Collocations

<img src="docs/screenshots/02-bunpro-grammar-formulas.png" alt="Bunpro-style JLPT Grammar Analysis with Color-Coded Visual Formula Decoder and Useful Collocations" width="100%" />

- **Page-Level Offline Grammar Engine (~10–25 ms/page)**: Powered by **[Bee's Ultimate Grammar Dictionary](https://github.com/bee-san/bees-ultimate-grammar-dictionary)** (17 sources including **Bunpro Grammar**, **DoJG**, **AIUEO JLPT**, **くらべてわかる**, **IMABI**, **NINJAL**) + **Kuromoji** morphological analyzer + colloquial deinflector (`〜ちゃう`, `〜なきゃ`, `〜てる`, `〜ざるを得ない`...).
- **Color-Coded Visual Formula Decoder**: Automatically decodes cryptic grammar notation (`［い］Adjective［い̶］`, `［る1］Verb`, `V-masu stem`, `普通形`...) into color-coded badges with concrete examples and an expandable **Quick Conjugation Guide**.
- **Useful Collocations Extractor**: Automatically pulls high-frequency companion words from authentic example sentences (with audio & 1-click `Write` Kanji studio).
- **1-Tap Vietnamese Translation & Dedicated JLPT N5–N1 Library**: Track `% Mastery` across N5–N1, filter by `Bunpro Core` or study status, and launch straight into drills.

---

### 3. Immersion Arcade — 6 Offline Japanese Learning Mini-Games

<img src="docs/screenshots/06-immersion-arcade-hub.png" alt="Immersion Arcade Hub — 6 Offline Japanese Learning Mini-Games" width="100%" />

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/03-bunpro-cloze-drill.png" alt="Bunpro Cloze Drill with live Kuromoji Furigana and Ghost Retry" width="100%" />
      <br />
      <b>🎓 Bunpro Cloze Drill (N5–N1)</b><br />
      <sub>Fill-in-the-blank real Japanese sentences with live Romaji→Hiragana IME or 4-Choice, <b>Ghost Retry</b>, <b>Bunpro Orange near-miss hints</b>, live Kuromoji Furigana & inline Formula drawer.</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/04-conjugation-connect-drill.png" alt="Conjugation and Formula Connect Drill with JLPT formula hints and learner-trap distractors" width="100%" />
      <br />
      <b>🔧 Conjugation & Formula Connect Drill</b><br />
      <sub>Practice connecting high-frequency words (<code>食べる</code>, <code>行く</code>, <code>静か</code>, <code>雨</code>...) directly into JLPT N5–N1 formulas with smart learner-trap distractors & step-by-step explanations.</sub>
    </td>
  </tr>
</table>

Plus 4 additional offline arcade modes:
- **⚔️ Kanji Reading Blitz** — Falling Kanji reading speed challenge with live Romaji→Hiragana IME.
- **🎵 Pitch Accent Dojo** — Tokyo pitch accent ear-training with visual mora curves (`Heiban / Atamadaka / Nakadaka / Odaka`).
- **🧩 Sentence Scramble** — Kuromoji-chunked Light Novel / Tatoeba sentence builder with audio.
- **⚡ Grammar Sniper (60s)** — Rapid-fire JLPT grammar discrimination with `1–4` hotkeys.

---

### 4. FSRS-6 Immersion SRS Deck & AnkiConnect v6

<img src="docs/screenshots/05-srs-fsrs6-deck.png" alt="FSRS-6 Immersion SRS Deck Review Screen with Dual Audio, Pitch Accent, and AnkiConnect Push" width="100%" />

- **21-Parameter FSRS-6 Scheduler** (Anki 25.07+ compatible) with **True Retention**, **PassFail 2**, **Undo (`Ctrl+Z`)**, **Bury (`B`)**, **60-day Heatmap**, **14-day Forecast**, full card/deck editor, and native **`.apkg` export**.
- **External Anki Desktop Bridge (AnkiConnect v6)**: 1-click `+ Anki` directly from the reader or lookup popup using a sleek Core10k-inspired dark serif note template with Kuromoji Furigana and **separate Word + Sentence audio buttons**.
- **Cross-Device `.json` Backup & Restore**: Smart-merge your SRS cards, JLPT grammar progress, and reading positions cleanly.

---

### 5. 🎮 Visual Novel Texthooker Studio (`learnjapanese.moe` Workflow — Zero Browser!)

<img src="docs/screenshots/07-vn-texthooker-studio.png" alt="Visual Novel Texthooker Studio — Direct TextractorCLI + WebSocket 6677 + Live Furigana + 1-Click Lookup & Bunpro Grammar" width="100%" />

Play Japanese Visual Novels directly alongside **Ttsu Grammar Reader** — no Chrome browser, no Manifest V3 clipboard extensions, and no external texthooker web page needed:
- **3 Seamless Connection Modes**:
  1. **🔌 Built-in WebSocket Receiver (`ws://127.0.0.1:6677` & `9001`)**: Native compatibility with **`textractor_websocket`** *(both `x86` & `x64` DLLs bundled with a **1-click installer** into your Textractor folder!)*, **LunaTranslator**, **Agent**, **TextractorSender**, and **OCR** tools.
  2. **🎯 Direct In-App Game Hooker (`TextractorCLI.exe`)**: Pick any running Visual Novel window directly inside the app (auto-detects `x86` vs `x64`), attach cleanly in the background, select the auto-ranked Japanese dialogue thread, and inject custom Hook Codes (`HS...`) without opening an external Textractor GUI.
  3. **📋 Native Electron Clipboard Watcher**: OS-level fallback with automatic Japanese filtering & duplicate suppression.
- **Full Ttsu Learning Power on Every Live VN Line**:
  - **1-Click** (or `Shift + Click` / `Shift + Hover`) instant lookup in your pinned popup (**219k JMdict**, Pitch Accent, Tatoeba & **KanjiVG Stroke Order + Hán Việt Studio**).
  - Live **Kuromoji Ruby Furigana**, **Bunpro JLPT Grammar & Vocab analysis** on the active line, optional **Auto-Translate (VI/EN)**, and **1-click `+ Deck` / `+ Anki`** *(with optional automatic VN window screenshot capture replacing ShareX!)*.
- **Reading Stats, Cleaners & Single-Monitor Overlay**: Live character/line counter, reading speed (`chars/hr`), **AFK auto-pause timer**, repeated-char/phrase & custom **Regex cleaners**, per-game session history (`.txt` export), **📌 Always-on-Top**, and **🪟 Mini-Overlay** mode.

---

### 6. 📖 Offline Jisho Pro Dictionary (`Ctrl + K` Everywhere — `#kanji`, Multi-Radical Picker & Hán Việt)

<img src="docs/screenshots/08-offline-jisho-dictionary.png" alt="Offline Jisho Pro Dictionary — 心配 #kanji breakdown with inline KanjiVG stroke animation, Sino-Vietnamese Hán Việt, Multi-Radical Picker, Compounds & Confusable Kanji" width="100%" />

Inspired by **[Jisho.org](https://jisho.org/)** and supercharged **100% offline** across all bundled datasets — press **`Ctrl + K`** from any screen (Library, EPUB Reader, or VN Texthooker) to open instantly without losing your reading position:
- **Jisho Hashtags & Wildcards**: Full support for `#kanji`, `#words`, `#sentences`, `#grammar`, `#common`, `#jlpt-n5`..`#jlpt-n1`, `#verb` / `#adj` / `#noun`, `#strokes:4`, and `*` / `?` wildcards (e.g. `心配 #kanji`, `*する #verb #jlpt-n4`).
- **Signature `#kanji` Deep Breakdown Cards**: Searching `心配 #kanji` decomposes every Kanji (`心`, `配`) with an **inline KanjiVG animated stroke-order & trace-practice canvas**, **Sino-Vietnamese (`Âm Hán Việt`)**, clickable On/Kun readings, Kangxi radical & structural parts, **Common Compound Words** from 219k JMdict, and **visually confusable Kanji peers**.
- **Interactive Multi-Radical Picker (`Bộ thủ`)**: Narrow down unknown Kanji by selecting 1+ radicals grouped by stroke count (1–17) — automatically dims impossible co-occurring radicals live (e.g. `酉` + `己` → `配`).
- **Exclusive Sino-Vietnamese (`Hán Việt`) & Live Romaji Search**: Search directly by Vietnamese Hán Việt (`tâm phối` → surfaces `心配` + `心` & `配`), Romaji (`shinpai` → `しんぱい`), Kana, Kanji, or English — with visual **Tokyo Pitch Accent contours**, audio pronunciation, 1-click Vietnamese translation, and 1-click `+ Deck` / `+ Anki`.

---

### 7. 🎬 Anime & Video Immersion Studio (`asbplayer`-grade + Built-in Kitsunekko Subtitles)

<img src="docs/screenshots/09-anime-video-studio.png" alt="Anime & Video Immersion Studio — Embedded Web Anime Player, Built-in Kitsunekko Japanese Subtitle Explorer, Video-Locked Furigana Overlay, Auto-Pause, Condensed Mode & Anki Video Clip Mining" width="100%" />

Watch anime online (such as `anikototv.bz` or any non-DRM HTML5 video site) or local `.mp4` / `.mkv` / `.webm` / `.mp3` files directly inside Ttsu — **no Chrome browser, no Yomitan extension, and no external `asbplayer` tab needed**:
- **Built-in `kitsunekko.net` Japanese Subtitle Explorer (`2,600+` Anime Series)**: Instant cached search, auto-decoding for **UTF-8 / UTF-16 / Shift-JIS**, 1-click `.srt` / `.ass` / `.vtt` loading, and in-app `.zip` episode picker — plus automatic old-subtitle clearing when switching episodes (`✕` manual unload & `Keep` undo included).
- **Video-Locked Interactive Subtitles & Subtitle-Safe Cinema Mode**: Subtitles stay anchored cleanly inside the video player frame (with live Kuromoji Furigana, 1-click / `Shift+Click` Yomitan lookup with auto-pause, and Ad-Popup Guard). Clicking the video player's native fullscreen icon automatically enters **In-App Cinema Mode** keeping interactive subtitles visible and `Esc` exit always responsive.
- **Signature Immersion Playback Controls**: `Space` Play/Pause, `A`/`D` Prev/Next subtitle, `R` Loop cue, `S` Blur subtitles for listening practice, **Auto-Pause** (end/start of each line), **Condensed Mode** (auto-skip silent gaps), `±0.1s` & 1-click **Sync**.
- **Gold-Standard Anki Video Mining (`M`)**: Bundles **Dictionary Word TTS (`{word_audio}`)** + **Original Anime Dialogue Audio Clip** sliced from the 35-second rolling audio ring buffer *(with 1-click switch to TTS)* + **Clean Video Frame Screenshot (`{screenshot}`)** directly to AnkiConnect or your local FSRS-6 deck.

---

### 8. More Immersion Features
- **Resilient 4-Tier Vietnamese, English & Bilingual Translation**: Translate highlighted passages, dictionary meanings, or the entire visible page into `VI`, `EN`, or `VI + EN` with automatic source-language detection (`ja`/`en`) and a 4-tier free cascade (Google `gtx` → Google `clients5` → Microsoft Edge Neural → filtered MyMemory) plus offline disk caching & optional DeepL / OpenAI / Ollama.
- **Japanese Neural Audio + Instant Stop (`⏹`)**: Anime-tuned female neural voice (`ja-JP-NanamiNeural`), native JapanesePod101 word studio audio, local **VOICEVOX**, Google JA TTS, offline Windows SAPI5, and floating Mini Audio Control Bar.
- **Custom Backgrounds & Live2D Cubism 3/4 Companion**: Custom Image/GIF/Video wallpapers, ambient effects (Sakura, Rain, Starry Night), and interactive **Hibiki Live2D** with zero-delay 60fps Web Audio RMS lip-sync and custom `.zip` Live2D import.

---

## 📚 Pre-Bundled Offline Datasets

| Dataset | Coverage | Role in App |
| :--- | :---: | :--- |
| **Bee's Ultimate Grammar Dictionary** | **17 sources** (Bunpro, DoJG, IMABI, NINJAL...) | Page grammar scanning, JLPT N5–N1 Library & Cloze Drills |
| **JMdict (EDRDG)** | **219,329 entries** | Instant `Shift + Click` lookup, JLPT vocab filter & collocations |
| **Kanjium Pitch Accent** | **242,145 entries** | Tokyo pitch downstep tags & Pitch Accent Dojo |
| **Tatoeba Bilingual Corpus** | **28,932 words** | Real bilingual Japanese–English example sentences |
| **KANJIDIC2** | **10,384 Kanji** | On/Kun readings, meanings, stroke counts & JLPT levels |
| **KanjiVG + Unicode Unihan** | **6,587 chars** | Animated stroke order, trace canvas, Hán Việt & confusable Kanji |
| **Kuromoji IPADIC** | Full Japanese morphology | Offline tokenization, deinflection, Furigana & Sentence Scramble |

---

## ⌨️ Reader Shortcuts

| Shortcut / Control | Action |
| :--- | :--- |
| `Ctrl + K` *(global)* | Open / toggle **Offline Jisho Pro Dictionary** from anywhere (auto-fills highlighted text) |
| `Shift + Click` *(default)* | Look up word & update the **pinned** lookup window in-place |
| `Shift + Hover` *(toggle)* | Classic Yomitan hover-to-lookup mode |
| `Write` / click Kanji badge | Open **KanjiVG Stroke Order, Trace Pad & Hán Việt Studio** |
| `Ctrl + Scroll` | Zoom reading text or right analysis sidebar independently |
| `←` / `→` or Mouse Wheel | Turn pages forward / backward |
| Highlight any passage | Instant Vietnamese / English passage translation |
| `?` button in top bar | Open in-app Quick Guide & toggle Pin / Trigger modes |
| `Esc` | Close open lookup window |

---

## 🛠️ Build from Source

### Prerequisites
- **Node.js 20+** & **npm 10+**

### 1. Clone, Install & Fetch Bee's Grammar Dictionary
```bash
git clone https://github.com/MareTNight/EpubReader_EnchancedVersion.git
cd EpubReader_EnchancedVersion
npm install
npm run download-dict    # Downloads Bee's Ultimate Grammar Dictionary (~35 MB)
```
*(The offline 219k JMdict/Tatoeba/Pitch/KANJIDIC2 bundle and 6.5k KanjiVG/Hán Việt bundle are already included under `resources/dictionaries/`.)*

### 2. Run in Development / Run Tests
```bash
npm run dev       # Launch Vite + Electron desktop app in dev mode
npm test          # Run Vitest suite
npm run build     # Compile React frontend + Electron TypeScript
```

### 3. Package Windows 1-Click Setup & Portable `.exe`
```bash
npm run dist:setup  # Fast: builds 1-click NSIS Setup installer + win-unpacked
npm run dist:win    # Full: builds NSIS Setup + Portable + win-unpacked
```

---

## 📄 License & Third-Party Notices

- Source code is licensed under the **[MIT License](LICENSE)**.
- Third-party dictionaries, KanjiVG stroke data (CC BY-SA 3.0), Unicode Unihan data, and Live2D Cubism sample assets are subject to their respective licenses — see **[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)**.
