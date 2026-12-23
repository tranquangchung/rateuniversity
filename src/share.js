// Trang chia sẻ /s/<mã trường>, /s/<mã A>/<mã B> và /s/<mã trường>?ve=truong.
// Facebook không đọc phần sau dấu #, nên liên kết chia sẻ phải là đường dẫn thật. Các trang
// này là HTML nhỏ KHÔNG script (không SDK, không tải gì của Facebook — CSP của web giữ
// nguyên): thẻ Open Graph để bot đọc + meta refresh để đưa người xem về đúng trang app
// (#/doi-thu?t=<mã>, #/so-sanh?a=&b= hoặc #/truong/<mã>). Mã lạ / hai mã trùng nhau /
// ký tự nguy hiểm → 302 về trang chủ, đầu vào không bao giờ được phản chiếu vào HTML.
import SCHOOLS from '../data/universities.json';
// mô tả chia sẻ phải dùng ĐÚNG điểm xếp hạng (points) như thẻ trên
// trang — gọi CHUNG agg/ranked của worker.js, không chép công thức. Vòng import worker↔share
// an toàn: cả hai chỉ gọi nhau bên trong hàm, chạy khi có request nên hàm đã khai báo xong.
import { agg, ranked } from './worker.js';
// /s/cup/<A>/<B> đọc tỉ số trận hôm nay qua cupcState.
// Không vòng import: cupc.js chỉ import util.js + SCHOOLS, không import share.js.
import { cupcState } from './cupc.js';

// og:url luôn trỏ về tên miền chính thức; chạy localhost thì dùng host đang mở
// để xem thử liên kết hoạt động thật khi phát triển.
const CANON = 'https://chamdiemtruong.pages.dev';
const CODE_RE = /^[a-z0-9-]+$/;

// escape mọi chữ đưa vào HTML — kể cả chữ của dữ liệu tĩnh.
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Số như fmtScore ngoài trang: 1 chữ số thập phân, dấu phẩy tiếng Việt — 7.36 -> "7,4", 7 -> "7,0"
const vn = x => Number(x).toFixed(1).replace('.', ',');

const home302 = url => new Response(null, { status: 302, headers: { Location: new URL('/', url).href, 'Cache-Control': 'public, max-age=300' } });
const findSchool = code => (code && CODE_RE.test(code) ? SCHOOLS.find(x => x.id === code) || null : null);

// Điểm thật của 1 hoặc 2 trường — points từ ranked(m,'top') đúng như view() của worker
// một trường chỉ có một con số. ranked 'top' chỉ nhận trường từ MIN lượt trở lên,
// nên points khác null ⟺ đủ lượt; dưới MIN vẫn lấy được n thật từ agg để mời chấm.
// DB lỗi → coi như chưa có lượt nào; tuyệt đối không bịa số.
async function statsFor(env, ids) {
  const out = {};
  let m = null, rk = null;
  try {
    m = await agg(env.DB);
    rk = new Map(ranked(m, 'top').map(x => [x.id, x]));
  } catch { /* DB lỗi: xem như chưa có lượt chấm */ }
  for (const id of ids) {
    let n = 0, points = null;
    const r = rk && rk.get(id);
    if (r) { n = r.count; points = r.points; }
    else if (m) { const a = m.get(id); if (a) n = a.n; }
    out[id] = { n, points };
  }
  return out;
}

