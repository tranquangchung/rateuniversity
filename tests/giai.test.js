// GIẢI SINH VIÊN (docs/GIAI_DAU.md) — tích hợp qua API thật (wrangler dev + D1 local).
// Đồng hồ giả CUP_FAKE_NOW: T0 = 09:00 24/12/2026; bài test "đóng giờ" khởi động lại ở T1 = T0+2h,
// dùng lại thư mục dữ liệu (kiểu Cúp cộng đồng). Các test trong file chạy TUẦN TỰ theo thứ tự viết.
// Giải có sẵn (data/giai.json): bài test phụ thuộc dữ liệu tự bỏ qua khi file còn rỗng (%208 chưa nạp).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { startServer, newClient, devLogin } from './helper.js';
import SCHOOLS_JSON from '../data/universities.json' with { type: 'json' };
import GIAI_JSON from '../data/giai.json' with { type: 'json' };
import { normalizeOfficial } from '../src/giai_data.js';

const T0 = Date.parse('2026-12-24T09:00:00+07:00'), HOUR = 3600e3, T1 = T0 + 2 * HOUR;
const SH = SCHOOLS_JSON.map(s => s.id);
const OFFICIAL = (Array.isArray(GIAI_JSON) ? GIAI_JSON : []).filter(g => g && g.id != null && Array.isArray(g.matches) && g.matches.length);
const TEAM = i => ({ school: SH[i % SH.length], name: 'Đội số ' + (i % SH.length) });

