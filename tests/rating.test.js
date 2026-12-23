// Test nhóm chấm điểm / trường / bảng xếp hạng — server riêng cho file này.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, makeClient, newClient, getSchools, vnDay } from './helper.js';

let url, stop, schools;
const byId = new Map();

before(async () => {
  const srv = await startServer();
  url = srv.url; stop = srv.stop;
  schools = await getSchools(url);
  for (const s of schools) byId.set(s.id, s);
  assert.ok(schools.length >= 12, `cần ít nhất 12 trường để test, chỉ có ${schools.length}`);
});
after(async () => { await stop(); });

const S = i => schools[i].id;

test('GET /api/schools: danh sách trường, DB mới nên avg null / count 0', async () => {
  const r = await newClient(url).get('/api/schools');
  assert.equal(r.status, 200);
  assert.equal(r.json.schools.length, schools.length);
  for (const s of r.json.schools) {
    for (const k of ['id', 'name', 'short', 'province', 'region', 'type', 'field']) assert.ok(k in s, `thiếu trường ${k}`);
    assert.ok(['bac', 'trung', 'nam'].includes(s.region));
    assert.equal(s.avg, null);
    assert.equal(s.count, 0);
  }
});

test('GET /api/me: khách chưa có cookie', async () => {
  const r = await newClient(url).get('/api/me');
  assert.equal(r.status, 200);
  const j = r.json;
  assert.equal(j.home, null);
  assert.deepEqual(j.ratings, {});
  assert.equal(j.tag, null);
  assert.deepEqual(j.brick, { today: false, school: null, streak: 0 });
  assert.equal(j.user, null);
  assert.equal(j.loginEnabled, false); // chưa cấu hình GOOGLE_CLIENT_ID
  assert.equal(j.devLogin, true);      // DEV_LOGIN=1, host 127.0.0.1
});

test('POST /api/home: đặt trường, xoá trường, trường lạ 400', async () => {
  const c = newClient(url);
  let r = await c.post('/api/home', { school: S(0) });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { ok: true });
  r = await c.get('/api/me');
  assert.equal(r.json.home, S(0));
  r = await c.post('/api/home', { school: null });
  assert.equal(r.status, 200);
  r = await c.get('/api/me');
  assert.equal(r.json.home, null);
  r = await c.post('/api/home', { school: 'khong-ton-tai' });
  assert.equal(r.status, 400);
  assert.equal(typeof r.json.error, 'string');
});

test('POST /api/rate: chấm điểm rồi đổi điểm, upsert một điểm/người/trường', async () => {
  const c = newClient(url);
  const b = S(1);
  let r = await c.post('/api/rate', { school: b, score: 8 });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { avg: 8, count: 1, below: null, above: null }); // phiếu đầu tiên: không ai để so sánh
  r = await c.post('/api/rate', { school: b, score: 5 }); // đổi điểm
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { avg: 5, count: 1, below: null, above: null });
  let s = (await getSchools(url)).find(x => x.id === b);
  assert.equal(s.avg, 5);
  assert.equal(s.count, 1);
});

test('POST /api/rate: điểm sai thì 400', async () => {
  const c = newClient(url);
  for (const bad of [0, 11, 5.5, '8', -3]) {
    const r = await c.post('/api/rate', { school: S(1), score: bad });
    assert.equal(r.status, 400, `score=${bad} phải 400, nhận ${r.status}`);
    assert.equal(typeof r.json.error, 'string');
  }
  const r2 = await c.post('/api/rate', { school: 'truong-gi-do', score: 5 });
  assert.equal(r2.status, 400);
  const r3 = await c.post('/api/rate', { score: 5 });
  assert.equal(r3.status, 400);
});

test('POST /api/rate kèm comment khi chưa đăng nhập → 401 login:true', async () => {
  const r = await newClient(url).post('/api/rate', { school: S(1), score: 7, comment: 'Trường tốt' });
  assert.equal(r.status, 401);
  assert.equal(r.json.login, true);
  assert.equal(typeof r.json.error, 'string');
});

