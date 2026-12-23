// Test tranh luận / auth — server riêng cho file này.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, newClient, devLogin, getSchools, makeClient, sleep } from './helper.js';

let url, stop, schools;

before(async () => {
  const srv = await startServer();
  url = srv.url; stop = srv.stop;
  schools = await getSchools(url);
  assert.ok(schools.length >= 10);
});
after(async () => { await stop(); });

test('khách chưa đăng nhập: POST /posts, vote, nick → 401 kèm login:true', async () => {
  const guest = newClient(url);
  // có cookie phiên khách nhưng chưa đăng nhập Google
  assert.equal((await guest.post('/api/home', { school: null })).status, 200);
  for (const [p, b] of [['/api/posts', { text: 'xin chao' }], ['/api/posts/1/vote', { v: 1 }], ['/api/nick', { nick: 'Ab' }]]) {
    const r = await guest.post(p, b);
    assert.equal(r.status, 401, p + ' phải 401');
    assert.equal(r.json.login, true, p + ' phải kèm login:true');
    assert.equal(typeof r.json.error, 'string');
  }
  // khách chưa từng POST thì cũng 401
  const noCookie = await newClient(url).post('/api/posts', { text: 'xin chao' });
  assert.equal(noCookie.status, 401);
  assert.equal(noCookie.json.login, true);
});

test('GET /auth/dev đăng nhập; /me không lộ sub; next độc hại bị chặn', async () => {
  const c = newClient(url);
  const r = await c.get('/auth/dev?name=an&next=' + encodeURIComponent('https://evil.example.com'));
  assert.equal(r.status, 302);
  assert.equal(r.location, '/#/tranh-luan', 'next không bắt đầu bằng #/ phải bị thay');
  assert.ok(c.jar.get('sid'), 'phải được cấp sid mới');

  const me = await c.get('/api/me');
  assert.equal(me.status, 200);
  assert.ok(me.json.user && typeof me.json.user.nick === 'string' && me.json.user.nick.length > 0);
  assert.equal(me.json.loginEnabled, false);
  assert.equal(me.json.devLogin, true);
  assert.match(me.json.tag, /^[0-9a-f]{5}$/, 'tag là 5 hex');
  const raw = JSON.stringify(me.json);
  assert.ok(!raw.includes('"sub"'), '/me không được lộ sub');
  assert.ok(!raw.includes('dev:'), '/me không được lộ sub nội bộ');
  assert.ok(!raw.includes('"person"') && !raw.includes('"id":'), '/me không lộ id nội bộ');
});

test('POST /api/nick: đặt biệt danh hợp lệ, sai thì 400', async () => {
  const an = await devLogin(url, 'nick-user');
  let r = await an.post('/api/nick', { nick: 'An Nguyễn' });
  assert.equal(r.status, 200);
  assert.equal(r.json.nick, 'An Nguyễn');
  r = await an.get('/api/me');
  assert.equal(r.json.user.nick, 'An Nguyễn');
  r = await an.post('/api/nick', { nick: 'x' });
  assert.equal(r.status, 400, 'nick 1 ký tự phải 400');
  r = await an.post('/api/nick', { nick: 'https://a.com' });
  assert.equal(r.status, 400, 'nick chứa link phải 400');
});

let postId, replyId, reply2Id, schoolId;

