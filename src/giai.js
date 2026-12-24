// GIẢI SINH VIÊN (docs/GIAI_DAU.md) — toàn bộ logic ở file này; worker.js chỉ nối route.
// Hai loại giải:
//  - GIẢI CÓ SẴN: nằm trong data/giai.json (doc %208 tổng hợp từ báo chí), ĐỌC THẾNG, không nạp DB.
//    id trận là chuỗi (vd "tnsv-2023-ck"). official=true, by=null ("Theo báo chí").
//  - GIẢI NGƯỜI DÙNG TẠO: bảng gd_giai/gd_tran, id số. by={nick} ("Do <tên> tạo, chưa kiểm chứng").
// Phiếu đoán/bầu (gd_vote) và báo cáo (gd_report) là của MỌI người (kể cả khách) với CẢ HAI loại, lưu trong DB.
// Không trigger: mỗi giải tối đa 64 trận nên đếm phiếu lúc đọc là đủ nhanh; khi gộp tài khoản
// (auth.js) không bao giờ lo lệch số like bài viết.
import SCHOOLS from '../data/universities.json';
import GIAI_JSON from '../data/giai.json';
import { normalizeOfficial } from './giai_data.js';
import { Fail, vnDay, dayStart, cleanText, nowOf } from './util.js';

const byId = new Map(SCHOOLS.map(s => [s.id, s]));
const all = async st => (await st.all()).results;
// display nick lặp lại từ worker.js (tránh import vòng): "Bạn <hex>" tự sinh = chưa đặt tên thật.
const ANON = 'Sinh viên giấu tên', OLD_NICK = /^Bạn [0-9a-f]{5,6}$/i;
const dispNick = n => (!n || OLD_NICK.test(n)) ? ANON : n;

// ---- Giải có sẵn: chuẩn hoá một lần lúc nạp (bỏ qua mục hỏng, không bao giờ sập cả API) ----
// normalizeOfficial (src/giai_data.js) cũng đảm bảo id không phải chuỗi số thuần → không trùng
// id số của giải/trận người dùng trong route và cột gd_vote.tran chung.
const OFFICIAL = normalizeOfficial(GIAI_JSON, byId);
const offById = new Map(OFFICIAL.map(g => [g.id, g]));

const keyOf = t => t.school ? 's:' + t.school : 'n:' + t.name;
const hasResult = (m, mode, now) => mode === 'vote'
  ? (m.closeAt != null && now >= m.closeAt) // bầu chọn: hết giờ đóng là có kết quả (nhiều phiếu thắng, bằng là hoà)
  : (m.winner != null || m.sa != null);
const winnerOf = (sa, sb) => sa > sb ? 'a' : sb > sa ? 'b' : 'h';
//locked = có kết quả thật mà người xem chưa đoán (và không phải chủ giải, không bật mo=1): giấu hết sa/sb/winner/note/src/va/vb.
// tham số a/b là SỐ PHIẾU đội a/b (khớp key của counts trong voteInfo), ra ngoài đặt tên va/vb
function matchView(m, { a: va = 0, b: vb = 0, mine = null, locked = false } = {}) {
  if (locked) return { id: m.id, a: m.a, b: m.b, round: m.round, closeAt: m.closeAt, mine: null,
    va: null, vb: null, sa: null, sb: null, winner: null, note: null, src: null, locked: true };
  return { id: m.id, a: m.a, b: m.b, round: m.round, closeAt: m.closeAt, mine,
    va, vb, sa: m.sa ?? null, sb: m.sb ?? null, winner: m.winner ?? null, note: m.note ?? null, src: m.src ?? null, locked: false };
}
const teamCount = ms => new Set(ms.flatMap(m => [keyOf(m.a), keyOf(m.b)])).size;

// Phiếu + phiếu của mình cho một loạt id trận (id là TEXT — số và chuỗi lẫn lộn được).
async function voteInfo(db, me, ids) {
  const counts = new Map(), mine = new Map();
  for (let i = 0; i < ids.length; i += 90) {
    const c = ids.slice(i, i + 90), marks = c.map(() => '?').join(',');
    for (const r of await all(db.prepare(`SELECT tran,side,COUNT(*) n FROM gd_vote WHERE tran IN(${marks}) GROUP BY tran,side`).bind(...c))) {
      const e = counts.get(r.tran) || { a: 0, b: 0 }; e[r.side] = r.n; counts.set(r.tran, e);
    }
    if (me) for (const r of await all(db.prepare(`SELECT tran,side FROM gd_vote WHERE person=? AND tran IN(${marks})`).bind(me.id, ...c))) mine.set(r.tran, r.side);
  }
  return { counts, mine };
}