let srv = null, tmp = null, url = null;
const dirs = new Set();
async function boot(ms, reuse = false) {
  if (srv) { await srv.stop(); srv = null; }
  srv = await startServer({ vars: { CUP_FAKE_NOW: ms }, reuse: reuse ? tmp : undefined, keep: true });
  tmp = srv.tmp; dirs.add(tmp); url = srv.url;
}
before(() => boot(T0));
after(async () => {
  if (srv) await srv.stop();
  for (const d of dirs) await rm(d, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
});

// ---- trợ giúp ----
const mkTran = (i, j, over = {}) => ({ a: TEAM(i), b: TEAM(j), round: 'Vòng bảng', closeAt: null, ...over });
const mkGiai = (over = {}) => ({ name: 'Giải test bóng đá', sport: 'Bóng đá', year: 2026, mode: 'that', matches: [mkTran(0, 1)], ...over });
async function create(c, over = {}) {
  const r = await c.post('/api/giai', mkGiai(over));
  assert.equal(r.status, 200, 'tạo giải phải 200: ' + JSON.stringify(r.json));
  return r.json;
}
const det = (c, id, q = '') => c.get('/api/giai/' + id + q);

test('tạo giải: trả đúng hợp đồng (Giải + trận) cho cả hai chế độ', async () => {
  const u = await devLogin(url, 'taogia1');
  const d = await create(u);
  assert.equal(d.isOwner, true);
  assert.deepEqual(Object.keys(d.giai).sort(), ['by', 'done', 'id', 'matches', 'mode', 'name', 'official', 'sport', 'teams', 'year']);
  assert.equal(d.giai.official, false);
  assert.equal(d.giai.mode, 'that');
  assert.deepEqual(d.giai.by, { nick: 'Sinh viên giấu tên' }, 'chưa đặt biệt danh thì hiện giấu tên');
  assert.equal(d.giai.teams, 2); assert.equal(d.giai.matches, 1); assert.equal(d.giai.done, 0);
  assert.deepEqual(Object.keys(d.matches[0]).sort(), ['a', 'b', 'closeAt', 'id', 'locked', 'mine', 'note', 'round', 'sa', 'sb', 'src', 'va', 'vb', 'winner']);
  const v = await create(u, { name: 'Giải bầu chọn đồng đội', mode: 'vote' });
  assert.equal(v.giai.mode, 'vote');
});

test('tạo giải: dữ liệu xấu bị chặn 400 (tên/môn/năm/chế độ/trận/đội/trường/trùng đội/giờ đóng)', async () => {
  const u = await devLogin(url, 'loaibad');
  const bad = [
    { name: 'nhí' }, { name: 'Giải abc.com bóng đá' }, { name: 'Giải đm gì đây' },
    { sport: 'x' }, { year: 1800 }, { year: '2026' }, { mode: 'abc' },
    { matches: [] }, { matches: 'abc' },
    { matches: [mkTran(0, 1, { a: { school: SH[0], name: 'a' } })] },
    { matches: [mkTran(0, 1, { a: { school: 'truongao', name: 'Mâytest' } })] },
    { matches: [mkTran(0, 0)] },
    { matches: [mkTran(0, 1, { round: '' })] },
    { matches: [mkTran(0, 1, { closeAt: 'mai' })] }, { matches: [mkTran(0, 1, { closeAt: -5 })] },
    { matches: [mkTran(0, 1, { b: null })] },
  ];
  for (const b of bad) {
    const r = await u.post('/api/giai', mkGiai(b));
    assert.equal(r.status, 400, 'phải chặn ' + JSON.stringify(b) + ': ' + JSON.stringify(r.json));
  }
  const ok = await create(u);
  assert.ok(ok.giai.id, 'dữ liệu tốt vẫn tạo được sau loạt lỗi');
});

test('giới hạn: mỗi người 3 giải/ngày', async () => {
  const u = await devLogin(url, 'bongoi');
  for (let i = 0; i < 3; i++) await create(u, { name: 'Giải số ' + i });
  const r = await u.post('/api/giai', mkGiai({ name: 'Giải thứ tư' }));
  assert.equal(r.status, 429, 'giải thứ 4 trong ngày phải bị chặn');
});

test('giới hạn: 64 trận/giải — tạo 64 được, chèn/thêm trận 65 bị chặn; thêm trận hợp lệ thì xong', async () => {
  const u = await devLogin(url, 'sotran');
  const many = Array.from({ length: 64 }, (_, i) => mkTran(i % 6, (i + 1) % 6));
  assert.equal((await u.post('/api/giai', mkGiai({ matches: [...many, mkTran(0, 1)] }))).status, 400, 'tạo với 65 trận phải chặn');
  const d = await create(u, { matches: many });
  assert.equal(d.giai.matches, 64);
  assert.equal((await u.post(`/api/giai/${d.giai.id}/tran`, mkTran(2, 3))).status, 400, 'trận thứ 65 phải bị chặn');
  const g2 = await create(u, { name: 'Giải thêm trận' });
  const add = await u.post(`/api/giai/${g2.giai.id}/tran`, mkTran(2, 3));
  assert.equal(add.status, 200, 'thêm trận: ' + JSON.stringify(add.json));
  assert.equal(add.json.tran.round, 'Vòng bảng');
  assert.equal((await det(u, g2.giai.id)).json.giai.matches, 2);
  assert.equal((await u.post(`/api/giai/${g2.giai.id}/tran`, { a: TEAM(0) })).status, 400);
});

test('GET /api/giai: lọc theo môn, by/official, đếm teams-matches-done', async () => {
  const u = await devLogin(url, 'danachuan');
  await u.post('/api/nick', { nick: 'An Tester' });
  const g1 = await create(u, { name: 'Giải bóng đá mở rộng', sport: 'Bóng đá', matches: [mkTran(0, 1), mkTran(1, 2), mkTran(2, 3)] });
  await u.post(`/api/giai/${g1.giai.id}/ketqua`, { tran: g1.matches[0].id, sa: 2, sb: 1, src: 'https://plo.vn/test' });
  const g2 = await create(u, { name: 'Giải cầu lông vui', sport: 'Cầu lông', mode: 'vote' });
  const list = (await u.get('/api/giai')).json.list;
  const e1 = list.find(x => x.id === g1.giai.id), e2 = list.find(x => x.id === g2.giai.id);
  assert.ok(e1 && e2, 'hai giải phải có trong danh sách');
  assert.deepEqual([e1.name, e1.sport, e1.year, e1.mode, e1.official], ['Giải bóng đá mở rộng', 'Bóng đá', 2026, 'that', false]);
  assert.deepEqual(e1.by, { nick: 'An Tester' });
  assert.equal(e1.teams, 4); assert.equal(e1.matches, 3); assert.equal(e1.done, 1);
  assert.equal(e2.mode, 'vote'); assert.equal(e2.done, 0);
  const only = (await u.get('/api/giai?sport=' + encodeURIComponent('Bóng đá'))).json.list;
  assert.ok(only.every(x => x.sport === 'Bóng đá'), 'lọc môn phải đúng');
  assert.ok(only.some(x => x.id === g1.giai.id) && !only.some(x => x.id === g2.giai.id));
  if (OFFICIAL.length) {
    const off = list.find(x => OFFICIAL.some(g => String(g.id) === String(x.id)));
    assert.ok(off, 'giải có sẵn phải nằm trong danh sách');
    assert.equal(off.official, true); assert.equal(off.by, null); assert.equal(typeof off.id, 'string');
  }
});

test('chi tiết giải: isOwner đúng người tạo, giải lạ 404', async () => {
  const u = await devLogin(url, 'chuditest');
  const g = await create(u, { name: 'Giải chi tiết' });
  const other = await devLogin(url, 'nguoixem');
  assert.equal((await det(u, g.giai.id)).json.isOwner, true);
  assert.equal((await det(other, g.giai.id)).json.isOwner, false);
  assert.equal((await det(other, g.giai.id, '?mo=1')).status, 200);
  for (const id of ['999999', 'khongcohaidau', '1abc']) assert.equal((await det(other, id)).status, 404, id + ' phải 404');
});

test('giấu kết quả: người chưa đoán thấy locked, không lộ sa/sb/winner/note/src/va/vb; mo=1 và chủ giải thấy hết', async () => {
  const u = await devLogin(url, 'taoketqua');
  const g = await create(u, { name: 'Giải có kết quả', matches: [mkTran(0, 1), mkTran(2, 3)] });
  const k = await u.post(`/api/giai/${g.giai.id}/ketqua`, { tran: g.matches[0].id, sa: 3, sb: 1, note: 'Diễn biến hay', src: 'https://vnexpress.net/chung-ket' });
  assert.equal(k.status, 200, 'nhập kết quả: ' + JSON.stringify(k.json));
  const guest = newClient(url);
  const d = (await det(guest, g.giai.id)).json;
  const m1 = d.matches[0], m2 = d.matches[1];
  assert.equal(m1.locked, true, 'trận có kết quả phải locked với người chưa đoán');
  for (const key of ['sa', 'sb', 'winner', 'note', 'src', 'va', 'vb']) assert.equal(m1[key], null, key + ' phải bị giấu');
  assert.equal(m2.locked, false); assert.equal(m2.winner, null);
  const dm = (await det(guest, g.giai.id, '?mo=1')).json.matches[0];
  assert.equal(dm.locked, false);
  assert.deepEqual([dm.sa, dm.sb, dm.winner], [3, 1, 'a']);
  assert.equal(dm.src, 'https://vnexpress.net/chung-ket'); assert.equal(dm.note, 'Diễn biến hay');
  const du = (await det(u, g.giai.id)).json;
  assert.equal(du.isOwner, true);
  assert.equal(du.matches[0].locked, false, 'chủ giải luôn thấy kết quả');
});

test('đoán trận có kết quả: đoán mở kết quả, đoán lại bị chặn; phiếu đếm cho % đoán đúng', async () => {
  const u = await devLogin(url, 'doanchung');
  const g = await create(u, { name: 'Giải đoán kết quả' });
  const t1 = g.matches[0].id;
  await u.post(`/api/giai/${g.giai.id}/ketqua`, { tran: t1, sa: 2, sb: 0, src: 'https://plo.vn/a' });
  const g1 = newClient(url), g2 = newClient(url);
  const r1 = await g1.post('/api/giai/doan', { tran: t1, side: 'a' });
  assert.equal(r1.status, 200, 'đoán trận có kết quả phải mở được: ' + JSON.stringify(r1.json));
  assert.equal(r1.json.locked, false);
  assert.deepEqual([r1.json.sa, r1.json.sb, r1.json.winner, r1.json.mine], [2, 0, 'a', 'a']);
  assert.equal((await g1.post('/api/giai/doan', { tran: t1, side: 'b' })).status, 400, 'không cho đổi đoán sau khi có kết quả');
  assert.equal((await g2.post('/api/giai/doan', { tran: t1, side: 'b' })).status, 200);
  const d1 = (await det(g1, g.giai.id)).json.matches[0];
  assert.equal(d1.locked, false);
  assert.deepEqual([d1.va, d1.vb, d1.mine], [1, 1, 'a'], 'phiếu hai chiều để tính % đoán đúng');
  const d2 = (await det(g2, g.giai.id)).json.matches[0];
  assert.deepEqual([d2.va, d2.vb, d2.mine], [1, 1, 'b']);
  assert.equal((await g1.post('/api/giai/doan', { tran: t1, side: 'c' })).status, 400, 'side lạ phải chặn');
  assert.equal((await g1.post('/api/giai/doan', { tran: 'khongcotran', side: 'a' })).status, 404);
  assert.equal((await g1.post('/api/giai/doan', { tran: null, side: 'a' })).status, 400);
});

let voteG = null;
test('đoán giải bầu chọn: đổi phiếu thoải mái tới giờ đóng; closeAt null không bao giờ đóng', async () => {
  const u = await devLogin(url, 'taobau');
  voteG = await create(u, { name: 'Giải bầu chọn đồng đội', mode: 'vote', matches: [
    mkTran(0, 1, { closeAt: T0 + HOUR }), mkTran(2, 3), mkTran(4, 5, { closeAt: T0 + HOUR })] });
  const [m1, m2, m3] = voteG.matches;
  const g1 = newClient(url), g2 = newClient(url);
  assert.equal((await g1.post('/api/giai/doan', { tran: m1.id, side: 'a' })).status, 200);
  const ch = await g1.post('/api/giai/doan', { tran: m1.id, side: 'b' });
  assert.equal(ch.status, 200, 'chưa hết giờ phải đổi được phiếu: ' + JSON.stringify(ch.json));
  assert.equal(ch.json.mine, 'b');
  let d = (await det(g1, voteG.giai.id)).json;
  assert.deepEqual([d.matches[0].va, d.matches[0].vb, d.matches[0].mine], [0, 1, 'b'], 'đổi phiếu không cộng hai lần');
  assert.equal((await g2.post('/api/giai/doan', { tran: m2.id, side: 'b' })).status, 200);
  d = (await det(g2, voteG.giai.id)).json;
  assert.deepEqual([d.matches[1].va, d.matches[1].vb], [0, 1]);
  // thêm phiếu cho trận sắp hoà: 1-1
  assert.equal((await g1.post('/api/giai/doan', { tran: m3.id, side: 'a' })).status, 200);
  assert.equal((await g2.post('/api/giai/doan', { tran: m3.id, side: 'b' })).status, 200);
});

test('hết giờ đóng (đồng hồ nhảy +2h): hết phiếu; nhiều phiếu thắng; bằng phiếu là hoà', async () => {
  await boot(T1, true);
  const [m1, m2, m3] = voteG.matches;
  const g3 = newClient(url);
  assert.equal((await g3.post('/api/giai/doan', { tran: m1.id, side: 'a' })).status, 400, 'hết giờ không bầu được');
  const d = (await det(g3, voteG.giai.id)).json;
  assert.equal(d.matches[0].locked, true, 'trận đã đóng phải khoá với người chưa bầu');
  assert.equal(d.matches[1].locked, false, 'trận closeAt null không khoá');
  const dm = (await det(g3, voteG.giai.id, '?mo=1')).json.matches;
  assert.equal(dm[0].winner, 'b', '0-1 sau đóng: bên nhiều phiếu thắng');
  assert.deepEqual([dm[0].va, dm[0].vb], [0, 1]);
  assert.equal(dm[2].winner, 'h', '1-1 sau đóng: bằng phiếu là hoà');
  const ch = await g3.post('/api/giai/doan', { tran: m2.id, side: 'a' });
  assert.equal(ch.status, 200, 'closeAt null vẫn bầu đổi được sau 2 giờ');
  assert.equal(ch.json.mine, 'a');
  const d2 = (await det(g3, voteG.giai.id, '?mo=1')).json.matches[1];
  assert.deepEqual([d2.va, d2.vb], [1, 1]);
});

test('quyền: khách tạo/thêm trận/nhập kết quả/xoá bị 401 (login:true); người lạ 403; khách được đoán + báo cáo', async () => {
  const u = await devLogin(url, 'chinhchu');
  const g = await create(u, { name: 'Giải quyền hạn' });
  const guest = newClient(url), other = await devLogin(url, 'nguoila');
  const guestCalls = [
    ['/api/giai', mkGiai({ name: 'Giải của khách' })],
    [`/api/giai/${g.giai.id}/tran`, mkTran(0, 1)],
    [`/api/giai/${g.giai.id}/ketqua`, { tran: g.matches[0].id, sa: 1, sb: 0, src: 'https://x.com' }],
    [`/api/giai/${g.giai.id}/xoa`, {}],
  ];
  for (const [p, b] of guestCalls) {
    const r = await guest.post(p, b);
    assert.equal(r.status, 401, p + ': khách phải bị chặn đăng nhập');
    assert.equal(r.json.login, true, p + ': phải kèm login:true để client dẫn đi đăng nhập');
  }
  for (const [p, b] of guestCalls.slice(1)) {
    assert.equal((await other.post(p, b)).status, 403, p + ': người lạ phải bị chặn');
  }
  assert.equal((await guest.post('/api/giai/doan', { tran: g.matches[0].id, side: 'a' })).status, 200, 'khách được đoán');
  assert.equal((await guest.post(`/api/giai/${g.giai.id}/baocao`, {})).status, 200, 'khách được báo cáo');
  assert.equal((await other.post('/api/giai/999999/xoa', {})).status, 404, 'xoá giải không tồn tại phải 404');
});

test('link nguồn: chỉ https, ≤300 ký tự, không khoảng trắng/ký tự xuống dòng; thiếu là chặn', async () => {
  const u = await devLogin(url, 'linknguon');
  const g = await create(u, { name: 'Giải link nguồn' });
  const t1 = g.matches[0].id;
  const bad = [undefined, null, '', 'http://plo.vn/a', 'ftp://x.com/a', 'https://' + 'a'.repeat(295),
    'https://plo.vn/a b', 'https://plo.vn/a\nb'];
  for (const src of bad) {
    const r = await u.post(`/api/giai/${g.giai.id}/ketqua`, { tran: t1, sa: 1, sb: 0, src });
    assert.equal(r.status, 400, 'src=' + JSON.stringify(src) + ' phải bị chặn: ' + JSON.stringify(r.json));
  }
  const ok = await u.post(`/api/giai/${g.giai.id}/ketqua`, { tran: t1, sa: 1, sb: 0, src: 'https://plo.vn/chung-ket-2026' });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.tran.src, 'https://plo.vn/chung-ket-2026');
});

