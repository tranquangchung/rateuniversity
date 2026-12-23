// So sánh hai trường: hai ô chọn trường, đổi chỗ, histogram đối xứng,
// "người của A chấm B" và ngược lại; cập nhật hash #/so-sanh?a=&b=.
// Điện thoại hai trường CẠNH NHAU ngay màn đầu (logo, tên ngắn, điểm khoanh đỏ, bên cao
// hơn nổi bật); chưa chọn đủ thì gợi ý 3 cặp bấm một chạm thay khung trống.
import { api, h, state, loadBase, crest, scoreMark, fmt, schoolPicker } from '../core.js';
import { shareRow } from '../shareui.js'; // nút chia sẻ CẶP đang so, đặt ngay dưới hai thẻ điểm
import { postCard } from './debate.js'; // vẽ bài viết cùng kiểu với trang Tranh luận

const WEAK_N = 10; // dưới 10 lượt chấm điểm còn dao động mạnh — tô mờ điểm + nhắc "chưa đủ người chấm"

// đổi trường liên tiếp qua hash làm app.js mount trang chồng nhau — lượt mount cũ đang
// chờ loadBase() sẽ tỉnh dậy SAU khi lượt mới đã dọn xong DOM và append root của mình vào.
// Mỗi lượt mount lấy một số thứ tự; lượt cũ thấy mình lỗi thời thì tự bỏ, không dựng
// DOM chồng lên lượt mới.
let mountSeq = 0;