test('GET /api/school/:id: histogram, trung vị, trend, supporters', async () => {
  // 5 người chấm trường D với điểm 1,2,3,4,10 → histogram [1,1,1,1,0,0,0,0,0,1],
  // trung vị = 3, avg = 4, count = 5
  const d = S(3);
  const scores = [1, 2, 3, 4, 10];
  for (let i = 0; i < scores.length; i++) {
    const r = await newClient(url).post('/api/rate', { school: d, score: scores[i] });
    assert.equal(r.status, 200);
  }
  const r = await newClient(url).get('/api/school/' + d);
  assert.equal(r.status, 200);
  const j = r.json;
  assert.equal(j.school.id, d);
  assert.equal(j.school.count, 5);
  assert.equal(j.school.avg, 4);
  assert.deepEqual(j.histogram, [1, 1, 1, 1, 0, 0, 0, 0, 0, 1]);
  assert.equal(j.median, 3);
  assert.ok(Array.isArray(j.trend));
  const today = j.trend.find(t => t.date === vnDay());
  assert.ok(today, 'trend phải có ngày hôm nay (giờ VN)');
  assert.equal(today.avg, 4);
  assert.equal(today.count, 5);
  assert.equal(j.supporters, 1); // một phiếu 10
  assert.equal(j.bricks, 0);
  assert.equal(j.builders, 0);
  assert.ok(j.rank === null || Number.isInteger(j.rank));
  assert.ok(Array.isArray(j.highest) && Array.isArray(j.lowest));
});

test('GET /api/school/:id và route lạ → 404', async () => {
  let r = await newClient(url).get('/api/school/khong-ton-tai');
  assert.equal(r.status, 404);
  r = await newClient(url).get('/api/khong-co');
  assert.equal(r.status, 404);
});

test('GET /api/stats: tổng quan đúng sau các lượt chấm', async () => {
  // Đến giờ: S(1) có 1 phiếu (điểm 5), S(3) có 5 phiếu (1+2+3+4+10) → 6 phiếu, 6 người.
  const r = await newClient(url).get('/api/stats');
  assert.equal(r.status, 200);
  const j = r.json;
  assert.equal(j.schools, schools.length);
  assert.equal(j.ratings, 6);
  assert.equal(j.raters, 6);
  assert.equal(j.average, Math.round((5 + 1 + 2 + 3 + 4 + 10) / 6 * 10) / 10); // 4.2
});

test('GET /api/rankings: top/low chỉ tính ≥3 lượt, most tính mọi lượt; sort theo điểm Bayes', async () => {
  // Thêm S(4) với 3 phiếu điểm 9 → đủ 3 lượt, điểm cao hơn S(3) (avg 4).
  const e = S(4);
  for (let i = 0; i < 3; i++) {
    const r = await newClient(url).post('/api/rate', { school: e, score: 9 });
    assert.equal(r.status, 200);
  }
  const d = S(3), b = S(1);
  const top = await newClient(url).get('/api/rankings?sort=top');
  assert.equal(top.status, 200);
  assert.equal(top.json.minVotes, 3);
  const ids = top.json.items.map(x => x.id);
  assert.ok(ids.includes(e), 'trường ≥3 lượt phải có trong top');
  assert.ok(ids.includes(d));
  assert.ok(!ids.includes(b), 'trường <3 lượt KHÔNG được vào top');
  assert.ok(ids.indexOf(e) < ids.indexOf(d), 'điểm cao hơn phải xếp trước');
  top.json.items.forEach((x, i) => assert.equal(x.rank, i + 1));
  assert.equal(top.json.items.find(x => x.id === d).avg, 4); // avg vẫn là trung bình thật

  const low = await newClient(url).get('/api/rankings?sort=low');
  const lids = low.json.items.map(x => x.id);
  assert.ok(lids.indexOf(d) < lids.indexOf(e), 'sort=low đảo thứ tự');

  const most = await newClient(url).get('/api/rankings?sort=most');
  const mItems = most.json.items;
  const mb = mItems.find(x => x.id === b);
  assert.ok(mb, 'sort=most phải gồm cả trường <3 lượt');
  assert.equal(mb.count, 1);
  const counts = mItems.map(x => x.count);
  assert.deepEqual(counts, [...counts].sort((a, z) => z - a), 'sort=most xếp theo số lượt giảm dần');

  // lọc theo region
  const reg = byId.get(d).region;
  const filtered = await newClient(url).get('/api/rankings?sort=most&region=' + reg);
  assert.equal(filtered.status, 200);
  for (const x of filtered.json.items) assert.equal(byId.get(x.id).region, reg, 'mọi item phải khớp region lọc');
  assert.ok(filtered.json.items.some(x => x.id === d));
});