test('đăng bài, trả lời, trả lời cấp 2 được làm phẳng; xem qua /posts', async () => {
  schoolId = schools[0].id;
  const an = await devLogin(url, 'post-an');
  let r = await an.post('/api/posts', { text: 'Trường mình nhất!', school: schoolId });
  assert.equal(r.status, 200);
  postId = r.json.post.id;
  const p = r.json.post;
  assert.ok(Number.isInteger(p.id));
  assert.equal(p.text, 'Trường mình nhất!');
  assert.equal(p.school, schoolId);
  assert.equal(p.score, null);
  assert.equal(p.mine, true);
  assert.equal(p.up, 0);
  assert.equal(p.down, 0);
  assert.equal(p.myVote, 0);
  assert.equal(p.parent, null);
  assert.deepEqual(p.replies, []);
  assert.ok(typeof p.nick === 'string' && p.nick.length > 0);
  assert.match(p.tag, /^[0-9a-f]{5}$/);
  assert.ok(Number.isFinite(Date.parse(p.at)));

  // trả lời cấp 1
  const rb = await devLogin(url, 'post-bao');
  r = await rb.post('/api/posts', { text: 'Đồng ý với bạn.', parent: postId });
  assert.equal(r.status, 200);
  replyId = r.json.post.id;
  assert.equal(r.json.post.parent, postId);
  assert.equal(r.json.post.school, schoolId, 'câu trả lời phải kế thừa school');

  // trả lời cấp 2 → làm phẳng về cấp 1
  const rc = await devLogin(url, 'post-cung');
  r = await rc.post('/api/posts', { text: 'Mình cũng nghĩ vậy.', parent: replyId });
  assert.equal(r.status, 200);
  reply2Id = r.json.post.id;
  assert.equal(r.json.post.parent, postId, 'replies chỉ 1 cấp: parent phải là bài gốc');

  // reply cấp 2 không hiển thị như post cấp 1
  const list = await newClient(url).get('/api/posts?school=' + schoolId);
  assert.equal(list.status, 200);
  const tops = list.json.posts;
  assert.ok(tops.some(x => x.id === postId));
  assert.ok(!tops.some(x => x.id === reply2Id), 'reply cấp 2 không được là post cấp 1');
  const top = tops.find(x => x.id === postId);
  const rids = top.replies.map(x => x.id);
  assert.ok(rids.includes(replyId) && rids.includes(reply2Id));
  assert.ok(rids.indexOf(replyId) < rids.indexOf(reply2Id), 'replies cũ → mới');
  assert.ok(top.replies.every(x => !('replies' in x)), 'reply không được lồng replies');

  // sort=mine
  const mine = await an.get('/api/posts?sort=mine');
  assert.ok(mine.json.posts.some(x => x.id === postId));
  // trả lời bài không tồn tại → 404
  const bad = await rb.post('/api/posts', { text: 'zzz', parent: 999999 });
  assert.equal(bad.status, 404);
});

test('vote bài: phiếu +1, đổi -1, bỏ phiếu 0, v sai thì 400', async () => {
  const v1 = await devLogin(url, 'vote-1');
  const v2 = await devLogin(url, 'vote-2');
  let r = await v1.post(`/api/posts/${postId}/vote`, { v: 1 });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { up: 1, down: 0, myVote: 1 });
  r = await v1.post(`/api/posts/${postId}/vote`, { v: -1 });
  assert.deepEqual(r.json, { up: 0, down: 1, myVote: -1 });
  r = await v2.post(`/api/posts/${postId}/vote`, { v: 1 });
  assert.deepEqual(r.json, { up: 1, down: 1, myVote: 1 });
  r = await v1.post(`/api/posts/${postId}/vote`, { v: 0 }); // bỏ phiếu
  assert.deepEqual(r.json, { up: 1, down: 0, myVote: 0 });
  const bad = await v1.post(`/api/posts/${postId}/vote`, { v: 2 });
  assert.equal(bad.status, 400);
});

test('báo cáo: tác giả tự báo cáo 400; 3 người báo cáo thì bài bị ẩn', async () => {
  const tac = await devLogin(url, 'bao-tac');
  const r0 = await tac.post('/api/posts', { text: 'Bài sắp bị báo cáo', school: schoolId });
  assert.equal(r0.status, 200);
  const id = r0.json.post.id;

  const self = await tac.post(`/api/posts/${id}/report`, {});
  assert.equal(self.status, 400, 'tác giả tự report phải 400');

  const r1 = await devLogin(url, 'r1');
  let r = await r1.post(`/api/posts/${id}/report`, {});
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { ok: true });

  // cùng một người report lần 2 không được tính thêm (vẫn cần 3 NGƯỜI)
  r = await r1.post(`/api/posts/${id}/report`, {});
  assert.equal(r.status, 200);
  const r2 = await devLogin(url, 'r2');
  r = await r2.post(`/api/posts/${id}/report`, {});
  assert.equal(r.status, 200);
  let list = await newClient(url).get('/api/posts?school=' + schoolId);
  assert.ok(list.json.posts.some(x => x.id === id), 'mới 2/3 người report thì chưa được ẩn');

  const r3 = await devLogin(url, 'r3');
  r = await r3.post(`/api/posts/${id}/report`, {});
  assert.equal(r.status, 200);

  list = await newClient(url).get('/api/posts?school=' + schoolId);
  assert.ok(!list.json.posts.some(x => x.id === id), 'bị ≥3 người report phải ẩn khỏi danh sách');
  const vote = await r3.post(`/api/posts/${id}/vote`, { v: 1 });
  assert.equal(vote.status, 404, 'bài ẩn thì vote phải 404');
});

