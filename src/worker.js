import SCHOOLS from '../data/universities.json';
import { Fail, vnDay, dayStart, avg, cleanText, nowOf } from './util.js';
import { handleAuth, currentPerson, createGuest, loginEnabled, devLogin } from './auth.js';
import { handleShare } from './share.js'; // liên kết Facebook đọc được ở /s/<mã trường>
import { cupcState, cupcVote } from './cupc.js'; // Cúp cộng đồng: phần này ở src/cupc.js

const byId = new Map(SCHOOLS.map(s => [s.id, s]));
const MIN = 3, GOAL = 10000;
const need = (id, what = 'Trường') => { if (typeof id !== 'string' || !byId.has(id)) throw new Fail(400, `${what} không có trong danh sách.`); return id; };
const all = async st => (await st.all()).results;

// ---- Tổng hợp theo trường, nhớ 15 giây trong isolate ----
let aggCache = null;
export async function agg(db) { // export cho share.js dùng chung
  if (aggCache && Date.now() - aggCache.t < 15000) return aggCache.m;
  const m = new Map((await all(db.prepare('SELECT school,n,sum FROM school_agg WHERE n>0'))).map(r => [r.school, r]));
  aggCache = { t: Date.now(), m }; return m;
}
// khoanh đỏ ở mọi trang dùng chung MỘT con số — điểm xếp hạng cân bằng (points/rank
// từ ranked()). view() nhận thêm bảng hạng (rankMap) để /schools, /compare, /school kèm theo cùng nguồn.
const rankMap = m => new Map(ranked(m, 'top').map(x => [x.id, x]));
const view = (s, m, rk) => { const a = m.get(s.id); const r = rk && rk.get(s.id);
  return { ...s, avg: a ? avg(a.sum, a.n) : null, count: a ? a.n : 0, points: r ? r.points : null, rank: r ? r.rank : null }; };
export function ranked(m, sort, filter = () => true) { // export cho share.js dùng chung
  let N = 0, S = 0; for (const a of m.values()) { N += a.n; S += a.sum; }
  const mean = N ? S / N : 5.5, C = 5;
  const items = SCHOOLS.filter(s => m.has(s.id) && filter(s)).map(s => { const a = m.get(s.id); return { id: s.id, avg: avg(a.sum, a.n), count: a.n, w: (C * mean + a.sum) / (C + a.n) }; })
    .filter(x => sort === 'most' || x.count >= MIN);
  items.sort(sort === 'most' ? (a, b) => b.count - a.count || b.w - a.w : sort === 'low' ? (a, b) => a.w - b.w : (a, b) => b.w - a.w);
  return items.map(({ w, ...x }, i) => ({ ...x, points: Math.round(w * 100) / 100, rank: i + 1 }));
}
const rankOf = (m, id) => ranked(m, 'top').find(x => x.id === id)?.rank ?? null;
const histogram = async (db, id) => { const h = Array(10).fill(0); for (const r of await all(db.prepare('SELECT score,n FROM hist_agg WHERE school=?').bind(id))) h[r.score - 1] = r.n; return h; };
function median(h) {
  const n = h.reduce((a, b) => a + b, 0); if (!n) return null;
  const at = k => { let c = 0; for (let i = 0; i < 10; i++) { c += h[i]; if (c >= k) return i + 1; } };
  return (at(Math.floor((n + 1) / 2)) + at(Math.floor(n / 2) + 1)) / 2;
}
const pairView = (r, k) => ({ school: r[k], avg: avg(r.sum, r.n), count: r.n });

