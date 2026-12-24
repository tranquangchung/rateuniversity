// Lõi dùng chung. Mọi trang import từ đây; KHÔNG tự viết lại các hàm này.
export const state = { schools: [], byId: new Map(), me: { home: null, ratings: {}, brick: null } };

// Khách mới chưa có cookie: hai lượt gửi song song sẽ thành hai người, tính hai phiếu (#64).
// Vì vậy các lượt gửi xếp hàng cho tới khi có một lượt thành công (lúc đó cookie đã có).
let known = false, queue = Promise.resolve();
async function post(path, body) {
  const send = () => fetch('/api' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (known) return send();
  const turn = queue.then(send).then(res => { if (res.ok) known = true; return res; });
  queue = turn.catch(() => {});
  return turn;
}
export async function api(path, body) {
  const res = body === undefined ? await fetch('/api' + path) : await post(path, body);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Có lỗi xảy ra, bạn thử lại nhé.');
  return data;
}

/** h('button', {class:'btn', onclick: fn}, 'chữ', node, ...) — chuỗi luôn thành text node nên an toàn XSS. */
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') for (const [p, x] of Object.entries(v)) p.startsWith('--') ? el.style.setProperty(p, x) : (el.style[p] = x);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter(x => x != null && x !== false).map(x => x instanceof Node ? x : String(x)));
  return el;
}

export const fmt = n => Number(n || 0).toLocaleString('vi-VN');
export const fmtScore = n => n == null ? '–' : Number(n).toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const scoreColor = n => n == null ? 'var(--s0)' : `var(--s${Math.min(10, Math.max(1, Math.round(n)))})`;
export const scoreMark = (n, cls = '') => h('span', { class: `mark ${cls} ${n == null ? 'none' : ''}`, 'aria-label': n == null ? 'Chưa có điểm' : `${fmtScore(n)} trên 10` },
  n == null ? '–' : Number.isInteger(n) ? String(n) : fmtScore(n));
// id có logo thật trong public/logos/ (lấy và cách thêm logo: docs/LOGO.md); không có thì dùng vòng tròn chữ
const LOGO_IDS = new Set('agu ajc annd aof apag apd bafu bav bdu blu bmtu bvu cmcu csnd ctu ctump ctut cuulong dainam dau dav dhcd dhhp dhktyd dla dlu dnpu dntu donga dongdo dthu dtu due dut dvtdt eiu epu fpt ftu fulbright giadinh hanu hau haui hce hcmiu hcmuaf hcmuc hcmue hcmufa hcmunre hcmus hcmussh hcmut hcmute hdu hiu hlu hluv hmtu hmu hnmu hnue hoabinh hoasen hou hpmu hpu hpu2 htu huaf hub hubt huc huce huemed hueuni-kh hueuni-sp hufa hufl huflit huit hul humg hungvuong-hcm hunre hup huph hus hust hutech hvan hvbp hvcs hvhc hvhq hvlq hvpn hvqy hvu ictu iuh kgu kma lhu mit-dn mta mtu muce nctu ndun neu nguyentrai nhacvien niem nttu ntu nute ou pccc pdu phanthiet phenikaa phuongdong phuxuan pnt ptit pvu pyu qbu qnamuni qnu quangtrung qui rmit saodo sgu siu skda spnttw stu tantao tantrao tbd tbu tbump tdmu tdtt-dn tdtt-hn tdtu tdu tgu thanglong thanhdo tlu tmu tnue tnus tnut ttn tuaf tueba tump tvu uah udn-ued ueb ued-hn uef ueh uel uet ufls ufm uhl uiad uit ukh ul-hn ulaw ulis ulsa ump-hn umphcm uneti ussh-hn usth utb utc ute-dn utehy uth utt vaa vanlang vgu vhu vinhuni vinuni viu vju vku vlute vmu vmu-na vnam vnua vnuf vnufa vui vute vya yersin yhct'.split(' '));
const crestText = (s, cls = '') => h('span', { class: `crest ${cls} ${s.short.length > 5 ? 'long' : ''}`, 'aria-hidden': 'true', style: { background: s.color } }, s.short.slice(0, 8));
export const hasLogo = s => LOGO_IDS.has(s.id);
export const crest = (s, cls = '') => {
  if (!LOGO_IDS.has(s.id)) return crestText(s, cls);
  // ảnh logo hỏng/không tải được (mạng yếu, thiếu file) → rơi về vòng tròn chữ, không để lại ảnh vỡ
  const box = h('span', { class: `crest logo ${cls}` });
  box.append(h('img', {
    src: `/logos/${s.id}.webp`, alt: '', loading: 'lazy', width: 128, height: 128,
    onerror: () => {
      box.className = `crest ${cls} ${s.short.length > 5 ? 'long' : ''}`;
      box.setAttribute('aria-hidden', 'true');
      box.style.background = s.color;
      box.replaceChildren(s.short.slice(0, 8));
    },
  }));
  return box;
};
/** src logo thật nếu trường có, null nếu không — cho canvas vẽ ảnh thẻ ("Khoe thẻ"). */
export const schoolLogo = s => LOGO_IDS.has(s.id) ? `/logos/${s.id}.webp` : null;
export const schoolLink = s => h('a', { href: `#/truong/${s.id}` }, s.name);