const rowToMatch = r => ({ id: String(r.id), a: { school: r.a_school, name: r.a_name }, b: { school: r.b_school, name: r.b_name },
  round: r.round, closeAt: r.close_at, sa: r.sa, sb: r.sb, winner: r.winner, note: r.note, src: r.src });
const isReported = async (db, id) => (await db.prepare('SELECT COUNT(*) n FROM gd_report WHERE giai=?').bind(id).first()).n >= 3;
// Giải bầu chọn: hết giờ đóng thì bên nhiều phiếu thắng, bằng phiếu (kể cả 0-0) là hoà — winner suy ra từ phiếu, không lưu.
const effMatch = (m, mode, now, c) => (mode === 'vote' && m.closeAt != null && now >= m.closeAt)
  ? { ...m, winner: c.a > c.b ? 'a' : c.b > c.a ? 'b' : 'h' } : m;

// ---- GET /api/giai?sport= ----
// Mỗi mục thêm (docs/GIAI_DAU.md, phản hồi LEAD điểm 6+9):
//  - guessed: số trận người xem đã đoán (chỉ khi có Cookie người xem; khách chưa có Cookie thì thiếu)
//  - one: giải đúng 1 trận kèm matchView của trận đó — danh sách đoán ngay tại chỗ, không vào trang riêng.
// Thứ tự trả về: giải "Theo báo chí" trước (mới nhất trước), rồi tới giải sinh viên tự tạo.
export async function giaiList(db, me, env, q) {
  const now = nowOf(env), sport = q.get('sport');
  const list = [];
  const packs = []; // {item, ids, mode, ms} — đối chiếu phiếu đoán + dựng one cho giải 1 trận
  for (const g of OFFICIAL) {
    if (sport && g.sport !== sport) continue;
    const done = g.matches.filter(m => hasResult(m, g.mode, now)).length;
    const item = { id: g.id, name: g.name, sport: g.sport, year: g.year, mode: g.mode, by: null, official: true,
      teams: teamCount(g.matches), matches: g.matches.length, done };
    list.push(item);
    packs.push({ item, ids: g.matches.map(m => m.id), mode: g.mode, ms: g.matches });
  }
  const gs = await all(db.prepare(`SELECT g.*,w.nick FROM gd_giai g LEFT JOIN persons w ON w.id=g.person WHERE (?1='' OR g.sport=?1) ORDER BY g.created DESC`).bind(sport || ''));
  if (gs.length) {
    const ids = gs.map(g => g.id), marks = ids.map(() => '?').join(',');
    const st = new Map((await all(db.prepare(`SELECT giai,COUNT(*) matches,SUM(CASE WHEN sa IS NOT NULL OR (close_at IS NOT NULL AND close_at<=?1) THEN 1 ELSE 0 END) done FROM gd_tran WHERE giai IN(${marks}) GROUP BY giai`).bind(now, ...ids))).map(r => [r.giai, r]));
    const tm = new Map((await all(db.prepare(`SELECT giai,COUNT(*) teams FROM (SELECT DISTINCT giai,a_school s,a_name n FROM gd_tran WHERE giai IN(${marks}) UNION SELECT DISTINCT giai,b_school s,b_name n FROM gd_tran WHERE giai IN(${marks})) GROUP BY giai`).bind(...ids, ...ids))).map(r => [r.giai, r.teams]));
    const rowsBy = new Map(); // giai -> các trận (cần id trận cho giải 1 trận đoán ngay trên danh sách)
    for (const r of await all(db.prepare(`SELECT * FROM gd_tran WHERE giai IN(${marks}) ORDER BY id`).bind(...ids))) {
      if (!rowsBy.has(r.giai)) rowsBy.set(r.giai, []);
      rowsBy.get(r.giai).push(rowToMatch(r));
    }
    for (const g of gs) {
      if (await isReported(db, g.id)) continue; // đủ 3 báo cáo thì ẩn khỏi danh sách (đọc đếm lúc đọc, không cần trigger)
      const c = st.get(g.id) || { matches: 0, done: 0 };
      const ms = rowsBy.get(g.id) || [];
      const item = { id: g.id, name: g.name, sport: g.sport, year: g.year, mode: g.mode, by: { nick: dispNick(g.nick) }, official: false,
        teams: tm.get(g.id) || 0, matches: c.matches, done: c.done };
      list.push(item);
      packs.push({ item, ids: ms.map(m => m.id), mode: g.mode, ms });
    }
  }
  const allIds = packs.flatMap(p => p.ids);
  const { counts, mine } = allIds.length ? await voteInfo(db, me, allIds) : { counts: new Map(), mine: new Map() };
  for (const p of packs) {
    if (me) p.item.guessed = p.ids.filter(id => mine.has(id)).length;
    if (p.ids.length === 1) { // giải 1 trận: kèm matchView để danh sách hiện nút đoán ngay
      const m = p.ms[0], c = counts.get(m.id) || { a: 0, b: 0 };
      const locked = hasResult(m, p.mode, now) && !mine.get(m.id);
      p.item.one = matchView(effMatch(m, p.mode, now, c), { ...c, mine: mine.get(m.id) || null, locked });
    }
  }
  list.sort((a, b) => (b.official - a.official) || b.year - a.year || String(a.id).localeCompare(String(b.id)));
  return { list };
}