// ---- Đấu trường ----
function pickPair(day) {
  let x = 2166136261; for (const c of day) x = Math.imul(x ^ c.charCodeAt(0), 16777619) >>> 0;
  const rnd = n => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return Math.floor(x / 4294967296 * n); };
  const a = SCHOOLS[rnd(SCHOOLS.length)];
  const pool = SCHOOLS.filter(s => s.id !== a.id && s.field === a.field && s.region === a.region);
  const wide = pool.length ? pool : SCHOOLS.filter(s => s.id !== a.id && (s.field === a.field || s.region === a.region));
  return [a.id, wide[rnd(wide.length)].id];
}
async function battle(db, me) {
  const day = vnDay();
  let row = await db.prepare('SELECT * FROM battles WHERE day=?').bind(day).first();
  if (!row) {
    await db.prepare('INSERT INTO battles(day,a,b) VALUES(?,?,?) ON CONFLICT DO NOTHING').bind(day, ...pickPair(day)).run();
    row = await db.prepare('SELECT * FROM battles WHERE day=?').bind(day).first();
  }
  const mine = me && await db.prepare('SELECT side FROM battle_votes WHERE person=? AND day=?').bind(me.id, day).first();
  const hist = await all(db.prepare('SELECT * FROM battles WHERE day<? ORDER BY day DESC LIMIT 7').bind(day));
  const v = r => ({ date: r.day, a: r.a, b: r.b, votesA: r.va, votesB: r.vb });
  return { ...v(row), mine: mine?.side ?? null, endsAt: new Date(dayStart(day) + 86400e3).toISOString(), history: hist.filter(r => byId.has(r.a) && byId.has(r.b)).map(v) };
}

// ---- Gạch ----
async function brickState(db, me) {
  if (!me) return { today: false, school: null, streak: 0 };
  const rows = await all(db.prepare('SELECT day,school FROM bricks WHERE person=? ORDER BY day DESC LIMIT 400').bind(me.id));
  const today = vnDay(), done = rows[0]?.day === today;
  let streak = 0, d = dayStart(today) - (done ? 0 : 86400e3);
  for (const r of rows) { if (r.day !== vnDay(d)) break; streak++; d -= 86400e3; }
  return { today: done, school: done ? rows[0].school : null, streak };
}

