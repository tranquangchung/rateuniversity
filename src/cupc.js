// CÚP CỘNG ĐỒNG (docs/CUP.md) — toàn bộ logic nằm ở file này; worker.js chỉ gọi hai dòng.
// - Không cron: mỗi lần có người mở trang, máy chủ tự tính những ngày đã qua (chỉ ghi kết quả một lần
//   bằng INSERT … ON CONFLICT DO NOTHING — hai người mở cùng lúc không sinh hai kết quả).
// - Đồng hồ: nowOf(env) — chỉ test đặt CUP_FAKE_NOW, web thật luôn dùng Date.now().
// - Bảng mới cc_* tạo bằng CREATE TABLE IF NOT EXISTS (schema.sql + migrations/cup_cong_dong.sql),
//   không sửa/xoá bảng cũ.
// - Bảng chỉ mục: cc_vote_agg (trigger giữ số phiếu), cc_result PK(week,day,idx),
//   đếm bình luận dùng chỉ mục posts_school — không quét cả bảng bài viết.
import SCHOOLS from '../data/universities.json' with { type: 'json' };
import { Fail, vnDay, dayStart, nowOf } from './util.js';

const DAY = 86400e3;
const all = async st => (await st.all()).results;
export const DAY_NAMES = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bẩy', 'Chủ nhật'];
// Mỗi ngày vòng bảng: 8 bảng × 2 trận; idx = grp*2 + số trận trong ngày.
// Mỗi cặp gặp nhau đúng một lần trong 3 ngày (vòng tròn K4).
const GROUP_PAIRS = [[[0, 1], [2, 3]], [[0, 2], [1, 3]], [[0, 3], [1, 2]]];
// Theo World Cup: A1–B2, C1–D2, E1–F2, G1–H2, B1–A2, D1–C2, F1–E2, H1–G2 (grp 0-based).
const R16 = [[0, 1], [2, 3], [4, 5], [6, 7], [1, 0], [3, 2], [5, 4], [7, 6]];
const QF = [[0, 1], [2, 3], [4, 5], [6, 7]];
const SF = [[0, 1], [2, 3]];
const FINAL = [[0, 1]];
const KO_KEYS = ['r16', 'qf', 'sf', 'f'];

// ---- thời gian (giờ VN, ngày đổi 0h) — hàm thuần, test giả ngày được ----
export const dayIdxOf = day => (new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7; // Thứ Hai=0 … Chủ nhật=6
export const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
export const mondayOf = day => addDays(day, -dayIdxOf(day));
export const matchCount = dayIdx => (dayIdx >= 0 && dayIdx <= 2) ? 16 : (dayIdx >= 3 && dayIdx <= 6) ? 8 >> (dayIdx - 3) : 0;
export const roundName = dayIdx => dayIdx <= 2 ? 'Vòng bảng' : ['Vòng 1/8', 'Tứ kết', 'Bán kết', 'Chung kết'][dayIdx - 3];

// PRNG tất định giống pickPair trong worker.js — cùng mã tuần, ai mở cũng ra cùng một kết quả.
export function seededRng(seed) {
  let x = 2166136261;
  for (const c of seed) x = Math.imul(x ^ c.charCodeAt(0), 16777619) >>> 0;
  return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; };
}

