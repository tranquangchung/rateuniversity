# Trường Bạn Trường Tôi — SPEC
Web chấm điểm các trường đại học Việt Nam từ 1 đến 10 trên bản đồ Việt Nam (lấy ý tưởng ratecountry.com, xây dựng độc lập).
"Trường tôi" = trường người dùng chọn (`home`), "trường bạn" = các trường còn lại. Giao diện 100% tiếng Việt có dấu, giọng thân thiện, xưng "bạn". Không cần đăng ký. Không bịa số liệu: chưa có dữ liệu thì hiện trạng thái trống có hướng dẫn.

## Kỹ thuật
- Backend: Cloudflare Worker (`src/worker.js`, ES module, không thư viện ngoài) + D1 (`schema.sql`) + static assets từ `public/`. Cấu hình `wrangler.jsonc`: binding `DB` (D1), `ASSETS`, `run_worker_first` cho `/api/*`, `/auth/*`, `/s/*`; `workers_dev: false` nên Worker chỉ được gọi qua Pages — các đường này chạy qua Worker, còn lại phục vụ static. Danh sách trường import thẳng từ `data/universities.json`, không để trong D1.
- Hạn mức free: 5 triệu dòng đọc, 100 nghìn dòng ghi mỗi ngày. Không quét bảng ratings để tính trung bình: giữ sẵn bảng tổng hợp cập nhật cùng `DB.batch()` khi chấm; mọi truy vấn có index.
- Chặn abuse: POST phải cùng origin với trang (chặn cross-site, 403), body JSON ≤16KB, giới hạn 60 POST/phút theo IP, hơn 20 khách mới/phút theo IP → 429.
- Frontend: HTML + CSS + ES modules thuần trong `public/`. Không build, không CDN, không framework. Trình duyệt chỉ gọi cùng origin.
- `public/js/core.js` và `public/css/base.css` là hai file dùng chung của mọi trang: tiện ích JS (`h()`, `crest()`, `api()`, `schoolPicker`, `toast`…) và bộ class CSS sẵn (page sheet row stack cols btn(.primary .red) input mark crest list empty muted small num).
- Thiết kế: giấy ô ly + mực tím + bút đỏ. Màu lấy từ biến CSS trong base.css; màu đỏ và font viết tay (`.mark`) chỉ dành cho điểm số. Không gradient, không glow, không emoji trang trí (🧱 cho gạch là ngoại lệ), không chữ IN HOA, không bóng đổ lớn. Bố cục chạy tốt ở bề ngang 360px, nút bấm cao ≥44px.
- Chữ người dùng luôn hiển thị qua `h()` (text node), không dùng innerHTML với dữ liệu — tránh XSS.

## School
`{id:"hust", name:"Đại học Bách khoa Hà Nội", short:"HUST", province:"Hà Nội", region:"bac|trung|nam", type:"cong|tu", field:"ky-thuat|kinh-te|y-duoc|su-pham|nghe-thuat|luat-xa-hoi|nong-lam|quan-su-cong-an|da-nganh", founded:1956|null, lat:21.0064, lng:105.8431, approx:false, color:"#a32035"}`
File: `data/universities.json` (mảng). `province` là một trong 34 tỉnh/thành mới (tên khớp `public/data/vn-provinces.json`). `approx:true` nếu toạ độ chỉ gần đúng. Logo trường: xem docs/LOGO.md.

