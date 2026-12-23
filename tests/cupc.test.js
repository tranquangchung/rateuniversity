// CÚP CỘNG ĐỒNG (docs/CUP.md) — hàm thuần + tích hợp qua 7 ngày giả bằng API thật.
// Mỗi "ngày" = khởi động lại wrangler với CUP_FAKE_NOW (đồng hồ dùng chung nowOf — CHỈ test đặt biến này;
// cấu hình thật không có nên web thật không đường nào đổi được ngày), dùng lại cùng thư mục dữ liệu.
// File này luôn chỉ có MỘT server chạy tại một thời điểm (node:test chạy các test trong file tuần tự).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { startServer, newClient, devLogin, getSchools } from './helper.js';
import SCHOOLS_JSON from '../data/universities.json' with { type: 'json' };
import { pickRoster, decide, groupDayMatches, mondayOf, dayIdxOf, addDays, matchCount, roundName } from '../src/cupc.js';

const DAY = 86400e3;
const dayStart = d => Date.parse(d + 'T00:00:00+07:00');
const vnDay = ms => new Date(ms + 7 * 3600e3).toISOString().slice(0, 10);
const SCHOOLS = SCHOOLS_JSON.map(s => s.id);

// Tuần giả: Thứ Hai 2026-12-21 … Chủ nhật 2026-12-27.
const FAKE = {
  MON: Date.parse('2026-12-21T09:00:00+07:00'),
  TUE: Date.parse('2026-12-22T09:00:00+07:00'),
  WED: Date.parse('2026-12-23T09:00:00+07:00'),
  THU: Date.parse('2026-12-24T09:00:00+07:00'),
  FRI: Date.parse('2026-12-25T09:00:00+07:00'),
  SAT: Date.parse('2026-12-26T09:00:00+07:00'),
  SUN: Date.parse('2026-12-27T09:00:00+07:00'),
  MON2: Date.parse('2026-12-28T09:00:00+07:00'),
};