test('GET /api/compare: cấu trúc + aToB/bToA', async () => {
  // 3 người home=A chấm C điểm 6 → aToB của (a=A, b=C) là {avg:6, count:3}
  const a = S(0), c = S(2);
  for (let i = 0; i < 3; i++) {
    const cl = newClient(url);
    assert.equal((await cl.post('/api/home', { school: a })).status, 200);
    assert.equal((await cl.post('/api/rate', { school: c, score: 6 })).status, 200);
  }
  const r = await newClient(url).get(`/api/compare?a=${a}&b=${c}`);
  assert.equal(r.status, 200);
  const j = r.json;
  for (const side of [j.a, j.b]) {
    assert.equal(typeof side.school.id, 'string');
    assert.equal(side.histogram.length, 10);
    assert.ok(side.rank === null || Number.isInteger(side.rank));
  }
  assert.deepEqual(j.aToB, { avg: 6, count: 3 });
  assert.deepEqual(j.bToA, { avg: null, count: 0 });

  const same = await newClient(url).get(`/api/compare?a=${a}&b=${a}`);
  assert.equal(same.status, 400);
  const bad = await newClient(url).get('/api/compare?a=khong-co&b=' + c);
  assert.equal(bad.status, 400);
});

test('GET /api/rivals: lovedBy/hates/mutual với ngưỡng ≥3 lượt', async () => {
  const a = S(0), c = S(2), b = S(1);
  // home=B, 3 người chấm C điểm 2 → C bị home=B "ghét"
  for (let i = 0; i < 3; i++) {
    const cl = newClient(url);
    assert.equal((await cl.post('/api/home', { school: b })).status, 200);
    assert.equal((await cl.post('/api/rate', { school: c, score: 2 })).status, 200);
  }
  // home=C, 3 người chấm A điểm 7 → A được home=C "yêu"
  for (let i = 0; i < 3; i++) {
    const cl = newClient(url);
    assert.equal((await cl.post('/api/home', { school: c })).status, 200);
    assert.equal((await cl.post('/api/rate', { school: a, score: 7 })).status, 200);
  }
  const r = await newClient(url).get('/api/rivals?school=' + c);
  assert.equal(r.status, 200);
  const j = r.json;
  const lb = j.lovedBy.find(x => x.school === a);
  assert.ok(lb, 'home=A chấm C điểm 6 (≥3 lượt, avg≥5.5) phải nằm trong lovedBy');
  assert.equal(lb.avg, 6);
  assert.equal(lb.count, 3);
  const hb = j.hatedBy.find(x => x.school === b);
  assert.ok(hb, 'home=B chấm C điểm 2 phải nằm trong hatedBy');
  assert.equal(hb.avg, 2);
  const loves = j.loves.find(x => x.school === a);
  assert.ok(loves, 'người home=C chấm A phải nằm trong loves của C');
  assert.equal(loves.avg, 7);
  const mut = j.mutual.find(x => x.school === a);
  assert.ok(mut, 'A và C cùng chấm nhau ≥3 lượt → mutual');
  assert.equal(mut.given, 7);      // người home=C cho A điểm 7
  assert.equal(mut.received, 6);   // người home=A cho C điểm 6
  const bad = await newClient(url).get('/api/rivals?school=khong-co');
  assert.equal(bad.status, 400);
});