export function ago(iso) {
  const m = Math.floor((Date.now() - new Date(iso)) / 60000);
  if (m < 1) return 'vừa xong'; if (m < 60) return `${m} phút trước`;
  if (m < 1440) return `${Math.floor(m / 60)} giờ trước`; return `${Math.floor(m / 1440)} ngày trước`;
}

let toastTimer;
export function toast(msg) {
  let t = document.getElementById('toast');
  if (!t) { t = h('div', { id: 'toast', role: 'status' }); document.body.append(t); }
  t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2800);
}
// tắt toast ngay khi chuyển trang — thông báo của trang cũ không đeo theo sang trang mới
export function hideToast() {
  clearTimeout(toastTimer);
  const t = document.getElementById('toast');
  if (t) t.hidden = true;
}
/** Bọc hành động của nút: khoá nút khi đang gửi, báo lỗi bằng toast. */
export const act = fn => async e => {
  const b = e.currentTarget; if (b) b.disabled = true;
  try { await fn(e); } catch (err) { toast(err.message); } finally { if (b) b.disabled = false; }
};

const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
const words = s => norm(s).replace(/[^a-z0-9]+/g, ' ').trim();
// Viết tắt hay gõ, bung ra ở cả tên trường lẫn từ khoá để hai bên khớp nhau
const LONG = { dh: 'dai hoc', hv: 'hoc vien', dhqg: 'dai hoc quoc gia', qg: 'quoc gia', bk: 'bach khoa', dhbk: 'dai hoc bach khoa', sp: 'su pham', dhsp: 'dai hoc su pham', kt: 'kinh te', hn: 'ha noi', hcm: 'ho chi minh', tphcm: 'tp ho chi minh', dn: 'da nang' };
const spread = s => words(s).split(' ').map(w => LONG[w] || w).join(' ');
const facts = new WeakMap();
function factsOf(s) {
  if (!facts.has(s)) {
    const name = spread(s.name), core = name.replace(/^(truong )?(dai hoc|hoc vien) /, '');
    facts.set(s, { short: words(s.short), name, core, full: `${words(s.short)} ${name} ${spread(s.province)} ${spread(s.old || '')}`, initials: core.split(' ').map(w => w[0]).join('') });
  }
  return facts.get(s);
}
/** Độ khớp của trường với từ khoá: 0 tốt nhất, null là không khớp. Thiếu dấu, viết tắt, thiếu chữ, đảo chữ đều được. */
function matchSchool(s, q) {
  const raw = words(q); if (!raw) return 0;
  const f = factsOf(s), k = spread(q), ts = k.split(' '), tight = f.full.replace(/ /g, '');
  if (f.short === raw || f.name === k || f.name === 'truong ' + k || `${f.short} ${f.name}` === k || f.core === k) return 0;
  if (raw.length > 2 && (f.initials === raw || 'dh' + f.initials === raw || 'hv' + f.initials === raw)) return 1;
  // chữ đứng giữa mà chỉ một ký tự (như "y") phải khớp nguyên từ, chữ cuối có thể đang gõ dở
  const hit = (t, n) => (` ${f.full} `).includes(' ' + t + (t.length === 1 && n < ts.length - 1 ? ' ' : '')) || (t.length > 3 && tight.includes(t));
  if (!ts.every(hit)) return null;
  return f.short.startsWith(raw) ? 1 : f.name.endsWith(k) ? 2 : f.full.includes(k) ? 3 : 4;
}
/** a và b lệch nhau không quá một lần sửa (thêm, bớt, đổi một chữ cái)? */
function near(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  const A = a.slice(i), B = b.slice(i);
  return A.slice(1) === B.slice(1) || A.slice(1) === B || A === B.slice(1);
}
export function searchSchools(q) {
  const found = state.schools.map(s => [matchSchool(s, q), s]).filter(x => x[0] != null).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  if (found.length) return found;
  const ts = spread(q).split(' ').filter(Boolean); // gõ sai một chữ cái: tìm gần đúng
  return ts.some(t => t.length > 2) ? state.schools.filter(s => { const ws = factsOf(s).full.split(' '); return ts.every(t => ws.some(w => w.startsWith(t) || (t.length > 2 && near(t, w)))); }) : [];
}