let srv = null, tmp = null;
const dirs = new Set();
async function boot(ms, reuse = false) {
  if (srv) { await srv.stop(); srv = null; }
  // keep:true — server KHÔNG reuse cũng giữ thư mục khi stop (server đầu tạo + apply schema,
  // các ngày sau reuse nó); after() phía dưới dọn hết nên không sót thư mục nào.
  srv = await startServer({ vars: { CUP_FAKE_NOW: ms }, reuse: reuse ? tmp : undefined, keep: true });
  tmp = srv.tmp; dirs.add(tmp);
  return srv.url;
}
after(async () => {
  if (srv) await srv.stop();
  for (const d of dirs) await rm(d, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
});

// ---- trợ giúp ----
async function stGet(url, client) {
  let r;
  if (client) r = await client.get('/api/cupc');
  else { const res = await fetch(url + '/api/cupc'); r = { status: res.status, json: await res.json().catch(() => null) }; }
  assert.equal(r.status, 200, 'GET /api/cupc phải 200: ' + JSON.stringify(r.json));
  return r.json;
}
const vote = (c, day, idx, school) => c.post('/api/cupc/vote', { day, idx, school });
async function comment(c, school, text = 'Truong nay minh rat thich, cu vote giup minh nhe!') {
  const r = await c.post('/api/posts', { school, text });
  assert.equal(r.status, 200, 'bình luận thất bại: ' + JSON.stringify(r.json));
  return r.json.post.id;
}
const M = (s, i) => s.todays.find(x => x.idx === i);
const ranks = s => new Map(s.roster.map(t => [t.school, t.rank]));

// Tính lại BXH bảng một cách ĐỘC LẬP theo luật trong docs (3/1/0 → hiệu số → tổng điểm trận → hạt giống)
// để đối chiếu với state.groups — không dùng nhóm hàm của src/cupc.js.
function expectedGroups(roster, results) {
  const rows = roster.map(t => ({ school: t.school, grp: t.grp, seed: t.rank, played: 0, mp: 0, diff: 0, mpts: 0 }));
  const bySchool = new Map(rows.map(r => [r.school, r]));
  for (const r of results) {
    if (r.day > 2) continue; // chỉ vòng bảng
    const A = bySchool.get(r.a), B = bySchool.get(r.b);
    if (!A || !B) continue;
    A.played++; B.played++;
    A.diff += r.ap - r.bp; B.diff += r.bp - r.ap;
    A.mpts += r.ap; B.mpts += r.bp;
    if (r.winner === 'a') A.mp += 3; else if (r.winner === 'b') B.mp += 3; else { A.mp += 1; B.mp += 1; }
  }
  const groups = Array.from({ length: 8 }, () => []);
  for (const row of rows) groups[row.grp].push(row);
  return groups.map(g => g
    .sort((x, y) => y.mp - x.mp || y.diff - x.diff || y.mpts - x.mpts || x.seed - y.seed)
    .map((r, i) => ({ school: r.school, grp: r.grp, seed: r.seed, pos: i + 1, played: r.played, mp: r.mp, diff: r.diff, mpts: r.mpts })));
}

const R16_SPEC = [[0, 1], [2, 3], [4, 5], [6, 7], [1, 0], [3, 2], [5, 4], [7, 6]]; // A1-B2, C1-D2, ... theo docs

// State chia sẻ giữa các phiên ngày (tuần tự trong cùng file)
let S1 = null, KO = null, FINAL = null, X = null;

// ============================ UNIT — hàm thuần ============================

test('giờ VN: ngày đổi đúng 0h giờ Việt Nam; tuần bắt đầu Thứ Hai', () => {
  assert.equal(vnDay(dayStart('2026-12-21') - 1), '2026-12-20');
  assert.equal(vnDay(dayStart('2026-12-21')), '2026-12-21');
  assert.equal(vnDay(dayStart('2026-12-22') - 1), '2026-12-21');
  assert.equal(dayIdxOf('2026-12-21'), 0); // Thứ Hai
  assert.equal(dayIdxOf('2026-12-27'), 6); // Chủ nhật
  assert.equal(dayIdxOf('2026-12-28'), 0);
  assert.equal(mondayOf('2026-12-27'), '2026-12-21');
  assert.equal(mondayOf('2026-12-28'), '2026-12-28');
  assert.equal(mondayOf('2026-12-20'), '2026-12-14');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01'); // qua năm
  assert.equal(addDays('2026-01-01', -1), '2025-12-31');
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(matchCount), [16, 16, 16, 8, 4, 2, 1, 0]);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(roundName),
    ['Vòng bảng', 'Vòng bảng', 'Vòng bảng', 'Vòng 1/8', 'Tứ kết', 'Bán kết', 'Chung kết']);
});

test('tính điểm trận: thắng nhờ điểm; hoà vòng bảng; KO xét bình luận rồi hạt giống', () => {
  assert.deepEqual(decide(3, 0, 0, 0, 1, 2, false), { winner: 'a', reason: 'pts' });
  assert.deepEqual(decide(0, 3, 0, 0, 1, 2, false), { winner: 'b', reason: 'pts' });
  assert.deepEqual(decide(1, 1, 0, 0, 1, 2, false), { winner: 'd', reason: 'draw' }); // hoà vòng bảng
  assert.deepEqual(decide(0, 0, 2, 0, 1, 2, true), { winner: 'a', reason: 'comments' });
  assert.deepEqual(decide(0, 0, 0, 2, 1, 2, true), { winner: 'b', reason: 'comments' });
  assert.deepEqual(decide(0, 0, 0, 0, 1, 2, true), { winner: 'a', reason: 'seed' });  // hạt giống cao hơn
  assert.deepEqual(decide(0, 0, 0, 0, 3, 2, true), { winner: 'b', reason: 'seed' });
  assert.deepEqual(decide(0, 0, 0, 0, 2, 2, true), { winner: 'a', reason: 'seed' });  // bằng hạt giống → side a
});