// ---- Tranh luận ----
const COLS = 'p.*,w.tag,w.nick';
// Biệt danh "Bạn <5-6 hex>" là tên tự sinh khi chưa đặt tên thật → coi như chưa đặt: hiện "Sinh viên giấu tên", không lộ mã.
const ANON = 'Sinh viên giấu tên', OLD_NICK = /^Bạn [0-9a-f]{5,6}$/i;
const isOld = n => !n || OLD_NICK.test(n);
const dispNick = n => isOld(n) ? ANON : n;
const postView = (r, me, votes) => ({ id: r.id, school: r.school, home: r.home, tag: r.tag, nick: dispNick(r.nick), text: r.text, score: r.score, at: new Date(r.at).toISOString(), up: r.up, down: r.down, myVote: votes.get(r.id) || 0, mine: !!me && me.id === r.person, parent: r.parent });
const hot = r => { const s = r.up - r.down; return r.at / 45e6 + Math.sign(s) * Math.log10(1 + Math.abs(s)); };
// ---- nhận diện bài rác lúc đọc danh sách — không đổi cấu trúc bảng CSDL, chỉ lọc khi truy vấn ----
const VN_MARK = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđĐ]/;
const isSpamText = t => {
  const s = String(t || '');
  if (/\d{8,}/.test(s)) return true; // chuỗi số rất dài — kiểu mã test dán thẳng vào bài
  const letters = s.replace(/[^A-Za-z]/g, '');
  return letters.length >= 15 && !VN_MARK.test(s); // cả câu dài mà không một dấu tiếng Việt
};
const normText = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
function spamFlags(rows) { // số dài / không dấu / trùng nội dung với bài trước của cùng người viết → coi là rác
  const bad = new Set(), seen = new Map();
  for (const r of [...rows].sort((a, b) => a.at - b.at)) {
    if (isSpamText(r.text)) { bad.add(r.id); continue; }
    const k = r.person + '|' + normText(r.text);
    if (seen.has(k)) bad.add(r.id); else seen.set(k, r.id);
  }
  return bad;
}
async function listPosts(db, me, q) {
  const sort = q.get('sort') || 'hot', limit = Math.min(50, Math.max(1, parseInt(q.get('limit')) || 20));
  const before = Math.max(0, parseInt(q.get('before')) || 0), school = q.get('school'); if (school) need(school);
  if (sort === 'mine' && !me) return { posts: [], next: null };
  const where = ['p.hidden=0', 'p.parent IS NULL'], args = [];
  if (school) { where.push('p.school=?'); args.push(school); }
  if (sort === 'mine') { where.push('(p.person=? OR p.id IN(SELECT parent FROM posts WHERE person=? AND hidden=0 AND parent IS NOT NULL))'); args.push(me.id, me.id); }
  const isHot = sort === 'hot'; // nổi: xếp trong 200 bài mới nhất, before = vị trí; còn lại before = id
  if (!isHot && before) { where.push('p.id<?'); args.push(before); }
  let rows = await all(db.prepare(`SELECT ${COLS} FROM posts p JOIN persons w ON w.id=p.person WHERE ${where.join(' AND ')} ORDER BY p.id DESC LIMIT ?`).bind(...args, isHot ? 200 : limit + 1));
  // ẩn bài rác chờ duyệt ở mọi tab; tab "của tôi" giữ lại và gắn cờ để chủ bài thấy
  const bad = spamFlags(rows);
  if (sort !== 'mine') rows = rows.filter(r => !bad.has(r.id));
  let next = null;
  if (isHot) { rows.sort((a, b) => hot(b) - hot(a)); if (rows.length > before + limit) next = before + limit; rows = rows.slice(before, before + limit); }
  else if (rows.length > limit) { rows = rows.slice(0, limit); next = rows[limit - 1].id; }
  if (!rows.length) return { posts: [], next: null };
  const marks = a => a.map(() => '?').join(','), ids = rows.map(r => r.id);
  const reps = (await all(db.prepare(`SELECT ${COLS} FROM posts p JOIN persons w ON w.id=p.person WHERE p.parent IN(${marks(ids)}) AND p.hidden=0 ORDER BY p.id LIMIT 500`).bind(...ids))).filter(r => !isSpamText(r.text));
  const votes = new Map();
  if (me) { const every = [...ids, ...reps.map(r => r.id)]; for (let i = 0; i < every.length; i += 90) { const c = every.slice(i, i + 90); for (const v of await all(db.prepare(`SELECT post,v FROM post_votes WHERE person=? AND post IN(${marks(c)})`).bind(me.id, ...c))) votes.set(v.post, v.v); } }
  // tra post_reports cho đúng người xem — chỉ ai đã bấm báo cáo thấy nhãn của mình (khách cũng báo cáo được)
  const reported = new Set();
  if (me) for (let i = 0; i < ids.length; i += 90) { const c = ids.slice(i, i + 90); for (const v of await all(db.prepare(`SELECT post FROM post_reports WHERE person=? AND post IN(${marks(c)})`).bind(me.id, ...c))) reported.add(v.post); }
  // Người ngoài không thấy nhãn "đang chờ duyệt" — chỉ chủ bài thấy cờ khi bài của chính mình
  // bị coi là rác (tab của tôi); đủ 3 báo cáo thì bài bị ẩn.
  return { posts: rows.map(r => ({ ...postView(r, me, votes), pending: sort === 'mine' && me?.id === r.person && bad.has(r.id), reported: reported.has(r.id), replies: reps.filter(x => x.parent === r.id).map(x => postView(x, me, votes)) })), next };
}
async function mayPost(db, me) {
  const rows = await all(db.prepare('SELECT at FROM posts WHERE person=? ORDER BY id DESC LIMIT 60').bind(me.id));
  if (rows[0] && Date.now() - rows[0].at < 10000) throw new Fail(429, 'Bạn viết hơi nhanh, chờ 10 giây nhé.');
  if (rows.length === 60 && rows[59].at >= dayStart(vnDay())) throw new Fail(429, 'Hôm nay bạn đã viết đủ 60 bài, mai quay lại nhé.');
}
async function addPost(db, me, { school = null, parent = null, text, score = null, now = Date.now() }) {
  const { id } = await db.prepare('INSERT INTO posts(person,school,home,text,score,parent,at) VALUES(?,?,?,?,?,?,?) RETURNING id').bind(me.id, school, me.home, text, score, parent, now).first();
  const r = await db.prepare(`SELECT ${COLS} FROM posts p JOIN persons w ON w.id=p.person WHERE p.id=?`).bind(id).first();
  return { ...postView(r, me, new Map()), replies: [] };
}
const login = me => { if (!me?.member) throw new Fail(401, 'Bạn đăng nhập Google để bình luận nhé.', { login: true }); };
const visiblePost = async (db, id) => { const p = await db.prepare('SELECT * FROM posts WHERE id=? AND hidden=0').bind(id).first(); if (!p) throw new Fail(404, 'Bài này không còn nữa.'); return p; };

