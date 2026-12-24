// TRANG GIẢI SINH VIÊN (docs/GIAI_DAU.md) — #/giai danh sách, #/giai/<id> xem + đoán,
// #/giai/tao tạo giải. Nói chuyện thẳng với máy chủ src/giai.js qua api() ở core.js.
// Trận có kết quả rồi thì hiện luôn tỉ số; chỉ trận chưa có kết quả mới có nút đoán.
// Bài học #59/#61: không bao giờ khoá nút mà nhánh async không mở lại được — mọi nút
// đi qua act(), tiếp tục việc sau await đều kiểm tra alive + root.isConnected.
import { act, api, crest, fmt, h, loadBase, schoolPicker, state, toast } from '../core.js';

const SPORTS = [['bong-da', 'Bóng đá'], ['bong-ro', 'Bóng rổ'], ['futsal', 'Futsal'], ['bong-chuyen', 'Bóng chuyền'],
  ['robocon', 'Robocon'], ['esports', 'Thể thao điện tử'], ['cau-long', 'Cầu lông'], ['bong-ban', 'Bóng bàn'],
  ['co-vua', 'Cờ vua'], ['tranh-bien', 'Tranh biện']];
const SPORT_LABEL = Object.fromEntries(SPORTS);
const sportLabel = s => SPORT_LABEL[s] || String(s || '?');

/** Công tắc "Cúp tuần này | Giải sinh viên" — dùng chung trang Cúp và trang Giải. */
export const switchBar = cur => h('nav', { class: 'p-giai-switch', 'aria-label': 'Mục giải đấu' },
  h('a', { href: '#/cup', class: cur === 'cup' ? 'on' : '', 'aria-current': cur === 'cup' ? 'page' : null }, 'Cúp tuần này'),
  h('a', { href: '#/giai', class: cur === 'giai' ? 'on' : '', 'aria-current': cur === 'giai' ? 'page' : null }, 'Giải sinh viên'));

// Tên hiển thị ngắn cho đội (LEAD lần 2 điểm 1+2): dùng ĐÚNG cách gọi tên trang Cúp tuần —
// bỏ tiền tố "Trường Đại học/Trường ĐH/Đại học", KHÔNG dùng chữ viết tắt kiểu "TLU"/"VLU"
// ("Hồng Đức", "Sài Gòn", "Thủy lợi", "Văn Lang"). "Sư phạm TDTT" → "SP TDTT", giữ đủ
// "TP.HCM"/tỉnh thành ("SP TDTT TP.HCM"). Tên ĐẦY đủ luôn nằm trong title/aria-label.
const shortName = raw => {
  let n = String(raw || '').trim();
  n = n.replace(/^Trường\s+(?:Đại\s+học|ĐH)\s+/i, '')
    .replace(/^Đại\s+học\s+/i, '')
    .replace(/^Học\s+viện\s+/i, 'HV ');
  n = n.replace(/Sư\s+phạm\s+(?:TDTT|Thể\s+dục\s+Thể\s+thao)/gi, 'SP TDTT')
    .replace(/Thể\s+dục\s+Thể\s+thao/gi, 'TDTT');
  return n.trim() || String(raw || '');
};
const shortOf = t => shortName(t.name);
// Vòng tròn chữ viết tắt cho đội không logo (LEAD điểm 2) — thay dấu "?" trông như lỗi.
// "Đà Nẵng"→"ĐN", "Huế"→"Huế", "TDTT TP.HCM"→"TDTT".
const initialsOf = name => {
  const words = shortName(name).split(/\s+/)
    .filter(w => w && !/^TP\.?$/i.test(w) && !/^(HV|ĐH)$/i.test(w)); // bỏ "ĐH "/"HV " tiền tố — "ĐH Huế"→"Huế", "ĐH Đà Nẵng"→"ĐN"
  if (!words.length) return '?';
  if (words.length === 1) return words[0].slice(0, 5);
  return (words[0][0] + words[1][0]).toUpperCase();
};
const crestOf = t => {
  const s = t.school ? state.byId.get(t.school) : null;
  if (s) return crest(s);
  const txt = initialsOf(t.name);
  const letters = h('span', { class: 'crest p-giai-initials' + (txt.length > 5 ? ' long' : ''), 'aria-hidden': 'true' }, txt);
  if (!t.logo) return letters;
  const box = h('span', { class: 'crest logo', 'aria-hidden': 'true' }); // đội ngoài danh sách trường nhưng có logo riêng
  box.append(h('img', { src: `/logos/${t.logo}.webp`, alt: '', loading: 'lazy', width: 128, height: 128, onerror: () => box.replaceWith(letters) }));
  return box;
};
// Gộp môn theo slug đã chuẩn hoá (LEAD điểm 5): bỏ dấu, hoa thường, khoảng trắng —
// "Bóng đá" người dùng tự gõ trùng slug với "bong-da".
const normSport = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/đ/g, 'd').replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
const domOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
// Hạng vòng đấu để xếp từ sớm đến muộn (LEAD lần 2 điểm 4): vòng bảng 1, "vòng N" = N+1,
// tứ kết 6, bán kết 7, hạng ba 8, chung kết 9; vòng tên lạ xếp sau, giữ thứ tự dữ liệu.
const roundRank = r => {
  const s = String(r || '').toLowerCase();
  if (/vòng\s*bảng|group|vòng\s*lượt\s*đấu/.test(s)) return 1;
  const vm = /vòng\s*(\d{1,2})/.exec(s);
  if (vm) return 1 + Number(vm[1]);
  if (/tranh\s*hạng| hạng\s*(ba|3)\b|hạng\s*3|hạng\s*ba|3rd|third|bronze/.test(s)) return 8;
  if (/bán\s*kết|bán ket|semifinal|semi\b|1\/2/.test(s)) return 7;
  if (/tứ\s*kết|tứ ket|quarter|1\/4/.test(s)) return 6;
  if (/chung\s*kết|chung ket|final|tranh\s*hạng\s*nhất/.test(s)) return 9;
  return 50;
};
// Kết quả thật luôn kèm link nguồn, mở tab mới, không truyền quyền (noopener), không đếm phiếu (nofollow ugc)
const srcLink = src => src
  ? h('a', { class: 'p-giai-src', href: src, target: '_blank', rel: 'noopener noreferrer nofollow ugc' }, `Nguồn: ${domOf(src)} ↗`)
  : null;
