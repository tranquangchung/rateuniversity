// Test hồ sơ người dùng: cookie gợi ý tên từ Google, không lưu tên khi chưa xác nhận,
// tên cũ dạng mã "Bạn <hex>" hiển thị thành "Sinh viên giấu tên". Server riêng cho file này.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, newClient } from './helper.js';
import { nameSuggestion, readClaims } from '../src/auth.js';

const ANON = 'Sinh viên giấu tên';
let url, stop;

before(async () => {
  const srv = await startServer();
  url = srv.url; stop = srv.stop;
});
after(async () => { await stop(); });

// ---------- nameSuggestion (pure — không cần Google thật) ----------

test('nameSuggestion: tên ≤20 ký tự giữ nguyên, gộp khoảng trắng, NFC', () => {
  assert.equal(nameSuggestion({ name: 'An', given_name: 'An' }), 'An');
  assert.equal(nameSuggestion({ name: 'Trần Quang Chung' }), 'Trần Quang Chung');
  assert.equal(nameSuggestion({ name: '  Nguyễn   Văn  A ' }), 'Nguyễn Văn A');
  // 'a' + dấu thanh rời (NFD) phải thành ký tự ghép (NFC)
  assert.equal(nameSuggestion({ name: 'Cafe\u0301' }), 'Café');
});

test('nameSuggestion: name >20 ký tự thì ưu tiên given_name; thiếu given thì cắt đầu 20', () => {
  const long = 'a'.repeat(21);
  assert.equal([...long].length, 21);
  assert.equal(nameSuggestion({ name: long, given_name: 'Long' }), 'Long');
  assert.equal(nameSuggestion({ name: 'a'.repeat(25) }), 'a'.repeat(20));
  // đúng 20 ký tự vẫn lấy name (chỉ vượt quá 20 mới đổi)
  assert.equal(nameSuggestion({ name: 'b'.repeat(20), given_name: 'Long' }), 'b'.repeat(20));
  // claim thiếu/hỏng → '' (cookie gợi ý sẽ không được gửi)
  assert.equal(nameSuggestion({}), '');
  assert.equal(nameSuggestion({ name: 42, given_name: null }), '');
});

// ---------- cookie gợi ý tên qua /auth/dev ----------

test('GET /auth/dev: gửi cookie goi_y_ten tạm — Path=/, Max-Age=600, SameSite=Lax, KHÔNG HttpOnly, mã hoá', async () => {
  const name = 'Nguyễn Văn Hồ Sơ';
  const c = newClient(url);
  const r = await c.get('/auth/dev?name=' + encodeURIComponent(name));
  assert.equal(r.status, 302);
  const sug = r.setCookie.find(x => x.startsWith('goi_y_ten='));
  assert.ok(sug, 'phải có cookie goi_y_ten');
  assert.match(sug, /Path=\//);
  assert.match(sug, /Max-Age=600/);
  assert.match(sug, /SameSite=Lax/);
  assert.ok(!/HttpOnly/i.test(sug), 'cookie này phải đọc được từ trang (không HttpOnly)');
  const raw = sug.split(';')[0].slice('goi_y_ten='.length);
  assert.ok(!/\s/.test(raw), 'giá trị phải được encodeURIComponent');
  assert.equal(decodeURIComponent(raw), name);
});

test('GET /api/me sau đăng nhập dev: tên Google CHƯA được lưu — hiển thị ANON, named=false', async () => {
  const c = newClient(url);
  const r = await c.get('/auth/dev?name=' + encodeURIComponent('Trần Thị Được Gửi'));
  assert.equal(r.status, 302);
  const me = await c.get('/api/me');
  assert.equal(me.status, 200);
  // Nếu server đã lưu tên Google thì ở đây sẽ hiện 'Trần Thị Được Gửi' và named=true.
  assert.deepEqual(me.json.user, { nick: ANON, named: false });
});

// ---------- tên cũ dạng mã coi như chưa đặt tên ----------

test('POST /api/nick + /api/me + /api/posts: biệt danh dạng mã hiện thành ANON, không hiện mã số', async () => {
  const c = newClient(url);
  assert.equal((await c.get('/auth/dev?name=ho-so-cu-' + Date.now())).status, 302);

  // 5 ký tự hex và 6 ký tự hex đều là "tên cũ"
  for (const old of ['Bạn a1b2c', 'Bạn f9e8d7']) {
    const r = await c.post('/api/nick', { nick: old });
    assert.equal(r.status, 200, `"${old}" phải đặt được (vẫn qua cleanText)`);
    assert.equal(r.json.nick, old, 'server giữ nguyên giá trị đã làm sạch');
    const me = await c.get('/api/me');
    assert.deepEqual(me.json.user, { nick: ANON, named: false }, `tên cũ "${old}" phải hiển thị là ANON`);
  }

  // bài viết cũng phải hiện ANON, không lộ mã
  const p = await c.post('/api/posts', { text: 'Bài viết kiểm tra hiển thị tên cũ dạng mã.' });
  assert.equal(p.status, 200);
  const list = await c.get('/api/posts?sort=new&limit=50');
  const mine = list.json.posts.find(x => x.id === p.json.post.id);
  assert.ok(mine, 'phải thấy bài vừa đăng');
  assert.equal(mine.nick, ANON);
  assert.ok(!JSON.stringify(list.json).includes('Bạn a1b2c'), 'mã biệt danh cũ không được lộ ra danh sách bài');
});

test('POST /api/nick: tên thật thì named=true và bài viết hiện tên thật', async () => {
  const c = newClient(url);
  assert.equal((await c.get('/auth/dev?name=ho-so-moi-' + Date.now())).status, 302);

  let r = await c.post('/api/nick', { nick: 'Tên Thật Đây' });
  assert.equal(r.status, 200);
  let me = await c.get('/api/me');
  assert.deepEqual(me.json.user, { nick: 'Tên Thật Đây', named: true });

  // 'Bạn hello' không phải mã hex → là tên thật, không bị che
  r = await c.post('/api/nick', { nick: 'Bạn hello' });
  assert.equal(r.status, 200);
  me = await c.get('/api/me');
  assert.deepEqual(me.json.user, { nick: 'Bạn hello', named: true });

  const p = await c.post('/api/posts', { text: 'Bài viết kiểm tra hiển thị tên thật.' });
  assert.equal(p.status, 200);
  const list = await c.get('/api/posts?sort=new&limit=50');
  assert.equal(list.json.posts.find(x => x.id === p.json.post.id).nick, 'Bạn hello');
});

test('POST /api/nick: biệt danh quá ngắn/dài hoặc trống vẫn bị chặn như cũ', async () => {
  const c = newClient(url);
  assert.equal((await c.get('/auth/dev?name=ho-so-le-' + Date.now())).status, 302);
  for (const bad of ['A', 'a'.repeat(21), '']) {
    const r = await c.post('/api/nick', { nick: bad });
    assert.equal(r.status, 400, `"${bad.length} ký tự" phải bị chặn`);
    assert.equal(typeof r.json.error, 'string');
  }
});
test('readClaims: tên tiếng Việt có dấu trong id_token không bị vỡ chữ', () => {
  for (const name of ['Trần Quang Chung', 'Nguyễn Thị Ánh Tuyết', 'Đỗ Hữu Phước', 'An 🎓']) {
    const jwt = 'x.' + Buffer.from(JSON.stringify({ sub: '1', name })).toString('base64url') + '.y';
    assert.equal(readClaims(jwt).name, name);
    assert.equal(nameSuggestion(readClaims(jwt)), name);
  }
});
