-- Giải sinh viên (docs/GIAI_DAU.md) — bảng mới gd_*, chỉ CREATE ... IF NOT EXISTS, không đụng bảng cũ.
-- Giải có sẵn KHÔNG nằm ở đây: đọc thẳng data/giai.json (không nạp DB); chỉ phiếu đoán của người dùng là ghi vào gd_vote.
-- Không dùng trigger: phiếu/áo cáo đếm lúc đọc (giải tối đa 64 trận), gộp tài khoản ở auth.js không sợ lệch số.
CREATE TABLE IF NOT EXISTS gd_giai(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person INTEGER NOT NULL,
  name TEXT NOT NULL,
  sport TEXT NOT NULL,
  year INTEGER NOT NULL,
  mode TEXT NOT NULL CHECK(mode IN('that','vote')), -- 'that' = giải kết quả thật; 'vote' = bạn bè bầu bên thắng
  created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS gd_giai_person ON gd_giai(person,created);
CREATE TABLE IF NOT EXISTS gd_tran(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  giai INTEGER NOT NULL,
  a_school TEXT, a_name TEXT NOT NULL, -- school: id trong universities.json hoặc null (đội tự gõ tên)
  b_school TEXT, b_name TEXT NOT NULL,
  round TEXT NOT NULL,
  close_at INTEGER, -- hết giờ bầu/đoán (epoch ms); null = không đóng
  sa INTEGER, sb INTEGER, -- tỉ số đã nhập (chỉ giải kết quả thật)
  note TEXT, src TEXT, -- ghi chú + link nguồn (bắt buộc khi có kết quả thật)
  winner TEXT CHECK(winner IN('a','b','h')), -- suy ra khi nhập: a/b/h (h = hoà)
  created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS gd_tran_giai ON gd_tran(giai,id);
-- tran là TEXT vì id trận có thể là số (giải người dùng) hoặc chuỗi (trận trong data/giai.json — cùng một cột).
CREATE TABLE IF NOT EXISTS gd_vote(
  tran TEXT NOT NULL, person INTEGER NOT NULL,
  side TEXT NOT NULL CHECK(side IN('a','b')), at INTEGER NOT NULL,
  PRIMARY KEY(tran,person)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS gd_vote_person ON gd_vote(person);
CREATE TABLE IF NOT EXISTS gd_report(
  giai INTEGER NOT NULL, person INTEGER NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY(giai,person)) WITHOUT ROWID;