## API (JSON, prefix /api). Lỗi: HTTP 4xx `{"error":"câu tiếng Việt"}`
Danh tính: cookie `sid` ngẫu nhiên 256 bit (HttpOnly, SameSite=Lax, Secure khi https, 1 năm); DB chỉ lưu sha256 của nó, trỏ tới một `person`. Khách chỉ có person sau POST đầu tiên. Ngày tính theo giờ Việt Nam (UTC+7). `tag` công khai = 5 hex của person ngẫu nhiên, không lộ id nội bộ. Trường trong mọi danh sách trả về là id (chuỗi).
### Đăng nhập Google (chỉ bắt buộc cho phần bình luận)
- Không cần đăng nhập: chấm điểm (không kèm bình luận), đấu trường, phiếu Cúp, góp gạch, báo cáo bài rác. Cần đăng nhập: đăng bài Tranh luận, vote/xoá bài, đặt biệt danh, và `/rate` có `comment` — nếu chưa → 401 `{"error":"Bạn đăng nhập Google để bình luận nhé.","login":true}`.
- GET /auth/google?next=<hash route> → chuyển tới Google (authorization code + state + PKCE S256, scope `openid profile`, không xin email; state/verifier/next trong cookie HttpOnly 10 phút; `next` phải bắt đầu bằng `#/`). GET /auth/callback → kiểm tra state, đổi code lấy id_token trực tiếp từ https://oauth2.googleapis.com/token, kiểm tra iss, aud, exp; chỉ lưu `sub` vào CSDL, không lưu email/ảnh. Tên trong id_token (claim `name`; nếu dài quá 20 ký tự thì ưu tiên `given_name`) không ghi CSDL/log trước khi người dùng xác nhận — chỉ gửi trình duyệt qua cookie tạm `goi_y_ten` (JS đọc được, không HttpOnly, Path=/, Max-Age 600, SameSite=Lax, giá trị encodeURIComponent); trang hồ sơ đọc xong xoá cookie, chỉ ghi CSDL khi bấm "Xong". Đổi sid mới sau khi đăng nhập. Lỗi thì về `/#/tranh-luan?loi=dang-nhap`.
- Lần đầu: gắn `sub` vào person hiện tại. Tài khoản đã có person khác: nếu person hiện tại là khách thì gộp điểm (trùng trường giữ bản mới hơn) và sửa đúng bảng tổng hợp; nếu person hiện tại đã gắn sub khác thì không gộp, chỉ chuyển phiên.
- POST /auth/logout → xoá phiên. POST /api/nick `{nick}` (2–20 ký tự, lọc tục, không link) → `{nick}`.
- Env: GOOGLE_CLIENT_ID (var, công khai), GOOGLE_CLIENT_SECRET (secret). Thiếu thì `loginEnabled:false`. Chỉ để thử: GET /auth/dev?name=x hoạt động khi env DEV_LOGIN="1" VÀ hostname là localhost/127.0.0.1, còn lại 404; DEV_LOGIN chỉ đặt trong `.dev.vars` hoặc `--var`. /auth/dev cũng đặt cookie `goi_y_ten` từ tham số `name` để test hộp hồ sơ.
### Các endpoint
- GET /schools → `{schools:[School + {avg:number|null, count, points, rank}]}` — points/rank là điểm xếp hạng cân bằng, cùng một con số dùng ở mọi trang (xem /rankings).
- GET /me → `{home:id|null, ratings:{id:score}, brick:{today,school,streak}, tag, user:{nick,named}|null, loginEnabled, devLogin}` — `nick` đã là tên hiển thị: chưa đặt tên (hoặc nickname cũ dạng `Bạn <5-6 hex>`) → server trả `Sinh viên giấu tên`, `named:false`.
- POST /home `{school:id|null}` → `{ok:true}`
- POST /rate `{school, score:1..10 nguyên, comment?}` → `{avg, count, below, above, post?}` — một lượt/person/trường, chấm lại là ghi đè; `score:null` xoá lượt chấm (trả `{avg,count}`); `below`/`above` = % lượt chấm khác (trừ của mình) thấp hơn/cao hơn điểm mình vừa cho, `null` khi tổng ≤1 lượt; `comment` (nếu có) thành bài Tranh luận gắn điểm, cần đăng nhập.
- GET /stats → `{schools, ratings, average|null, raters}`
- GET /school/:id → `{school (có avg,count,points,rank), rank:int|null, histogram:[10 số], median|null, trend:[{date,avg,count}] (30 ngày, chỉ ngày có chấm), highest:[{school,avg,count}], lowest:[...], supporters, bricks, builders}` — highest/lowest = nhóm người chấm theo home, khác chính nó, ≥3 lượt, mốc trung bình 5,5, tối đa 5.
- GET /rankings?sort=top|low|most&region=&province=&type=&field= → `{items:[{id,avg,count,points,rank}], minVotes:3}` — điểm Bayes `(C·m + sum)/(C + n)` với C=5, m=trung bình chung cả web (5,5 nếu chưa có dữ liệu); `avg` trả về vẫn là trung bình thật; top/low chỉ gồm trường ≥3 lượt, most thì không.
- GET /compare?a=&b= → `{a:{school, histogram, rank}, b:{...}, aToB:{avg|null,count}, bToA:{...}}` — aToB = người có home=a chấm b; hai trường giống nhau → 400.
- GET /rivals?school= → `{lovedBy:[{school,avg,count}], hatedBy:[...], loves:[...], hates:[...], mutual:[{school,given,received}]}` — ngưỡng ≥3 lượt, mốc 5,5, tối đa 10.
- GET /battle → `{date, a:id, b:id, votesA, votesB, mine:"a"|"b"|null, endsAt:iso, history:[{date,a,b,votesA,votesB}] (7 ngày gần nhất đã xong)}` — cặp chọn tất định theo ngày (seed = date), ưu tiên cùng `field` và `region`, rộng ra cùng field hoặc region, lưu vào DB. POST /battle/vote `{side:"a"|"b"}` → như GET /battle; đổi phiếu được tới hết ngày.
- GET /cupc, POST /cupc/vote → Cúp cộng đồng: xem docs/CUP.md.
- GET /posts?school=&sort=hot|new|mine&before=&limit= → `{posts:[Post], next:cursor|null}`; `limit` mặc định 20, tối đa 50. `hot` xếp trong 200 bài mới nhất (`before` = vị trí), `new`/`mine` dùng `before` = id bài. Rác lọc ngay lúc đọc: chuỗi số ≥8 chữ số, câu dài ≥15 chữ cái không dấu tiếng Việt, nội dung trùng một người đã viết. Post = `{id, school:id|null, home, tag, nick, text, score:null|int, at:iso, up, down, myVote:1|-1|0, mine, parent, replies:[...1 cấp, cũ→mới]}`; ngoài ra mỗi bài có cờ `pending` (bài của mình bị coi là rác, chỉ thấy ở tab của tôi) và `reported` (mình đã báo cáo).
- POST /posts `{text (1–500 ký tự), school?, parent?}` → `{post}` — chặn link/URL, chặn chuỗi lặp, lọc từ tục nặng; tối đa 1 bài/10 giây và 60 bài/ngày; trả lời chỉ gắn vào bài gốc (1 cấp — trả lời một trả lời vẫn nối về bài gốc).
- POST /posts/:id/vote `{v:1|-1|0}` → `{up,down,myVote}` — không vote bài của mình. POST /posts/:id/report `{}` → `{ok}` — khách cũng báo cáo được; ≥3 người báo cáo thì bài bị ẩn. POST /posts/:id/delete `{}` → chỉ tác giả.
- GET /builds → `{goal:10000, items:[{school,bricks,builders}] (giảm dần), mine:{today,school,streak}}`
- POST /brick `{school}` → `{bricks,builders,streak}` — 1 viên/người/ngày, lần hai trả 409.
- GET /mystats → `{count, average|null, histogram:[10], topRated:[{school,score}], lowRated:[...], byRegion:[{region,avg,count}], harsh:{mine,crowd,count}|null, battles, bricks, posts, streak}` — harsh = điểm mình đưa ra so với điểm mọi người (không tính phiếu của mình) trên các trường mình đã chấm.
### Đường chia sẻ /s/...
Trang HTML nhỏ, không script (facebook không đọc phần sau dấu `#`, nên liên kết chia sẻ phải là đường dẫn thật): thẻ Open Graph cho bot đọc + meta refresh đưa người xem về đúng trang app; `og:url`/canonical luôn là `https://chamdiemtruong.pages.dev`; mã trường lạ, hai mã trùng nhau, ký tự nguy hiểm → 302 về trang chủ; đầu vào không bao giờ được phản chiếu vào HTML.
- `/s/<id>` → `#/doi-thu?t=<id>` — "Trường nào ghét X nhất?", mô tả kèm điểm thật khi đủ lượt.
- `/s/<id>?ve=truong` → `#/truong/<id>` — "Bạn chấm X mấy điểm?" (chia sẻ từ hồ sơ trường).
- `/s/<A>/<B>` → `#/so-sanh?a=&b=` — "A hay B?", mô tả kèm điểm thật hai bên khi đủ lượt.
- `/s/cup/<A>/<B>` → `#/cup?a=&b=` — lời mời cho một trận Cúp đang mở phiếu; có trận hôm nay thì tiêu đề kèm tỉ số thật.
## Frontend
Hash router trong `public/js/app.js`. Mỗi trang là module `public/js/pages/<tên>.js` với `export default async function(el, params, query)`; vẽ vào `el` (trống sẵn, `<main>`), có thể trả về hàm dọn dẹp. `params` mảng phần sau tên route, `query` URLSearchParams. CSS riêng của trang: `public/css/<tên>.css`, mọi selector bắt đầu bằng `.p-<tên>`; index.html đã link sẵn đủ các file css.
| route | module | nội dung |
|---|---|---|
| `#/` | map.js | bản đồ + bảng chấm điểm |
| `#/xep-hang` | rankings.js | bảng xếp hạng (lọc region/province/type/field) |
| `#/truong/:id` | school.js | hồ sơ trường |
| `#/so-sanh?a=&b=` | compare.js | so sánh hai trường |
| `#/doi-thu?t=` | rivals.js | đồng minh và đối thủ |
| `#/toi` | mystats.js | trên cùng là THẺ HỌC SINH: nền màu trường đã chọn (chưa chọn → tím mực), logo trường, biệt danh, dòng thống kê số thật ("Đã chấm X trường · tay chấm trung bình Y · chuỗi góp gạch Z ngày"), danh hiệu vui theo cách chấm (chưa đủ 5 trường thì báo "Chấm thêm N trường để mở danh hiệu."), nút "Khoe thẻ" xuất ảnh PNG canvas 1080×1350 (thẻ + trường chấm cao/thấp nhất + danh hiệu + địa chỉ web + logo), "Sửa hồ sơ"; hình mờ sau chữ = logo trường nghiêng nhẹ (không trường thì chữ cái đầu); chưa đăng nhập là thẻ mời đăng nhập. Rồi mới tới học bạ; chưa chấm trường nào vẫn thấy thẻ hồ sơ |
| `#/dau-truong` | battle.js | đấu trường hôm nay + lịch sử |
| `#/cup` | cup.js | CÚP CỘNG ĐỒNG mỗi tuần (luật đầy đủ: docs/CUP.md): 32 trường theo lượt chấm 7 ngày trước, top 8 hạt giống khoá cả tuần; Thứ Hai–Thứ Tư vòng bảng 8 bảng, Thứ Năm→Chủ Nhật loại trực tiếp; điểm trận = phiếu + 3×bình luận; server tự tính khi mở `GET /api/cupc` (không cron), bầu qua `POST /api/cupc/vote`; 4 tab (hôm nay, các bảng, nhánh knockout, bảng vàng), tự làm mới ~20s và dừng khi tab ẩn; 0–0 hiện "Chưa ai bầu, bạn mở tỉ số đi!" |
| `#/tranh-luan?t=` | debate.js | tranh luận; cũng export `debateBox(el, schoolId)` để school.js nhúng |
| `#/xay-truong` | build.js | mỗi ngày góp 1 viên gạch, tiến độ /10.000; cũng export `buildBox(el, schoolId)` |