test('chữ độc hại: tục tắc / link trong tên giải, tên đội, vòng, môn, ghi chú đều bị chặn', async () => {
  const u = await devLogin(url, 'chongadoc');
  assert.equal((await u.post('/api/giai', mkGiai({ name: 'Giải đm này' }))).status, 400);
  assert.equal((await u.post('/api/giai', mkGiai({ matches: [mkTran(0, 1, { a: { school: SH[0], name: 'Đội lồn cá' } })] }))).status, 400);
  assert.equal((await u.post('/api/giai', mkGiai({ matches: [mkTran(0, 1, { round: 'vòng đéo gì' })] }))).status, 400);
  assert.equal((await u.post('/api/giai', mkGiai({ sport: 'môn vcl' }))).status, 400);
  const g = await create(u, { name: 'Giải sạch sẽ' });
  assert.equal((await u.post(`/api/giai/${g.giai.id}/ketqua`, { tran: g.matches[0].id, sa: 1, sb: 1, src: 'https://x.com/a', note: 'trận đm quá' })).status, 400);
  assert.equal((await u.post(`/api/giai/${g.giai.id}/ketqua`, { tran: g.matches[0].id, sa: 1, sb: 1, src: 'https://x.com/a', note: 'xem them tai abc.com nhe' })).status, 400);
  const ok = await u.post(`/api/giai/${g.giai.id}/ketqua`, { tran: g.matches[0].id, sa: 2, sb: 1, src: 'https://x.com/a', note: 'Trận hay, đáng xem' });
  assert.equal(ok.status, 200, 'ghi chú sạch phải được nhận: ' + JSON.stringify(ok.json));
});