test('chọn 32 trường: cố định theo tuần, lượt chấm 7 ngày trước được ưu tiên', () => {
  const counts = new Map([[SCHOOLS[7], 7], [SCHOOLS[3], 5]]);
  const r1 = pickRoster('2026-12-21', counts);
  assert.equal(r1.length, 32);
  assert.deepEqual(r1, pickRoster('2026-12-21', counts)); // cùng tuần → cùng kết quả, ai mở cũng vậy
  assert.equal(r1[0].school, SCHOOLS[7]); // nhiều lượt chấm nhất = hạt giống 1
  assert.equal(r1[0].grp, 0); assert.equal(r1[0].rank, 1);
  assert.equal(r1[1].school, SCHOOLS[3]);
  const seeds = r1.filter(t => t.rank <= 8); // 8 hạt giống, mỗi nhóm một hạt
  assert.equal(new Set(seeds.map(t => t.grp)).size, 8);
  const perGrp = Array(8).fill(0);
  for (const t of r1) perGrp[t.grp]++;
  assert.deepEqual(perGrp, [4, 4, 4, 4, 4, 4, 4, 4]);
  const r2 = pickRoster('2026-12-28', new Map()); // tuần không có lượt chấm nào vẫn chọn đủ 32, vẫn cố định
  assert.equal(r2.length, 32);
  assert.deepEqual(r2, pickRoster('2026-12-28', new Map()));
});

test('lượt chấm 7 ngày chưa đủ 32 suất thì xét "trường mình" → tổng lượt chấm → mới bốc thăm', () => {
  // counts rỗng: không ai chấm trong 7 ngày trước tuần → ưu tiên (1) số người chọn "trường mình" (homes)
  const homes = new Map([[SCHOOLS[5], 40]]);
  const r1 = pickRoster('2026-12-21', new Map(), homes, new Map());
  assert.equal(r1.length, 32);
  assert.equal(r1[0].school, SCHOOLS[5], 'trường được nhiều người chọn là "trường mình" nhất phải đứng đầu');
  assert.deepEqual(r1, pickRoster('2026-12-21', new Map(), homes, new Map())); // vẫn cố định theo tuần
  // homes không có gì → ưu tiên (2) tổng lượt chấm mọi thời (totals); 100 > 50
  const totals = new Map([[SCHOOLS[9], 100], [SCHOOLS[6], 50]]);
  const r2 = pickRoster('2026-12-21', new Map(), new Map(), totals);
  assert.equal(r2[0].school, SCHOOLS[9], 'tổng lượt chấm cao nhất đứng đầu khi counts/homes chưa có gì');
  assert.equal(r2[1].school, SCHOOLS[6], 'xếp sau theo tổng lượt chấm');
  // counts (7 ngày trước khai mạc) vẫn là ưu tiên số 1 — homes/totals chỉ quyết khi counts thiếu
  const r3 = pickRoster('2026-12-21', new Map([[SCHOOLS[7], 7]]), homes, totals);
  assert.equal(r3[0].school, SCHOOLS[7], 'lượt chấm 7 ngày trước vẫn trên hết');
  assert.equal(r3[1].school, SCHOOLS[5], 'kế tiếp: homes (40) cao hơn mọi totals');
  assert.equal(r3[2].school, SCHOOLS[9], 'rồi mới tới totals');
  // gọi kiểu cũ 2 tham số vẫn chạy (homes/totals tùy chọn) và cùng kết quả với Map rỗng
  assert.deepEqual(pickRoster('2026-12-28', new Map()), pickRoster('2026-12-28', new Map(), new Map(), new Map()));
});

test('xếp lịch vòng bảng: 8 nhóm × 4, mỗi nhóm 2 trận/ngày, mọi cặp gặp đúng một lần', () => {
  const teams = [];
  for (let g = 0; g < 8; g++) for (let r = 1; r <= 4; r++) teams.push({ school: `g${g}r${r}`, grp: g, rank: r });
  const pairs = Array.from({ length: 8 }, () => new Set());
  for (let d = 0; d < 3; d++) {
    const ms = groupDayMatches(d, teams);
    assert.equal(ms.length, 16);
    const seen = new Map();
    for (const m of ms) {
      seen.set(m.a, (seen.get(m.a) || 0) + 1);
      seen.set(m.b, (seen.get(m.b) || 0) + 1);
      const ga = teams.find(t => t.school === m.a).grp, gb = teams.find(t => t.school === m.b).grp;
      assert.equal(ga, gb, `trận ngày ${d} idx ${m.idx} phải cùng nhóm`);
      pairs[ga].add([m.a, m.b].sort().join('|'));
    }
    assert.equal(seen.size, 32, `ngày ${d}: đủ 32 đội dự một trận`);
    for (const n of seen.values()) assert.equal(n, 1, `ngày ${d}: mỗi đội đúng một trận`);
  }
  for (const p of pairs) assert.equal(p.size, 6, 'mỗi nhóm: C(4,2)=6 cặp gặp đúng một lần sau 3 ngày');
});

