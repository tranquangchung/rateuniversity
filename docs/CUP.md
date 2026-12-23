# CÚP CỘNG ĐỒNG

Mỗi tuần một giải đấu chung cho cả web: 32 trường, mỗi trận kéo dài đúng một ngày, sinh viên kéo phiếu và bình luận để trường mình thắng. Toàn bộ logic nằm ở `src/cupc.js`, dữ liệu ở các bảng `cc_*` (D1).

Mọi mốc thời gian theo giờ Việt Nam (UTC+7), ngày đổi lúc 0h.

## Lịch tuần
- **Thứ Hai → Thứ Tư: vòng bảng.** 8 bảng A–H, mỗi bảng 4 trường. Mỗi ngày mỗi bảng 2 trận; qua 3 ngày gặp đủ cả 6 cặp trong bảng (không cặp nào gặp nhau hai lần). Mỗi ngày 16 trận.
- **Thứ Năm: vòng 1/8** (8 trận) → **Thứ Sáu: tứ kết** (4) → **Thứ Bẩy: bán kết** (2) → **Chủ nhật: chung kết** (1).
- Nhất bảng gặp nhì bảng khác, như World Cup: A1–B2, C1–D2, E1–F2, G1–H2, B1–A2, D1–C2, F1–E2, H1–G2.

## Tính điểm một trận
Điểm trận của một trường = **số phiếu trong ngày + 3 × số người bình luận về trường đó trong ngày**.
- **Phiếu:** mỗi người một phiếu mỗi trận, không cần đăng nhập (khách được cấp một danh tính ẩn danh), đổi bên được tới hết ngày thi đấu.
- **Bình luận:** bài viết gốc về trường đó ở Tranh luận, đăng trong ngày thi đấu. Mỗi người chỉ được tính một lần cho mỗi trường mỗi ngày; bài đã bị xoá hoặc ẩn không tính. Viết bài cần đăng nhập Google.

## Xếp bảng và phân xử hoà
- Vòng bảng: thắng 3 điểm, hoà 1, thua 0. Xếp hạng khi bằng điểm xét lần lượt: hiệu số điểm trận → tổng điểm trận → hạt giống.
- Vòng loại trực tiếp mà hoà: bên có **nhiều người bình luận hơn** thắng; vẫn hoà thì **hạt giống cao hơn** đi tiếp. Giao diện luôn ghi rõ lý do một đội thắng ("đi tiếp nhờ hạt giống cao hơn", "…nhờ nhiều bình luận hơn").

## Chọn 32 đội dự giải
Xếp theo số lượt chấm nhận được trong 7 ngày trước tuần giải. Nếu chưa đủ quyết hết 32 suất thì xét tiếp theo thứ tự:
1. nhiều người chọn trường đó là "trường mình" nhất;
2. tổng lượt chấm mọi thời cao hơn;
3. chỉ khi cả hai vẫn bằng nhau mới tới bốc thăm — tất định theo mã tuần (ngày Thứ Hai của tuần, ví dụ `2026-12-21`), nên cùng một tuần, ai mở web cũng ra cùng một đội hình.

8 trường cao nhất là hạt giống, mỗi bảng một trường; 24 trường còn lại chia đều 3 trường/bảng bằng bốc thăm cố định theo tuần. Danh sách 32 đội khoá ngay lần mở đầu tuần, cả tuần không đổi. Trường không dự giải: trang Cúp nói rõ và chỉ cách góp sức — rủ bạn chấm trường đó; tuần sau 32 trường được chấm nhiều nhất sẽ vào giải.

## Cách tính kết quả — không có job định kỳ
Máy chủ không chạy cron nào. Mỗi lần có người mở trang Cúp (hoặc bầu), máy chủ tự tính các ngày đã qua:
- Kết quả mỗi trận chỉ ghi một lần (`INSERT … ON CONFLICT DO NOTHING`) — hai người mở cùng lúc không sinh ra hai kết quả khác nhau.
- Các ngày được chốt theo thứ tự; nhánh loại trực tiếp dùng kết quả của vòng trên.
- Tuần đóng lại khi qua Chủ nhật: chốt chung kết, ghi nhà vô địch và á quân vào bảng vàng (20 tuần gần nhất).
- Tuần giải bắt đầu giữa tuần vẫn chạy đúng: ngày nào chưa có ai bầu thì 0–0, hoà; vòng loại trực tiếp thì hạt giống cao hơn đi tiếp.

## API
- `GET /api/cupc` — nguyên trạng thái tuần hiện tại cho cả trang: `{now, today, week, dayIdx, endsAt, roster, groups, todays, bracket, results, champions, schedule}` — đội hình 32 đội, bảng xếp hạng 8 bảng, các trận hôm nay (kèm phiếu/bình luận/điểm trực tiếp và phiếu của mình), nhánh loại trực tiếp, kết quả đã chốt, bảng vàng, lịch cả tuần.
- `POST /api/cupc/vote` `{day, idx, school}` — bầu/đổi phiếu cho một trận **hôm nay**; máy chủ kiểm tra `day` đúng là hôm nay, `idx` là trận đang diễn ra, `school` thuộc trận đó. Trả `{ok, side, match}` kèm số liệu trận vừa bầu.
- Link chia sẻ từng trận: `/s/cup/<trường-a>/<trường-b>` (xem `src/share.js`) — mở đúng trận, tiêu đề kèm tỉ số hiện tại.