/** Ô chọn trường có danh sách gợi ý. onpick(school). clear: xoá chữ sau khi chọn.
 *  placeholder: chữ mờ khi ô trống. short: đã chọn thì chỉ hiện tên viết tắt
 *  (màn 360px không chứa nổi "VIETSUB · Đại học ..."). Trả về element. */
export function schoolPicker({ value = null, label = 'Chọn trường', clear = false, placeholder = 'Gõ tên trường…', short = false, onpick }) {
  const id = 'pk' + Math.random().toString(36).slice(2);
  const text = s => short ? s.short : `${s.short} · ${s.name}`;
  let kept = '', dirty = false, items = [], at = -1;
  const list = h('ul', { class: 'picker-list', id, role: 'listbox', 'aria-label': label, hidden: true });
  const input = h('input', { class: 'input', placeholder, 'aria-label': label, autocomplete: 'off', spellcheck: 'false',
    role: 'combobox', 'aria-expanded': 'false', 'aria-controls': id, 'aria-autocomplete': 'list' });
  if (value && state.byId.get(value)) input.value = text(state.byId.get(value));
  const close = () => { list.hidden = true; at = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
  const pick = s => { input.value = clear ? '' : text(s); kept = input.value; dirty = false; close(); input.blur(); onpick(s); };
  const mark = n => {
    at = n; [...list.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === at)));
    if (at >= 0) { list.children[at].scrollIntoView({ block: 'nearest' }); input.setAttribute('aria-activedescendant', `${id}-${at}`); }
  };
  function open() {
    items = searchSchools(dirty ? input.value : '').slice(0, 40); at = -1; input.removeAttribute('aria-activedescendant');
    list.replaceChildren(...(items.length
      ? items.map((s, i) => h('li', { role: 'option', id: `${id}-${i}`, 'aria-selected': 'false', onclick: () => pick(s) },
        crest(s), h('span', {}, s.name, h('small', { class: 'muted' }, s.province))))
      : [h('li', { class: 'none' }, 'Không thấy trường nào khớp. Bạn thử gõ ít chữ hơn, hoặc gõ tên tỉnh nhé.')]));
    list.hidden = false; list.scrollTop = 0; input.setAttribute('aria-expanded', 'true');
  }
  input.addEventListener('focus', () => { kept = input.value; dirty = false; open(); setTimeout(() => { if (!dirty) input.select(); }); });
  input.addEventListener('click', () => { if (list.hidden) open(); if (!dirty) input.select(); }); // nhả chuột làm mất vùng chọn, chọn lại để gõ là thay chữ cũ
  input.addEventListener('input', () => { dirty = true; open(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); if (list.hidden) open();
      if (items.length) mark((at + (e.key === 'ArrowDown' ? 1 : at < 0 ? 0 : -1) + items.length) % items.length);
    } else if (e.key === 'Escape' && !list.hidden) { e.preventDefault(); e.stopPropagation(); input.value = kept; dirty = false; close(); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      if (at >= 0) return pick(items[at]);
      if (!dirty || !input.value.trim()) return;
      if (items.length === 1 || (items.length && matchSchool(items[0], input.value) === 0)) return pick(items[0]);
      if (items.length) toast(`Có ${items.length === 40 ? 'nhiều' : items.length} trường khớp, bạn chọn một trường trong danh sách nhé.`);
    }
  });
  list.addEventListener('mousedown', e => e.preventDefault()); // giữ con trỏ trong ô để danh sách không đóng trước khi bấm
  // Nhận thay cho blur khi bấm ra ngoài: gõ đủ rõ rồi bấm chỗ khác thì vẫn nhận trường.
  const depart = () => {
    close(); if (!dirty) return;
    dirty = false; const q = input.value.trim(); input.value = kept;
    if (!q) return;
    if (items.length === 1 || (items.length && matchSchool(items[0], q) === 0)) pick(items[0]);
    else toast('Bạn chưa chọn trường nào trong danh sách.');
  };
  // blur đóng danh sách ngay sẽ đẩy bố cục trước khi mouseup kịp rơi — lần bấm kế tiếp
  // mất đích (nút "Bỏ chọn" không ăn). Focus chuyển sang phần tử khác (relatedTarget)
  // nghĩa là một cú bấm/Tab đang diễn ra: để danh sách yên, chờ click xử lý rồi đóng.
  const wrap = h('div', { class: 'picker' }, input, list);
  input.addEventListener('blur', e => { if (!e.relatedTarget) depart(); });
  document.addEventListener('click', e => { if (!wrap.contains(e.target)) depart(); }, true);
  return wrap;
}

