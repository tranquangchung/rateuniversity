# Logo các trường
Logo thuộc về các trường, web chỉ dùng để nhận biết (chân trang web có câu "Logo thuộc về các trường, chỉ dùng để nhận biết.").

## Nguồn, theo thứ tự ưu tiên
1. Trang web chính thức của trường — logo ở đầu trang, bản có hình huy hiệu, SVG hoặc PNG lớn.
2. Wikipedia tiếng Việt (ảnh trong hộp thông tin) hoặc Wikidata (trường P154, web chính thức P856).

Không lấy từ trang tổng hợp logo, không tự vẽ, không dùng AI tạo, không dùng ảnh chụp toà nhà, không dùng logo của trường khác — trường thành viên dùng logo riêng của trường mình, không dùng logo đại học mẹ. Không chắc chắn thì để thiếu, đừng đoán.

## Định dạng
- File `public/logos/<id>.webp`: vuông 128×128, nền trong suốt hoặc trắng, giữ đúng tỉ lệ và màu gốc, không méo, dưới 15KB.
- Logo ngang dài thì cắt riêng phần huy hiệu (chiếm ít nhất 85% khung), hoặc dùng ảnh vuông chính thức (apple-touch-icon, favicon lớn).
- Kiểm tra ở cỡ 32px: không đọc được thì coi như hỏng. Logo màu trắng trên nền trong suốt phải lấy bản màu.

## data/logos.json
- `logos`: id → `{source: "web"|"wikipedia", page, checked, doi_chieu}` — nguồn đã lấy, URL đã xem, ngày kiểm tra, ngày đối chiếu với trang chủ (chưa đối chiếu ghi "chưa").
- `thieu`: các trường chưa có logo — id → lý do (không có web chính thức, chỉ có logo kỷ niệm, ảnh không phải logo…).

## Cách thêm hoặc sửa một logo bằng tay
1. Lấy logo theo đúng nguồn ở trên, lưu vào `public/logos/<id>.webp`.
2. Thêm id vào `LOGO_IDS` trong `public/js/core.js` — danh sách id có logo sẵn, để web không gọi tới file không tồn tại.
3. Ghi nguồn vào `logos` trong `data/logos.json` (hoặc bỏ id khỏi `thieu`).

Hàm `crest()` trong core.js vẽ logo: nền trắng, viền mảnh; không có logo hoặc tải lỗi thì quay về vòng tròn chữ cái đầu. Ảnh luôn có `loading=lazy` kèm width/height để không nhảy bố cục; `alt` rỗng vì tên trường nằm ngay cạnh.
## Đội trong Giải sinh viên không thuộc 214 trường
File `public/logos/doi-<tên>.webp`, gắn bằng trường `logo` của đội trong `data/giai.json`. Đều lấy từ trang chủ chính thức ngày 2026-12-24:
- `doi-hue` hueuni.edu.vn · `doi-udn` udn.vn · `doi-ush` ush.edu.vn (ĐH TDTT TP.HCM) · `doi-upes` upes.edu.vn (ĐH Sư phạm TDTT TP.HCM)
- `doi-tcu` tcu.edu.vn (Trường Sĩ quan Thông tin cũ) · `doi-ukm` ukm.my · `doi-life` lifeun.edu.kh
- Chưa có: FPT Polytechnic (trang chủ chặn máy đọc tự động); "ĐH Lào" và "ĐH Malaysia" 2025 (bài báo không ghi rõ trường nào).