export default async function (el, params, query) {
  const myMount = ++mountSeq;
  try { await loadBase(); } catch { /* danh sách trống — picker vẫn gõ được, kết quả tự hiện trống */ }
  if (myMount !== mountSeq) return; // đã có lượt mount mới hơn — bỏ, không append chồng lên

  let a = query.get('a') || state.me.home || null;
  let b = query.get('b') || null;

  const root = h('div', { class: 'p-compare page' });
  const resultBox = h('div', { class: 'stack' });
  el.append(root);

  // đã chọn thì ô chỉ hiện tên viết tắt cho vừa màn 360px; chưa chọn thì gợi ý ngắn
  const pickA = schoolPicker({ value: a, label: 'Trường A', short: true, placeholder: 'Trường 1', onpick: s => { a = s.id; sync(); } });
  const pickB = schoolPicker({ value: b, label: 'Trường B', short: true, placeholder: 'Trường 2', onpick: s => { b = s.id; sync(); } });
  const inputA = pickA.querySelector('input');
  const inputB = pickB.querySelector('input');
  const nameOf = id => { const s = state.byId.get(id); return s ? s.short : (id || '—'); };

  // đổi chỗ/gợi ý cũng chỉ ghi tên viết tắt — giống cách ô picker tự vẽ
  const inputText = id => { const s = state.byId.get(id); return s ? s.short : ''; };
  // nút đổi chỗ thành nút tròn nhỏ giữa hai ô (bỏ chữ cho vừa hàng dọc điện thoại)
  const swap = h('button', {
    class: 'btn p-cmp-swap', type: 'button', 'aria-label': 'Đổi chỗ hai trường', title: 'Đổi chỗ',
    onclick: () => {
      [a, b] = [b, a];
      inputA.value = inputText(a);
      inputB.value = inputText(b);
      sync();
    },
  }, '⇄');

  root.append(
    h('header', { class: 'stack' },
      h('h1', {}, 'So sánh hai trường'),
      // giới thiệu rút còn một dòng ở màn 360px
      h('p', { class: 'muted' }, 'So điểm xếp hạng và điểm cho nhau.')),
    h('div', { class: 'sheet p-cmp-ctl' }, pickA, swap, pickB),
    resultBox);

  function sync() {
    const p = new URLSearchParams();
    if (a) p.set('a', a);
    if (b) p.set('b', b);
    const qs = p.toString();
    history.replaceState(null, '', `#/so-sanh${qs ? '?' + qs : ''}`);
    load();
  }

  function sideCard(id, d, win) {
    const base = state.byId.get(id) || {};
    const s = (d && d.school) || base;
    if (!s.name) s.name = id; if (!s.short) s.short = nameOf(id); if (!s.color) s.color = 'var(--s0)';
    // khoanh đỏ to = điểm xếp hạng (points — cùng số với Xếp hạng, trang trường);
    // chưa lên hạng (<3 phiếu) thì hiện chữ xám kèm trung bình, không trộn hai con số.
    const pts = s.points != null ? s.points : null;
    const count = (d && d.count != null) ? d.count : (s.count != null ? s.count : 0);
    return h('div', { class: `sheet stack p-cmp-card${win ? ' p-cmp-win' : ''}` },
      crest(s),
      // bỏ nhãn "Trường A/B"; trên điện thoại hiện tên ngắn cho vừa hai ô cạnh nhau
      h('h2', {}, h('a', { href: `#/truong/${s.id}` },
        h('span', { class: 'cmp-full' }, s.name), h('span', { class: 'cmp-short' }, s.short))),
      h('p', { class: 'muted small p-cmp-prov' }, s.province || ''),
      // mẫu mỏng (dưới 10 lượt) thì điểm tô mờ, kèm lời nhắc — đừng để "4,7 · 3 lượt" nhìn như kết luận
      // số bên trong là điểm xếp hạng; hàng chéo phía dưới vẫn là điểm TRUNG BÌNH học sinh hai trường đó cho nhau — đại lượng khác, giữ nguyên.
      scoreMark(pts, count < WEAK_N ? 'big weak' : 'big'),
      win ? h('span', { class: 'p-cmp-wintag' }, 'cao hơn') : null,
      h('p', { class: 'muted small num' }, `${fmt(count)} lượt chấm`),
      count && count < WEAK_N ? h('span', { class: 'muted small p-cmp-cwarn' }, `mới ${fmt(count)} lượt — điểm còn dao động mạnh`) : null,
      pts == null && s.avg != null ? h('span', { class: 'muted small' }, `trung bình ${fmt(s.avg)}`) : null,
      h('span', { class: 'p-cmp-chip' }, d && d.rank ? `Hạng ${fmt(d.rank)}` : 'Chưa lên hạng'));
  }

  function symHist(ha, hb) {
    const max = Math.max(1, ...(ha || [0]), ...(hb || [0]));
    const wrap = h('div', { class: 'p-cmp-hist' });
    for (let i = 0; i < 10; i++) {
      const n = i + 1;
      const na = (ha && ha[i]) || 0, nb = (hb && hb[i]) || 0;
      wrap.append(h('div', { class: 'p-cmp-hrow' },
        h('div', { class: 'p-cmp-hside left' },
          h('div', { class: 'p-cmp-hbar', style: { width: `${na ? Math.max(3, Math.round((na / max) * 100)) : 0}%`, background: `var(--s${n})` }, title: `A: ${na} lượt ${n} điểm` })),
        h('div', { class: 'p-cmp-hscore num' }, String(n)),
        h('div', { class: 'p-cmp-hside right' },
          h('div', { class: 'p-cmp-hbar', style: { width: `${nb ? Math.max(3, Math.round((nb / max) * 100)) : 0}%`, background: `var(--s${n})` }, title: `B: ${nb} lượt ${n} điểm` }))));
    }
    return wrap;
  }

  function crossRow(label, cr) {
    if (!cr || cr.avg == null) return h('div', { class: 'p-cmp-cross-row' },
      h('span', { class: 'p-cmp-cross-label' }, label),
      h('span', { class: 'muted small' }, 'chưa có lượt nào'));
    // dưới 10 lượt — điểm chưa phải kết luận: mờ đi, số lượt hiện rõ, kèm lời nhắc
    const weak = cr.count < WEAK_N;
    return h('div', { class: 'p-cmp-cross-row' },
      h('span', { class: 'p-cmp-cross-label' }, label),
      h('span', { class: 'row p-cmp-cross-val' },
        scoreMark(cr.avg, weak ? 'weak' : ''),
        h('span', { class: 'num p-cmp-cross-count' }, `${fmt(cr.count)} lượt`)),
      weak ? h('span', { class: 'muted small p-cmp-cross-warn' }, `chưa đủ người chấm (dưới ${WEAK_N} lượt) — điểm còn dao động mạnh`) : null);
  }

  // mỗi lượt load lấy một số thứ tự; câu trả lời về muộn của lượt cũ (đổi trường liên
  // tiếp) sẽ thấy số của mình lỗi thời và bỏ qua — không đè lên kết quả mới.
  let gen = 0;

  // "Sinh viên nói gì" của MỘT bên: 5 bài nóng nhất từ API /posts (bài ẩn/chờ duyệt/rác
  // đã bị server lọc sẵn ở sort=hot). Hai bên tải độc lập — một bên lỗi mạng không kéo
  // bên kia xuống.
  function talkSide(id, my) {
    const s = state.byId.get(id);
    const nm = s ? s.name : id;
    const listBox = h('div', { class: 'stack p-cmp-talk-list' });
    const box = h('div', { class: 'p-cmp-talk-side' },
      h('div', { class: 'row p-cmp-talk-head' },
        s ? crest(s) : null,
        h('h3', {}, nm)),
      listBox,
      h('div', { class: 'row p-cmp-talk-acts' },
        h('a', { class: 'btn', href: `#/tranh-luan?t=${encodeURIComponent(id)}`, title: `Xem tất cả bài về ${nm}` }, 'Xem tất cả'),
        h('a', { class: 'btn primary', href: `#/tranh-luan?t=${encodeURIComponent(id)}&write=1`, title: `Mở ô soạn bài về ${nm}` }, `Viết về ${s ? s.short : id}`)));
    (async () => {
      listBox.replaceChildren(h('div', { class: 'empty' }, 'Đang tải bài viết…'));
      let d;
      try { d = await api(`/posts?school=${encodeURIComponent(id)}&sort=hot&limit=5`); }
      catch {
        // Lỗi mạng thì err.message là chữ tiếng Anh thô của trình duyệt ("Failed to fetch")
        // — không đưa lỗi JS thô ra màn hình, luôn hiện chữ tiếng Việt cố định.
        if (my === gen) listBox.replaceChildren(h('div', { class: 'empty' },
          'Không tải được bài viết — bạn kiểm tra mạng rồi thử lại nhé.'));
        return;
      }
      if (my !== gen) return; // lượt load cũ về muộn — bỏ, không đè lên bên đang hiển thị
      const posts = d.posts || [];
      listBox.replaceChildren(...(posts.length
        ? posts.map(p => postCard(p, { topic: false }))
        : [h('div', { class: 'empty' }, `Chưa ai nói gì về ${nm}, bạn mở hàng đi`)]));
    })();
    return box;
  }

  async function load() {
    const my = ++gen;
    if (!a || !b) {
      // thay khung trống bằng 3 cặp phổ biến — bấm một chạm là so ngay
      const pairs = [['hust', 'neu'], ['hust', 'dut'], ['neu', 'ueh']].filter(([x, y]) => state.byId.has(x) && state.byId.has(y));
      resultBox.replaceChildren(h('div', { class: 'sheet stack' },
        h('p', { class: 'muted' }, 'Chưa chọn đủ hai trường — gõ tên hoặc viết tắt vào ô phía trên, hoặc bấm một cặp phổ biến để so ngay:'),
        h('div', { class: 'row p-cmp-sugg-row' }, pairs.map(([x, y]) => h('button', {
          class: 'btn p-cmp-sugg-btn', type: 'button',
          onclick: () => { a = x; b = y; inputA.value = inputText(x); inputB.value = inputText(y); sync(); },
        }, `${state.byId.get(x).short} vs ${state.byId.get(y).short}`)))));
      return;
    }
    if (a === b) {
      resultBox.replaceChildren(h('div', { class: 'sheet empty' },
        'Hai bên đang cùng một trường. Chọn một trường khác để so sánh bạn nhé.'));
      return;
    }
    resultBox.replaceChildren(h('div', { class: 'sheet empty' }, 'Đang tải so sánh…'));
    let d;
    try { d = await api(`/compare?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`); }
    catch {
      // Lỗi mạng thì err.message là chữ tiếng Anh thô của trình duyệt ("Failed to fetch")
      // — không đưa lỗi JS thô ra màn hình, luôn hiện chữ tiếng Việt cố định.
      if (my !== gen) return;
      resultBox.replaceChildren(h('div', { class: 'sheet empty' },
        'Không tải được so sánh — bạn kiểm tra mạng rồi thử lại nhé.'));
      return;
    }
    if (my !== gen) return; // đã đổi trường trong lúc chờ — kết quả cũ không đè lên

    const shortA = nameOf(a), shortB = nameOf(b);
    // bên điểm cao hơn được nổi bật (chỉ so khi cả hai đã có điểm)
    const avgOf = (x, sid) => { const s = state.byId.get(sid) || {}; return x && x.avg != null ? x.avg : (s.avg != null ? s.avg : null); };
    const avA = avgOf(d.a, a), avB = avgOf(d.b, b);
    const winA = avA != null && avB != null && avA > avB, winB = avA != null && avB != null && avB > avA;
    resultBox.replaceChildren(
      h('div', { class: 'cols' }, sideCard(a, d.a, winA), sideCard(b, d.b, winB)),
      // nút chia sẻ NGAY DƯỚI hai thẻ điểm (không nằm đáy trang), chia sẻ đúng CẶP đang
      // so qua liên kết /s/<A>/<B>.
      shareRow(a, { b }),
      h('div', { class: 'sheet stack' },
        h('h2', {}, 'Phân bố điểm đối xứng'),
        h('p', { class: 'row p-cmp-legend' },
          h('span', { class: 'p-cmp-legend-a' }, `${shortA} — bên trái`),
          h('span', { class: 'grow' }),
          h('span', { class: 'p-cmp-legend-b' }, `bên phải — ${shortB}`)),
        symHist(d.a && d.a.histogram, d.b && d.b.histogram),
        h('p', { class: 'muted small' }, 'Mỗi hàng là một mức điểm (số ở giữa); chiều dài cột là số lượt chấm của mỗi bên.')),
      h('div', { class: 'sheet stack' },
        h('h2', {}, 'Người của hai bên chấm nhau'),
        h('p', { class: 'muted small' }, 'Tính theo "trường tôi" của mỗi người — người học ở A sẽ chấm B và ngược lại.'),
        crossRow(`Người của ${shortA} chấm ${shortB}`, d.aToB),
        crossRow(`Người của ${shortB} chấm ${shortA}`, d.bToA)),
      // "Sinh viên nói gì" — bài nổi bật nhất của mỗi trường, ngay dưới phần so điểm
      h('div', { class: 'sheet stack' },
        h('h2', {}, 'Sinh viên nói gì'),
        h('p', { class: 'muted small' }, 'Năm bài nổi bật nhất của mỗi trường — bấm "Xem tất cả" để đọc thêm ở Tranh luận.'),
        h('div', { class: 'p-cmp-talk-cols' }, talkSide(a, my), talkSide(b, my))));
  }

  load();
}