test('báo cáo: 3 người báo thì giải ẩn (danh sách + chi tiết 404 kể cả chủ); báo trùng không tính; tự báo 400', async () => {
  const u = await devLogin(url, 'biapham');
  const g = await create(u, { name: 'Giải bị báo cáo' });
  const [r1, r2, r3] = [newClient(url), newClient(url), newClient(url)];
  assert.equal((await r1.post(`/api/giai/${g.giai.id}/baocao`, {})).status, 200);
  assert.equal((await r1.post(`/api/giai/${g.giai.id}/baocao`, {})).status, 200, 'báo lần 2 của cùng người phải vẫn ok');
  assert.ok((await r2.get('/api/giai')).json.list.some(x => x.id === g.giai.id), '1 người báo (2 lần) chưa đủ ẩn');
  assert.equal((await r2.post(`/api/giai/${g.giai.id}/baocao`, {})).status, 200);
  assert.equal((await r3.post(`/api/giai/${g.giai.id}/baocao`, {})).status, 200);
  assert.ok(!(await r2.get('/api/giai')).json.list.some(x => x.id === g.giai.id), '3 người báo phải ẩn giải');
  assert.equal((await det(r2, g.giai.id)).status, 404, 'giải bị ẩn: người khác 404');
  assert.equal((await det(u, g.giai.id)).status, 404, 'giải bị ẩn: chủ giải cũng 404');
  assert.equal((await u.post(`/api/giai/${g.giai.id}/baocao`, {})).status, 400, 'tự báo cáo giải mình phải bị chặn');
  if (OFFICIAL.length) assert.equal((await r1.post(`/api/giai/${OFFICIAL[0].id}/baocao`, {})).status, 400, 'giải có sẵn không nhận báo cáo');
});