test('1 báo cáo không bôi bài cho người ngoài; chỉ người báo cáo thấy reported; bài rác chỉ chủ bài thấy cờ chờ duyệt', async () => {
  const pick = (list, pid) => list.json.posts.find(x => x.id === pid);

  // --- 1 báo cáo: bài vẫn hiện, không nhãn nào lộ cho người ngoài ---
  const tac = await devLogin(url, 'l4-tac-goi-y');
  const r0 = await tac.post('/api/posts', { text: 'Bài bình thường của người bị báo cáo', school: schoolId });
  assert.equal(r0.status, 200);
  const id = r0.json.post.id;

  const rg = await devLogin(url, 'l4-nguoi-bao-cao');
  assert.equal((await rg.post(`/api/posts/${id}/report`, {})).status, 200);

  // người ngoài (chưa từng báo cáo): bài hiện, pending/reported đều không có
  let list = await newClient(url).get('/api/posts?school=' + schoolId);
  let p = pick(list, id);
  assert.ok(p, '1 báo cáo không được ẩn bài');
  assert.ok(!p.pending, 'người ngoài không được thấy nhãn chờ duyệt');
  assert.ok(!p.reported, 'người ngoài không được thấy nhãn đã báo cáo');

  // người đã báo cáo: chỉ mình họ thấy reported
  list = await rg.get('/api/posts?school=' + schoolId);
  p = pick(list, id);
  assert.ok(p && p.reported === true, 'người báo cáo phải thấy reported:true');
  assert.ok(!p.pending, 'người báo cáo không thấy nhãn chờ duyệt');

  // chủ bài của bài bình thường: không nhãn gì
  list = await tac.get('/api/posts?sort=mine');
  p = pick(list, id);
  assert.ok(p && !p.pending && !p.reported, 'chủ bài không thấy nhãn gì khi chưa có gì về mình');

  // khách cũng báo cáo được và cũng chỉ mình khách thấy reported
  const guest = newClient(url);
  assert.equal((await guest.post(`/api/posts/${id}/report`, {})).status, 200);
  list = await guest.get('/api/posts?school=' + schoolId);
  p = pick(list, id);
  assert.ok(p && p.reported === true, 'khách báo cáo phải thấy reported:true');
  list = await newClient(url).get('/api/posts?school=' + schoolId);
  assert.ok(!pick(list, id).reported, 'báo cáo của khách không lộ sang người khác');

  // --- bài rác: chỉ chủ bài thấy cờ "đang chờ duyệt" trên tab của mình ---
  const spam = await devLogin(url, 'l4-spammer');
  const rs = await spam.post('/api/posts', { text: 'khong dau tieng viet abcdefghijklmnop', school: schoolId });
  assert.equal(rs.status, 200);
  const sid = rs.json.post.id;

  list = await spam.get('/api/posts?sort=mine');
  p = pick(list, sid);
  assert.ok(p && p.pending === true, 'chủ bài rác phải thấy cờ đang chờ duyệt của chính mình');

  list = await newClient(url).get('/api/posts?school=' + schoolId);
  assert.ok(!list.json.posts.some(x => x.id === sid), 'bài rác vẫn bị ẩn khỏi tab đại chúng');

  // bài rác của người khác nằm trong tab "của tôi" của người đã trả lời nó → không được lộ nhãn (lỗ hổng `bad`)
  const khac = await devLogin(url, 'l4-tra-loi-bai-rac');
  assert.equal((await khac.post('/api/posts', { text: 'Đồng ý với bạn nhé.', parent: sid })).status, 200);
  list = await khac.get('/api/posts?sort=mine');
  p = pick(list, sid);
  assert.ok(p, 'tab của tôi phải kèm bài gốc của câu trả lời của mình');
  assert.ok(!p.pending, 'bài rác của người khác không được gắn cờ chờ duyệt cho người ngoài');
  assert.ok(!p.reported);
});

