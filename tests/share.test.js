// Test chia sẻ: liên kết Facebook đọc được ở /s/<mã trường> (src/share.js).
// Server riêng cho file này. /s/ không cần cookie nên dùng fetch thẳng.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, devLogin, getSchools } from './helper.js';

let url, stop, schools;
const byId = new Map();

before(async () => {
  const srv = await startServer();
  url = srv.url; stop = srv.stop;
  schools = await getSchools(url);
  for (const s of schools) byId.set(s.id, s);
  assert.ok(schools.length >= 3, `cần ít nhất 3 trường để test, chỉ có ${schools.length}`);
});
after(async () => { await stop(); });

const S = i => schools[i].id; // neu là schools[0]? không giả định — tìm theo short
const find = short => (schools.find(s => s.short === short) || schools[0]).id;
const root = () => new URL('/', url).href;
// Cách viết số giống src/share.js (và fmtScore ngoài trang): 7.36 -> "7,4", 7 -> "7,0".
// Test không hardcode số sống — lấy points/avg từ API ngay trong lần chạy rồi mới so.
const vn1 = x => Number(x).toFixed(1).replace('.', ',');

async function shareHtml(code) {
  const r = await fetch(`${url}/s/${code}`, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
  return { status: r.status, headers: r.headers, location: r.headers.get('location'), html: await r.text().catch(() => '') };
}

test('GET /s/<mã hợp lệ>: 200, HTML chuẩn og + meta refresh tới #/doi-thu?t=<mã>, cache 5 phút', async () => {
  const id = find('NEU');
  const short = byId.get(id).short;
  const r = await shareHtml(id);
  assert.equal(r.status, 200);
  assert.ok(r.headers.get('content-type').includes('text/html'), 'content-type là HTML');
  assert.equal(r.headers.get('cache-control'), 'public, max-age=300');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  const html = r.html;
  assert.match(html, /<html lang="vi"/);
  assert.match(html, /<meta property="og:type" content="website">/);
  // og:title có tên viết tắt thật, og:url/canonical là địa chỉ tuyệt đối của chính liên kết chia sẻ
  assert.ok(html.includes(`<meta property="og:title" content="Trường nào ghét ${short} nhất?">`), 'og:title đúng kiểu + tên thật');
  assert.ok(html.includes(`<meta property="og:url" content="${url}/s/${id}">`), 'og:url trỏ đúng origin đang chạy');
  assert.ok(html.includes(`<meta property="og:image" content="${url}/share.png">`), 'og:image là share.png hiện có');
  assert.match(html, /<meta property="og:image:width" content="1200">/);
  assert.match(html, /<meta property="og:image:height" content="630">/);
  assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
  assert.ok(html.includes(`<link rel="canonical" href="${url}/s/${id}">`), 'canonical trỏ về liên kết gốc');
  // Facebook không đọc sau # → trang này phải tự chuyển người xem sang đường dẫn thật của app
  assert.match(html, /<meta http-equiv="refresh" content="0; url=\/#\/doi-thu\?t=/);
  assert.ok(html.includes(`/#/doi-thu?t=${id}`), 'refresh tới đúng #/doi-thu?t=<mã>');
  assert.ok(!/facebook\.com\/tr\/|fbevents|fb-sdk|connect\.facebook\.net/i.test(html), 'không nạp script/SDK Facebook');
});

test('GET /s/<mã> khi chưa có lượt chấm: mời chấm điểm, KHÔNG bịa số', async () => {
  // trường bất kỳ chưa ai chấm (DB test mới, lượt chấm của test dưới chưa chạy)
  const id = S(2);
  const before = await (await fetch(`${url}/api/schools`)).json();
  const row = before.schools.find(s => s.id === id);
  assert.equal(row.count, 0, 'trường này phải chưa có lượt chấm');
  const r = await shareHtml(id);
  assert.equal(r.status, 200);
  assert.match(r.html, /chưa có lượt chấm nào/);
  assert.match(r.html, /Vào chấm/);
  assert.ok(!/đang được chấm \d/.test(r.html), 'không được dựng số điểm giả');
});

test('GET /s/<mã> khi đủ lượt: mô tả ghi điểm xếp hạng THẬT — so chéo với API của trang', async () => {
  const id = find('NEU');
  const acc = await devLogin(url, 'nguoi-1');
  const b1 = await devLogin(url, 'nguoi-2');
  const b2 = await devLogin(url, 'nguoi-3');
  assert.equal((await acc.post('/api/rate', { school: id, score: 8 })).status, 200);
  assert.equal((await b1.post('/api/rate', { school: id, score: 8 })).status, 200);
  assert.equal((await b2.post('/api/rate', { school: id, score: 9 })).status, 200);
  const r = await shareHtml(id);
  assert.equal(r.status, 200);
  // số trong mô tả phải bằng points trên /api/school — đúng con số thẻ hiển thị,
  // không phải điểm trung bình chép riêng. Không hardcode: so với API lấy ngay trong lần chạy này.
  const api = await (await fetch(`${url}/api/school/${id}`)).json();
  assert.ok(api.school.points !== null, 'trường đủ 3 lượt phải có points');
  assert.ok(r.html.includes(`đang được chấm ${vn1(api.school.points)}`),
    'og:description phải là điểm xếp hạng như API: ' + r.html.slice(0, 400));
  if (vn1(api.school.avg) !== vn1(api.school.points)) {
    assert.ok(!r.html.includes(`đang được chấm ${vn1(api.school.avg)}`),
      'avg khác points thì mô tả không được ghi avg');
  }
  assert.ok(r.html.includes('Vào xem ai yêu, ai ghét'), 'kèm lời mời vào xem');
});

test('GET /s/<mã> khi ít lượt (1–2): nói rõ chưa đủ kết luận, vẫn không bịa điểm trung bình', async () => {
  // chọn trường khác NEU và khác trường của test trên để khỏi đụng lượt chấm đã seed
  const id = schools.find(s => s.short !== 'NEU' && s.id !== S(2)).id;
  const before = await (await fetch(`${url}/api/schools`)).json();
  assert.equal(before.schools.find(s => s.id === id).count, 0);
  const a = await devLogin(url, 'mot-nguoi');
  const b = await devLogin(url, 'hai-nguoi');
  assert.equal((await a.post('/api/rate', { school: id, score: 7 })).status, 200);
  assert.equal((await b.post('/api/rate', { school: id, score: 6 })).status, 200);
  const r = await shareHtml(id);
  assert.equal(r.status, 200);
  assert.match(r.html, /mới có 2 lượt chấm/);
  assert.ok(!/đang được chấm/.test(r.html), 'chưa đủ 3 lượt thì không khẳng định điểm');
});

test('Mã lạ (không tồn tại, HOA, khoảng trắng) → 302 về trang chủ', async () => {
  for (const code of ['khong-ton-tai', 'NEU', 'Neu', 'neu x', 'neu.neu', 'neu_neu']) {
    const r = await fetch(`${url}/s/${encodeURIComponent(code)}`, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
    assert.equal(r.status, 302, `mã lạ "${code}" phải 302`);
    assert.equal(r.headers.get('location'), root(), `mã lạ "${code}" phải về đúng trang chủ`);
    assert.equal(r.headers.get('cache-control'), 'public, max-age=300');
  }
});

test('Ký tự nguy hiểm trong mã → 302 an toàn, không phản chiếu đầu vào ra HTML', async () => {
  const nasty = ['<script>alert(1)</script>', 'neu"onerror="alert(1)', "neu'on=1", 'nEu', 'ne u'];
  for (const code of nasty) {
    const r = await fetch(`${url}/s/${code}`, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
    assert.equal(r.status, 302, `mã nguy hiểm phải 302: ${code}`);
    assert.equal(r.headers.get('location'), root());
    const body = await r.text().catch(() => '');
    assert.ok(!body.includes('<script') && !body.includes('onerror'), `không phản chiếu đầu vào: ${code}`);
  }
  // đường dẫn sâu hơn /s/<mã>/… cũng phải 302, không lộ nội bộ
  const deep = await fetch(`${url}/s/neu/extra`, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
  assert.equal(deep.status, 302);
  assert.equal(deep.headers.get('location'), root());
});

test('Mã hợp lệ nhưng có dấu gạch nối/hoa trong mã trường thật → vẫn phục vụ', async () => {
  // id trường là [a-z0-9-]; chọn một id có gạch nối nếu có, không thì dùng neu
  const dashed = schools.find(s => s.id.includes('-')) || byId.get('neu');
  const r = await shareHtml(dashed.id);
  assert.equal(r.status, 200);
  assert.ok(r.html.includes(`/#/doi-thu?t=${dashed.id}`));
});

// ---------- liên kết cặp /s/<A>/<B> và liên kết hồ sơ /s/<mã>?ve=truong ----------

const get = path => fetch(`${url}${path}`, { redirect: 'manual', signal: AbortSignal.timeout(15000) });

test('/s/<mã>?ve=truong → tiêu đề hợp hồ sơ, refresh tới #/truong/<mã>, không phải "ai ghét"', async () => {
  const id = find('NEU');
  const short = byId.get(id).short;
  const r = await get(`/s/${id}?ve=truong`);
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.ok(html.includes(`<meta property="og:title" content="Bạn chấm ${short} mấy điểm?">`),
    'tiêu đề phải hợp với việc chấm điểm của hồ sơ: ' + html.slice(0, 400));
  assert.ok(!html.includes('ghét'), 'chia sẻ từ hồ sơ không được nói "ai yêu, ai ghét"');
  assert.ok(html.includes(`<meta property="og:url" content="${url}/s/${id}?ve=truong">`), 'og:url là liên kết chia sẻ hồ sơ');
  assert.ok(html.includes(`<link rel="canonical" href="${url}/s/${id}?ve=truong">`), 'canonical theo liên kết hồ sơ');
  assert.ok(html.includes(`/#/truong/${id}`), 'refresh tới đúng hồ sơ trường');
  // khi đã đủ lượt, số trong mô tả so chéo với points của /api/school trường đó
  const api = await (await fetch(`${url}/api/school/${id}`)).json();
  if (api.school.points !== null) {
    assert.ok(html.includes(`đang được chấm ${vn1(api.school.points)}`),
      'mô tả chia sẻ hồ sơ ghi points như API: ' + html.slice(0, 400));
  }
});

test('cặp /s/<A>/<B> một bên chưa có lượt → vẫn 200, chỉ mời, không bịa điểm', async () => {
  const idA = find('NEU');
  const idB = S(2); // test cũ đã xác nhận trường này 0 lượt, các test trước không chấm nó
  const before = await (await fetch(`${url}/api/schools`)).json();
  assert.equal(before.schools.find(s => s.id === idB).count, 0, 'trường này phải chưa có lượt chấm');
  const r = await get(`/s/${idA}/${idB}`);
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.ok(!/đang được chấm/.test(html), 'một bên chưa có lượt → không được dựng số điểm');
  assert.match(html, /Vào so/, 'mô tả là lời mời vào so hai trường');
  assert.ok(html.includes(`/#/so-sanh?a=${idA}&amp;b=${idB}`), 'refresh tới đúng trang so sánh của cặp');
});

test('cặp /s/<A>/<B> đủ lượt hai bên → tiêu đề "A hay B?", điểm thật hai bên', async () => {
  const idA = find('NEU'); // test cũ đã chấm 3 lượt (8, 8, 9) → sẵn sàng đủ lượt
  const idB = S(2);        // vẫn 0 lượt → chấm thêm 3 lượt để đủ
  const u1 = await devLogin(url, 'cap-mot');
  const u2 = await devLogin(url, 'cap-hai');
  const u3 = await devLogin(url, 'cap-ba');
  for (const u of [u1, u2, u3]) assert.equal((await u.post('/api/rate', { school: idB, score: 7 })).status, 200);
  const r = await get(`/s/${idA}/${idB}`);
  assert.equal(r.status, 200);
  const html = await r.text();
  const shortA = byId.get(idA).short, shortB = byId.get(idB).short;
  assert.ok(html.includes(`<meta property="og:title" content="${shortA} hay ${shortB}?">`),
    'tiêu đề dùng tên viết tắt thật của hai trường: ' + html.slice(0, 300));
  assert.ok(html.includes(`<meta property="og:url" content="${url}/s/${idA}/${idB}">`), 'og:url là liên kết cặp');
  assert.ok(html.includes(`${shortA} đang được chấm`), 'bên A phải có điểm thật');
  assert.ok(html.includes(`${shortB} đang được chấm`), 'bên B phải có điểm thật');
  assert.ok(html.includes(`/#/so-sanh?a=${idA}&amp;b=${idB}`), 'refresh tới đúng trang so sánh của cặp');
  // điểm hai bên trong mô tả so chéo với points của /api/compare
  // — đúng cặp số thẻ hiển thị trên trang so sánh, không phải avg chép riêng.
  const cmp = await (await fetch(`${url}/api/compare?a=${idA}&b=${idB}`)).json();
  const pA = cmp.a.school.points, pB = cmp.b.school.points;
  assert.ok(pA !== null && pB !== null, 'cả hai bên phải đủ lượt nên có points');
  assert.ok(html.includes(`${shortA} đang được chấm ${vn1(pA)}`),
    `mô tả bên A ghi points như API (${pA}): ` + html.slice(0, 400));
  assert.ok(html.includes(`${shortB} đang được chấm ${vn1(pB)}`),
    `mô tả bên B ghi points như API (${pB}): ` + html.slice(0, 400));
  for (const [short, sc] of [[shortA, cmp.a.school], [shortB, cmp.b.school]]) {
    if (vn1(sc.avg) !== vn1(sc.points)) {
      assert.ok(!html.includes(`${short} đang được chấm ${vn1(sc.avg)}`),
        `${short}: avg khác points thì mô tả không được ghi avg`);
    }
  }
});

test('mã lạ / mã nguy hiểm / hai mã trùng nhau trong cặp → 302 về trang chủ', async () => {
  for (const path of ['/s/neu/khong-ton-tai', '/s/NEU/hust', '/s/hust/NEU', '/s/neu/neu', '/s/hust/hust',
    '/s/khong-ton-tai/khong-ton-tai', '/s/neu%2Fhust/extra']) {
    const r = await get(path);
    assert.equal(r.status, 302, `${path} phải 302`);
    assert.equal(r.headers.get('location'), root(), `${path} phải về đúng trang chủ`);
  }
});

// ---------- liên kết rủ bầu /s/cup/<A>/<B> ----------
// Không hardcode cặp nào, số nào: trận hôm nay lấy từ /api/cupc ngay trong lần chạy này,
// rồi mới dựng tiêu đề kỳ vọng so chéo (cùng cách file này đang làm với points của /api/rate).

test('/s/cup/<A>/<B> cặp có trận hôm nay → tiêu đề tỉ số THẬT so chéo /api/cupc, refresh về đúng trận', async () => {
  const st = await (await fetch(`${url}/api/cupc`, { signal: AbortSignal.timeout(15000) })).json();
  assert.ok(Array.isArray(st.todays) && st.todays.length > 0, 'cần có ít nhất một trận đang mở phiếu hôm nay');
  const m = st.todays[0];
  const shortA = byId.get(m.a).short, shortB = byId.get(m.b).short;
  const r = await get(`/s/cup/${m.a}/${m.b}`);
  assert.equal(r.status, 200, 'cặp thật đang đá hôm nay phải ra trang rủ bầu, không phải 302');
  const html = await r.text();
  // tỉ số trong tiêu đề phải đúng như API: bên dẫn ghi "đang dẫn", hoà thì ghi "đang hoà"
  const want = m.ap > m.bp ? `${shortA} đang dẫn ${shortB} ${m.ap}–${m.bp}, vào kéo phiếu!`
    : m.bp > m.ap ? `${shortB} đang dẫn ${shortA} ${m.ap}–${m.bp}, vào kéo phiếu!`
      : `${shortA} và ${shortB} đang hoà ${m.ap}–${m.bp}, vào kéo phiếu!`;
  assert.ok(html.includes(`<meta property="og:title" content="${want}">`),
    `tiêu đề phải là tỉ số thật như API ("${want}"): ` + html.slice(0, 400));
  assert.ok(html.includes(`<meta property="og:url" content="${url}/s/cup/${m.a}/${m.b}">`), 'og:url là liên kết rủ bầu');
  assert.ok(html.includes(`<link rel="canonical" href="${url}/s/cup/${m.a}/${m.b}">`), 'canonical theo liên kết rủ bầu');
  assert.ok(html.includes(`/#/cup?a=${m.a}&amp;b=${m.b}`), 'refresh về đúng trận đang mở phiếu');
  assert.ok(!/facebook\.com\/tr\/|fbevents|fb-sdk|connect\.facebook\.net/i.test(html), 'không nạp script/SDK Facebook');
});

test('cặp không nằm trong lịch hôm nay → lời mời chung, tuyệt đối không bịa tỉ số', async () => {
  const st = await (await fetch(`${url}/api/cupc`, { signal: AbortSignal.timeout(15000) })).json();
  const playing = new Set(st.todays.flatMap(x => [x.a, x.b]));
  const idle = schools.filter(s => !playing.has(s.id)).slice(0, 2).map(s => s.id);
  assert.equal(idle.length, 2, 'cần ít nhất 2 trường không nằm trong lịch hôm nay');
  const r = await get(`/s/cup/${idle[0]}/${idle[1]}`);
  assert.equal(r.status, 200, 'cặp không đá hôm nay nhưng đều là mã trường thật → vẫn ra trang rủ bầu');
  const html = await r.text();
  assert.match(html, /vào kéo phiếu/, 'vẫn là lời mời vào kéo phiếu');
  assert.ok(!/đang dẫn|đang hoà/.test(html), 'cặp không đá hôm nay thì không được khẳng định dẫn/hoà');
  assert.ok(!/\d+\s*–\s*\d+/.test(html), 'không được dựng tỉ số giả trong bất kỳ chỗ nào');
  assert.ok(html.includes(`/#/cup?a=${idle[0]}&amp;b=${idle[1]}`), 'refresh về trang cúp với cặp đó');
});

test('/s/cup mã lạ / HOA / nguy hiểm / trùng nhau / thiếu mã → 302 về trang chủ', async () => {
  for (const path of ['/s/cup/khong-ton-tai/hust', '/s/cup/NEU/hust', '/s/cup/hust/NEU', '/s/cup/neu/neu',
    '/s/cup/neu/khong-ton-tai', `/s/cup/${encodeURIComponent('<script>')}/neu`, '/s/cup', '/s/cup/neu/hust/extra']) {
    const r = await get(path);
    assert.equal(r.status, 302, `${path} phải 302`);
    assert.equal(r.headers.get('location'), root(), `${path} phải về đúng trang chủ`);
  }
});