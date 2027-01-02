# Changelog

All notable changes to **Ttsu Grammar Reader (Windows Desktop)** are documented in this file.

## [1.7.4] - 2027-01-02

### ✨ Tính năng mới (New Features)
- **Nhật ký cập nhật trong app (In-App Update Logs / What's New)**: Xem chi tiết mọi thay đổi của các phiên bản mới trực tiếp ngay trong ứng dụng (tự đồng bộ từ GitHub Releases + hỗ trợ xem Offline), tự hiện thông báo *Có gì mới?* khi nâng cấp lên bản mới, và mở nhanh từ nút phiên bản ở Thư viện hoặc trong Cài đặt.
- **Lưu phiên AnikotoTV thông minh (Persistent Anime Studio Session)**: Khi rời Anime Studio quay lại Thư viện (hoặc mở Sách / SRS / Từ điển) rồi quay lại, trang AnikotoTV, tập anime đang xem, phụ đề đã nạp và độ lệch thời gian được giữ nguyên tức thì (`0ms`), đồng thời tự dừng phát video để không bị lọt tiếng. Ngoài ra tự ghi nhớ tập anime & phụ đề gần nhất ngay cả khi tắt mở lại ứng dụng.

### 🎨 Giao diện & Tối ưu (UI Polish & Cleanup)
- **Nâng cấp giao diện hiện đại hơn**: Tinh chỉnh chiều sâu bề mặt, nút bấm, thanh công cụ Thư viện và Anime Studio, thẻ sách có hiệu ứng hover mượt mà và tương phản sắc nét hơn trên cả 3 giao diện Sáng / Sepia / Tối.
- **Dọn dẹp tệp thừa & đồng bộ lối tắt Taskbar**: Loại bỏ các tài nguyên thừa không còn dùng và hợp nhất bản đóng gói chuẩn.

## [1.7.3] - 2027-01-02

### 🛠️ Khắc phục & Nâng cấp kho phụ đề
- **Sửa triệt để lỗi `Kitsunekko folder HTTP 503`**: Tự động thử lại tối đa 4 lần theo thuật toán giãn cách thông minh (exponential backoff + pacing 240ms), bộ nhớ đệm thư mục 30 phút và tự dùng dữ liệu đệm cũ khi máy chủ quá tải.
- **Tích hợp nguồn dự phòng chính thức `Jimaku.cc` (Official API v1)**: Tìm kiếm & tải phụ đề Nhật siêu nhanh khi Kitsunekko chậm, hỗ trợ chuyển nguồn 1 chạm ngay trong khung tìm phụ đề.

## [1.7.2] - 2027-01-01

### ⚡ Tối ưu hiệu năng tối đa
- **Giảm 77.3% kích thước tải ban đầu**: Chia nhỏ mã nguồn theo từng Studio (`React.lazy` + Vite `manualChunks`) giúp ứng dụng khởi động tức thì.
- **Tự tạm dừng GPU/CPU nền**: Tự dừng vòng lặp render Live2D và hình nền động khi đang xem Anime hoặc khi thu nhỏ cửa sổ.
- **Mượt mà hơn khi xem phim & đọc VN**: Memo hóa danh sách phụ đề, chống gửi IPC trùng lặp, quản lý cache Furigana tối ưu và không cấp phát thừa bộ nhớ khi thu âm thanh 35 giây.

## [1.7.1] - 2027-01-01

### 🛠️ Sửa toàn diện Anime Immersion Studio
- **Phụ đề khóa chặt khung video & hiện rõ khi phóng to**: Tích hợp chế độ Cinema Mode an toàn (phím `Esc` luôn thoát gọn, không bao giờ kẹt toàn màn hình Windows).
- **Tự dọn phụ đề khi đổi tập anime**: Có nút Hoàn tác *Giữ lại* trong 6 giây và nút gỡ phụ đề 1 chạm.
- **Đồng bộ 100% ngôn ngữ VI / EN** toàn bộ giao diện Anime Studio.

## [1.7.0] - 2027-01-01

### 🎬 Ra mắt Anime & Video Immersion Studio (chuẩn asbplayer)
- **Xem trực tiếp AnikotoTV / YouTube / Tệp máy tính** kèm phụ đề tương tác tiếng Nhật + Furigana Kuromoji.
- **Tạo thẻ Anki có Ảnh khung hình + Giọng anime gốc (Audio Ring Buffer 35s)** chỉ bằng phím `M`.
- **Tra từ tức thì** ngay trên phụ đề, chế độ Tự dừng câu (`Auto-Pause`), Bỏ khoảng lặng (`Condensed Mode`), và lặp câu (`R`).

## [1.6.0] - 2026-12-30

### 📖 Từ điển Jisho Pro Offline & Visual Novel Texthooker Studio
- **Từ điển Jisho Pro Offline (`Ctrl+K`)**: Tra cứu hơn 219.000 từ vựng, tra Kanji theo bộ thủ, Hán Việt, nét viết KanjiVG và câu ví dụ Tatoeba.
- **Visual Novel Texthooker Studio**: Kết nối trực tiếp Textractor / WebSocket 6677 / Clipboard, tự làm sạch thoại và tạo thẻ Anki kèm ảnh chụp màn hình game.