test('xoá: bài người khác 403, bài mình xoá được và biến mất', async () => {
  const an = await devLogin(url, 'xoá-an');
  const r0 = await an.post('/api/posts', { text: 'Bài của An sắp bị xoá' });
  assert.equal(r0.status, 200);
  const id = r0.json.post.id;

  const other = await devLogin(url, 'xoá-nguoi-khac');
  let r = await other.post(`/api/posts/${id}/delete`, {});
  assert.equal(r.status, 403, 'xoá bài người khác phải 403');

  r = await an.post(`/api/posts/${id}/delete`, {});
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { ok: true });

  const list = await newClient(url).get('/api/posts?sort=new&limit=50');
  assert.ok(!list.json.posts.some(x => x.id === id), 'bài đã xoá phải biến mất');
  const vote = await an.post(`/api/posts/${id}/vote`, { v: 1 });
  assert.equal(vote.status, 404);
});

test('chặn link, từ tục, lặp ký tự, sai độ dài', async () => {
  const ct = await devLogin(url, 'loc-text');
  const bad = [
    'Ghé https://example.com nhé',
    'Xem thêm tại www.example.com',
    'google.com rất hay',
    'đm trường này',
    'aaaaaaaaaaaaaaaaaaaa', // 20 ký tự lặp
    '',
    'x'.repeat(501),
  ];
  for (const text of bad) {
    const r = await ct.post('/api/posts', { text });
    assert.equal(r.status, 400, JSON.stringify(text.slice(0, 30)) + ' phải bị chặn (400), nhận ' + r.status);
    assert.equal(typeof r.json.error, 'string');
  }
  // văn bản bình thường vẫn đăng được (sau các lần thất bại trên)
  const ok = await ct.post('/api/posts', { text: 'Bài viết bình thường được đăng nhé.' });
  assert.equal(ok.status, 200);
});

test('giới hạn 10 giây giữa 2 bài: bài liền nhau 429, chờ đủ thì đăng được', async () => {
  const hl = await devLogin(url, 'han-10s');
  const r1 = await hl.post('/api/posts', { text: 'Bài thứ nhất' });
  assert.equal(r1.status, 200);
  const r2 = await hl.post('/api/posts', { text: 'Bài thứ hai ngay lập tức' });
  assert.equal(r2.status, 429, 'đăng bài liền nhau phải 429');
  assert.equal(typeof r2.json.error, 'string');
  await sleep(10500);
  const r3 = await hl.post('/api/posts', { text: 'Bài thứ ba sau khi chờ' });
  assert.equal(r3.status, 200, 'sau 10 giây phải đăng được');
});

test('gộp điểm khi khách đăng nhập vào tài khoản cũ; bảng tổng hợp vẫn đúng', async () => {
  const s1 = schools[8].id, s2 = schools[9].id;
  // đảm bảo 2 trường này chưa ai chấm
  let pre = (await getSchools(url)).find(x => x.id === s1);
  assert.equal(pre.count, 0);
  pre = (await getSchools(url)).find(x => x.id === s2);
  assert.equal(pre.count, 0);

  // tài khoản cũ ACC đã có sẵn điểm
  const acc = await devLogin(url, 'merge-acc');
  assert.equal((await acc.post('/api/rate', { school: s1, score: 8 })).status, 200);
  assert.equal((await acc.post('/api/rate', { school: s2, score: 9 })).status, 200);

  // khách g chấm cùng 2 trường, điểm khác và muộn hơn
  const g = newClient(url);
  assert.equal((await g.post('/api/rate', { school: s1, score: 3 })).status, 200);
  assert.equal((await g.post('/api/rate', { school: s2, score: 2 })).status, 200);
  const oldSid = g.jar.get('sid');

  const statsBefore = (await newClient(url).get('/api/stats')).json;

  // g đăng nhập vào chính tài khoản cũ → phải gộp
  const r = await g.get('/auth/dev?name=merge-acc');
  assert.equal(r.status, 302);
  assert.notEqual(g.jar.get('sid'), oldSid, 'đăng nhập xong phải đổi sid mới');

  // sid cũ của khách vô hiệu
  const staleMe = await fetch(url + '/api/me', { headers: { Cookie: 'sid=' + oldSid } });
  const staleJson = await staleMe.json();
  assert.equal(staleJson.user, null, 'sid khách cũ phải bị xoá sau khi gộp');
  assert.equal(staleJson.home, null);

  // phiên của ACC giờ mang dữ liệu đã gộp: trùng trường giữ bản mới hơn (của g)
  const meAcc = await acc.get('/api/me');
  assert.deepEqual(meAcc.json.ratings, { [s1]: 3, [s2]: 2 });
  const meG = await g.get('/api/me');
  assert.deepEqual(meG.json.ratings, { [s1]: 3, [s2]: 2 });
  assert.ok(meG.json.user, 'g đã là người đăng nhập sau gộp');

  // chờ cache tổng hợp 15s của worker hết hiệu lực rồi kiểm tra bảng tổng hợp
  await sleep(16000);
  const after = (await getSchools(url));
  const a1 = after.find(x => x.id === s1), a2 = after.find(x => x.id === s2);
  assert.equal(a1.avg, 3); assert.equal(a1.count, 1, 'trùng trường chỉ còn 1 phiếu (bản mới hơn)');
  assert.equal(a2.avg, 2); assert.equal(a2.count, 1);

  const statsAfter = (await newClient(url).get('/api/stats')).json;
  assert.equal(statsAfter.ratings, statsBefore.ratings - 2, '4 phiếu (2 người × 2 trường) gộp còn 2');
  assert.equal(statsAfter.raters, statsBefore.raters - 1, '2 người gộp còn 1 người');

  // lịch sử battle của khách cũng phải chuyển sang tài khoản mới
  // (không cần kiểm tra sâu, chỉ assurance endpoint không lỗi sau gộp)
  assert.equal((await g.get('/api/battle')).status, 200);
});