// ======================= TÍCH HỢP — 7 ngày qua API thật =======================

test('Thứ Hai — mở đầu: 32 đội khoá tuần, 16 trận, bầu/đổi phiếu, bình luận +3 điểm', async () => {
  const url = await boot(FAKE.MON);
  const s = await stGet(url);
  S1 = s;
  assert.equal(s.today, '2026-12-21');
  assert.equal(s.week, '2026-12-21');
  assert.equal(s.dayIdx, 0);
  assert.equal(s.endsAt, dayStart('2026-12-21') + DAY, 'đếm ngược tới 0h giờ VN');
  assert.equal(s.roster.length, 32);
  assert.equal(new Set(s.roster.map(t => t.school)).size, 32);
  assert.equal(s.groups.length, 8);
  for (const g of s.groups) assert.equal(g.length, 4);
  assert.equal(s.todays.length, 16);
  assert.equal(s.schedule.length, 7);
  assert.equal(s.schedule[0].today, true);
  assert.equal(s.schedule[0].round, 'Vòng bảng');
  assert.deepEqual(s.schedule.map(x => x.n), [16, 16, 16, 8, 4, 2, 1]);
  assert.deepEqual(s.champions, []);
  // Cúp tự bấm cũ vẫn còn nguyên — không sửa/xoá bảng cũ
  const old = await fetch(url + '/api/cup');
  assert.equal(old.status, 200, 'cúp cũ không được vỡ');

  const m0 = M(s, 0), m1 = M(s, 1), m2 = M(s, 2);
  const A = newClient(url), B = newClient(url), C = newClient(url);
  // bầu — khách không cần đăng nhập; mỗi người một phiếu mỗi trận
  let r = await vote(A, s.today, 0, m0.a);
  assert.equal(r.status, 200); assert.equal(r.json.side, 'a'); assert.equal(r.json.match.av, 1);
  r = await vote(B, s.today, 0, m0.b);
  assert.equal(r.status, 200); assert.equal(r.json.match.av, 1); assert.equal(r.json.match.bv, 1);
  // đổi phiếu đến hết ngày
  r = await vote(A, s.today, 0, m0.b);
  assert.equal(r.status, 200);
  assert.equal(r.json.match.av, 0, 'phiếu cũ chuyển sang bên kia');
  assert.equal(r.json.match.bv, 2);
  const sA = await stGet(url, A);
  assert.equal(M(sA, 0).mine, 'b', 'client của A thấy phiếu của mình ở bên b');
  r = await vote(C, s.today, 1, m1.a);
  assert.equal(r.status, 200);
  // bị từ chối: ngày không phải hôm nay, idx lạ, trường không thuộc trận
  assert.equal((await vote(C, '2026-12-20', 0, m0.a)).status, 400, 'bầu ngày khác hôm nay phải bị chặn');
  assert.equal((await vote(C, s.today, 99, m0.a)).status, 400);
  assert.equal((await vote(C, s.today, 0, m2.a)).status, 400, 'trường ngoài trận phải bị chặn');

  // bình luận: +3 điểm, mỗi người một lần/ngày, bài bị xoá không tính
  const P1 = await devLogin(url, 'binh1'), P2 = await devLogin(url, 'binh2');
  const pid1 = await comment(P1, m2.a);
  let c2 = M(await stGet(url), 2);
  assert.equal(c2.ac, 1); assert.equal(c2.ap, c2.av + 3 * c2.ac); assert.equal(c2.ap, 3);
  await comment(P1, m2.a, 'Mot bai nua cung truong nay — van chi tinh mot lan!');
  c2 = M(await stGet(url), 2);
  assert.equal(c2.ac, 1, 'cùng một người bình luận nhiều lần vẫn chỉ tính một');
  const pid2 = await comment(P2, m2.a);
  c2 = M(await stGet(url), 2);
  assert.equal(c2.ac, 2); assert.equal(c2.ap, 6);
  assert.equal((await P2.post(`/api/posts/${pid2}/delete`)).status, 200);
  c2 = M(await stGet(url), 2);
  assert.equal(c2.ac, 1, 'bài bị xoá không còn tính điểm');
  assert.equal(c2.ap, 3);
});

