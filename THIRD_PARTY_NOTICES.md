# Third-Party Licenses & Attributions

This project is built on top of and inspired by several remarkable open-source projects and linguistic datasets. Their respective licenses apply to their components and data files:

## Inspiration & UX References
- **ッツ Ebook Reader (`ttu-ebook-reader`)** — https://reader.ttsu.app/

## Dictionaries & Linguistic Data
- **Bee's Ultimate Grammar Dictionary** (`bee-san/bees-ultimate-grammar-dictionary`)
  - Downloaded via `npm run download-dict` (English Edition `v2026.11.30.2`).
- **JMdict & KANJIDIC2** — Property of the [Electronic Dictionary Research and Development Group (EDRDG)](https://www.edrdg.org/), licensed under **CC BY-SA 4.0**.
  - Compiled via `scriptin/jmdict-simplified` and `yomidevs/jmdict-yomitan`.
- **Tatoeba / Tanaka Corpus Example Sentences** — Licensed under **CC BY 2.0 FR** (https://tatoeba.org/).
- **JLPT Vocabulary Lists** — Jonathan Waller's JLPT resources via `stephenmk/yomitan-jlpt-vocab`.
- **Kanjium Pitch Accent Database** — Via `toasted-nutbread/yomichan-pitch-accent-dictionary` (**CC BY-SA 4.0**).
- **Kuromoji (`kuromoji.js` + IPADIC)** — Apache License 2.0 & IPADIC license.

## Live2D Cubism SDK & Sample Model
- **Live2D Cubism Core (`public/live2dcubismcore.min.js`)** and **Hibiki Sample Model (`resources/live2d/hibiki/`)** are copyright © **Live2D Inc.** and subject to the [Live2D Proprietary Software License Agreement](https://www.live2d.com/eula/live2d-proprietary-software-license-agreement_en.html) and [Live2D Free Material License Agreement](https://www.live2d.com/eula/live2d-free-material-license-agreement_en.html).
- They are excluded from the MIT License of this repository; commercial redistribution must comply with Live2D Inc.'s license terms.

## Core Open-Source Libraries
- Electron, React, TypeScript, Vite, Vitest, JSZip, PixiJS (`pixi.js`), `pixi-live2d-display`, Lucide Icons, `msedge-tts`, and the FSRS-5 spaced repetition algorithm (inspired by open-spaced-repetition).

---

## Kanji Stroke Order, Radicals & Sino-Vietnamese Readings
- **KanjiVG** (`r20220427`): Copyright © Ulrich Apel — licensed under **Creative Commons Attribution-ShareAlike 3.0 Unported (CC BY-SA 3.0)** (https://kanjivg.tagaini.net/).
- **Unicode Unihan Database (`kVietnamese` & Variants)**: Copyright © Unicode, Inc. — licensed under the **Unicode License v3** (https://www.unicode.org/license.txt).

## Visual Novel Texthooker & WebSocket Ecosystem
- **`textractor_websocket`** (`resources/vn/textractor_websocket_x86.dll` & `textractor_websocket_x64.dll`): Open-source Textractor WebSocket server extension (`kuroahna/textractor_websocket` / `sadolit/textractor-websocket`, MIT / Apache-2.0).
- **Workflow & UX Inspiration**: [TheMoeWay Visual Novel Guide (`learnjapanese.moe/vn/`)](https://learnjapanese.moe/vn/) and [`Renji-XD/texthooker-ui`](https://github.com/Renji-XD/texthooker-ui).
- **Textractor**: Separate third-party tool by Artikash (`Artikash/Textractor`, GPLv3) — not bundled in this repository; users install it separately and Ttsu Grammar Reader connects via WebSocket or local `TextractorCLI.exe`.
