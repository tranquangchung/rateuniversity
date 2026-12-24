// Test gạch / builds — server riêng cho file này.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, newClient, getSchools } from './helper.js';

let url, stop, schools;

before(async () => {
  const srv = await startServer();
  url = srv.url; stop = srv.stop;
  schools = await getSchools(url);
  assert.ok(schools.length >= 4);
});
after(async () => { await stop(); });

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