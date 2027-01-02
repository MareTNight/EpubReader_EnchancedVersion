# Changelog

All notable changes to **Ttsu Grammar Reader (Windows Desktop)** are documented in this file.

## [1.7.5] - 2027-01-02

<!-- lang:vi -->
### 🌐 Chuẩn hóa 100% ngôn ngữ Tiếng Việt & Tiếng Anh
- **Nhật ký cập nhật song ngữ chuẩn (Update Logs VI / EN)**: Tự động hiển thị 100% tiếng Anh khi chọn giao diện English và 100% tiếng Việt khi chọn Tiếng Việt cho cả bản ghi đồng bộ từ GitHub Releases lẫn bản ghi offline tích hợp.
- **Loại bỏ toàn bộ lỗi chồng chữ Anh–Việt**: Rà soát toàn bộ mã nguồn ứng dụng — sửa dứt điểm các chuỗi cứng tiếng Việt/Anh trộn lẫn ở nút đọc phát âm (`SpeakButton`), Mini-Games, Thanh kéo phân tích đọc sách, SRS Deck, hộp thoại chọn tệp và thông báo lỗi Kitsunekko / Jimaku / AnkiConnect / Dịch thuật.
<!-- /lang:vi -->

<!-- lang:en -->
### 🌐 Complete English & Vietnamese Localization Polish
- **Fully Localized Update Logs (EN / VI)**: Release titles and changelogs now strictly match your selected interface language (100% English in English mode, 100% Vietnamese in Vietnamese mode) for both live GitHub Releases and bundled offline logs.
- **Eliminated Mixed VI/EN String Overlaps**: Audited the entire desktop app and fixed all remaining hardcoded or mixed-language strings across Pronunciation Controls (`SpeakButton`), Mini-Games, Reader split handle, SRS Deck controls, native file dialogs, and Kitsunekko / Jimaku / AnkiConnect / Translator error messages.
<!-- /lang:en -->

## [1.7.4] - 2027-01-02

<!-- lang:vi -->
### ✨ Tính năng mới
- **Nhật ký cập nhật trong app**: Xem chi tiết mọi thay đổi của các phiên bản mới trực tiếp ngay trong ứng dụng (tự đồng bộ từ GitHub Releases + hỗ trợ xem Offline), tự hiện thông báo *Có gì mới?* khi nâng cấp lên bản mới, và mở nhanh từ nút phiên bản ở Thư viện hoặc trong Cài đặt.
- **Lưu phiên AnikotoTV thông minh**: Khi rời Anime Studio quay lại Thư viện (hoặc mở Sách / SRS / Từ điển) rồi quay lại, trang AnikotoTV, tập anime đang xem, phụ đề đã nạp và độ lệch thời gian được giữ nguyên tức thì (`0ms`), đồng thời tự dừng phát video để không bị lọt tiếng. Cũng tự ghi nhớ tập anime & phụ đề gần nhất ngay cả khi tắt mở lại ứng dụng.

### 🎨 Giao diện & Tối ưu
- **Nâng cấp giao diện hiện đại hơn**: Tinh chỉnh thanh điều hướng Thư viện với Studio Hub 6 thẻ màu phân biệt, thẻ sách có hiệu ứng hover mượt mà và tương phản sắc nét hơn trên cả 3 chủ đề Sáng / Giấy cũ / Tối.
- **Dọn dẹp tệp thừa & đồng bộ lối tắt Taskbar**: Loại bỏ các tài nguyên thừa không còn dùng và hợp nhất bản đóng gói chuẩn.
<!-- /lang:vi -->