test('gộp tài khoản: phiếu đoán của khách đi theo tài khoản, không tính hai lần', async () => {
  const u = await devLogin(url, 'goptest');
  const g = await create(u, { name: 'Giải gộp tài khoản', matches: [mkTran(0, 1), mkTran(2, 3)] });
  const [m1, m2] = g.matches;
  assert.equal((await u.post('/api/giai/doan', { tran: m1.id, side: 'a' })).status, 200);
  const khach = newClient(url);
  assert.equal((await khach.post('/api/giai/doan', { tran: m1.id, side: 'b' })).status, 200);
  assert.equal((await khach.post('/api/giai/doan', { tran: m2.id, side: 'b' })).status, 200);
  const r = await khach.get('/auth/dev?name=goptest');
  assert.equal(r.status, 302, 'khách đăng nhập vào tài khoản cùng tên phải gộp');
  const d = (await det(khach, g.giai.id, '?mo=1')).json;
  assert.deepEqual([d.matches[0].va, d.matches[0].vb], [1, 0], 'trận tài khoản đã bầu thì bỏ phiếu trùng của khách');
  assert.deepEqual([d.matches[1].va, d.matches[1].vb, d.matches[1].mine], [0, 1, 'b'], 'phiếu khách chuyển về tài khoản');
  await khach.post('/api/giai/doan', { tran: m2.id, side: 'a' });
  const d2 = (await det(khach, g.giai.id, '?mo=1')).json.matches[1];
  assert.deepEqual([d2.va, d2.vb, d2.mine], [1, 0, 'a'], 'đổi phiếu sau gộp không nhân đôi');
});