const fmtClose = isoStr => {
  const d = new Date(isoStr);
  return `Đóng lúc ${d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}`;
};
const isOpen = m => !m.closeAt || Date.now() < new Date(m.closeAt).getTime();
// Tỉ số luân lưu "x–y" theo thứ tự đội a–b (note báo chí ghi theo bên thắng — đội b thắng thì đảo lại).
const pkText = m => {
  const mm = m.note ? /luân lưu\s*(\d+)\s*[-–]\s*(\d+)/i.exec(m.note) : null;
  if (!mm) return null;
  return m.winner === 'b' ? `${mm[2]}–${mm[1]}` : `${mm[1]}–${mm[2]}`;
};
// "thắng luân lưu 5–4" / "thắng 2–1" / "thắng luân lưu" — cho câu nhận xét đoán xong (LEAD lần 2 điểm 3).
// Tỉ số trong câu nhận xét luôn theo GÓC NHÌN ĐỘI THẮNG (như note báo chí ghi) —
// "Sai rồi, TDTT TP.HCM thắng luân lưu 5–4" đọc đúng; pkText ở trên mới theo thứ tự a–b.
const resultText = m => {
  const mm = m.note ? /luân lưu\s*(\d+)\s*[-–]\s*(\d+)/i.exec(m.note) : null;
  if (mm) return `thắng luân lưu ${mm[1]}–${mm[2]}`;
  if (m.sa != null) return m.winner === 'b' ? `thắng ${m.sb}–${m.sa}` : `thắng ${m.sa}–${m.sb}`;
  if (/luân lưu/i.test(m.note || '')) return 'thắng luân lưu';
  return 'thắng';
};

export default async function (el, params, query) {
  try { await loadBase(); } catch { /* chưa có ds trường vẫn xem được giải */ }
  const id = params[0];
  if (!id) return listView(el, query);
  if (id === 'tao') return createView(el);
  return detailView(el, id);
}

/* ---------- Danh sách giải ---------- */

// Nhãn chế độ (LEAD điểm 6): nhãn đỏ "Kết quả thật" chỉ dành cho giải theo báo chí đã kiểm;
// giải người dùng tạo ghi "Người tạo nhập tỉ số" cho khỏi hiểu nhầm là kết quả đã xác thực.
const modeLabel = g => g.mode === 'that' ? (g.official ? 'Kết quả thật' : 'Người tạo nhập tỉ số') : 'Bầu chọn';