// Một trang HTML không script dùng chung: og cho bot đọc + meta refresh đưa người xem đi.
// linkPath là đường dẫn của chính liên kết chia sẻ (id trường đã chắc [a-z0-9-] vẫn escape cho an toàn).
function page(url, { linkPath, view, title, desc, body }) {
  const origin = /^(localhost|127\.0\.0\.1)$/.test(url.hostname) ? url.origin : CANON;
  const link = esc(`${origin}${linkPath}`);
  const html = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${desc}">
<meta property="og:type" content="website">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:url" content="${link}">
<meta property="og:image" content="${esc(origin)}/share.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${link}">
<meta http-equiv="refresh" content="0; url=${view}">
</head>
<body>
<p>${body} <a href="${view}">Nếu không tự chuyển, bấm vào đây</a>.</p>
</body>
</html>
`;
  return new Response(html, { headers: {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'public, max-age=300', // cache ngắn 5 phút
    'X-Content-Type-Options': 'nosniff',
  } });
}

export async function handleShare(url, env) {
  // /s/cup/<A>/<B> — lời mời Facebook-đọc được cho một trận
  // đang mở phiếu. Cặp này có trận hôm nay thì tiêu đề kèm TỈ SỐ THẬT (không bịa số);
  // không có trận (đã chốt, hoặc hai trường không gặp nhau hôm nay) thì chỉ mời.
  // DB lỗi → giữ tiêu đề lời mời. Cặp lạ / trùng nhau → 302 về trang chủ như mọi đường /s/.
  const cu = url.pathname.match(/^\/s\/cup\/([^/]*)\/([^/]*)\/?$/);
  if (cu) {
    const a = findSchool(cu[1]), b = findSchool(cu[2]);
    if (!a || !b || a.id === b.id) return home302(url);
    const shortA = esc(a.short), shortB = esc(b.short);
    let title = `${shortA} gặp ${shortB} — vào kéo phiếu cho Cúp cộng đồng!`;
    let desc = 'Một phiếu mỗi người mỗi trận, đổi ý được tới hết ngày (giờ Việt Nam). Vào bầu và kéo phiếu giúp bạn nhé!';
    let body = `Đang đưa bạn tới trận ${shortA} gặp ${shortB}…`;
    try {
      const s = await cupcState(env.DB, null, env);
      const m = s.todays.find(x => (x.a === a.id && x.b === b.id) || (x.a === b.id && x.b === a.id));
      if (m) {
        const lead = m.ap > m.bp ? a : m.b > m.ap ? b : null;
        title = lead
          ? `${esc(lead.short)} đang dẫn ${esc((lead === a ? b : a).short)} ${m.ap}–${m.bp}, vào kéo phiếu!`
          : `${shortA} và ${shortB} đang hoà ${m.ap}–${m.bp}, vào kéo phiếu!`;
        body = `Trận ${shortA} gặp ${shortB} đang mở phiếu hôm nay — vào bầu ngay nhé…`;
      }
    } catch { /* DB lỗi: giữ tiêu đề lời mời, tuyệt đối không bịa tỉ số */ }
    return page(url, {
      linkPath: `/s/cup/${a.id}/${b.id}`,
      view: `/#/cup?a=${a.id}&amp;b=${b.id}`, // &amp; cho chuẩn HTML; trình duyệt vẫn nhận & trong URL
      title, desc, body,
    });
  }

  // Chỉ nhận đúng /s/<mã> hoặc /s/<mã A>/<mã B>. Mọi thứ còn lại (/s/, /s/NEU,
  // /s/<script>, /s/a/b/c, mã không có thật, hai mã trùng nhau...) → 302 về trang chủ.
  const segs = url.pathname.match(/^\/s\/([^/]*)\/([^/]*)\/?$/);
  const one = segs ? null : url.pathname.match(/^\/s\/([^/]*)\/?$/);

  if (segs) {
    // chia sẻ đúng CẶP đang so — /s/<A>/<B> đưa về trang so sánh của cặp đó.
    const a = findSchool(segs[1]), b = findSchool(segs[2]);
    if (!a || !b || a.id === b.id) return home302(url);
    const st = await statsFor(env, [a.id, b.id]);
    const sa = st[a.id], sb = st[b.id];
    const shortA = esc(a.short), shortB = esc(b.short);
    const title = `${shortA} hay ${shortB}?`;
    // Điểm xếp hạng thật hai bên khi đủ lượt (points từ ranked — cùng một con số thẻ hiển thị);
    // một bên chưa đủ thì chỉ mời, không bịa số cho bên đó.
    const desc = sa.points !== null && sb.points !== null
      ? `${shortA} đang được chấm ${vn(sa.points)} — ${shortB} đang được chấm ${vn(sb.points)}. Vào so hai trường xem ai cao hơn nhé.`
      : `Vào so ${shortA} và ${shortB} xem ai cao hơn — mỗi trường chấm 1–10 điểm là có kết quả ngay.`;
    return page(url, {
      linkPath: `/s/${a.id}/${b.id}`,
      view: `/#/so-sanh?a=${a.id}&amp;b=${b.id}`, // &amp; cho chuẩn HTML; trình duyệt vẫn nhận & trong URL
      title, desc,
      body: `Đang đưa bạn tới bài so sánh ${shortA} và ${shortB}…`,
    });
  }

  if (one) {
    const s = findSchool(one[1]);
    if (!s) return home302(url);
    const st = await statsFor(env, [s.id]);
    const { n, points } = st[s.id];
    const short = esc(s.short), name = esc(s.name);
    const ready = points !== null; // ranked 'top' chỉ có trường từ MIN lượt → points khác null ⟺ đủ lượt

    // ?ve=truong — chia sẻ từ hồ sơ trường: tiêu đề hợp với
    // việc chấm điểm, KHÔNG phải "ai ghét" như lời mời sang trang Yêu–chê.
    if (url.searchParams.get('ve') === 'truong') {
      const title = `Bạn chấm ${short} mấy điểm?`;
      const desc = ready ? `${short} đang được chấm ${vn(points)}. Vào chấm 1–10 điểm bạn nhé.`
        : n > 0 ? `${short} mới có ${n} lượt chấm — chưa đủ kết luận. Vào chấm bạn nhé.`
        : `${name} chưa có lượt chấm nào. Vào chấm 1–10 điểm bạn nhé.`;
      return page(url, {
        linkPath: `/s/${s.id}?ve=truong`,
        view: `/#/truong/${s.id}`,
        title, desc,
        body: `Đang đưa bạn tới hồ sơ trường ${short}…`,
      });
    }

    const title = `Trường nào ghét ${short} nhất?`;
    // Đủ dữ liệu (points từ ranked — đúng con số thẻ hiển thị) thì nói số thật;
    // ít hơn thì nói số lượt thật + mời chấm; chưa có gì thì mời chấm.
    const desc = ready ? `${short} đang được chấm ${vn(points)}. Vào xem ai yêu, ai ghét.`
      : n > 0 ? `${short} mới có ${n} lượt chấm — chưa đủ kết luận. Vào chấm và xem ai yêu, ai ghét nhé.`
      : `${name} chưa có lượt chấm nào. Vào chấm 1–10 điểm rồi xem ai yêu, ai ghét nhé.`;
    return page(url, {
      linkPath: `/s/${s.id}`,
      view: `/#/doi-thu?t=${s.id}`,
      title, desc,
      body: `Đang đưa bạn tới trang “Ai yêu, ai ghét ${short}”…`,
    });
  }

  return home302(url);
}