<!-- lang:en -->
### ✨ New Features
- **In-App Update Logs (What's New)**: View detailed release notes for every version directly inside the app (synced with GitHub Releases + offline fallback), auto-shown once after upgrading, and accessible from the Library version pill or Settings.
- **Persistent AnikotoTV Session**: Leaving Anime Studio to visit the Library, EPUB Reader, SRS, or Dictionary now preserves your live AnikotoTV tab, episode, subtitles, and timing offset instantly (`0ms`) while auto-pausing playback. Your last episode and subtitles are also restored across full app restarts.

### 🎨 UI Polish & Cleanup
- **Refreshed Library & Studio Hub**: Upgraded the Library header with a clickable version badge, a 6-card color-coded Immersion Studio Hub, smoother book card hover effects, and sharper contrast across Light, Sepia, and Dark themes.
- **Workspace Cleanup & Taskbar Sync**: Removed unused assets and duplicate builds, and synced Taskbar and Desktop shortcuts to the canonical build.
<!-- /lang:en -->

## [1.7.3] - 2027-01-02

<!-- lang:vi -->
### 🛠️ Khắc phục & Nâng cấp kho phụ đề
- **Sửa triệt để lỗi `Kitsunekko folder HTTP 503`**: Tự động thử lại tối đa 4 lần theo thuật toán giãn cách thông minh, bộ nhớ đệm thư mục 30 phút và tự dùng dữ liệu đệm cũ khi máy chủ quá tải.
- **Tích hợp nguồn dự phòng chính thức `Jimaku.cc` (API v1)**: Tìm kiếm & tải phụ đề Nhật siêu nhanh khi Kitsunekko chậm, hỗ trợ chuyển nguồn 1 chạm ngay trong khung tìm phụ đề.
<!-- /lang:vi -->

<!-- lang:en -->
### 🛠️ Subtitle Reliability & New Source
- **Fixed `Kitsunekko folder HTTP 503` Errors**: Added 4-attempt automatic retry with jittered exponential backoff, polite request pacing, 30-minute folder caching, and stale-cache fallback during server load spikes.
- **Integrated Official `Jimaku.cc` REST API v1**: Switch subtitle sources in 1 click inside the subtitle browser whenever Kitsunekko is slow or unavailable.
<!-- /lang:en -->

## [1.7.2] - 2027-01-01

<!-- lang:vi -->
### ⚡ Tối ưu hiệu năng tối đa
- **Giảm 77.3% kích thước tải ban đầu**: Chia nhỏ mã nguồn theo từng Studio (`React.lazy` + Vite `manualChunks`) giúp ứng dụng khởi động tức thì.
- **Tự tạm dừng GPU/CPU nền**: Tự dừng vòng lặp render Live2D và hình nền động khi đang xem Anime hoặc khi thu nhỏ cửa sổ.
- **Mượt mà hơn khi xem phim & đọc VN**: Memo hóa danh sách phụ đề, chống gửi IPC trùng lặp, quản lý cache Furigana tối ưu và loại bỏ cấp phát bộ nhớ thừa khi thu âm thanh 35 giây.
<!-- /lang:vi -->

<!-- lang:en -->
### ⚡ Maximum Performance Optimization
- **77.3% Smaller Cold-Start Bundle**: Route-level `React.lazy` code splitting and Vite `manualChunks` dramatically accelerate startup.
- **Zero Idle GPU/CPU Burn**: Live2D PixiJS ticker and animated backgrounds automatically pause while watching Anime or when the window is minimized.
- **Smoother Video & VN Rendering**: Memoized subtitle script lists, IPC deduplication, smooth FIFO Furigana cache eviction, and zero-allocation audio ring buffering.
<!-- /lang:en -->

## [1.7.1] - 2027-01-01

<!-- lang:vi -->
### 🛠️ Sửa toàn diện Anime Immersion Studio
- **Phụ đề khóa chặt khung video & hiện rõ khi phóng to**: Tích hợp chế độ Cinema Mode an toàn (phím `Esc` luôn thoát gọn, không bao giờ kẹt toàn màn hình Windows).
- **Tự dọn phụ đề khi đổi tập anime**: Có nút Hoàn tác *Giữ lại* trong 6 giây và nút gỡ phụ đề 1 chạm.
- **Đồng bộ 100% ngôn ngữ VI / EN** toàn bộ giao diện Anime Studio.
<!-- /lang:vi -->

<!-- lang:en -->
### 🛠️ Anime Immersion Studio Hardening
- **Video-Locked Subtitles & Safe Cinema Mode**: Subtitles stay anchored inside the video frame even when zoomed or scrolled, and Cinema Mode always exits cleanly via `Esc` without trapping Windows fullscreen.
- **Auto-Clear Subtitles on Episode Switch**: Automatically clears stale subtitles when switching anime/episodes, with a 6-second *Keep* undo button and 1-click unload controls.
- **Full VI / EN Language Parity** across the Anime Studio workspace.
<!-- /lang:en -->

## [1.7.0] - 2027-01-01

<!-- lang:vi -->
### 🎬 Ra mắt Anime & Video Immersion Studio (chuẩn asbplayer)
- **Xem trực tiếp AnikotoTV / YouTube / Tệp máy tính** kèm phụ đề tương tác tiếng Nhật + Furigana Kuromoji.
- **Tạo thẻ Anki có Ảnh khung hình + Giọng anime gốc (Audio Ring Buffer 35s)** chỉ bằng phím `M`.
- **Tra từ tức thì** ngay trên phụ đề, chế độ Tự dừng câu, Bỏ khoảng lặng và lặp câu (`R`).
<!-- /lang:vi -->

<!-- lang:en -->
### 🎬 Introducing Anime & Video Immersion Studio (asbplayer-grade)
- **Watch AnikotoTV / YouTube / Local Videos** with interactive Japanese subtitles and on-demand Kuromoji Furigana.
- **1-Key Anki Card Mining (`M`)**: Captures clean video frame screenshots and slices native anime dialogue audio from a rolling 35-second audio ring buffer.
- **Active Immersion Controls**: Instant word lookup on subtitles, Auto-Pause, Condensed Mode, and single-line looping (`R`).
<!-- /lang:en -->

## [1.6.0] - 2026-12-30

<!-- lang:vi -->
### 📖 Từ điển Jisho Pro Offline & Visual Novel Texthooker Studio
- **Từ điển Jisho Pro Offline (`Ctrl+K`)**: Tra cứu hơn 219.000 từ vựng, tra Kanji theo bộ thủ, Hán Việt, nét viết KanjiVG và câu ví dụ Tatoeba.
- **Visual Novel Texthooker Studio**: Kết nối trực tiếp Textractor / WebSocket 6677 / Clipboard, tự làm sạch thoại và tạo thẻ Anki kèm ảnh chụp màn hình game.
<!-- /lang:vi -->

<!-- lang:en -->
### 📖 Offline Jisho Pro Dictionary & Visual Novel Texthooker Studio
- **Offline Jisho Pro Dictionary (`Ctrl+K`)**: Search 219,000+ entries, multi-radical Kanji lookup, KanjiVG stroke order animations, Pitch Accent, and Tatoeba example sentences.
- **Visual Novel Texthooker Studio**: Direct Textractor / WebSocket 6677 / Clipboard hooker with dialogue cleaning and screenshot-backed Anki mining.
<!-- /lang:en -->