async function listView(el, query) {
  let alive = true;
  const sport = normSport((query && query.get('sport')) || ''); // slug chuẩn hoá — "Bóng đá" tự gõ trùng "bong-da"
  const root = h('div', { class: 'p-giai page' },
    switchBar('giai'),
    // Tiêu đề + nút tạo giải cùng một hàng (LEAD lần 2 điểm 6) — 360px phải thấy
    // ít nhất 3 giải nhiều trận trong một màn hình, không để intro/chiều dọc ăn hết màn.
    h('header', { class: 'p-giai-head' },
      h('div', { class: 'p-giai-head-top' },
        h('h1', {}, 'Giải sinh viên'),
        h('a', { class: 'btn primary', href: '#/giai/tao' }, '+ Tạo giải')),
      h('p', { class: 'p-giai-intro muted small' }, 'Kết quả các giải sinh viên. Trận nào chưa có kết quả thì bạn đoán được.')),
    h('nav', { class: 'p-giai-chips', 'aria-label': 'Lọc theo môn' }),
    h('div', { class: 'p-giai-list' }, h('div', { class: 'sheet empty' }, h('p', {}, 'Đang tải danh sách giải…'))));
  el.append(root);
  const chipsEl = root.querySelector('.p-giai-chips');
  const listEl = root.querySelector('.p-giai-list');
  let current = []; // danh sách đang hiển thị (sau lọc) — đoán xong trên danh sách vẽ lại từ đây

  function chips(all) {
    const groups = new Map(); // slug chuẩn hoá -> nhãn (LEAD điểm 5: gộp "Bóng đá" + "bong-da")
    for (const g of all) {
      const n = normSport(g.sport);
      if (n && !groups.has(n)) groups.set(n, SPORT_LABEL[n] || sportLabel(g.sport));
    }
    const mk = (val, label) => h('a', {
      class: 'p-giai-chip' + (sport === val ? ' on' : ''),
      href: val ? `#/giai?sport=${encodeURIComponent(val)}` : '#/giai',
    }, label);
    chipsEl.replaceChildren(mk('', 'Tất cả'), ...[...groups].map(([val, label]) => mk(val, label)));
  }

  // Nút đoán ngay trên danh sách cho giải 1 trận (LEAD điểm 9) — server trả g.one kèm matchView.
  const voteListBtn = (g, side) => h('button', {
    class: 'btn small p-giai-vote', type: 'button', 'aria-pressed': 'false',
    onclick: act(async () => {
      const upd = await api('/giai/doan', { tran: g.one.id, side });
      if (!alive || !root.isConnected) return;
      if (g.one.mine == null) g.guessed = (g.guessed || 0) + 1; // khách (không cookie) cũng được đếm tiến trình trên nút
      g.one = upd;
      renderList();
    }),
  }, shortOf(side === 'a' ? g.one.a : g.one.b));

  // Kết quả chung kết hiện thẳng trên thẻ: "Chung kết  A 1–2 B (luân lưu 4–5)", đội thắng in đậm.
  function resultLine(m) {
    const team = s => h(m.winner === s ? 'b' : 'span', {}, shortOf(s === 'a' ? m.a : m.b));
    const pk = pkText(m), byPk = /luân lưu/i.test(m.note || '');
    const row = m.sa != null
      ? [team('a'), h('span', { class: 'num' }, ` ${m.sa}–${m.sb} `), team('b'), pk ? ` (luân lưu ${pk})` : byPk ? ' (luân lưu)' : '']
      : m.winner === 'b' ? [team('b'), ' thắng ', team('a')] : [team('a'), ' thắng ', team('b')];
    return h('p', { class: 'p-giai-kq' }, h('span', { class: 'muted small' }, m.round || 'Kết quả'), h('span', {}, ...row));
  }

  function oneCell(g) {
    const m = g.one;
    if (!m) return null;
    if (g.mode !== 'vote' && m.winner != null && !m.mine) return null; // dòng kết quả ở trên đã nói đủ
    const closed = m.closeAt != null && Date.now() >= new Date(m.closeAt).getTime();
    const name = side => shortOf(side === 'a' ? m.a : m.b);
    if (m.mine) { // đã đoán: nói RÕ đúng/sai + kết quả, màu như trang chi tiết (LEAD lần 2 điểm 3)
      if (m.winner == null) return h('p', { class: 'p-giai-mine small' }, `Bạn đã đoán ${name(m.mine)} — chờ kết quả.`);
      const mineName = name(m.mine);
      const winName = m.winner === 'h' ? null : name(m.winner);
      return h('p', { class: 'p-giai-verdict small ' + (m.winner === m.mine ? 'ok' : m.winner === 'h' ? 'draw' : 'bad') },
        m.winner === m.mine ? `Đúng rồi, ${winName} ${resultText(m)}.`
          : m.winner === 'h' ? `Hoà rồi — bạn đoán ${mineName} nên chưa trúng.`
            : `Sai rồi, ${winName} ${resultText(m)}.`);
    }
    if (closed) { // hết giờ: không đoán/bầu thêm được nữa
      return h('p', { class: 'p-giai-mine small' },
        m.winner === 'a' ? `Hết giờ — ${name('a')} thắng.`
          : m.winner === 'b' ? `Hết giờ — ${name('b')} thắng.`
            : m.winner === 'h' ? (m.va + m.vb ? 'Hết giờ — hoà theo phiếu.' : 'Hết giờ — chưa ai bầu.') : 'Đã đóng phiếu — chờ kết quả.');
    }
    // giải 1 trận đoán ngay được (LEAD lần 1 điểm 9) — bỏ câu dẫn cho thẻ gọn (lần 2 điểm 6)
    return h('div', { class: 'row p-giai-guess-btns' }, voteListBtn(g, 'a'), voteListBtn(g, 'b'));
  }

  // Thẻ giải: khu "Theo báo chí" gọn tối đa (LEAD lần 2 điểm 6) — chỉ tên + "Môn · năm · N trận"
  // + nút; nhãn tiến trình đoán nằm ngay trên nút (điểm 5): "Vào đoán" / "Đoán tiếp 2/5" / "Xem lại".
  function card(g) {
    const slim = !!g.official;
    const guessed = g.guessed || 0;
    const done = g.matches > 0 && g.done >= g.matches;
    const finals = g.finals || [];
    const btnLabel = done ? (finals.length ? 'Chi tiết' : 'Xem kết quả')
      : guessed >= g.matches - g.done ? 'Xem lại' : guessed > 0 ? 'Đoán tiếp' : 'Vào đoán';
    return h('article', { class: 'sheet p-giai-card' + (slim ? ' slim' : '') },
      h('div', { class: 'p-giai-card-top' },
        h('a', { class: 'p-giai-name', href: `#/giai/${g.id}` }, g.name),
        slim ? null : h('span', { class: 'p-giai-state ' + (done ? 'done' : 'open') }, done ? 'Đã xong' : 'Đang mở')),
      h('p', { class: 'muted small p-giai-meta' },
        sportLabel(g.sport), ` · ${g.year}`, slim ? ` · ${fmt(g.matches)} trận` : ` · ${fmt(g.teams)} đội · ${g.done}/${g.matches} trận có kết quả`),
      ...finals.map(resultLine),
      oneCell(g),
      h('div', { class: 'p-giai-card-bot' },
        slim ? null : h('span', { class: 'p-giai-mode' + (g.mode === 'that' && g.official ? ' real' : '') }, modeLabel(g)),
        slim ? null : h('span', { class: 'muted small p-giai-by' }, `Do ${g.by ? g.by.nick : '?'} tạo, chưa kiểm chứng`),
        slim && g.matches === 1 && !guessed && !done ? null : h('a', { class: 'btn small', href: `#/giai/${g.id}` }, btnLabel)));
  }

  // LEAD điểm 6 (lần 1): giải "Theo báo chí" đứng trước (mới nhất trước — máy chủ đã xếp),
  // giải sinh viên tự tạo xuống khu riêng. LEAD lần 2 điểm 7: mỗi khu chỉ hiện 10 giải đầu
  // + nút "Xem thêm" — sắp có 25 giải, trang danh sách không phải cuộn vô tận.
  const PER = 10;
  const shown = { off: PER, usr: PER };
  function section(title, arr, key) {
    const items = arr.slice(0, shown[key]);
    const rest = arr.length - items.length;
    return h('section', { class: 'p-giai-section' }, h('h2', {}, title), ...items.map(card),
      rest > 0 ? h('button', {
        class: 'btn p-giai-more', type: 'button',
        onclick: () => { shown[key] += PER; renderList(); },
      }, `Xem thêm ${rest} giải nữa`) : null);
  }
  function renderList() {
    const off = current.filter(g => g.official), usr = current.filter(g => !g.official);
    const parts = [];
    if (off.length) parts.push(section('Theo báo chí', off, 'off'));
    if (usr.length) parts.push(section('Sinh viên tự tạo', usr, 'usr'));
    listEl.replaceChildren(...parts);
  }

  async function load() {
    try {
      const { list } = await api('/giai'); // lấy hết, lọc phía client theo slug chuẩn hoá (điểm 5)
      if (!alive || !root.isConnected) return; // đã rời trang trong lúc chờ mạng
      chips(list);
      current = sport ? list.filter(g => normSport(g.sport) === sport) : list;
      shown.off = PER; shown.usr = PER; // đổi bộ lọc thì bỏ "Xem thêm" về 10 giải đầu
      if (!current.length) {
        listEl.replaceChildren(h('div', { class: 'sheet empty' },
          h('p', {}, sport ? `Chưa có giải ${sportLabel(sport)} nào — bạn tạo giải đầu tiên nhé!` : 'Chưa có giải nào — bạn tạo giải đầu tiên nhé!')));
        return;
      }
      renderList();
    } catch (err) {
      if (!alive || !root.isConnected) return;
      listEl.replaceChildren(h('div', { class: 'sheet empty' }, h('p', {}, err.message)));
    }
  }
  await load();
  return () => { alive = false; };
}
/* ---------- Chi tiết giải + đoán kết quả ---------- */

