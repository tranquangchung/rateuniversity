-- Cúp cộng đồng (docs/CUP.md) — migration áp cho DB production đang chạy.
-- CHỈ tạo bảng mới (CREATE TABLE/TRIGGER IF NOT EXISTS), không sửa/xoá bảng cũ.
-- Áp bằng: wrangler d1 execute <db> --file migrations/cup_cong_dong.sql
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