// Test battle / gạch / builds — server riêng cho file này.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, newClient, getSchools, vnDay } from './helper.js';

let url, stop, schools;
const byId = new Map();

before(async () => {
  const srv = await startServer();
  url = srv.url; stop = srv.stop;
  schools = await getSchools(url);
  for (const s of schools) byId.set(s.id, s);
  assert.ok(schools.length >= 4);
});
after(async () => { await stop(); });

test('GET /api/battle: cặp hôm nay tất định, cùng field hoặc region', async () => {
  const r = await newClient(url).get('/api/battle');
  assert.equal(r.status, 200);
  const j = r.json;
  assert.equal(j.date, vnDay());
  assert.ok(byId.has(j.a) && byId.has(j.b), 'a,b phải là id trường hợp lệ');
  assert.notEqual(j.a, j.b);
  assert.equal(j.votesA, 0);
  assert.equal(j.votesB, 0);
  assert.equal(j.mine, null);
  assert.ok(Number.isFinite(Date.parse(j.endsAt)), 'endsAt phải là ISO');
  assert.ok(Date.parse(j.endsAt) > Date.now(), 'endsAt phải ở tương lai');
  assert.ok(Array.isArray(j.history));
  const A = byId.get(j.a), B = byId.get(j.b);
  assert.ok(A.field === B.field || A.region === B.region,
    `cặp battle phải cùng field hoặc cùng region (=${A.field}/${A.region} vs ${B.field}/${B.region})`);

  // gọi lại phải cho cùng một cặp (đã lưu vào DB, seed theo ngày)
  const r2 = await newClient(url).get('/api/battle');
  assert.equal(r2.json.a, j.a);
  assert.equal(r2.json.b, j.b);
});

test('POST /api/battle/vote: bầu, đổi phiếu, sai side thì 400', async () => {
  const g = await newClient(url).get('/api/battle');
  const { a, b } = g.json;

  const c1 = newClient(url), c2 = newClient(url), c3 = newClient(url);
  let r = await c1.post('/api/battle/vote', { side: 'a' });
  assert.equal(r.status, 200);
  assert.equal(r.json.mine, 'a');
  assert.equal(r.json.votesA, 1);
  assert.equal(r.json.votesB, 0);

  r = await c2.post('/api/battle/vote', { side: 'b' });
  assert.equal(r.json.votesA, 1);
  assert.equal(r.json.votesB, 1);

  r = await c3.post('/api/battle/vote', { side: 'b' });
  assert.equal(r.json.votesA, 1);
  assert.equal(r.json.votesB, 2);

  // c1 đổi phiếu a → b
  r = await c1.post('/api/battle/vote', { side: 'b' });
  assert.equal(r.json.mine, 'b');
  assert.equal(r.json.votesA, 0, 'đổi phiếu thì phiếu cũ phải trừ');
  assert.equal(r.json.votesB, 3);

  // khách chưa biết phiếu của mình
  const guest = await newClient(url).get('/api/battle');
  assert.equal(guest.json.mine, null);
  assert.equal(guest.json.votesA, 0);
  assert.equal(guest.json.votesB, 3);

  const bad = await c1.post('/api/battle/vote', { side: 'c' });
  assert.equal(bad.status, 400);
  assert.equal(typeof bad.json.error, 'string');
});

test('POST /api/brick: một viên/ngày, lần hai 409', async () => {
  const s1 = schools[0].id, s2 = schools[1].id;
  const c = newClient(url);
  let r = await c.post('/api/brick', { school: s1 });
  assert.equal(r.status, 200);
  assert.equal(r.json.bricks, 1);
  assert.equal(r.json.builders, 1);
  assert.equal(r.json.streak, 1);

  r = await c.post('/api/brick', { school: s1 });
  assert.equal(r.status, 409, 'gạch lần hai cùng ngày phải 409');
  r = await c.post('/api/brick', { school: s2 });
  assert.equal(r.status, 409, 'gạch trường khác lần hai cùng ngày phải 409');

  r = await c.post('/api/brick', { school: 'khong-co' });
  assert.equal(r.status, 400);

  // người thứ hai gạch cùng ngày, trường khác
  const c2 = newClient(url);
  r = await c2.post('/api/brick', { school: s2 });
  assert.equal(r.status, 200);
  assert.equal(r.json.streak, 1);

  // /me phản ánh brick hôm nay
  const me = await c.get('/api/me');
  assert.equal(me.json.brick.today, true);
  assert.equal(me.json.brick.school, s1);
  assert.equal(me.json.brick.streak, 1);
});

test('GET /api/builds: goal 10000, items giảm dần theo bricks', async () => {
  const s1 = schools[0].id, s2 = schools[1].id;
  const r = await newClient(url).get('/api/builds');
  assert.equal(r.status, 200);
  const j = r.json;
  assert.equal(j.goal, 10000);
  assert.ok(Array.isArray(j.items));
  const bricks = j.items.map(x => x.bricks);
  assert.deepEqual(bricks, [...bricks].sort((a, z) => z - a), 'items phải giảm dần theo bricks');
  const i1 = j.items.find(x => x.school === s1);
  const i2 = j.items.find(x => x.school === s2);
  assert.ok(i1 && i2);
  assert.equal(i1.bricks, 1);
  assert.equal(i1.builders, 1);
  assert.equal(i2.bricks, 1);
  assert.deepEqual(j.mine, { today: false, school: null, streak: 0 }); // khách chưa gạch
});