// ---- GET /api/giai/:id?mo=1 ----
export async function giaiDetail(db, me, env, id, mo) {
  const now = nowOf(env), revealAll = mo === '1';
  const off = offById.get(id);
  if (off) {
    const { counts, mine } = await voteInfo(db, me, off.matches.map(m => m.id));
    const matches = off.matches.map(m => {
      const c = counts.get(m.id) || { a: 0, b: 0 };
      const locked = hasResult(m, off.mode, now) && !revealAll && !mine.get(m.id);
      return matchView(effMatch(m, off.mode, now, c), { ...c, mine: mine.get(m.id) || null, locked });
    });
    return { giai: { id: off.id, name: off.name, sport: off.sport, year: off.year, mode: off.mode, by: null, official: true,
      teams: teamCount(off.matches), matches: off.matches.length, done: off.matches.filter(m => hasResult(m, off.mode, now)).length },
      matches, isOwner: false };
  }
  if (!/^\d+$/.test(id)) throw new Fail(404, 'Không tìm thấy giải này.');
  const g = await db.prepare('SELECT g.*,w.nick FROM gd_giai g LEFT JOIN persons w ON w.id=g.person WHERE g.id=?').bind(+id).first();
  if (!g) throw new Fail(404, 'Không tìm thấy giải này.');
  if (await isReported(db, g.id)) throw new Fail(404, 'Không tìm thấy giải này.');
  const isOwner = !!(me?.member && me.id === g.person);
  const ms = (await all(db.prepare('SELECT * FROM gd_tran WHERE giai=? ORDER BY id').bind(g.id))).map(rowToMatch);
  const { counts, mine } = await voteInfo(db, me, ms.map(m => m.id));
  const matches = ms.map(m => {
    const c = counts.get(m.id) || { a: 0, b: 0 };
    const locked = hasResult(m, g.mode, now) && !revealAll && !isOwner && !mine.get(m.id);
    return matchView(effMatch(m, g.mode, now, c), { ...c, mine: mine.get(m.id) || null, locked });
  });
  return { giai: { id: g.id, name: g.name, sport: g.sport, year: g.year, mode: g.mode, by: { nick: dispNick(g.nick) }, official: false,
    teams: teamCount(ms), matches: ms.length, done: ms.filter(m => hasResult(m, g.mode, now)).length },
    matches, isOwner };
}