test('GET /api/mystats: khách nhận cấu trúc rỗng; người đã chấm nhận số liệu đúng', async () => {
  const guest = await newClient(url).get('/api/mystats');
  assert.equal(guest.status, 200);
  const g = guest.json;
  assert.equal(g.count, 0);
  assert.equal(g.average, null);
  assert.deepEqual(g.histogram, Array(10).fill(0));
  assert.deepEqual(g.topRated, []);
  assert.deepEqual(g.lowRated, []);
  assert.deepEqual(g.byRegion, []);
  assert.equal(g.harsh, null);
  assert.equal(g.battles, 0);
  assert.equal(g.bricks, 0);
  assert.equal(g.posts, 0);
  assert.equal(g.streak, 0);

  // người mới chấm D điểm 1
  const c = newClient(url);
  assert.equal((await c.post('/api/rate', { school: S(3), score: 1 })).status, 200);
  const r = await c.get('/api/mystats');
  assert.equal(r.status, 200);
  const j = r.json;
  assert.equal(j.count, 1);
  assert.equal(j.average, 1);
  assert.equal(j.histogram[0], 1);
  assert.deepEqual(j.topRated, [{ school: S(3), score: 1 }]);
  const region = byId.get(S(3)).region;
  const br = j.byRegion.find(x => x.region === region);
  assert.ok(br, 'byRegion phải có vùng của trường đã chấm');
  assert.equal(br.avg, 1);
  assert.equal(br.count, 1);
  assert.equal(j.streak, 0); // chưa gạch
});

test('POST /api/rate trả về below: % người chấm khác thấp điểm hơn mình', async () => {
  // Trường riêng S(60) để không đụng số liệu các test trước.
  const t = S(60);
  const me = newClient(url);
  let r = await me.post('/api/rate', { school: t, score: 8 });
  assert.equal(r.json.below, null, 'người chấm đầu tiên chưa có gì để so sánh');
  for (let i = 0; i < 4; i++) {
    const g = newClient(url);
    assert.equal((await g.post('/api/rate', { school: t, score: 3 })).status, 200);
  }
  r = await me.post('/api/rate', { school: t, score: 8 }); // giữ nguyên 8
  assert.equal(r.json.count, 5);
  assert.equal(r.json.below, 100, 'cả 4 người còn lại đều chấm thấp hơn 8');
  assert.equal(r.json.above, 0, 'không ai chấm cao hơn 8');
  // Thêm 2 người chấm 8 và 2, mình đổi xuống 5 → phiếu: 2,3,3,3,3,5,8
  // Phiếu người khác thấp hơn 5: 1+4=5 trên tổng 6 phiếu của họ → round(5/6*100)=83
  assert.equal((await newClient(url).post('/api/rate', { school: t, score: 8 })).status, 200);
  assert.equal((await newClient(url).post('/api/rate', { school: t, score: 2 })).status, 200);
  r = await me.post('/api/rate', { school: t, score: 5 });
  assert.equal(r.json.avg, 3.9); // (5+3*4+8+2)/7 = 27/7
  assert.equal(r.json.count, 7);
  assert.equal(r.json.below, 83);
});

test('POST /api/rate trả về above: % người chấm khác cao điểm hơn mình; đồng điểm → 0', async () => {
  // Trường riêng S(61) để không đụng số liệu các test trước.
  const t = S(61);
  const me = newClient(url);
  let r = await me.post('/api/rate', { school: t, score: 10 });
  assert.equal(r.json.below, null);
  assert.equal(r.json.above, null, 'người chấm đầu tiên chưa có gì để so sánh');
  // Mọi người còn lại cũng chấm 10 — đồng điểm toàn bộ: không ai cao hơn, không ai thấp hơn mình.
  // Câu nói vui phải dựa vào above thật ở trạng thái này, đừng suy ra từ 100 − below.
  for (let i = 0; i < 3; i++) {
    const g = newClient(url);
    assert.equal((await g.post('/api/rate', { school: t, score: 10 })).status, 200);
  }
  r = await me.post('/api/rate', { school: t, score: 10 });
  assert.equal(r.json.count, 4);
  assert.equal(r.json.below, 0);
  assert.equal(r.json.above, 0, 'mọi lượt đồng điểm — không ai cao hơn mình');
  // Thêm 2 người chấm 4 rồi mình đổi xuống 8 → phiếu: 4,4,8,10,10,10.
  // Phiếu người khác: 4,4,10,10,10 — cao hơn 8 là 3/5 → 60; thấp hơn 8 là 2/5 → 40.
  for (let i = 0; i < 2; i++) {
    const g = newClient(url);
    assert.equal((await g.post('/api/rate', { school: t, score: 4 })).status, 200);
  }
  r = await me.post('/api/rate', { school: t, score: 8 });
  assert.equal(r.json.count, 6);
  assert.equal(r.json.above, 60);
  assert.equal(r.json.below, 40);
});