test('Thứ Ba — hôm qua chốt một lần: 16 kết quả, 0-0 là hoà, mở đồng thời không nhân đôi, bầu hôm qua bị chặn', async () => {
  const url = await boot(FAKE.TUE, true);
  // ba lượt mở cùng lúc — kết quả phải chỉ được ghi MỘT lần
  const rs = await Promise.all([fetch(url + '/api/cupc'), fetch(url + '/api/cupc'), fetch(url + '/api/cupc')]);
  for (const r of rs) assert.equal(r.status, 200);
  const s = await stGet(url);
  assert.equal(s.today, '2026-12-22'); assert.equal(s.dayIdx, 1); assert.equal(s.todays.length, 16);
  const d0 = s.results.filter(r => r.day === 0);
  assert.equal(d0.length, 16, 'đúng 16 kết quả hôm qua');
  // đối chiếu với dữ liệu phiên Thứ Hai
  const r0 = d0.find(r => r.idx === 0);
  assert.equal(r0.a, M(S1, 0).a); assert.equal(r0.b, M(S1, 0).b, 'đội hình khoá trong tuần — trận qua không đổi đội');
  assert.equal(r0.winner, 'b'); assert.equal(r0.reason, 'pts'); assert.equal(r0.ap, 0); assert.equal(r0.bp, 2);
  const r1 = d0.find(r => r.idx === 1);
  assert.equal(r1.winner, 'a'); assert.equal(r1.reason, 'pts'); assert.equal(r1.ap, 1); assert.equal(r1.bp, 0);
  const r2 = d0.find(r => r.idx === 2);
  assert.equal(r2.winner, 'a'); assert.equal(r2.reason, 'pts'); assert.equal(r2.ap, 3); assert.equal(r2.ac, 1);
  const r3 = d0.find(r => r.idx === 3); // không ai bầu, không ai bình luận
  assert.equal(r3.winner, 'd'); assert.equal(r3.reason, 'draw'); assert.equal(r3.ap, 0); assert.equal(r3.bp, 0);
  // mở lại lần nữa — vẫn đúng 16, cùng kết quả
  const s2 = await stGet(url);
  const d0b = s2.results.filter(r => r.day === 0);
  assert.equal(d0b.length, 16, 'mở lại không sinh thêm kết quả');
  assert.deepEqual(d0b.map(r => [r.idx, r.winner, r.reason]), d0.map(r => [r.idx, r.winner, r.reason]));
  // bầu trận hôm qua bị từ chối
  const A = newClient(url);
  const t0 = M(s, 0);
  assert.equal((await vote(A, '2026-12-21', 0, t0.a)).status, 400);
  const r = await vote(A, s.today, 0, t0.a); // hôm nay thì được
  assert.equal(r.status, 200);
  // ghim một trận thắng nhờ bình luận: P3 bình luận bên b, không ai bầu → b thắng 3-0
  const t1 = M(s, 1);
  const P3 = await devLogin(url, 'binh3');
  await comment(P3, t1.b);
  const s3 = await stGet(url);
  const c1 = M(s3, 1);
  assert.equal(c1.bc, 1); assert.equal(c1.bp, 3); assert.equal(c1.av, 0); assert.equal(c1.bv, 0);
});