// ---- kiểm tra đầu vào ----
function teamOf(t, what) {
  if (!t || typeof t !== 'object') throw new Fail(400, `${what} chưa hợp lệ.`);
  let school = null;
  if (t.school != null && t.school !== '') {
    if (typeof t.school !== 'string' || !byId.has(t.school)) throw new Fail(400, `${what}: trường không có trong danh sách.`);
    school = t.school;
  }
  return { school, name: cleanText(t.name, 2, 60, `${what}: tên đội`) };
}
function tranOf(m, n) {
  const what = n ? `Trận ${n}` : 'Trận';
  if (!m || typeof m !== 'object') throw new Fail(400, `${what} chưa hợp lệ.`);
  const a = teamOf(m.a, `${what}: đội A`), b = teamOf(m.b, `${what}: đội B`);
  if (keyOf(a) === keyOf(b)) throw new Fail(400, `${what}: hai đội phải khác nhau.`);
  const round = cleanText(m.round, 1, 40, `${what}: vòng đấu`);
  let closeAt = null;
  if (m.closeAt != null) {
    if (!Number.isInteger(m.closeAt) || m.closeAt <= 0) throw new Fail(400, `${what}: giờ đóng chưa hợp lệ.`);
    closeAt = m.closeAt;
  }
  return { a, b, round, closeAt };
}
function srcOf(raw) { // link nguồn: chỉ https, không khoảng trắng/điều khiển, tối đa 300 ký tự
  if (typeof raw !== 'string' || !raw.trim()) throw new Fail(400, 'Kết quả thật cần kèm link nguồn (bắt đầu bằng https://).');
  const s = raw.trim();
  if (/\s/.test(s) || /[\u0000-\u001f\u007f]/.test(s) || s.length > 300) throw new Fail(400, 'Link nguồn tối đa 300 ký tự, không chứa khoảng trắng.');
  let u; try { u = new URL(s); } catch { throw new Fail(400, 'Link nguồn chưa hợp lệ.'); }
  if (u.protocol !== 'https:') throw new Fail(400, 'Link nguồn phải bắt đầu bằng https://.');
  return s;
}
const loadGiai = async (db, id) => {
  if (!/^\d+$/.test(id)) throw new Fail(404, 'Không tìm thấy giải này.');
  const g = await db.prepare('SELECT * FROM gd_giai WHERE id=?').bind(+id).first();
  if (!g) throw new Fail(404, 'Không tìm thấy giải này.');
  return g;
};
const loadOwn = async (db, me, id, action) => {
  const g = await loadGiai(db, id);
  if (g.person !== me.id) throw new Fail(403, `Bạn chỉ có thể ${action} giải của mình.`);
  return g;
};

// ---- POST /api/giai ----
export async function giaiCreate(db, me, env, body) {
  const now = nowOf(env);
  const name = cleanText(body.name, 4, 80, 'Tên giải');
  const sport = cleanText(body.sport, 2, 40, 'Môn thể thao');
  const yNow = Number(vnDay(now).slice(0, 4));
  if (!Number.isInteger(body.year) || body.year < 1900 || body.year > yNow + 1) throw new Fail(400, `Năm cần từ 1900 đến ${yNow + 1}.`);
  if (body.mode !== 'that' && body.mode !== 'vote') throw new Fail(400, 'Chế độ phải là "that" (kết quả thật) hoặc "vote" (bầu chọn).');
  if (!Array.isArray(body.matches) || !body.matches.length || body.matches.length > 64) throw new Fail(400, 'Giải cần từ 1 đến 64 trận.');
  const ms = body.matches.map((m, i) => tranOf(m, i + 1));
  const teams = teamCount(ms);
  if (teams < 2 || teams > 32) throw new Fail(400, 'Giải cần từ 2 đến 32 đội.');
  const n = (await db.prepare('SELECT COUNT(*) n FROM gd_giai WHERE person=? AND created>=?').bind(me.id, dayStart(vnDay(now))).first()).n;
  if (n >= 3) throw new Fail(429, 'Hôm nay bạn tạo đủ 3 giải rồi, mai tạo tiếp nhé.');
  const r = await db.prepare('INSERT INTO gd_giai(person,name,sport,year,mode,created) VALUES(?,?,?,?,?,?) RETURNING id').bind(me.id, name, sport, body.year, body.mode, now).first();
  await db.batch(ms.map(m => db.prepare('INSERT INTO gd_tran(giai,a_school,a_name,b_school,b_name,round,close_at,created) VALUES(?,?,?,?,?,?,?,?)')
    .bind(r.id, m.a.school, m.a.name, m.b.school, m.b.name, m.round, m.closeAt, now)));
  return giaiDetail(db, me, env, String(r.id), '0');
}