// ---- GET ----
async function get(path, q, me, env, url) {
  const db = env.DB;
  if (path === '/schools') { const m = await agg(db); const rk = rankMap(m); return { schools: SCHOOLS.map(s => view(s, m, rk)) }; }
  if (path === '/me') {
    const base = { user: me?.member ? { nick: dispNick(me.nick), named: !isOld(me.nick) } : null, loginEnabled: loginEnabled(env), devLogin: devLogin(env, url), home: me && byId.has(me.home) ? me.home : null, tag: me?.tag ?? null };
    const rs = me ? await all(db.prepare('SELECT school,score FROM ratings WHERE person=?').bind(me.id)) : [];
    return { ...base, ratings: Object.fromEntries(rs.filter(r => byId.has(r.school)).map(r => [r.school, r.score])), brick: await brickState(db, me) };
  }
  if (path === '/stats') {
    const m = await agg(db); let n = 0, s = 0; for (const a of m.values()) { n += a.n; s += a.sum; }
    return { schools: SCHOOLS.length, ratings: n, average: avg(s, n), raters: (await db.prepare("SELECT n FROM counters WHERE k='raters'").first()).n };
  }
  if (path === '/rankings') {
    const f = ['region', 'province', 'type', 'field'].filter(k => q.get(k));
    return { items: ranked(await agg(db), q.get('sort') || 'top', s => f.every(k => s[k] === q.get(k))), minVotes: MIN };
  }
  if (path === '/battle') return battle(db, me);
  if (path === '/builds') return { goal: GOAL, items: (await all(db.prepare('SELECT school,bricks,builders FROM brick_agg ORDER BY bricks DESC,school'))).filter(r => byId.has(r.school)), mine: await brickState(db, me) };
  if (path === '/cup') {
    const rows = await all(db.prepare('SELECT * FROM cup_agg ORDER BY wins DESC,finals DESC'));
    return { plays: rows.reduce((a, r) => a + r.wins, 0), champions: rows.filter(r => r.wins > 0 && byId.has(r.school)).slice(0, 20) };
  }
  if (path === '/cupc') return cupcState(db, me, env); // Cúp cộng đồng (docs/CUP.md)
  if (path === '/posts') return listPosts(db, me, q);
  if (path === '/compare') {
    const a = need(q.get('a')), b = need(q.get('b')), m = await agg(db);
    if (a === b) throw new Fail(400, 'Bạn chọn hai trường khác nhau nhé.');
    const rk = rankMap(m);
    const side = async id => ({ school: view(byId.get(id), m, rk), histogram: await histogram(db, id), rank: rankOf(m, id) });
    const pair = async (h, s) => { const r = await db.prepare('SELECT n,sum FROM pair_agg WHERE home=? AND school=?').bind(h, s).first(); return { avg: r ? avg(r.sum, r.n) : null, count: r?.n ?? 0 }; };
    const [A, B, aToB, bToA] = await Promise.all([side(a), side(b), pair(a, b), pair(b, a)]);
    return { a: A, b: B, aToB, bToA };
  }
  if (path === '/rivals') {
    const id = need(q.get('school'));
    const inn = (await all(db.prepare("SELECT home,n,sum FROM pair_agg WHERE school=? AND n>=? AND home<>'' AND home<>?").bind(id, MIN, id))).map(r => pairView(r, 'home'));
    const out = (await all(db.prepare('SELECT school,n,sum FROM pair_agg WHERE home=? AND n>=? AND school<>?').bind(id, MIN, id))).map(r => pairView(r, 'school'));
    const split = l => [l.filter(x => x.avg >= 5.5).sort((a, b) => b.avg - a.avg).slice(0, 10), l.filter(x => x.avg < 5.5).sort((a, b) => a.avg - b.avg).slice(0, 10)];
    const [lovedBy, hatedBy] = split(inn), [loves, hates] = split(out);
    const mutual = out.flatMap(o => { const i = inn.find(x => x.school === o.school); return i ? [{ school: o.school, given: o.avg, received: i.avg }] : []; }).sort((a, b) => b.given + b.received - a.given - a.received).slice(0, 10);
    return { lovedBy, hatedBy, loves, hates, mutual };
  }
  if (path === '/mystats') {
    const empty = { count: 0, average: null, histogram: Array(10).fill(0), topRated: [], lowRated: [], byRegion: [], harsh: null, battles: 0, bricks: 0, posts: 0, streak: 0 };
    if (!me) return empty;
    const rs = (await all(db.prepare('SELECT school,score FROM ratings WHERE person=?').bind(me.id))).filter(r => byId.has(r.school)), m = await agg(db);
    const cnt = async (t, x = '') => (await db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE person=? ${x}`).bind(me.id).first()).n;
    const h = Array(10).fill(0); rs.forEach(r => h[r.score - 1]++);
    const sum = rs.reduce((a, r) => a + r.score, 0), s = [...rs].sort((a, b) => b.score - a.score);
    // "mọi người" không tính phiếu của chính mình
    const others = rs.map(r => ({ mine: r.score, a: m.get(r.school) })).filter(x => x.a && x.a.n > 1).map(x => ({ mine: x.mine, crowd: (x.a.sum - x.mine) / (x.a.n - 1) }));
    const mean = k => Math.round(others.reduce((a, x) => a + x[k], 0) / others.length * 10) / 10;
    return { ...empty, count: rs.length, average: avg(sum, rs.length), histogram: h, topRated: s.slice(0, Math.min(5, Math.ceil(s.length / 2))), lowRated: s.slice(Math.ceil(s.length / 2)).slice(-5).reverse(),
      byRegion: ['bac', 'trung', 'nam'].flatMap(g => { const l = rs.filter(r => byId.get(r.school).region === g); return l.length ? [{ region: g, avg: avg(l.reduce((a, r) => a + r.score, 0), l.length), count: l.length }] : []; }),
      harsh: others.length ? { mine: mean('mine'), crowd: mean('crowd'), count: others.length } : null, battles: await cnt('battle_votes'), bricks: await cnt('bricks'), posts: await cnt('posts', 'AND hidden=0'), streak: (await brickState(db, me)).streak };
  }
  const sm = path.match(/^\/school\/([a-z0-9-]+)$/);
  if (sm && byId.has(sm[1])) {
    const id = sm[1], m = await agg(db), rk = rankMap(m);
    const [h, trend, pairs, sup, br] = await Promise.all([histogram(db, id),
      all(db.prepare('SELECT day,n,sum FROM day_agg WHERE school=? AND day>? AND n>0 ORDER BY day').bind(id, vnDay(Date.now() - 30 * 86400e3))),
      all(db.prepare("SELECT home,n,sum FROM pair_agg WHERE school=? AND n>=? AND home<>'' AND home<>?").bind(id, MIN, id)),
      db.prepare('SELECT n FROM hist_agg WHERE school=? AND score=10').bind(id).first(),
      db.prepare('SELECT bricks,builders FROM brick_agg WHERE school=?').bind(id).first()]);
    const g = pairs.filter(r => byId.has(r.home)).map(r => pairView(r, 'home')).sort((a, b) => b.avg - a.avg), top = g.filter(x => x.avg >= 5.5).slice(0, 5); // cùng mốc 5,5 với trang Đồng minh và đối thủ
    return { school: view(byId.get(id), m, rk), rank: rankOf(m, id), histogram: h, median: median(h), trend: trend.map(r => ({ date: r.day, avg: avg(r.sum, r.n), count: r.n })), highest: top, lowest: g.filter(x => x.avg < 5.5).slice(-5).reverse(), supporters: sup?.n ?? 0, bricks: br?.bricks ?? 0, builders: br?.builders ?? 0 };
  }
  throw new Fail(404, 'Không tìm thấy.');
}

// ---- POST (me luôn có) ----
async function post(path, body, me, env) {
  const db = env.DB, now = nowOf(env), day = vnDay(now); // đồng hồ dùng chung — web thật luôn là Date.now()
  if (path === '/home') { const id = body.school === null ? null : need(body.school); await db.prepare('UPDATE persons SET home=? WHERE id=?').bind(id, me.id).run(); return { ok: true }; }
  if (path === '/rate') {
    const id = need(body.school), score = body.score;
    if (score === null) { // hoàn tác lượt chấm
      await db.prepare('DELETE FROM ratings WHERE person=? AND school=?').bind(me.id, id).run(); aggCache = null;
      const a = await db.prepare('SELECT n,sum FROM school_agg WHERE school=?').bind(id).first();
      return { avg: a ? avg(a.sum, a.n) : null, count: a?.n ?? 0 };
    }
    if (!Number.isInteger(score) || score < 1 || score > 10) throw new Fail(400, 'Điểm phải là số nguyên từ 1 đến 10.');
    let text = null;
    if (body.comment != null && body.comment !== '') { login(me); text = cleanText(body.comment, 1, 500, 'Bình luận'); await mayPost(db, me); }
    await db.prepare('INSERT INTO ratings VALUES(?,?,?,?,?,?) ON CONFLICT(person,school) DO UPDATE SET score=excluded.score,home=excluded.home,day=excluded.day,at=excluded.at').bind(me.id, id, score, me.home || '', day, now).run();
    aggCache = null;
    const note = text ? (await addPost(db, me, { school: id, text, score, now })).id : undefined;
    const a = await db.prepare('SELECT n,sum FROM school_agg WHERE school=?').bind(id).first();
    // % người chấm khác đã cho thấp/cao điểm hơn mình — câu nói vui sau khi chấm.
    // Bỏ phiếu của mình khỏi tổng; phiếu của mình nằm đúng ô `score`, nên mọi ô thấp hơn
    // đều là của người khác chấm thấp hơn, mọi ô cao hơn đều là người khác chấm cao hơn.
    // Đồng điểm không nằm ở cả hai đầu — câu "khó tính hơn" phải dùng `above` thật,
    // đừng lấy 100 − below vì sẽ gộp cả phiếu đồng điểm vào.
    const hh = await histogram(db, id);
    const total = hh.reduce((p, c) => p + c, 0);
    const below = total > 1 ? Math.round(hh.slice(0, score - 1).reduce((p, c) => p + c, 0) / (total - 1) * 100) : null;
    const above = total > 1 ? Math.round(hh.slice(score).reduce((p, c) => p + c, 0) / (total - 1) * 100) : null;
    return { avg: avg(a.sum, a.n), count: a.n, post: note, below, above };
  }
  if (path === '/battle/vote') {
    if (!['a', 'b'].includes(body.side)) throw new Fail(400, 'Bạn chọn một trong hai trường nhé.');
    await battle(db, me);
    await db.prepare('INSERT INTO battle_votes VALUES(?,?,?) ON CONFLICT(person,day) DO UPDATE SET side=excluded.side').bind(me.id, day, body.side).run();
    return battle(db, me);
  }
  if (path === '/cupc/vote') return cupcVote(db, me, env, body); // Cúp cộng đồng: bầu/đổi phiếu — khách cũng được
  if (path === '/brick') {
    const id = need(body.school);
    const r = await db.prepare('INSERT INTO bricks VALUES(?,?,?) ON CONFLICT DO NOTHING').bind(me.id, day, id).run();
    if (!r.meta.changes) throw new Fail(409, 'Hôm nay bạn đã góp gạch rồi, mai quay lại nhé.');
    const t = await db.prepare('SELECT bricks,builders FROM brick_agg WHERE school=?').bind(id).first();
    return { ...t, streak: (await brickState(db, me)).streak };
  }
  if (path === '/nick') { login(me); const nick = cleanText(body.nick, 2, 20, 'Biệt danh').replace(/\s+/g, ' '); await db.prepare('UPDATE persons SET nick=? WHERE id=?').bind(nick, me.id).run(); return { nick }; }
  if (path === '/posts') {
    login(me); const text = cleanText(body.text, 1, 500, 'Bài viết'); let school = body.school ? need(body.school) : null, parent = null;
    if (body.parent != null) { if (!Number.isInteger(body.parent)) throw new Fail(400, 'Bài gốc chưa hợp lệ.'); const p = await visiblePost(db, body.parent); parent = p.parent ?? p.id; if (p.parent) await visiblePost(db, parent); school = p.school; }
    await mayPost(db, me); return { post: await addPost(db, me, { school, parent, text, now }) };
  }
  const pm = path.match(/^\/posts\/(\d{1,12})\/(vote|report|delete)$/);
  if (pm) {
    // báo cáo bài rác mở cho cả khách chưa đăng nhập — chỉ vote và xoá mới cần login
    if (pm[2] !== 'report') login(me);
    const id = +pm[1], p = await visiblePost(db, id);
    if (pm[2] === 'vote') {
      if (![1, -1, 0].includes(body.v)) throw new Fail(400, 'Phiếu chưa hợp lệ.');
      if (p.person === me.id) throw new Fail(400, 'Đây là bài của bạn mà :D');
      await db.prepare('INSERT INTO post_votes VALUES(?,?,?) ON CONFLICT(post,person) DO UPDATE SET v=excluded.v').bind(id, me.id, body.v).run();
      return { ...await db.prepare('SELECT up,down FROM posts WHERE id=?').bind(id).first(), myVote: body.v };
    }
    if (pm[2] === 'report') { if (p.person === me.id) throw new Fail(400, 'Đây là bài của bạn, bạn có thể xoá.'); await db.prepare('INSERT INTO post_reports VALUES(?,?) ON CONFLICT DO NOTHING').bind(id, me.id).run(); return { ok: true }; }
    if (p.person !== me.id) throw new Fail(403, 'Bạn chỉ xoá được bài của mình.');
    await db.prepare('UPDATE posts SET hidden=1 WHERE id=?').bind(id).run(); return { ok: true };
  }
  throw new Fail(404, 'Không tìm thấy.');
}
const NEEDS_LOGIN = /^\/(nick|posts)(\/|$)/;
const REPORT_RE = /^\/posts\/\d{1,12}\/report$/; // ngoại lệ của NEEDS_LOGIN — báo cáo không cần đăng nhập

async function readBody(req) {
  if (!(req.headers.get('Content-Type') || '').toLowerCase().startsWith('application/json')) throw new Fail(415, 'Yêu cầu phải là JSON.');
  if (+(req.headers.get('Content-Length') || 0) > 16384) throw new Fail(413, 'Nội dung quá dài.');
  const t = await req.text(); if (t.length > 16384) throw new Fail(413, 'Nội dung quá dài.');
  let b; try { b = JSON.parse(t); } catch { throw new Fail(400, 'JSON chưa hợp lệ.'); }
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Fail(400, 'JSON chưa hợp lệ.'); return b;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    const isApi = url.pathname.startsWith('/api/'), isAuth = url.pathname.startsWith('/auth/');
    if (url.pathname.startsWith('/s/') && req.method === 'GET') return handleShare(url, env); // phần này ở src/share.js
    if (!isApi && !isAuth) return env.ASSETS.fetch(req);
    try {
      if (!['GET', 'POST'].includes(req.method)) throw new Fail(405, 'Không hỗ trợ.');
      if (req.method === 'POST') {
        const o = req.headers.get('Origin'); let host = null; try { host = o && new URL(o).host; } catch { host = ''; }
        if (o && host !== url.host) throw new Fail(403, 'Yêu cầu từ trang khác bị chặn.');
        if (env.POST_LIMIT && !(await env.POST_LIMIT.limit({ key: req.headers.get('CF-Connecting-IP') || 'local' })).success) throw new Fail(429, 'Bạn thao tác hơi nhanh, chờ một phút nhé.');
      }
      if (isAuth) return await handleAuth(req, env, url);
      const path = url.pathname.slice(4); let me = await currentPerson(req, env);
      if (req.method === 'GET') return Response.json(await get(path, url.searchParams, me, env, url), { headers });
      const body = await readBody(req);
      if (NEEDS_LOGIN.test(path) && !REPORT_RE.test(path)) login(me); // REPORT_RE: khách được báo cáo bài rác
      if (!me) { const g = await createGuest(req, env, url); me = g.person; headers['Set-Cookie'] = g.setCookie; }
      return Response.json(await post(path, body, me, env), { headers });
    } catch (e) {
      if (e instanceof Fail) return Response.json({ error: e.message, ...e.extra }, { status: e.status, headers });
      console.error(e.stack); return Response.json({ error: 'Máy chủ gặp lỗi, bạn thử lại sau nhé.' }, { status: 500, headers });
    }
  },
};
