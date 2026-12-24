-- D1 (SQLite). Bảng *_agg do trigger tự cập nhật, nên không bao giờ phải quét bảng ratings.
CREATE TABLE persons(id INTEGER PRIMARY KEY, tag TEXT NOT NULL, home TEXT, sub TEXT UNIQUE, nick TEXT, created INTEGER NOT NULL);
CREATE TABLE sessions(hash TEXT PRIMARY KEY, person INTEGER NOT NULL, created INTEGER NOT NULL) WITHOUT ROWID;
CREATE INDEX sessions_person ON sessions(person);
-- Phiên đã đăng xuất: thiết bị vẫn giữ điểm đã chấm (để không chấm trùng được) nhưng không viết bài được.
CREATE TABLE logouts(hash TEXT PRIMARY KEY) WITHOUT ROWID;
CREATE TABLE ratings(person INTEGER NOT NULL, school TEXT NOT NULL, score INTEGER NOT NULL CHECK(score BETWEEN 1 AND 10),
  home TEXT NOT NULL DEFAULT '', day TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(person,school)) WITHOUT ROWID;
CREATE TABLE school_agg(school TEXT PRIMARY KEY, n INTEGER NOT NULL, sum INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE hist_agg(school TEXT, score INTEGER, n INTEGER NOT NULL, PRIMARY KEY(school,score)) WITHOUT ROWID;
CREATE TABLE day_agg(school TEXT, day TEXT, n INTEGER NOT NULL, sum INTEGER NOT NULL, PRIMARY KEY(school,day)) WITHOUT ROWID;
CREATE TABLE pair_agg(home TEXT, school TEXT, n INTEGER NOT NULL, sum INTEGER NOT NULL, PRIMARY KEY(home,school)) WITHOUT ROWID;
CREATE INDEX pair_school ON pair_agg(school,home);
CREATE TABLE counters(k TEXT PRIMARY KEY, n INTEGER NOT NULL) WITHOUT ROWID;
INSERT INTO counters VALUES('raters',0);
CREATE TRIGGER r_ins AFTER INSERT ON ratings BEGIN
  INSERT INTO school_agg VALUES(NEW.school,1,NEW.score) ON CONFLICT(school) DO UPDATE SET n=n+1,sum=sum+excluded.sum;
  INSERT INTO hist_agg VALUES(NEW.school,NEW.score,1) ON CONFLICT(school,score) DO UPDATE SET n=n+1;
  INSERT INTO day_agg VALUES(NEW.school,NEW.day,1,NEW.score) ON CONFLICT(school,day) DO UPDATE SET n=n+1,sum=sum+excluded.sum;
  INSERT INTO pair_agg VALUES(NEW.home,NEW.school,1,NEW.score) ON CONFLICT(home,school) DO UPDATE SET n=n+1,sum=sum+excluded.sum;
  UPDATE counters SET n=n+1 WHERE k='raters' AND NOT EXISTS(SELECT 1 FROM ratings WHERE person=NEW.person AND school<>NEW.school);
END;
CREATE TRIGGER r_del AFTER DELETE ON ratings BEGIN
  UPDATE school_agg SET n=n-1,sum=sum-OLD.score WHERE school=OLD.school;
  UPDATE hist_agg SET n=n-1 WHERE school=OLD.school AND score=OLD.score;
  UPDATE day_agg SET n=n-1,sum=sum-OLD.score WHERE school=OLD.school AND day=OLD.day;
  UPDATE pair_agg SET n=n-1,sum=sum-OLD.score WHERE home=OLD.home AND school=OLD.school;
  UPDATE counters SET n=n-1 WHERE k='raters' AND NOT EXISTS(SELECT 1 FROM ratings WHERE person=OLD.person);
END;
CREATE TRIGGER r_upd AFTER UPDATE ON ratings BEGIN
  UPDATE school_agg SET sum=sum+NEW.score-OLD.score WHERE school=NEW.school;
  UPDATE hist_agg SET n=n-1 WHERE school=OLD.school AND score=OLD.score;
  INSERT INTO hist_agg VALUES(NEW.school,NEW.score,1) ON CONFLICT(school,score) DO UPDATE SET n=n+1;
  UPDATE day_agg SET n=n-1,sum=sum-OLD.score WHERE school=OLD.school AND day=OLD.day;
  INSERT INTO day_agg VALUES(NEW.school,NEW.day,1,NEW.score) ON CONFLICT(school,day) DO UPDATE SET n=n+1,sum=sum+excluded.sum;
  UPDATE pair_agg SET n=n-1,sum=sum-OLD.score WHERE home=OLD.home AND school=OLD.school;
  INSERT INTO pair_agg VALUES(NEW.home,NEW.school,1,NEW.score) ON CONFLICT(home,school) DO UPDATE SET n=n+1,sum=sum+excluded.sum;
END;
CREATE TABLE battles(day TEXT PRIMARY KEY, a TEXT NOT NULL, b TEXT NOT NULL, va INTEGER NOT NULL DEFAULT 0, vb INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID;
CREATE TABLE battle_votes(person INTEGER, day TEXT, side TEXT NOT NULL CHECK(side IN('a','b')), PRIMARY KEY(person,day)) WITHOUT ROWID;
CREATE TRIGGER bv_ins AFTER INSERT ON battle_votes BEGIN UPDATE battles SET va=va+(NEW.side='a'),vb=vb+(NEW.side='b') WHERE day=NEW.day; END;
CREATE TRIGGER bv_del AFTER DELETE ON battle_votes BEGIN UPDATE battles SET va=va-(OLD.side='a'),vb=vb-(OLD.side='b') WHERE day=OLD.day; END;
CREATE TRIGGER bv_upd AFTER UPDATE ON battle_votes BEGIN UPDATE battles SET va=va+(NEW.side='a')-(OLD.side='a'),vb=vb+(NEW.side='b')-(OLD.side='b') WHERE day=NEW.day; END;
CREATE TABLE cup_agg(school TEXT PRIMARY KEY, wins INTEGER NOT NULL, finals INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE cup_log(person INTEGER, day TEXT, n INTEGER NOT NULL CHECK(n<=20), PRIMARY KEY(person,day)) WITHOUT ROWID;
CREATE TABLE bricks(person INTEGER, day TEXT, school TEXT NOT NULL, PRIMARY KEY(person,day)) WITHOUT ROWID;
CREATE TABLE builders(school TEXT, person INTEGER, PRIMARY KEY(school,person)) WITHOUT ROWID;
CREATE TABLE brick_agg(school TEXT PRIMARY KEY, bricks INTEGER NOT NULL DEFAULT 0, builders INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID;
CREATE TRIGGER bk_ins AFTER INSERT ON bricks BEGIN
  INSERT INTO brick_agg VALUES(NEW.school,1,1-EXISTS(SELECT 1 FROM builders WHERE school=NEW.school AND person=NEW.person))
    ON CONFLICT(school) DO UPDATE SET bricks=bricks+1,builders=builders+excluded.builders;
  INSERT INTO builders SELECT NEW.school,NEW.person WHERE NOT EXISTS(SELECT 1 FROM builders WHERE school=NEW.school AND person=NEW.person);
END;
CREATE TABLE posts(id INTEGER PRIMARY KEY AUTOINCREMENT, person INTEGER NOT NULL, school TEXT, home TEXT, text TEXT NOT NULL, score INTEGER,
  parent INTEGER, at INTEGER NOT NULL, up INTEGER NOT NULL DEFAULT 0, down INTEGER NOT NULL DEFAULT 0, reports INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0);
CREATE INDEX posts_top ON posts(hidden,id) WHERE parent IS NULL;
CREATE INDEX posts_school ON posts(school,hidden,id) WHERE parent IS NULL;
CREATE INDEX posts_person ON posts(person,id);
CREATE INDEX posts_parent ON posts(parent,id) WHERE parent IS NOT NULL;
CREATE TABLE post_votes(post INTEGER, person INTEGER, v INTEGER NOT NULL CHECK(v IN(-1,0,1)), PRIMARY KEY(post,person)) WITHOUT ROWID;
CREATE TRIGGER pv_ins AFTER INSERT ON post_votes BEGIN UPDATE posts SET up=up+(NEW.v=1),down=down+(NEW.v=-1) WHERE id=NEW.post; END;
CREATE TRIGGER pv_upd AFTER UPDATE ON post_votes BEGIN UPDATE posts SET up=up+(NEW.v=1)-(OLD.v=1),down=down+(NEW.v=-1)-(OLD.v=-1) WHERE id=NEW.post; END;
CREATE TABLE post_reports(post INTEGER, person INTEGER, PRIMARY KEY(post,person)) WITHOUT ROWID;
CREATE TRIGGER rp_ins AFTER INSERT ON post_reports BEGIN UPDATE posts SET reports=reports+1,hidden=CASE WHEN reports+1>=3 THEN 1 ELSE hidden END WHERE id=NEW.post; END;
-- ---- Cúp cộng đồng (docs/CUP.md) — bảng mới, không đụng bảng cũ ----
CREATE TABLE IF NOT EXISTS cc_week(week TEXT PRIMARY KEY, created INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS cc_team(week TEXT NOT NULL, school TEXT NOT NULL, grp INTEGER NOT NULL, rank INTEGER NOT NULL, PRIMARY KEY(week,school)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS cc_vote(person INTEGER NOT NULL, week TEXT NOT NULL, day TEXT NOT NULL, idx INTEGER NOT NULL, side TEXT NOT NULL CHECK(side IN('a','b')), at INTEGER NOT NULL, PRIMARY KEY(person,week,day,idx)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS cc_vote_agg(week TEXT NOT NULL, day TEXT NOT NULL, idx INTEGER NOT NULL, side TEXT NOT NULL CHECK(side IN('a','b')), n INTEGER NOT NULL, PRIMARY KEY(week,day,idx,side)) WITHOUT ROWID;
CREATE TRIGGER IF NOT EXISTS ccv_ins AFTER INSERT ON cc_vote BEGIN
  INSERT INTO cc_vote_agg VALUES(NEW.week,NEW.day,NEW.idx,NEW.side,1) ON CONFLICT(week,day,idx,side) DO UPDATE SET n=n+1; END;
CREATE TRIGGER IF NOT EXISTS ccv_del AFTER DELETE ON cc_vote BEGIN
  UPDATE cc_vote_agg SET n=n-1 WHERE week=OLD.week AND day=OLD.day AND idx=OLD.idx AND side=OLD.side; END;
CREATE TRIGGER IF NOT EXISTS ccv_upd AFTER UPDATE OF side ON cc_vote BEGIN
  UPDATE cc_vote_agg SET n=n-1 WHERE week=OLD.week AND day=OLD.day AND idx=OLD.idx AND side=OLD.side;
  INSERT INTO cc_vote_agg VALUES(NEW.week,NEW.day,NEW.idx,NEW.side,1) ON CONFLICT(week,day,idx,side) DO UPDATE SET n=n+1; END;
CREATE TABLE IF NOT EXISTS cc_result(week TEXT NOT NULL, day TEXT NOT NULL, idx INTEGER NOT NULL,
  a TEXT NOT NULL, b TEXT NOT NULL, apts INTEGER NOT NULL, bpts INTEGER NOT NULL, acm INTEGER NOT NULL, bcm INTEGER NOT NULL,
  winner TEXT NOT NULL CHECK(winner IN('a','b','d')), reason TEXT NOT NULL CHECK(reason IN('pts','comments','seed','draw')),
  PRIMARY KEY(week,day,idx)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS cc_champion(week TEXT PRIMARY KEY, school TEXT NOT NULL, runner_up TEXT NOT NULL, at INTEGER NOT NULL) WITHOUT ROWID;
-- ---- Giải sinh viên (docs/GIAI_DAU.md) — bảng mới gd_*, không đụng bảng cũ; chi tiết ở migrations/giai_dau.sql ----
CREATE TABLE IF NOT EXISTS gd_giai(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person INTEGER NOT NULL,
  name TEXT NOT NULL,
  sport TEXT NOT NULL,
  year INTEGER NOT NULL,
  mode TEXT NOT NULL CHECK(mode IN('that','vote')),
  created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS gd_giai_person ON gd_giai(person,created);
CREATE TABLE IF NOT EXISTS gd_tran(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  giai INTEGER NOT NULL,
  a_school TEXT, a_name TEXT NOT NULL,
  b_school TEXT, b_name TEXT NOT NULL,
  round TEXT NOT NULL,
  close_at INTEGER,
  sa INTEGER, sb INTEGER,
  note TEXT, src TEXT,
  winner TEXT CHECK(winner IN('a','b','h')),
  created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS gd_tran_giai ON gd_tran(giai,id);
CREATE TABLE IF NOT EXISTS gd_vote(
  tran TEXT NOT NULL, person INTEGER NOT NULL,
  side TEXT NOT NULL CHECK(side IN('a','b')), at INTEGER NOT NULL,
  PRIMARY KEY(tran,person)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS gd_vote_person ON gd_vote(person);
CREATE TABLE IF NOT EXISTS gd_report(
  giai INTEGER NOT NULL, person INTEGER NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY(giai,person)) WITHOUT ROWID;