// ---- POST /api/giai/:id/tran ----
export async function giaiAddTran(db, me, env, id, body) {
  const now = nowOf(env);
  const g = await loadOwn(db, me, id, 'thêm trận');
  if ((await db.prepare('SELECT COUNT(*) n FROM gd_tran WHERE giai=?').bind(g.id).first()).n >= 64) throw new Fail(400, 'Giải tối đa 64 trận.');
  const m = tranOf(body, 1);
  const ms = (await all(db.prepare('SELECT a_school,a_name,b_school,b_name FROM gd_tran WHERE giai=?').bind(g.id)))
    .flatMap(r => [{ school: r.a_school, name: r.a_name }, { school: r.b_school, name: r.b_name }]);
  const teams = new Set([...ms.map(keyOf), keyOf(m.a), keyOf(m.b)]).size;
  if (teams > 32) throw new Fail(400, 'Giải tối đa 32 đội.');
  const r = await db.prepare('INSERT INTO gd_tran(giai,a_school,a_name,b_school,b_name,round,close_at,created) VALUES(?,?,?,?,?,?,?,?) RETURNING id')
    .bind(g.id, m.a.school, m.a.name, m.b.school, m.b.name, m.round, m.closeAt, now).first();
  const row = await db.prepare('SELECT * FROM gd_tran WHERE id=?').bind(r.id).first();
  const { counts, mine } = await voteInfo(db, me, [String(row.id)]);
  return { tran: matchView(rowToMatch(row), { ...counts.get(String(row.id)), mine: mine.get(String(row.id)) || null }) };
}

// ---- POST /api/giai/:id/ketqua ----
export async function giaiKetqua(db, me, env, id, body) {
  const g = await loadOwn(db, me, id, 'nhập kết quả');
  if (g.mode !== 'that') throw new Fail(400, 'Giải bầu chọn tự chốt kết quả theo phiếu, không cần nhập tỉ số.');
  // id trận của giải người dùng là số; client có thể nhận lại từ API dạng chuỗi nên chấp nhận cả hai
  const t = /^\d+$/.test(String(body.tran ?? '')) ? +body.tran : null;
  if (t === null) throw new Fail(400, 'Trận chưa hợp lệ.');
  const row = await db.prepare('SELECT * FROM gd_tran WHERE id=? AND giai=?').bind(t, g.id).first();
  if (!row) throw new Fail(404, 'Không tìm thấy trận này.');
  const { sa, sb } = body;
  if (!Number.isInteger(sa) || !Number.isInteger(sb) || sa < 0 || sb < 0 || sa > 99 || sb > 99) throw new Fail(400, 'Tỉ số phải là số nguyên từ 0 đến 99.');
  const src = srcOf(body.src);
  let note = null;
  if (body.note != null && body.note !== '') note = cleanText(body.note, 1, 200, 'Ghi chú');
  await db.prepare('UPDATE gd_tran SET sa=?,sb=?,note=?,src=?,winner=? WHERE id=?').bind(sa, sb, note, src, winnerOf(sa, sb), row.id).run();
  const fresh = await db.prepare('SELECT * FROM gd_tran WHERE id=?').bind(row.id).first();
  const { counts, mine } = await voteInfo(db, me, [String(row.id)]);
  return { tran: matchView(rowToMatch(fresh), { ...counts.get(String(row.id)), mine: mine.get(String(row.id)) || null }) };
}