test('xoá giải: chủ xoá được — giải, trận, phiếu biến mất; người lạ 403; giải có sẵn không xoá được', async () => {
  const u = await devLogin(url, 'xoagiai');
  const g = await create(u, { name: 'Giải sắp bị xoá' });
  const khach = newClient(url), other = await devLogin(url, 'doinguoi');
  assert.equal((await khach.post('/api/giai/doan', { tran: g.matches[0].id, side: 'a' })).status, 200);
  assert.equal((await other.post(`/api/giai/${g.giai.id}/xoa`, {})).status, 403);
  assert.equal((await u.post(`/api/giai/${g.giai.id}/xoa`, {})).status, 200);
  assert.equal((await det(khach, g.giai.id)).status, 404, 'giải đã xoá phải 404');
  assert.ok(!(await khach.get('/api/giai')).json.list.some(x => x.id === g.giai.id), 'giải đã xoá không còn trong danh sách');
  assert.equal((await u.post(`/api/giai/${g.giai.id}/xoa`, {})).status, 404, 'xoá lần 2 phải 404');
  if (OFFICIAL.length) assert.equal((await u.post(`/api/giai/${OFFICIAL[0].id}/xoa`, {})).status, 403, 'giải có sẵn không xoá được');
});

test('giải có sẵn (nếu data/giai.json có): official, by=null, id chuỗi, đoán mở khoá', async () => {
  if (!OFFICIAL.length) return; // %208 chưa nạp dữ liệu
  const guest = newClient(url);
  const d = (await det(guest, OFFICIAL[0].id)).json;
  assert.equal(d.giai.official, true);
  assert.equal(d.giai.by, null);
  assert.equal(typeof d.giai.id, 'string');
  assert.equal(d.isOwner, false);
  for (const m of d.matches) assert.equal(typeof m.id, 'string', 'id trận có sẵn phải là chuỗi');
  const m0 = d.matches.find(m => m.locked) || d.matches[0];
  const r1 = await guest.post('/api/giai/doan', { tran: m0.id, side: 'a' });
  assert.equal(r1.status, 200, 'đoán giải có sẵn: ' + JSON.stringify(r1.json));
  const r2 = await guest.post('/api/giai/doan', { tran: m0.id, side: 'b' });
  if (m0.locked) {
    assert.equal(r1.json.locked, false, 'đoán trận đã có kết quả phải mở khoá');
    assert.equal(r2.status, 400, 'trận đã có kết quả: đoán xong không đổi được');
    assert.ok(['a', 'b', 'h'].includes(r1.json.winner), 'kết quả mở ra phải có người thắng');
  } else {
    assert.equal(r2.status, 200, 'trận chưa có kết quả: đổi phiếu tự do');
  }
});