Hồ sơ người dùng (module dùng chung `public/js/profile.js`, không phải route): sau khi đăng nhập, nếu chưa đặt tên và chưa bấm "Để sau" (cờ `ho-so-bo-qua` trong sessionStorage) thì hiện hộp `#profile-dialog` "Chào bạn! Mọi người gọi bạn là gì?" — thứ tự: tiêu đề → một câu giới thiệu → thẻ xem trước lớn (đổi ngay khi gõ/chọn trường) → ô biệt danh điền sẵn tên gợi ý từ cookie `goi_y_ten` (sửa được) → schoolPicker hiện rõ trường đã chọn (SHORT · tên đầy đủ) → nút; danh sách gợi ý của picker nổi lên trên, không chừa chỗ trống trong hộp; "Xong" ghi `/api/nick` rồi `/home` nếu đổi trường; "Để sau" đóng hộp, tên hiển thị là "Sinh viên giấu tên". Nút tên ở header (`#login-link`) là ảnh đại diện nhỏ + biệt danh (tên dài cắt bằng dấu ba chấm, không vỡ ở 360px), bấm sang `#/toi`. Trang Tranh luận có dòng "Đăng với tên X · Sửa" mở chính hộp hồ sơ này; bài viết hiện ảnh đại diện + tên + trường người viết.