// ---- POST /api/giai/doan {tran,side} — khách cũng được; không đổi được sau khi đóng giờ hoặc sau khi có kết quả ----
export async function giaiDoan(db, me, env, body) {
  const now = nowOf(env), t = body.tran;
  if (body.side !== 'a' && body.side !== 'b') throw new Fail(400, 'Bạn chọn một trong hai đội nhé.');
  let mode, m, tranKey;
  const off = typeof t === 'string' && t ? OFFICIAL.find(x => x.matches.some(mm => mm.id === t)) : null;
  if (off) { // trận của giải có sẵn: tìm trong OFFICIAL trước (id đã chuẩn hoá — không bao giờ trùng id số DB)
    m = off.matches.find(mm => mm.id === t);
    mode = off.mode; tranKey = t;
  } else if (Number.isInteger(t) || (typeof t === 'string' && /^\d+$/.test(t))) { // trận của giải người dùng (id số; chuỗi số cũng được)
    const row = await db.prepare('SELECT t.*,g.mode FROM gd_tran t JOIN gd_giai g ON g.id=t.giai WHERE t.id=?').bind(Number(t)).first();
    if (!row || await isReported(db, row.giai)) throw new Fail(404, 'Không tìm thấy trận này.');
    m = rowToMatch(row); mode = row.mode; tranKey = String(row.id);
  } else if (typeof t === 'string' && t) throw new Fail(404, 'Không tìm thấy trận này.'); // id trận lạ (giải có sẵn không có, DB không có)
  else throw new Fail(400, 'Trận chưa hợp lệ.');
  const prev = await db.prepare('SELECT side FROM gd_vote WHERE tran=? AND person=?').bind(tranKey, me.id).first();
  const closed = m.closeAt != null && now >= m.closeAt;
  const upsert = side => db.prepare('INSERT INTO gd_vote(tran,person,side,at) VALUES(?,?,?,?) ON CONFLICT(tran,person) DO UPDATE SET side=excluded.side,at=excluded.at').bind(tranKey, me.id, side, now);
  if (mode === 'vote') {
    // bầu chọn: hết giờ đóng là hết phiếu — không bầu mới cũng không đổi
    if (closed) throw new Fail(400, 'Trận này đã hết giờ, không bầu được nữa.');
    await upsert(body.side).run();
  } else if (m.winner != null || m.sa != null) {
    // đã có kết quả thật: được đoán MỘT lần để mở kết quả; đoán xong không đổi được nữa.
    // Hai requests cùng người đoán cùng lúc: ON CONFLICT DO NOTHING — người thua nhận 400, không sập 500.
    const lockMsg = 'Trận này đã có kết quả và bạn đã đoán rồi, không đổi được nữa.';
    if (prev) throw new Fail(400, lockMsg);
    const ins = await db.prepare('INSERT INTO gd_vote(tran,person,side,at) VALUES(?,?,?,?) ON CONFLICT(tran,person) DO NOTHING').bind(tranKey, me.id, body.side, now).run();
    if (!ins.meta?.changes) throw new Fail(400, lockMsg);
  } else {
    if (closed) throw new Fail(400, 'Trận này đã hết giờ, không đoán được nữa.');
    await upsert(body.side).run(); // chưa đóng: được đổi ý thoải mái
  }
  const { counts } = await voteInfo(db, me, [tranKey]);
  return matchView(effMatch(m, mode, now, counts.get(tranKey)), { ...counts.get(tranKey), mine: body.side });
}

// ---- POST /api/giai/:id/xoa ----
export async function giaiXoa(db, me, env, id) {
  if (offById.has(id)) throw new Fail(403, 'Giải có sẵn không xoá được — nếu thấy dữ liệu sai, bạn chờ bản cập nhật mới nhé.');
  const g = await loadOwn(db, me, id, 'xoá');
  const ids = (await all(db.prepare('SELECT id FROM gd_tran WHERE giai=?').bind(g.id))).map(r => String(r.id));
  const steps = [db.prepare('DELETE FROM gd_report WHERE giai=?').bind(g.id),
    db.prepare('DELETE FROM gd_tran WHERE giai=?').bind(g.id),
    db.prepare('DELETE FROM gd_giai WHERE id=?').bind(g.id)];
  if (ids.length) steps.unshift(db.prepare(`DELETE FROM gd_vote WHERE tran IN(${ids.map(() => '?').join(',')})`).bind(...ids));
  await db.batch(steps);
  return { ok: true };
}

// ---- POST /api/giai/:id/baocao — khách cũng được; đủ 3 người báo cáo khác nhau thì giải ẩn ----
export async function giaiBaocao(db, me, env, id) {
  const now = nowOf(env);
  if (!/^\d+$/.test(id)) throw new Fail(400, 'Giải có sẵn không nhận báo cáo — nếu thấy dữ liệu sai, bạn chờ bản cập nhật mới nhé.');
  const g = await loadGiai(db, id);
  if (g.person === me.id) throw new Fail(400, 'Đây là giải của bạn mà :D');
  await db.prepare('INSERT INTO gd_report(giai,person,at) VALUES(?,?,?) ON CONFLICT DO NOTHING').bind(g.id, me.id, now).run();
  return { ok: true };
}