test('Thứ Tư — BXH bảng đối chiếu tính lại độc lập; lượt chấm hôm nay đủ cho tuần sau', async () => {
  const url = await boot(FAKE.WED, true);
  const s = await stGet(url);
  assert.equal(s.dayIdx, 2); assert.equal(s.today, '2026-12-23'); assert.equal(s.todays.length, 16);
  const d1 = s.results.filter(r => r.day === 1);
  assert.equal(d1.length, 16);
  const d10 = d1.find(r => r.idx === 0);
  assert.equal(d10.winner, 'a'); assert.equal(d10.reason, 'pts'); assert.equal(d10.ap, 1); // A bầu bên a hôm qua
  const d11 = d1.find(r => r.idx === 1);
  assert.equal(d11.winner, 'b'); assert.equal(d11.reason, 'pts'); assert.equal(d11.bp, 3); // bình luận của P3
  // BXH: state.groups phải khớp bảng tính lại độc lập từ results
  assert.deepEqual(s.groups, expectedGroups(s.roster, s.results));
  // lượt chấm: một bài chấm cho X hôm nay (ngày giả) — tuần sau sẽ thấy trong cửa sổ 7 ngày
  const schools = await getSchools(url);
  X = schools[11].id;
  const R = newClient(url);
  assert.equal((await R.post('/api/rate', { school: X, score: 9 })).status, 200);
  const t0 = M(s, 0);
  assert.equal((await vote(newClient(url), s.today, 0, t0.a)).status, 200);
});

test('Thứ Năm — vòng 1/8: cặp theo World Cup; hoà KO phân xử bằng bình luận, điểm, hạt giống', async () => {
  const url = await boot(FAKE.THU, true);
  const s = await stGet(url);
  assert.equal(s.dayIdx, 3); assert.equal(s.todays.length, 8, 'Thứ Năm: 8 trận vòng 1/8');
  const d2 = s.results.filter(r => r.day === 2);
  assert.equal(d2.length, 16);
  const rk = ranks(s);
  const exp = expectedGroups(s.roster, s.results);
  // 8 suất: slot i = [nhóm R16_SPEC[i][0] nhất, nhóm R16_SPEC[i][1] nhì]
  s.todays.forEach((m, i) => {
    const [wg, rg] = R16_SPEC[i];
    assert.equal(m.a, exp[wg][0].school, `slot ${i} bên a phải là nhất nhóm ${wg}`);
    assert.equal(m.b, exp[rg][1].school, `slot ${i} bên b phải là nhì nhóm ${rg}`);
  });
  assert.deepEqual(s.bracket.r16.map(x => [x.a, x.b]), s.todays.map(m => [m.a, m.b]));
  const withSeed = s.todays.filter(m => rk.get(m.a) < rk.get(m.b));
  assert.ok(withSeed.length >= 2, 'cần ít nhất 2 trận để thử hai cách phân xử');
  const [idxC, idxS] = [withSeed[0], withSeed[1]];
  const idxP = s.todays.find(m => m.idx !== idxC.idx && m.idx !== idxS.idx);
  // idxC: 3-3 nhưng bên a có 1 người bình luận → a thắng nhờ bình luận
  const P4 = await devLogin(url, 'binh4');
  await comment(P4, idxC.a);
  for (let i = 0; i < 3; i++) assert.equal((await vote(newClient(url), s.today, idxC.idx, idxC.b)).status, 200);
  // idxP: 2 phiếu bên b → b thắng nhờ điểm
  assert.equal((await vote(newClient(url), s.today, idxP.idx, idxP.b)).status, 200);
  assert.equal((await vote(newClient(url), s.today, idxP.idx, idxP.b)).status, 200);
  // idxS: không ai làm gì → 0-0, không bình luận → hạt giống quyết định
  const s2 = await stGet(url);
  const cC = M(s2, idxC.idx);
  assert.equal(cC.ap, 3); assert.equal(cC.bp, 3); assert.equal(cC.ac, 1); assert.equal(cC.bc, 0);
  KO = { idxC: idxC.idx, idxS: idxS.idx, idxP: idxP.idx, r16: s.todays.map(m => ({ idx: m.idx, a: m.a, b: m.b })) };
});