// ---- soát an toàn/độ bền 24/12 (%209): dữ liệu hỏng, trùng id, đoán đồng loạt ----
test('chuẩn hoá data/giai.json hỏng (unit): bỏ mục hỏng, không sập, id không bao giờ là chuỗi số thuần', () => {
  const schools = new Map([['tlu', { id: 'tlu' }], ['vanlang', { id: 'vanlang' }]]);
  const out = normalizeOfficial([
    null, 42, 'abc', [], {},
    { id: 'g1', name: 'Giải một', sport: 'bong-da', year: 2024, matches: [
      null, { id: null }, {}, 'no',
      { id: 't1', a: { school: 'tlu', name: 'Thủy Lợi' }, b: { school: 'xxx', name: 'Văn Lang' }, round: 'Vòng 1', sa: 2, sb: 1 },
      { id: 't1', a: { name: 'A' }, b: { name: 'B' }, round: 'Vòng 1' }, // trùng id trận — bỏ
      { id: '7', a: { name: 'A' }, b: { name: 'B' }, round: 'R', sa: 1, sb: 1 }, // id số thuần → phải được tiền tố
      { id: 't2', a: 5, b: { name: null }, round: 3, sa: '2', sb: -1, winner: 'zz', note: 7, src: 9, closeAt: 1 },
      { id: 't3', a: { school: 'vanlang', name: 'VL' }, b: { school: 'tlu', name: 'TL' }, round: 'R', sa: 0, sb: 0, winner: null },
    ] },
    { id: 'g1', name: 'Giải trùng id', matches: [] }, // trùng id giải — bỏ
    { id: '5', name: 'Giải số', sport: 'x', year: 2020, matches: [] }, // id giải số thuần → tiền tố 'g'
  ], schools);
  assert.equal(out.length, 2, 'chỉ giữ giải hợp lệ, id số được tiền tố');
  assert.ok(out.some(x => x.id === 'g5'), 'giải id "5" phải thành "g5"');
  for (const x of out) {
    assert.ok(!/^\d+$/.test(String(x.id)), 'id giải không được là chuỗi số thuần: ' + x.id);
    for (const m of x.matches) assert.ok(!/^\d+$/.test(String(m.id)), 'id trận không được là chuỗi số thuần: ' + m.id);
  }
  const g = out.find(x => x.id === 'g1');
  assert.equal(g.matches.length, 4, 'trận hỏng + trùng id bị bỏ');
  const t1 = g.matches.find(m => m.id === 't1');
  assert.equal(t1.a.school, 'tlu'); assert.equal(t1.b.school, null, 'trường không có trong danh sách → null');
  assert.equal(t1.winner, 'a', 'winner suy ra từ 2-1');
  const t2 = g.matches.find(m => m.id === 't2');
  assert.deepEqual([t2.a.school, t2.a.name], [null, ''], 'đội hỏng → tên rỗng, không sập');
  assert.equal(t2.b.name, ''); assert.equal(t2.round, '3', 'round không phải chuỗi vẫn ra chuỗi');
  assert.deepEqual([t2.sa, t2.sb, t2.winner, t2.note, t2.src, t2.closeAt], [null, null, null, null, null, null]);
  const t3 = g.matches.find(m => m.id === 't3');
  assert.equal(t3.winner, 'h', '0-0 không khai winner → suy ra hoà');
  const m7 = g.matches.find(m => m.id === 'm7');
  assert.ok(m7 && m7.id === 'm7', 'id trận "7" phải thành "m7"');
  assert.deepEqual([m7.sa, m7.sb, m7.winner], [1, 1, 'h']);
  assert.equal(out.find(x => x.id === 'g5').matches.length, 0);
  assert.deepEqual(normalizeOfficial(null, schools), []);
  assert.deepEqual(normalizeOfficial('junk', schools), []);
  assert.deepEqual(normalizeOfficial(undefined, schools), []);
});