// Chọn 32 trường: nhiều lượt chấm nhận trong 7 ngày trước tuần nhất cao trước.
// lượt chấm 7 ngày chưa đủ quyết hết 32 suất thì xét tiếp theo thứ tự:
// (1) nhiều người chọn trường đó là "trường mình" nhất (persons.home),
// (2) tổng lượt chấm mọi thời cao nhất (school_agg.n),
// (3) chỉ hết cả hai mới tới bốc thăm tất định theo mã tuần.
// homes/totals/counts là Map có thể thiếu (test gọi thiếu vẫn chạy). 8 trường nhiều nhất = hạt giống, mỗi bảng 1.
export function pickRoster(week, counts, homes, totals) {
  const rng = seededRng('cc-chon:' + week);
  const pool = SCHOOLS.map(s => ({
    school: s.id,
    n: (counts && counts.get(s.id)) || 0,
    hm: (homes && homes.get(s.id)) || 0,
    tt: (totals && totals.get(s.id)) || 0,
    k: rng(),
  }));
  pool.sort((x, y) => y.n - x.n || y.hm - x.hm || y.tt - x.tt || x.k - y.k || (x.school < y.school ? -1 : x.school > y.school ? 1 : 0));
  const top = pool.slice(0, 32);
  const out = top.slice(0, 8).map((t, i) => ({ school: t.school, grp: i, rank: i + 1 }));
  const rest = top.slice(8);
  const r2 = seededRng('cc-deal:' + week); // xóc 24 đội còn lại bằng hạt giống khác, cố định theo tuần
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(r2() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  rest.forEach((t, i) => out.push({ school: t.school, grp: (i / 3) | 0, rank: 9 + i }));
  return out;
}

// Điểm trận: thắng 3, hoà 1, thua 0. Vòng KO hoà thì nhiều người bình luận hơn thắng;
// vẫn hoà → hạt giống cao hơn đi tiếp (UI phải nói rõ "thắng nhờ hạt giống").
export function decide(ap, bp, ca, cb, ra, rb, ko) {
  if (ap !== bp) return { winner: ap > bp ? 'a' : 'b', reason: 'pts' };
  if (!ko) return { winner: 'd', reason: 'draw' };
  if (ca !== cb) return { winner: ca > cb ? 'a' : 'b', reason: 'comments' };
  return { winner: ra <= rb ? 'a' : 'b', reason: 'seed' };
}

export function groupDayMatches(dayIdx, teams) {
  const byGrp = Array.from({ length: 8 }, () => []);
  for (const t of teams) byGrp[t.grp].push(t);
  for (const g of byGrp) g.sort((x, y) => x.rank - y.rank);
  const out = [];
  for (let g = 0; g < 8; g++) GROUP_PAIRS[dayIdx].forEach(([x, y], pi) => {
    out.push({ idx: g * 2 + pi, grp: g, a: byGrp[g][x].school, b: byGrp[g][y].school, ra: byGrp[g][x].rank, rb: byGrp[g][y].rank });
  });
  return out;
}

// res: Map 'day|idx' -> kết quả đã chốt.BXếp bảng: điểm (3/1/0) → hiệu số điểm trận → tổng điểm trận → hạt giống.
export function groupStandings(teams, res) {
  const byGrp = Array.from({ length: 8 }, () => []);
  for (const t of teams) byGrp[t.grp].push({ school: t.school, seed: t.rank, grp: t.grp, played: 0, mp: 0, diff: 0, mpts: 0 });
  for (let d = 0; d <= 2; d++) for (const m of groupDayMatches(d, teams)) {
    const r = res.get(d + '|' + m.idx);
    if (!r) continue;
    const A = byGrp[m.grp].find(x => x.school === m.a), B = byGrp[m.grp].find(x => x.school === m.b);
    if (!A || !B) continue;
    A.played++; B.played++;
    A.diff += r.apts - r.bpts; B.diff += r.bpts - r.apts;
    A.mpts += r.apts; B.mpts += r.bpts;
    if (r.winner === 'a') A.mp += 3; else if (r.winner === 'b') B.mp += 3; else { A.mp += 1; B.mp += 1; }
  }
  return byGrp.map(g => g.sort((x, y) => y.mp - x.mp || y.diff - x.diff || y.mpts - x.mpts || x.seed - y.seed));
}

// Nhánh KO: 'done' = số ngày đã chốt của tuần (0..7). Vòng dayIdx=3+d hiện đội khi done >= 3+d.
export function koStages(teams, res, done) {
  const bySchool = new Map(teams.map(t => [t.school, t]));
  const norm = t => (t ? { school: t.school, seed: t.seed ?? t.rank } : null); // BXH dùng `seed`, dòng cc_team dùng `rank`
  const st = groupStandings(teams, res);
  const prevWin = d => i => {
    const r = res.get(d + '|' + i);
    return r && r.winner !== 'd' ? norm(bySchool.get(r.winner === 'a' ? r.a : r.b)) : null;
  };
  const out = {};
  const mk = (stage, day, pairs, teamFor) => {
    const ready = done >= day;
    out[stage] = pairs.map((pair, i) => {
      const r = res.get(day + '|' + i);
      const [ta, tb] = ready ? teamFor(pair, i) : [null, null];
      return { idx: i, a: ta ? ta.school : null, b: tb ? tb.school : null, ra: ta ? ta.seed : null, rb: tb ? tb.seed : null,
        winner: r ? r.winner : null, reason: r ? r.reason : null };
    });
  };
  const pw3 = prevWin(3), pw4 = prevWin(4), pw5 = prevWin(5);
  mk('r16', 3, R16, ([w, rr]) => [norm(st[w][0]), norm(st[rr][1])]);
  mk('qf', 4, QF, ([x, y]) => [pw3(x), pw3(y)]);
  mk('sf', 5, SF, ([x, y]) => [pw4(x), pw4(y)]);
  mk('f', 6, FINAL, ([x, y]) => [pw5(x), pw5(y)]);
  return out;
}

function koDayMatches(dayIdx, teams, res) {
  return koStages(teams, res, dayIdx)[KO_KEYS[dayIdx - 3]].filter(s => s.a && s.b)
    .map(s => ({ idx: s.idx, a: s.a, b: s.b, ra: s.ra, rb: s.rb }));
}

// ---- phần chạm DB ----
async function weekResults(db, week) {
  const rows = await all(db.prepare('SELECT day,idx,a,b,apts,bpts,acm,bcm,winner,reason FROM cc_result WHERE week=?').bind(week));
  return new Map(rows.map(r => [dayIdxOf(r.day) + '|' + r.idx, r])); // khoá theo số ngày trong tuần (0..6) — nhóm + nhánh KO tra theo khoá này
}

// Số phiếu mỗi trận + số người bình luận mỗi trường trong ngày (chỉ mục, không quét bảng posts).
async function withCounts(db, week, day, matches) {
  const v = new Map();
  for (const r of await all(db.prepare('SELECT idx,side,n FROM cc_vote_agg WHERE week=? AND day=?').bind(week, day)))
    v.set(r.idx + r.side, r.n);
  const schools = [...new Set(matches.flatMap(m => [m.a, m.b]))].filter(Boolean);
  const cm = new Map();
  if (schools.length) {
    const from = dayStart(day), to = from + DAY;
    for (const r of await all(db.prepare(`SELECT school,COUNT(DISTINCT person) n FROM posts WHERE school IN(${schools.map(() => '?').join(',')}) AND hidden=0 AND parent IS NULL AND at>=? AND at<? GROUP BY school`).bind(...schools, from, to)))
      cm.set(r.school, r.n);
  }
  return matches.map(m => {
    const av = v.get(m.idx + 'a') || 0, bv = v.get(m.idx + 'b') || 0, ac = cm.get(m.a) || 0, bc = cm.get(m.b) || 0;
    return { ...m, av, bv, ac, bc, ap: av + 3 * ac, bp: bv + 3 * bc };
  });
}

// Danh sách 32 đội của tuần — khoá ngay lần mở đầu tuần, cả tuần không đổi.
async function ensureTeams(db, week, now) {
  await db.prepare('INSERT INTO cc_week(week,created) VALUES(?,?) ON CONFLICT(week) DO NOTHING').bind(week, now).run();
  const q = 'SELECT school,grp,rank FROM cc_team WHERE week=? ORDER BY rank';
  let rows = await all(db.prepare(q).bind(week));
  if (!rows.length) {
    // Batch = một transaction: hai người mở cùng lúc cũng không đội hình lỗi.
    const counts = new Map((await all(db.prepare('SELECT school,SUM(n) n FROM day_agg WHERE day>=? AND day<? GROUP BY school').bind(addDays(week, -7), week))).map(r => [r.school, r.n]));
    // số người chọn "trường mình" + tổng lượt chấm mọi thời — pickRoster
    // chỉ dùng khi lượt chấm 7 ngày trước không đủ quyết hết 32 suất (thứ tự ưu tiên trong hàm).
    const homes = new Map((await all(db.prepare("SELECT home, COUNT(*) n FROM persons WHERE home IS NOT NULL AND home <> '' GROUP BY home"))).map(r => [r.home, r.n]));
    const totals = new Map((await all(db.prepare('SELECT school, n FROM school_agg'))).map(r => [r.school, r.n]));
    const teams = pickRoster(week, counts, homes, totals);
    await db.batch([db.prepare('DELETE FROM cc_team WHERE week=?').bind(week),
      ...teams.map(t => db.prepare('INSERT INTO cc_team(week,school,grp,rank) VALUES(?,?,?,?)').bind(week, t.school, t.grp, t.rank))]);
    rows = await all(db.prepare(q).bind(week));
  }
  return rows;
}

// Chốt kết quả một ngày (ghi một lần, gọi lại là no-op).
async function finalizeDay(db, week, dayIdx, teams) {
  const need = matchCount(dayIdx);
  if (!need) return;
  const day = addDays(week, dayIdx);
  const cnt = await db.prepare('SELECT COUNT(*) n FROM cc_result WHERE week=? AND day=?').bind(week, day).first();
  if (cnt && cnt.n >= need) return;
  const res = await weekResults(db, week);
  const raw = dayIdx <= 2 ? groupDayMatches(dayIdx, teams) : koDayMatches(dayIdx, teams, res);
  const matches = await withCounts(db, week, day, raw);
  const stmts = [];
  for (const m of matches) {
    if (!m.a || !m.b) continue;
    const d = decide(m.ap, m.bp, m.ac, m.bc, m.ra, m.rb, dayIdx >= 3);
    stmts.push(db.prepare('INSERT INTO cc_result(week,day,idx,a,b,apts,bpts,acm,bcm,winner,reason) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(week,day,idx) DO NOTHING')
      .bind(week, day, m.idx, m.a, m.b, m.ap, m.bp, m.ac, m.bc, d.winner, d.reason));
  }
  if (stmts.length) await db.batch(stmts);
}

// Tuần đã qua: chốt đủ 7 ngày + nhà vô địch (chỉ khi tuần kết thúc — chung kết Chủ nhật là trận trực tiếp của hôm đó).
async function finalizeWeek(db, week, now) {
  const teams = await ensureTeams(db, week, now);
  for (let d = 0; d <= 6; d++) await finalizeDay(db, week, d, teams);
  const f = await db.prepare('SELECT a,b,winner FROM cc_result WHERE week=? AND day=? AND idx=0').bind(week, addDays(week, 6)).first();
  if (f && f.winner !== 'd') {
    const school = f.winner === 'a' ? f.a : f.b, runner = f.winner === 'a' ? f.b : f.a;
    await db.prepare('INSERT INTO cc_champion(week,school,runner_up,at) VALUES(?,?,?,?) ON CONFLICT(week) DO NOTHING').bind(week, school, runner, now).run();
  }
}

// Mỗi lần mở: chốt các tuần cũ chưa đóng, chốt đội hình + các ngày đã qua của tuần hiện tại.
export async function cupcEnsure(db, env, now) {
  const today = vnDay(now), week = mondayOf(today), dayIdx = dayIdxOf(today);
  const old = await all(db.prepare('SELECT week FROM cc_week WHERE week<? ORDER BY week DESC LIMIT 4').bind(week));
  for (const r of old.reverse()) await finalizeWeek(db, r.week, now);
  const teams = await ensureTeams(db, week, now);
  for (let d = 0; d < dayIdx; d++) await finalizeDay(db, week, d, teams); // vòng KO cần kết quả ngày trước — đi theo thứ tự
  return { today, week, dayIdx, teams };
}

export async function cupcState(db, me, env) {
  const now = nowOf(env);
  const { today, week, dayIdx, teams } = await cupcEnsure(db, env, now);
  const allRes = await all(db.prepare('SELECT day,idx,a,b,apts,bpts,acm,bcm,winner,reason FROM cc_result WHERE week=? ORDER BY day,idx').bind(week));
  const res = new Map(allRes.map(r => [dayIdxOf(r.day) + '|' + r.idx, r])); // khoá = số ngày trong tuần, khớp groupStandings/koStages
  const todaysRaw = dayIdx <= 2 ? groupDayMatches(dayIdx, teams) : koDayMatches(dayIdx, teams, res);
  const mine = new Map();
  if (me) for (const r of await all(db.prepare('SELECT idx,side FROM cc_vote WHERE person=? AND week=? AND day=?').bind(me.id, week, today)))
    mine.set(r.idx, r.side);
  const todays = (await withCounts(db, week, today, todaysRaw)).filter(m => m.a && m.b).map(m => ({
    idx: m.idx, grp: m.grp ?? null, a: m.a, b: m.b, av: m.av, bv: m.bv, ac: m.ac, bc: m.bc, ap: m.ap, bp: m.bp, mine: mine.get(m.idx) || null,
  }));
  const groups = groupStandings(teams, res).map((g, gi) => g.map((r, pos) => ({
    school: r.school, grp: gi, seed: r.seed, pos: pos + 1, played: r.played, mp: r.mp, diff: r.diff, mpts: r.mpts,
  })));
  const results = allRes.map(r => ({ day: dayIdxOf(r.day), idx: r.idx, a: r.a, b: r.b, ap: r.apts, bp: r.bpts, ac: r.acm, bc: r.bcm, winner: r.winner, reason: r.reason }));
  const champions = await all(db.prepare('SELECT week,school,runner_up FROM cc_champion ORDER BY week DESC LIMIT 20'));
  const schedule = DAY_NAMES.map((name, i) => ({ day: addDays(week, i), name, round: roundName(i), n: matchCount(i), done: i < dayIdx, today: i === dayIdx }));
  return {
    now, today, week, dayIdx, endsAt: dayStart(today) + DAY,
    roster: teams.map(t => ({ school: t.school, grp: t.grp, rank: t.rank })),
    groups, todays, bracket: koStages(teams, res, dayIdx), results, champions, schedule,
  };
}

// bầu / đổi phiếu đến hết ngày hôm nay; mỗi người một phiếu mỗi trận.
export async function cupcVote(db, me, env, body) {
  const now = nowOf(env);
  const { today, week, dayIdx, teams } = await cupcEnsure(db, env, now);
  if (!body || body.day !== today) throw new Fail(400, 'Chỉ bầu được trận đang diễn ra hôm nay.');
  const idx = body.idx;
  if (!Number.isInteger(idx) || idx < 0 || idx >= matchCount(dayIdx)) throw new Fail(400, 'Trận đấu không hợp lệ.');
  const res = await weekResults(db, week);
  const raw = dayIdx <= 2 ? groupDayMatches(dayIdx, teams) : koDayMatches(dayIdx, teams, res);
  const m = raw.find(x => x.idx === idx);
  if (!m) throw new Fail(400, 'Trận đấu không hợp lệ.');
  if (!body.school || (body.school !== m.a && body.school !== m.b)) throw new Fail(400, 'Trường này không thuộc trận đấu.');
  const side = body.school === m.a ? 'a' : 'b';
  await db.prepare('INSERT INTO cc_vote(person,week,day,idx,side,at) VALUES(?,?,?,?,?,?) ON CONFLICT(person,week,day,idx) DO UPDATE SET side=excluded.side,at=excluded.at')
    .bind(me.id, week, today, idx, side, now).run();
  const [live] = await withCounts(db, week, today, [m]);
  return { ok: true, side, match: { idx: live.idx, grp: live.grp ?? null, a: live.a, b: live.b, av: live.av, bv: live.bv, ac: live.ac, bc: live.bc, ap: live.ap, bp: live.bp, mine: side } };
}