function shareBtn(giai) {
  const url = location.origin + location.pathname + '#/giai/' + encodeURIComponent(giai.id);
  return h('button', { class: 'btn small', type: 'button', onclick: async () => {
    if (navigator.share) {
      try { await navigator.share({ title: giai.name, url }); return; }
      catch (err) { if (err && err.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(url); toast('Đã sao chép liên kết.'); }
    catch { toast('Trình duyệt không chia sẻ được — bạn chép địa chỉ trên thanh nhé.'); }
  } }, 'Chia sẻ giải');
}

async function detailView(el, id) {
  let alive = true;
  let data = null;            // {giai, matches, isOwner}
  const busy = new Set();     // id trận đang gửi phiếu — chống bấm nhanh gửi đôi
  const reported = new Set(); // đã báo cáo giải này trong phiên
  let timer = 0;
  // Vỏ khởi tạo: có ngay từ đầu (đã gắn vào el) để nhánh async kiểm tra isConnected
  // được cả lượt tải đầu — trước đây root=null làm lượt vẽ đầu bị bỏ qua, trang trắng.
  let root = h('div', { class: 'p-giai page' },
    h('div', { class: 'sheet empty' }, h('p', {}, 'Đang tải giải…')));
  el.append(root);

  const giai = () => data.giai;
  async function load() { data = await api(`/giai/${encodeURIComponent(id)}`); }

  async function refresh() {
    try { await load(); } catch (err) {
      if (!alive || !root || !root.isConnected) return;
      root.replaceChildren(switchBar('giai'),
        h('div', { class: 'sheet empty' }, h('p', {}, err.message),
          h('a', { class: 'btn', href: '#/giai' }, 'Về danh sách giải')));
      return;
    }
    if (!alive || !root || !root.isConnected) return; // rời trang trong lúc chờ mạng
    render();
  }

  const teamList = () => { // danh sách đội suy ra từ các trận (hợp đồng không trả teams riêng)
    const map = new Map();
    for (const m of data.matches) for (const t of [m.a, m.b]) if (!map.has(t.name)) map.set(t.name, t);
    return [...map.values()];
  };

  // Hàng đội: tên NGẮN (clamp 2 dòng ở 360px — CSS), tên ĐẦY đủ trong title/aria-label;
  // đội thắng in đậm + chữ "Thắng" (LEAD điểm 1+3).
  function teamRow(m, side) {
    const t = side === 'a' ? m.a : m.b;
    const shown = shortOf(t);
    const win = m.winner != null && m.winner === side;
    return h('span', { class: 'p-giai-team' + (win ? ' win' : '') }, crestOf(t),
      h('span', { class: 'p-giai-teamname', title: t.name, 'aria-label': shown === t.name ? null : t.name }, shown),
      win ? h('b', { class: 'p-giai-winmark' }, 'Thắng') : null);
  }

  // Dưới tỉ số: "Luân lưu 4–5" đúng thứ tự hai đội nếu note có số (note ghi tỉ số theo
  // bên thắng — đội b thắng thì đảo lại); không có số thì "Thắng luân lưu" (LEAD điểm 3).
  function pkLine(m) {
    if (!m.note || (m.sa == null && m.winner == null)) return null;
    const pk = pkText(m);
    if (pk) return h('span', { class: 'p-giai-pk' }, `Luân lưu ${pk}`);
    return /luân lưu/i.test(m.note) ? h('span', { class: 'p-giai-pk' }, 'Thắng luân lưu') : null;
  }

  /** Nút đoán/bầu chọn một đội — đổi được tới giờ đóng, khoá khi đang gửi. */
  function voteBtn(m, side) {
    const mine = m.mine === side;
    return h('button', {
      class: 'btn p-giai-vote' + (mine ? ' on' : ''), type: 'button',
      disabled: busy.has(m.id) || null, 'aria-pressed': mine ? 'true' : 'false',
      onclick: act(async () => {
        if (busy.has(m.id)) return;
        busy.add(m.id);
        try {
          const upd = await api('/giai/doan', { tran: m.id, side });
          if (!alive || !root || !root.isConnected) return;
          const i = data.matches.findIndex(x => x.id === upd.id);
          if (i >= 0) data.matches[i] = upd;
          busy.delete(m.id); // mở khoá TRƯỚC khi vẽ lại, không thì nút mờ tới lần tự làm mới 30 giây sau (#65)
          render(); // thẻ tự nói kết quả — không toast lặp lại che nội dung (LEAD điểm 8)
        } finally { busy.delete(m.id); }
      }),
    }, (mine ? '✓ ' : '') + shortOf(side === 'a' ? m.a : m.b));
  }

  /** Phần sau khi đã lật kết quả: đúng/sai + % người đoán đúng + ghi chú + link nguồn. */
  function verdictArea(m) {
    const out = [];
    if (m.mine) {
      const mineName = shortOf(m.mine === 'a' ? m.a : m.b);
      const right = m.winner === m.mine;
      const total = (m.va || 0) + (m.vb || 0);
      const hits = m.winner === 'a' ? m.va : m.winner === 'b' ? m.vb : Math.round(total / 2);
      // dưới 5 lượt đoán thì bỏ phần trăm — "0%"/"100%" với 1 phiếu gây hiểu nhầm (LEAD điểm 4)
      const pct = total >= 5 ? Math.round((hits / total) * 100) : null;
      out.push(h('p', { class: 'p-giai-verdict ' + (right ? 'ok' : m.winner === 'h' ? 'draw' : 'bad') },
        right ? `Bạn đoán đúng — ${m.winner === 'a' ? shortOf(m.a) : shortOf(m.b)} ${resultText(m)}.`
          : m.winner === 'h' ? `Trận này hoà — bạn đoán ${mineName} nên chưa trúng.`
            : `Bạn đoán ${mineName} — sai rồi, ${m.winner === 'a' ? shortOf(m.a) : shortOf(m.b)} ${resultText(m)}.`,
        pct == null ? '' : ` ${pct}% người cũng đoán đúng.`));
    }
    if (m.note) out.push(h('p', { class: 'p-giai-note small muted' }, m.note));
    const src = srcLink(m.src);
    if (src) out.push(src);
    return out;
  }

  /** Chủ giải nhập tỉ số + nguồn cho một trận chưa có kết quả. */
  function ownerResultForm(m) {
    const slot = h('div');
    const btn = h('button', { class: 'btn small', type: 'button' }, '+ Nhập kết quả');
    btn.onclick = () => {
      if (slot.firstChild) { slot.replaceChildren(); btn.textContent = '+ Nhập kết quả'; return; }
      const sa = h('input', { class: 'input', type: 'number', min: '0', max: '99', step: '1', inputMode: 'numeric', placeholder: `Tỉ số ${shortOf(m.a)}`, 'aria-label': `Tỉ số ${m.a.name}` });
      const sb = h('input', { class: 'input', type: 'number', min: '0', max: '99', step: '1', inputMode: 'numeric', placeholder: `Tỉ số ${shortOf(m.b)}`, 'aria-label': `Tỉ số ${m.b.name}` });
      const note = h('input', { class: 'input', type: 'text', placeholder: 'Ghi chú (vd: loạt luân lưu)', 'aria-label': 'Ghi chú', maxlength: '120' });
      const src = h('input', { class: 'input', type: 'url', placeholder: 'Link nguồn (https://…)', 'aria-label': 'Link nguồn', maxlength: '300' });
      slot.replaceChildren(h('div', { class: 'p-giai-form' },
        h('div', { class: 'row' }, sa, sb), note, src,
        h('div', { class: 'row' },
          h('button', { class: 'btn primary small', type: 'button', onclick: act(async () => {
            const a = Number(sa.value), b = Number(sb.value);
            if (sa.value === '' || sb.value === '' || !Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a > 99 || b > 99)
              throw new Error('Tỉ số là số nguyên 0–99 nhé.');
            if (src.value.trim() && !/^https:\/\//.test(src.value.trim())) throw new Error('Link nguồn phải là https.');
            if (giai().mode === 'that' && !src.value.trim()) throw new Error('Kết quả thật cần link nguồn.');
            await api(`/giai/${encodeURIComponent(id)}/ketqua`, {
              tran: m.id, sa: a, sb: b,
              note: note.value.trim() || undefined, src: src.value.trim() || undefined,
            });
            if (!alive || !root || !root.isConnected) return;
            toast('Đã lưu kết quả.');
            await refresh();
          }) }, 'Lưu kết quả'))));
      btn.textContent = '✕ Đóng';
    };
    return h('div', { class: 'p-giai-owner-form' }, btn, slot);
  }

  function matchCard(m) {
    // đã có tỉ số; hoặc đã biết đội thắng mà chưa có tỉ số (báo chí chỉ ghi bên thắng —
    // giải bầu chọn hết giờ cũng vào nhánh đóng phiếu bên dưới, isOpen chặn ở đây).
    const hasResult = m.sa != null || (m.winner != null && isOpen(m));
    const card = h('article', { class: 'sheet p-giai-tran' });
    // đã lật mà chưa có tỉ số (báo chí chỉ ghi bên thắng): ô tỉ số để trống,
    // đội thắng được đánh dấu "Thắng" — không hiện "null" hay "? – ?" (LEAD điểm 3).
    const score = m.sa != null
        ? h('span', { class: 'p-giai-score num', 'aria-label': `Tỉ số ${m.sa} đến ${m.sb}` }, `${m.sa} – ${m.sb}`)
        : hasResult
          ? h('span', { class: 'p-giai-score muted', 'aria-label': 'Chưa có tỉ số — chỉ biết đội thắng' })
          : h('span', { class: 'p-giai-score p-giai-votes num muted', 'aria-label': `${fmt(m.va)} phiếu tới ${fmt(m.vb)} phiếu` }, m.va + m.vb ? `${fmt(m.va)}–${fmt(m.vb)}` : 'vs');
    const votesOnly = m.sa == null && !m.winner && m.va + m.vb > 0;
    const scoreCell = h('span', { class: 'p-giai-scorecell' }, score, votesOnly ? h('span', { class: 'p-giai-pk' }, 'phiếu') : pkLine(m));
    card.append(h('div', { class: 'p-giai-top' }, teamRow(m, 'a'), scoreCell, teamRow(m, 'b')));
    const cta = h('div', { class: 'p-giai-cta' });
    if (hasResult) {
      cta.append(...verdictArea(m));
    } else if (!isOpen(m)) {
      // hết giờ đóng: giải bầu chọn thì bên nhiều phiếu thắng; giải thật thì chờ nhập kết quả
      cta.append(h('p', { class: 'p-giai-closed muted small' },
        m.winner === 'a' ? `Hết giờ — ${shortOf(m.a)} thắng theo phiếu.`
          : m.winner === 'b' ? `Hết giờ — ${shortOf(m.b)} thắng theo phiếu.`
            : m.winner === 'h' ? (m.va + m.vb ? 'Hết giờ — hoà theo phiếu.' : 'Hết giờ — chưa ai bầu.')
              : 'Đã đóng phiếu — chờ kết quả.'));
      // append() của trình duyệt in null thành chữ (#67) nên chỉ thêm khi có phiếu
      if (m.mine) cta.append(h('p', { class: 'p-giai-hint muted small' }, `Phiếu của bạn: ${shortOf(m.mine === 'a' ? m.a : m.b)}.`));
    } else {
      // chưa có kết quả, chưa hết giờ: bấm chọn đội, đổi được tới giờ đóng
      cta.append(
        h('div', { class: 'row p-giai-guess-btns' }, voteBtn(m, 'a'), voteBtn(m, 'b')),
        h('p', { class: 'p-giai-hint muted small' },
          !m.mine ? 'Bạn đoán ai thắng?' : m.closeAt ? 'Đổi phiếu được tới giờ đóng' : giai().mode === 'vote' ? 'Đổi phiếu lúc nào cũng được' : 'Đổi phiếu được tới khi có kết quả',
          m.closeAt ? ` · ${fmtClose(m.closeAt)}` : '', ` · ${fmt(m.va + m.vb)} phiếu`)); // không đặt giờ đóng thì không ghi giờ (#66)
    }
    card.append(cta);
    if (data.isOwner && !hasResult) card.append(ownerResultForm(m));
    return card;
  }

  function addMatchForm() {
    const teams = teamList();
    const match = { a: 0, b: teams.length > 1 ? 1 : 0, round: '', closeAt: '' };
    const sel = (label, key) => h('select', { class: 'input', 'aria-label': label, onchange: e => { match[key] = Number(e.target.value); } },
      ...teams.map((t, i) => h('option', { value: String(i), selected: match[key] === i ? '' : null, title: t.name }, shortName(t.name))));
    const round = h('input', { class: 'input', type: 'text', placeholder: 'Tên vòng (vd: Tứ kết)', 'aria-label': 'Tên vòng', maxlength: '40', oninput: e => { match.round = e.target.value; } });
    const closeAt = h('input', { class: 'input', type: 'datetime-local', 'aria-label': 'Giờ đóng phiếu (tuỳ chọn)', onchange: e => { match.closeAt = e.target.value; } });
    return h('div', { class: 'p-giai-form' },
      h('div', { class: 'row' }, sel('Đội A', 'a'), sel('Đội B', 'b')),
      round, closeAt,
      h('div', { class: 'row' },
        h('button', { class: 'btn primary small', type: 'button', onclick: act(async () => {
          if (match.a === match.b) throw new Error('Hai đội phải khác nhau nhé.');
          await api(`/giai/${encodeURIComponent(id)}/tran`, {
            a: teams[match.a], b: teams[match.b], round: match.round.trim() || 'Vòng 1',
            closeAt: match.closeAt ? new Date(match.closeAt).getTime() : undefined, // server nhận mili-giây
          });
          if (!alive || !root || !root.isConnected) return;
          toast('Đã thêm trận.');
          await refresh();
        }) }, 'Thêm trận')));
  }

  function ownerZone() {
    const slot = h('div');
    const addBtn = h('button', { class: 'btn small', type: 'button' }, '+ Thêm trận');
    addBtn.onclick = () => {
      if (slot.firstChild) { slot.replaceChildren(); addBtn.textContent = '+ Thêm trận'; return; }
      slot.replaceChildren(addMatchForm());
      addBtn.textContent = '✕ Đóng';
    };
    return h('section', { class: 'sheet p-giai-owner' },
      h('p', { class: 'small muted' }, 'Bạn là người tạo giải này — thêm trận, nhập kết quả hoặc xoá giải.'),
      h('div', { class: 'row' }, addBtn,
        h('button', { class: 'btn red small', type: 'button', onclick: act(async () => {
          if (!confirm('Xoá giải này? Không khôi phục được đâu.')) return;
          await api(`/giai/${encodeURIComponent(id)}/xoa`, {});
          if (!alive) return;
          // chuyển trang sẽ tắt thông báo cũ, nên báo sau khi đã sang danh sách
          addEventListener('hashchange', () => setTimeout(() => toast('Đã xoá giải.')), { once: true });
          location.hash = '#/giai';
        }) }, 'Xoá giải')),
      slot);
  }

  function render() {
    const gd = data.giai;
    const old = root;
    root = h('div', { class: 'p-giai page' },
      switchBar('giai'),
      h('a', { class: 'p-giai-back', href: '#/giai' }, '← Danh sách giải'),
      h('header', { class: 'p-giai-head' },
        h('h1', {}, gd.name),
        h('p', { class: 'p-giai-intro muted small' },
          sportLabel(gd.sport), ` · ${gd.year} · ${modeLabel(gd)}`, // nhãn theo LEAD điểm 6
          gd.official ? ' · Theo báo chí' : gd.by ? ` · Do ${gd.by.nick} tạo, chưa kiểm chứng` : '')),
      h('div', { class: 'p-giai-body' }));
    const body = root.querySelector('.p-giai-body');
    // nhóm trận theo vòng — XẾP TỪ SỚM ĐẾN MUỘN (LEAD lần 2 điểm 4): vòng bảng, vòng N,
    // tứ kết, bán kết, hạng ba, chung kết. Trước đây chung kết trên cùng làm lộ kết quả bán kết.
    const order = []; const byRound = new Map();
    for (const m of data.matches) {
      const r = m.round || 'Trận đấu';
      if (!byRound.has(r)) { byRound.set(r, []); order.push(r); }
      byRound.get(r).push(m);
    }
    const ranked = order.map((r, i) => ({ r, i, rank: roundRank(r) }))
      .sort((x, y) => x.rank - y.rank || x.i - y.i);
    body.append(...ranked.map(({ r }) => h('section', { class: 'p-giai-round' }, h('h2', {}, r), ...byRound.get(r).map(matchCard))));
    if (data.isOwner) body.append(ownerZone());
    const guessed = data.matches.filter(m => m.mine && (m.sa != null || m.winner != null));
    if (guessed.length) {
      const right = guessed.filter(m => m.winner === m.mine).length;
      body.append(h('section', { class: 'sheet p-giai-stats' },
        h('p', {}, `Bạn đoán đúng ${right}/${guessed.length} trận.`)));
    }
    // báo cáo như bài tranh luận: 3 lượt là ẩn đi (máy chủ lo)
    body.append(h('div', { class: 'p-giai-foot' }, shareBtn(gd),
      data.isOwner ? null : h('button', { class: 'btn small', type: 'button', disabled: reported.has(id) || null, onclick: act(async () => {
          await api(`/giai/${encodeURIComponent(id)}/baocao`, {});
          reported.add(id);
          if (alive && root && root.isConnected) render();
          toast('Đã ghi nhận báo cáo của bạn. Cảm ơn!');
        }) }, reported.has(id) ? 'Đã báo cáo' : 'Báo cáo giải')));
    if (old) old.replaceWith(root); else el.append(root);
  }

  await refresh();
  if (!alive) return () => { /* đã rời trang trong lúc tải lần đầu */ };
  timer = setInterval(() => {
    // im lặng làm mới mỗi 30s + khi quay lại tab: hết giờ đóng phải tự đổi trạng thái
    if (root && root.isConnected && document.visibilityState === 'visible') refresh();
  }, 30000);
  const onVis = () => { if (document.visibilityState === 'visible' && root && root.isConnected) refresh(); };
  document.addEventListener('visibilitychange', onVis);
  return () => { alive = false; clearInterval(timer); document.removeEventListener('visibilitychange', onVis); };
}
/* ---------- Tạo giải (#/giai/tao) — cần đăng nhập ---------- */

async function createView(el) {
  let alive = true;
  const me = state.me || {};
  const root = h('div', { class: 'p-giai page' },
    switchBar('giai'),
    h('a', { class: 'p-giai-back', href: '#/giai' }, '← Danh sách giải'),
    h('header', { class: 'p-giai-head' },
      h('h1', {}, 'Tạo giải mới'),
      h('p', { class: 'p-giai-intro muted small' }, 'Giải của bạn do cộng đồng đoán kết quả — một trận cũng bắt đầu được giải.')));
  el.append(root);
  const body = h('div', { class: 'p-giai-body' });
  root.append(body);

  // Chưa đăng nhập: chỉ mời đăng nhập (link /auth/ được app.js tự thêm ?next= về đúng trang)
  if (!me.user) {
    body.append(h('div', { class: 'sheet empty' },
      h('p', {}, 'Tạo giải cần đăng nhập để ký tên người tạo.'),
      me.devLogin
        ? h('a', { class: 'btn primary', href: '/auth/dev?name=ban' }, 'Đăng nhập thử (môi trường dev)')
        : me.loginEnabled
          ? h('a', { class: 'btn primary', href: '/auth/google' }, 'Đăng nhập Google')
          : h('p', { class: 'muted small' }, 'Chức năng đăng nhập chưa bật ở môi trường này.')));
    return () => { alive = false; };
  }

  // Trạng thái biểu mẫu: đội + trận; ô nhập giữ giá trị trong DOM, chỉ danh sách mới vẽ lại
  const teams = [];   // {school: id|null, name}
  const matches = []; // {a, b: chỉ số đội, round, closeAt}
  const F = { sport: 'bong-da', khac: '', year: new Date().getFullYear(), mode: 'vote' };
  const addTeam = t => {
    const name = String(t.name || '').trim();
    if (!name || name.length < 2 || name.length > 60) { toast('Tên đội dài 2–60 ký tự nhé.'); return false; }
    if (teams.length >= 32) { toast('Giải đủ 32 đội rồi.'); return false; }
    if (teams.some(x => x.name.toLowerCase() === name.toLowerCase())) { toast(`Đội “${name}” đã có trong giải.`); return false; }
    teams.push({ school: t.school || null, name });
    renderTeams(); renderMatchForm();
    return true;
  };
  const dropTeam = i => {
    teams.splice(i, 1);
    for (let k = matches.length - 1; k >= 0; k--) if (matches[k].a === i || matches[k].b === i) matches.splice(k, 1);
    for (const m of matches) { if (m.a > i) m.a--; if (m.b > i) m.b--; }
    renderTeams(); renderMatchForm();
  };

  const teamsEl = h('div', { class: 'p-giai-teams' });
  const teamsHead = h('h2', {});
  const otherName = h('input', { class: 'input', type: 'text', placeholder: 'Đội khác — vd: Đại học Huế', 'aria-label': 'Tên đội khác', maxlength: '60' });
  const picker = schoolPicker({
    label: 'Thêm đội từ danh sách trường', placeholder: 'Tìm trường trong 214 trường…', clear: true,
    onpick: s => addTeam({ school: s.id, name: s.name }),
  });
  function renderTeams() {
    teamsEl.replaceChildren(...teams.map((t, i) => h('span', { class: 'p-giai-teamchip' },
      t.school && state.byId.get(t.school) ? crest(state.byId.get(t.school)) : null,
      h('span', { title: t.name }, shortName(t.name)), // tên gọi kiểu Cúp tuần, tên đầy đủ trong title
      h('button', { class: 'p-giai-x', type: 'button', 'aria-label': `Bỏ đội ${t.name}`, onclick: () => dropTeam(i) }, '✕'))));
    if (!teams.length) teamsEl.append(h('p', { class: 'muted small' }, 'Chưa có đội nào — thêm từ 2 đội nhé.'));
    teamsHead.textContent = `Đội tham gia (${teams.length}/32)`;
    syncMatchBtn();
  }

  const sportSel = h('select', { class: 'input', 'aria-label': 'Môn thể thao', onchange: e => { F.sport = e.target.value; khacBox.hidden = e.target.value !== 'khac'; } },
    ...SPORTS.map(([v, l]) => h('option', { value: v, selected: v === F.sport ? '' : null }, l)),
    h('option', { value: 'khac' }, 'Khác…'));
  const khacIn = h('input', { class: 'input', type: 'text', placeholder: 'Tên môn (vd: cầu lông)', 'aria-label': 'Tên môn thể thao khác', maxlength: '40', oninput: e => { F.khac = e.target.value; }, hidden: true });
  const khacBox = h('div', { hidden: true }, khacIn);
  const yearIn = h('input', { class: 'input', type: 'number', min: '2000', max: '2100', step: '1', value: String(F.year), 'aria-label': 'Năm giải', inputMode: 'numeric', onchange: e => { F.year = e.target.value; } });
  const nameIn = h('input', { class: 'input', type: 'text', placeholder: 'Tên giải — 4 đến 80 ký tự', 'aria-label': 'Tên giải', maxlength: '80' });
  const modeA = h('input', { type: 'radio', name: 'p-giai-mode', value: 'vote', checked: '' });
  const modeB = h('input', { type: 'radio', name: 'p-giai-mode', value: 'that' });
  modeA.addEventListener('change', () => { F.mode = 'vote'; });
  modeB.addEventListener('change', () => { F.mode = 'that'; });

  const matchesEl = h('div', { class: 'p-giai-matches' });
  const matchesHead = h('h2', {});
  // Nút thêm trận + bộ đếm phải cập nhật theo teams/matches — trước đây tính một lần
  // lúc dựng nên thêm đội xong nút vẫn khoá, bộ đếm đứng yên.
  const addMatchBtn = h('button', {
    class: 'btn small', type: 'button',
    onclick: () => { matches.push({ a: 0, b: matches.length + 1 < teams.length ? 1 : 0, round: '', closeAt: '' }); renderMatchForm(); } }, '+ Thêm trận');
  const syncMatchBtn = () => {
    addMatchBtn.disabled = teams.length < 2 || matches.length >= 64 || null;
    matchesHead.textContent = `Các trận (${matches.length}/64)`;
  };
  function renderMatchForm() {
    matchesEl.replaceChildren(...matches.map((m, i) => {
      const sel = (label, key) => h('select', { class: 'input', 'aria-label': label, onchange: e => { m[key] = Number(e.target.value); } },
        ...teams.map((t, k) => h('option', { value: String(k), selected: m[key] === k ? '' : null, title: t.name }, shortName(t.name))));
      const round = h('input', { class: 'input', type: 'text', placeholder: 'Tên vòng (vd: Tứ kết)', 'aria-label': 'Tên vòng', maxlength: '40', value: m.round, oninput: e => { m.round = e.target.value; } });
      const closeAt = h('input', { class: 'input', type: 'datetime-local', 'aria-label': 'Giờ đóng phiếu (tuỳ chọn)', value: m.closeAt, onchange: e => { m.closeAt = e.target.value; } });
      return h('div', { class: 'p-giai-matchrow' },
        h('div', { class: 'row' }, sel('Đội A', 'a'), sel('Đội B', 'b'),
          h('button', { class: 'p-giai-x', type: 'button', 'aria-label': 'Bỏ trận này', onclick: () => { matches.splice(i, 1); renderMatchForm(); } }, '✕')),
        round, closeAt);
    }));
    if (!matches.length) matchesEl.append(h('p', { class: 'muted small' }, 'Chưa có trận nào — thêm ít nhất một trận nhé.'));
    syncMatchBtn();
  }

  body.append(h('div', { class: 'stack' },
    h('label', { class: 'p-giai-label' }, 'Tên giải'), nameIn,
    h('div', { class: 'row' },
      h('label', { class: 'p-giai-field grow' }, 'Môn thể thao', sportSel),
      h('label', { class: 'p-giai-field grow' }, 'Năm', yearIn)),
    khacBox,
    h('fieldset', { class: 'p-giai-fieldset' },
      h('legend', {}, 'Cách tính kết quả'),
      h('label', {}, modeA, h('span', {}, ' ', 'Bầu chọn — cộng đồng đoán ai thắng, hết giờ bên nhiều phiếu thắng')),
      h('label', {}, modeB, h('span', {}, ' ', 'Kết quả thật — theo tỉ số thật, kèm link nguồn'))),
    h('div', { class: 'p-giai-section' },
      teamsHead,
      teamsEl, picker,
      h('div', { class: 'row' }, otherName,
        h('button', { class: 'btn small', type: 'button', onclick: () => { if (addTeam({ school: null, name: otherName.value })) otherName.value = ''; } }, 'Thêm đội'))),
    h('div', { class: 'p-giai-section' },
      matchesHead,
      matchesEl, addMatchBtn),
    h('div', { class: 'row' },
      h('button', { class: 'btn primary', type: 'button', onclick: act(async () => {
        const name = String(nameIn.value || '').trim();
        if (name.length < 4 || name.length > 80) throw new Error('Tên giải dài 4–80 ký tự nhé.');
        if (F.sport === 'khac') {
          const s = String(F.khac || '').trim();
          if (s.length < 2 || s.length > 40) throw new Error('Gõ tên môn thể thao (2–40 ký tự) nhé.');
        }
        if (teams.length < 2) throw new Error('Giải cần từ 2 đến 32 đội — thêm đội nhé.');
        if (!matches.length) throw new Error('Thêm ít nhất một trận nhé — một trận cũng được!');
        for (const m of matches) if (m.a === m.b || teams[m.a] == null || teams[m.b] == null) throw new Error('Mỗi trận cần hai đội khác nhau.');
        const r = await api('/giai', {
          name, sport: F.sport === 'khac' ? String(F.khac).trim() : F.sport,
          year: Number(F.year) || new Date().getFullYear(), mode: F.mode,
          matches: matches.map(m => ({
            a: teams[m.a], b: teams[m.b], round: String(m.round || '').trim() || 'Vòng 1',
            closeAt: m.closeAt ? new Date(m.closeAt).getTime() : undefined, // server nhận mili-giây
          })),
        });
        if (!alive) return;
        const gid = r.id || (r.giai && r.giai.id);
        toast('Tạo giải xong — mời mọi người đoán nhé!');
        location.hash = gid ? '#/giai/' + encodeURIComponent(gid) : '#/giai';
      }) }, 'Tạo giải'))));

  renderTeams(); renderMatchForm();
  return () => { alive = false; };
}