test('20 người đoán đồng loạt trận đã có kết quả: tất cả mở khoá, phiếu đếm đủ, không lỗi máy chủ', async () => {
  const u = await devLogin(url, 'dongthoi20');
  const g = await create(u, { name: 'Giải đoán đồng loạt' });
  const t = g.matches[0].id;
  await u.post(`/api/giai/${g.giai.id}/ketqua`, { tran: t, sa: 2, sb: 1, src: 'https://plo.vn/dong-thoi' });
  const people = Array.from({ length: 20 }, () => newClient(url));
  const rs = await Promise.all(people.map((c, i) => c.post('/api/giai/doan', { tran: t, side: i % 2 ? 'a' : 'b' })));
  for (const [i, r] of rs.entries()) assert.ok(r.status === 200, `người ${i}: phải 200, nhận ${r.status} ${JSON.stringify(r.json)}`);
  const va = rs.filter(r => r.json.mine === 'a').length, vb = rs.filter(r => r.json.mine === 'b').length;
  assert.deepEqual([va, vb], [10, 10], 'mỗi chiều 10 phiếu');
  const d = (await det(people[0], g.giai.id, '?mo=1')).json.matches[0];
  assert.deepEqual([d.va, d.vb, d.winner], [10, 10, 'a'], 'đếm phiếu sau 20 request song song');
});

test('cùng một người đoán 5 lần song song trận đã có kết quả: đúng một lần mở, còn lại 400, không 500', async () => {
  const u = await devLogin(url, 'motnguoirace');
  const g = await create(u, { name: 'Giải race đoán', matches: [mkTran(0, 1), mkTran(2, 3)] });
  const [t1, t2] = g.matches;
  await u.post(`/api/giai/${g.giai.id}/ketqua`, { tran: t1.id, sa: 1, sb: 2, src: 'https://plo.vn/race' });
  const race = newClient(url);
  await race.post('/api/giai/doan', { tran: t2.id, side: 'a' }); // làm quen cookie để 5 request sau cùng một người
  const rs = await Promise.all(Array.from({ length: 5 }, () => race.post('/api/giai/doan', { tran: t1.id, side: 'a' })));
  for (const r of rs) assert.ok(r.status < 500, 'không được 5xx: ' + r.status + ' ' + JSON.stringify(r.json));
  assert.equal(rs.filter(r => r.status === 200).length, 1, 'đúng một request mở khoá');
  assert.equal(rs.filter(r => r.status === 400).length, 4, 'bốn request còn lại phải 400');
  const d = (await det(race, g.giai.id)).json.matches[0];
  assert.equal(d.locked, false); assert.deepEqual([d.va, d.vb], [1, 0]);
});

test('trận giải có sẵn đoán sau khi đã lật kết quả (mo=1 trước đó) vẫn không đoán lại được', async () => {
  if (!OFFICIAL.length) return;
  const guest = newClient(url);
  const d = (await det(guest, OFFICIAL[0].id)).json;
  const m0 = d.matches.find(m => m.locked);
  if (!m0) return; // giải có sẵn chưa có trận nào khoá — bỏ qua
  const r1 = await guest.post('/api/giai/doan', { tran: m0.id, side: 'a' });
  assert.equal(r1.status, 200, 'đoán mở khoá: ' + JSON.stringify(r1.json));
  assert.equal((await guest.post('/api/giai/doan', { tran: m0.id, side: 'b' })).status, 400, 'đoán lại sau khi lật bị chặn');
  assert.equal((await guest.post('/api/giai/doan', { tran: m0.id, side: 'a' })).status, 400, 'chọn lại cùng đội cũng bị chặn');
});
test('giải có sẵn: đội thắng không dồn về một bên, tỉ số khớp người thắng', async () => {
  const ms = GIAI_JSON.flatMap(g => g.matches);
  const left = ms.filter(m => m.winner === 'a').length / ms.length;
  assert.ok(left > 0.35 && left < 0.65, `đội thắng nằm bên trái ${Math.round(left * 100)}% số trận`);
  for (const m of ms) if (m.sa != null && m.sa !== m.sb) assert.equal(m.winner, m.sa > m.sb ? 'a' : 'b', m.id);
});