test('Origin lạ 403; Content-Type sai 415; JSON hỏng 400', async () => {
  const c = newClient(url);
  let r = await c.post('/api/home', { school: null }, { headers: { Origin: 'https://evil.example.com' } });
  assert.equal(r.status, 403, 'POST từ Origin khác phải 403');
  assert.equal(typeof r.json.error, 'string');

  r = await c.post('/api/home', { school: null }, { headers: { Origin: url } });
  assert.equal(r.status, 200, 'Origin cùng origin phải được phép');

  r = await c.request('POST', '/api/home', '{}', { headers: { 'Content-Type': 'text/plain' } });
  assert.equal(r.status, 415, 'Content-Type không phải JSON phải 415');

  r = await c.request('POST', '/api/home', '{oops', { headers: { 'Content-Type': 'application/json' } });
  assert.equal(r.status, 400, 'JSON hỏng phải 400');
});

test('callback state sai / thiếu cấu hình Google → về tranh-luan kèm loi=dang-nhap', async () => {
  const c = newClient(url);
  let r = await c.get('/auth/callback?code=abc&state=xyz');
  assert.equal(r.status, 302);
  assert.equal(r.location, '/#/tranh-luan?loi=dang-nhap');

  r = await c.get('/auth/google');
  assert.equal(r.status, 302);
  assert.equal(r.location, '/#/tranh-luan?loi=dang-nhap', 'chưa cấu hình Google phải từ chối');

  r = await c.get('/auth/khong-co');
  assert.equal(r.status, 404);
});

test('logout: hết đăng nhập nhưng giữ điểm, chấm lại không thành hai lượt', async () => {
  const lo = await devLogin(url, 'logout-user');
  assert.ok((await lo.get('/api/me')).json.user, 'trước logout phải đang đăng nhập');
  await lo.post('/api/rate', { school: 'due', score: 8 });
  const n = (await lo.get('/api/school/due')).json.school.count;
  let r = await lo.post('/auth/logout', {});
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { ok: true });

  const me = await lo.get('/api/me');
  assert.equal(me.json.user, null);
  assert.deepEqual(me.json.ratings, { due: 8 });
  r = await lo.post('/api/rate', { school: 'due', score: 10 });
  assert.deepEqual([r.status, r.json.count], [200, n], 'chấm lại sau khi đăng xuất vẫn là một lượt');
  r = await lo.post('/api/rate', { school: 'due', score: null });
  assert.deepEqual([r.status, r.json.count], [200, n - 1], 'hoàn tác xoá đúng một lượt');

  r = await lo.post('/api/posts', { text: 'sau khi logout' });
  assert.equal(r.status, 401);
  assert.equal(r.json.login, true);
});