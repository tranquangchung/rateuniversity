# Trường Bạn Trường Tôi

Chấm điểm 214 trường đại học, học viện Việt Nam từ 1 đến 10 trên bản đồ: chọn trường mình, chấm điểm các trường khác, xem xếp hạng, so hai trường, xem "ai yêu ai ghét" trường mình, đấu trường mỗi ngày, bình luận ở Tranh luận, kéo phiếu cho Cúp cộng đồng và Xây trường. Cloudflare Workers + D1, giao diện HTML/CSS/JS thuần, không thư viện theo dõi.
Thiết kế và API: `docs/SPEC.md`.

## Dữ liệu cá nhân
- Web không lưu email, không lưu số điện thoại. Không cần tài khoản: lần đầu chấm điểm hay viết bài, web lập một danh tính ẩn danh (mã ngẫu nhiên) gắn với máy bạn.
- Đăng nhập Google (tùy chọn): lưu mã định danh tài khoản Google của bạn, không phải email; tên trên Google chỉ dùng làm gợi ý biệt danh lúc đầu, bạn đổi theo ý mình bất cứ lúc nào. Phiên đăng nhập giữ bằng cookie.
- Những gì có trong cơ sở dữ liệu: biệt danh bạn tự đặt, trường đã chọn, điểm 1–10, lượt bầu, bài viết Tranh luận và lượt thích/báo cáo bài.

## Cấu trúc thư mục
- `src/` — Worker: API, đăng nhập Google, chia sẻ; `schema.sql` là sơ đồ cơ sở dữ liệu, `migrations/` là các bản bổ sung sau.
- `public/` — giao diện tĩnh: `js/` (từng trang theo đường dẫn `#/…`), `css/`, `logos/`, `vendor/` (Leaflet, phông chữ — đặt nội bộ, không gọi CDN).
- `pages/` — cấu hình Cloudflare Pages: phục vụ `public/`, chuyển `/api`, `/auth`, `/s` sang Worker.
- `data/` — danh sách trường và dữ liệu thô (`universities.json`, `logos.json`, `wikidata_raw.json`).
- `tools/` — script dựng danh sách trường và dữ liệu từ nguồn.
- `tests/` — kiểm thử tích hợp; `docs/` — SPEC, CUP, LOGO.

## Chạy trên máy mình
Cần Node >= 22.19.

```bash
npm install
npx wrangler d1 execute DB --local --file schema.sql   # chỉ lần đầu
npx wrangler dev --port 8200 --var DEV_LOGIN:1         # DEV_LOGIN: hiện nút đăng nhập thử, chỉ có tác dụng trên localhost
```

## Test
Kiểm thử tích hợp, chạy Worker thật qua wrangler — có thể mất vài phút.

```bash
npm test
```

## Deploy
Worker (deploy trước):
1. `npx wrangler login`
2. `npx wrangler d1 create truong-ban-truong-toi`, chép `database_id` vào `wrangler.jsonc`
3. `npx wrangler d1 execute DB --remote --file schema.sql` (chỉ chạy một lần)
4. Google Cloud Console: tạo OAuth Client ID loại Web application, redirect URI `https://chamdiemtruong.pages.dev/auth/callback` (địa chỉ chính; địa chỉ workers.dev cũ chỉ còn tự chuyển hướng sang pages.dev, trừ `/api`); điền Client ID vào `vars.GOOGLE_CLIENT_ID` trong `wrangler.jsonc` (đây là giá trị công khai, không phải bí mật); chuyển màn hình consent sang "In production"
5. `npx wrangler secret put GOOGLE_CLIENT_SECRET` — đây là bí mật duy nhất cần đặt; tuyệt đối không ghi giá trị vào code hay file cấu hình
6. `npx wrangler deploy`

Chưa có Google Client ID vẫn deploy được: phần bình luận sẽ hiện "Bình luận sắp mở".

Pages (địa chỉ ngắn chamdiemtruong.pages.dev, dùng chung một cơ sở dữ liệu):
- Mỗi lần deploy phải đưa lên CẢ HAI, Worker trước Pages sau. Chép `pages/` và `public/` ra ngoài thư mục dự án rồi mới chạy `wrangler pages deploy --branch main`, nếu không wrangler đọc nhầm `wrangler.jsonc` của Worker.
- Chạy thử trên máy: đổi `name` trong bản chép của `pages/wrangler.jsonc` cho khác tên Worker, nếu không nó tự gọi chính mình.

## Sửa danh sách trường
Sửa `tools/schools.txt` rồi chạy `python3 tools/build_schools.py <file-cache.json>`. Đừng đổi `id` khi web đã có điểm.

## Nguồn dữ liệu và logo
- Bản đồ và dữ liệu trường: © OpenStreetMap contributors (ODbL), Wikidata (CC0), geoBoundaries (public domain).
- Phông chữ: Be Vietnam Pro, Pangolin (SIL Open Font License).
- Logo các trường thuộc về từng trường, web chỉ dùng để nhận biết (cách lấy: `docs/LOGO.md`).