test('Thứ Sáu — vòng 1/8 chốt: đúng lý do phân xử; tứ kết = đội thắng', async () => {
  const url = await boot(FAKE.FRI, true);
  const s = await stGet(url);
  assert.equal(s.dayIdx, 4); assert.equal(s.todays.length, 4, 'Thứ Sáu: 4 trận tứ kết');
  const d3 = s.results.filter(r => r.day === 3);
  assert.equal(d3.length, 8);
  const rk = ranks(s);
  const rc = d3.find(r => r.idx === KO.idxC);
  assert.equal(rc.winner, 'a'); assert.equal(rc.reason, 'comments'); // 3-3, 1 người bình luận > 0
  const rs = d3.find(r => r.idx === KO.idxS);
  assert.equal(rs.reason, 'seed', '0-0 không bình luận → hạt giống');
  assert.equal(rs.winner, rk.get(rs.a) <= rk.get(rs.b) ? 'a' : 'b');
  const rp = d3.find(r => r.idx === KO.idxP);
  assert.equal(rp.winner, 'b'); assert.equal(rp.reason, 'pts'); assert.equal(rp.bp, 2);
  for (const r of d3) assert.ok(['pts', 'comments', 'seed'].includes(r.reason), 'KO không bao giờ hoà: ' + JSON.stringify(r));
  // tứ kết: slot i = đội thắng của r16 slot 2i và 2i+1
  const w = i => { const r = d3[i]; const m = KO.r16[i]; return r.winner === 'a' ? m.a : m.b; };
  s.todays.forEach((m, i) => { assert.equal(m.a, w(2 * i)); assert.equal(m.b, w(2 * i + 1)); });
  assert.deepEqual(s.bracket.qf.map(x => [x.a, x.b]), s.todays.map(m => [m.a, m.b]));
  KO.qf = s.todays.map(m => ({ idx: m.idx, a: m.a, b: m.b }));
  // bầu tứ kết idx0 — side a hai phiếu → thắng nhờ điểm vào Thứ Bẩy
  const t0 = M(s, 0);
  assert.equal((await vote(newClient(url), s.today, 0, t0.a)).status, 200);
  assert.equal((await vote(newClient(url), s.today, 0, t0.a)).status, 200);
});

test('Thứ Bẩy — bán kết: kết quả tứ kết chốt, nhánh khớp đội thắng', async () => {
  const url = await boot(FAKE.SAT, true);
  const s = await stGet(url);
  assert.equal(s.dayIdx, 5); assert.equal(s.todays.length, 2, 'Thứ Bẩy: 2 trận bán kết');
  const d4 = s.results.filter(r => r.day === 4);
  assert.equal(d4.length, 4);
  const q0 = d4.find(r => r.idx === 0);
  assert.equal(q0.winner, 'a'); assert.equal(q0.reason, 'pts'); assert.equal(q0.ap, 2);
  for (const r of d4) assert.ok(['pts', 'comments', 'seed'].includes(r.reason));
  const w = i => { const r = d4.find(x => x.idx === i); const m = KO.qf[i]; return r.winner === 'a' ? m.a : m.b; };
  s.todays.forEach((m, i) => { assert.equal(m.a, w(2 * i)); assert.equal(m.b, w(2 * i + 1)); });
  assert.deepEqual(s.bracket.sf.map(x => [x.a, x.b]), s.todays.map(m => [m.a, m.b]));
  KO.sf = s.todays.map(m => ({ idx: m.idx, a: m.a, b: m.b }));
  const t0 = M(s, 0);
  assert.equal((await vote(newClient(url), s.today, 0, t0.a)).status, 200);
  assert.equal((await vote(newClient(url), s.today, 0, t0.a)).status, 200);
});

test('Chủ nhật — chung kết; chưa có nhà vô địch khi tuần chưa kết thúc', async () => {
  const url = await boot(FAKE.SUN, true);
  const s = await stGet(url);
  assert.equal(s.dayIdx, 6); assert.equal(s.todays.length, 1, 'Chủ nhật: đúng một trận chung kết');
  const d5 = s.results.filter(r => r.day === 5);
  assert.equal(d5.length, 2);
  const s0 = d5.find(r => r.idx === 0);
  assert.equal(s0.winner, 'a'); assert.equal(s0.reason, 'pts'); assert.equal(s0.ap, 2);
  const w = i => { const r = d5.find(x => x.idx === i); const m = KO.sf[i]; return r.winner === 'a' ? m.a : m.b; };
  const f = M(s, 0);
  assert.equal(f.a, w(0)); assert.equal(f.b, w(1));
  assert.deepEqual(s.champions, [], 'tuần chưa kết thúc — chưa phong vô địch');
  FINAL = { a: f.a, b: f.b };
  assert.equal((await vote(newClient(url), s.today, 0, f.a)).status, 200);
  assert.equal((await vote(newClient(url), s.today, 0, f.a)).status, 200);
});