export async function loadBase() {
  const [schools, me] = await Promise.all([api('/schools'), api('/me')]);
  state.schools = schools.schools; state.byId = new Map(state.schools.map(s => [s.id, s])); state.me = me;
}
/** Chấm điểm + cập nhật state + phát sự kiện 'rated' để bản đồ/trang khác vẽ lại. */
export async function rate(id, score, comment) {
  const r = await api('/rate', { school: id, score, comment: comment || undefined });
  state.me.ratings[id] = score; Object.assign(state.byId.get(id), { avg: r.avg, count: r.count });
  dispatchEvent(new CustomEvent('rated', { detail: { id, score } })); return r;
}
// Câu nói vui sau khi chấm: một câu ngắn theo từng mức điểm, kèm
// so sánh với những người chấm khác — `below` là % người khác chấm thấp hơn mình,
// `above` là % người khác chấm cao hơn mình (server trả về; null khi mình là người
// chấm đầu tiên nên chỉ nói câu điểm số).
const CHEER_LINE = {
  1: 'Mạnh tay thật đó.', 2: 'Nghiêm khắc có thừa.', 3: 'Chưa hài lòng rồi.',
  4: 'Chưa qua môn của bạn.', 5: 'Tròn điểm, chưa tròn niềm tin.', 6: 'Tạm ổn, chưa xuất sắc.',
  7: 'Ổn áp, được đó.', 8: 'Đáng giới thiệu luôn.', 9: 'Còn thiếu một bước nữa là hoàn hảo.',
  10: 'Hết lời để khen luôn!',
};
// Nhánh "khó tính hơn" theo `above` — % người khác chấm CAO HƠN mình thật sự.
// Đừng dùng 100 − below: nó gộp cả phiếu đồng điểm vào phần "không thấp hơn",
// nên trường mọi lượt đều bằng điểm sẽ hiện "khó tính hơn 100%" trong khi
// không ai chấm cao hơn mình. below và above không thể cùng >= 55 vì tổng hai
// số luôn ≤ 100%, nên thứ tự hai nhánh trên không hoán đổi được.
export const cheer = (score, below, above) => {
  const line = CHEER_LINE[score] || '';
  if (below == null) return line;
  // Tròn 100% nói "hơn mọi người" — "hơn 100% người" nghe vô nghĩa; dưới 100% giữ nguyên câu cũ
  const share = n => (n === 100 ? 'mọi người' : `${n}% người`);
  if (below >= 55) return `${line} Bạn rộng tay hơn ${share(below)} chấm trường này.`;
  if (above >= 55) return `${line} Bạn khó tính hơn ${share(above)} chấm trường này.`;
  return `${line} Điểm của bạn na ná mọi người.`;
};
/** Hoàn tác lượt chấm: trả về điểm cũ, hoặc xoá hẳn nếu trước đó chưa chấm. */
export async function unrate(id, before = null) {
  if (before != null) return rate(id, before);
  const r = await api('/rate', { school: id, score: null });
  delete state.me.ratings[id]; Object.assign(state.byId.get(id), { avg: r.avg, count: r.count });
  dispatchEvent(new CustomEvent('rated', { detail: { id, score: null } })); return r;
}
export async function setHome(id) {
  await api('/home', { school: id }); state.me.home = id; dispatchEvent(new CustomEvent('home', { detail: { id } }));
}