test('Thứ Hai tuần sau — vô địch được phong; tuần mới mở với 32 đội, trường được chấm đứng đầu', async () => {
  const url = await boot(FAKE.MON2, true);
  const s = await stGet(url);
  assert.equal(s.today, '2026-12-28'); assert.equal(s.week, '2026-12-28'); assert.equal(s.dayIdx, 0);
  assert.equal(s.todays.length, 16);
  assert.equal(new Set(s.roster.map(t => t.school)).size, 32);
  assert.deepEqual(s.schedule.map(x => x.today), [true, false, false, false, false, false, false]);
  // nhà vô địch tuần trước
  assert.equal(s.champions.length, 1);
  assert.equal(s.champions[0].week, '2026-12-21');
  assert.equal(s.champions[0].school, FINAL.a);
  assert.equal(s.champions[0].runner_up, FINAL.b);
  // tuần mới: X được chấm hôm Thứ Tư 23-12 — nằm trong cửa sổ 7 ngày [21-12 .. 27-12] → hạt giống 1
  const rx = s.roster.find(t => t.school === X);
  assert.ok(rx, 'trường được chấm phải có tên trong đội hình tuần mới');
  assert.equal(rx.rank, 1); assert.equal(rx.grp, 0);
  assert.equal(s.results.filter(r => r.day === 0).length, 0, 'hôm nay chưa chốt gì');
});

test('mở giữa tuần (Thứ Tư, thư mục mới) — ngày quá khứ 0-0 là hoà, hôm nay 16 trận', async () => {
  const url = await boot(FAKE.WED, false); // thư mục dữ liệu hoàn toàn mới
  const s = await stGet(url);
  assert.equal(s.dayIdx, 2);
  const past = s.results.filter(r => r.day < 2);
  assert.equal(past.length, 32, 'hai ngày đã qua × 16 trận');
  for (const r of past) {
    assert.equal(r.winner, 'd'); assert.equal(r.reason, 'draw');
    assert.equal(r.ap, 0); assert.equal(r.bp, 0, 'không phiếu, không bình luận → 0-0');
  }
  assert.equal(s.todays.length, 16);
  assert.equal(s.roster.length, 32);
});

test('cùng tuần mở từ thư mục khác — đội hình 32 trường giống hệt (bốc ngẫu nhiên cố định theo tuần)', async () => {
  const url = await boot(FAKE.MON, false); // thư mục mới tinh, cùng tuần 2026-12-21
  const s = await stGet(url);
  assert.deepEqual(s.roster, S1.roster, 'ai mở cũng ra cùng một kết quả bốc chọn trong tuần');
});
test('khách đã bầu rồi đăng nhập vào tài khoản có sẵn — phiếu đi theo, không tính hai lần', async () => {
  const url = srv.url, s = await stGet(url), m0 = M(s, 0), m1 = M(s, 1);
  const cu = await devLogin(url, 'gopphieu'); // tài khoản có sẵn, đã bầu trận 0 cho bên a
  assert.equal((await vote(cu, s.today, 0, m0.a)).status, 200);
  const khach = newClient(url); // máy khác, chưa đăng nhập: bầu trận 0 bên b và trận 1 bên b
  assert.equal((await vote(khach, s.today, 0, m0.b)).status, 200);
  assert.equal((await vote(khach, s.today, 1, m1.b)).status, 200);
  assert.equal((await khach.get('/auth/dev?name=gopphieu')).status, 302);
  const sau = await stGet(url, khach), a0 = M(sau, 0), a1 = M(sau, 1);
  assert.equal(a0.mine, 'a', 'trận tài khoản đã bầu: giữ phiếu của tài khoản');
  assert.equal(a0.av, 1); assert.equal(a0.bv, 0, 'phiếu của khách bị bỏ, không cộng đôi');
  assert.equal(a1.mine, 'b', 'trận chỉ khách bầu: phiếu đi theo tài khoản');
  assert.equal(a1.bv, 1);
  const r = await vote(khach, s.today, 1, m1.a);
  assert.equal(r.json.match.av, 1); assert.equal(r.json.match.bv, 0, 'bầu lại là đổi phiếu, không thêm phiếu');
});
