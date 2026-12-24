// Khung ứng dụng: nạp dữ liệu gốc, định tuyến theo hash, xử lý thanh trên.
// Mỗi trang ở public/js/pages/<tên>.js, export default async (el, params, query) => hàm dọn dẹp (tuỳ chọn).
import { state, loadBase, setHome, schoolPicker, toast, hideToast, h } from './core.js';
import { ANON, meAvatar, maybeAskProfile } from './profile.js';

const app = document.getElementById('app');

const routes = {
  '': { title: 'Bản đồ', nav: '#/', page: './pages/map.js' },
  'xep-hang': { title: 'Xếp hạng', nav: '#/xep-hang', page: './pages/rankings.js' },
  'truong': { title: 'Hồ sơ trường', page: './pages/school.js' },
  'so-sanh': { title: 'So sánh trường', nav: '#/so-sanh', page: './pages/compare.js' },
  'doi-thu': { title: 'Ai yêu, ai ghét trường bạn?', nav: '#/doi-thu', page: './pages/rivals.js' },
  'toi': { title: 'Học bạ của tôi', nav: '#/toi', page: './pages/mystats.js' },
  'cup': { title: 'Cúp cộng đồng', nav: '#/cup', page: './pages/cup.js' },
  'giai': { title: 'Giải sinh viên', nav: '#/giai', page: './pages/giai.js' },
  'tranh-luan': { title: 'Tranh luận', nav: '#/tranh-luan', page: './pages/debate.js' },
  'xay-truong': { title: 'Xây trường', nav: '#/xay-truong', page: './pages/build.js' },
};

let cleanup = null;
let token = 0;
let mount = null; // hộp chứa của lượt vẽ hiện tại — lượt vẽ kế tách nó khỏi tài liệu

function parseHash() {
  const raw = location.hash.replace(/^#/, '');
  const qi = raw.indexOf('?');
  const path = (qi < 0 ? raw : raw.slice(0, qi)).replace(/^\/+/, '');
  const query = new URLSearchParams(qi < 0 ? '' : raw.slice(qi + 1));
  return { segs: path.split('/').filter(Boolean), query };
}

function note(msg, err) {
  const card = h('div', { class: 'sheet empty' },
    h('p', {}, msg),
    err ? h('p', { class: 'muted small' }, String(err.message || err)) : null,
    h('div', { class: 'row', style: { justifyContent: 'center', marginTop: '12px' } },
      h('a', { class: 'btn', href: '#/' }, 'Về bản đồ'),
      h('button', { class: 'btn primary', type: 'button', onclick: () => location.reload() }, 'Tải lại')));
  app.replaceChildren(h('div', { class: 'page' }, card));
}

async function render() {
  const my = ++token;
  if (cleanup) { try { cleanup(); } catch { /* trang cũ tự dọn */ } cleanup = null; }
  // Tách hộp của lượt vẽ trước khỏi tài liệu: lượt cũ đang chờ mạng ở bất kỳ await nào
  // mà tỉnh dậy muộn cũng chỉ vẽ vào hộp đã gỡ — trang hiện tại không bao giờ bị
  // chồng thêm một bản trang cũ. Nếu lượt cũ về muộn kèm hàm dọn, bên dưới vẫn gọi
  // hàm đó để gỡ hẹn giờ, listener của nó.
  if (mount) mount.remove();
  hideToast(); // chuyển trang là tắt thông báo còn sót của trang trước
  const { segs, query } = parseHash();
  const name = segs[0] || '';
  // Link cũ #/dau-truong (Đấu trường đã bỏ) chuyển thẳng sang Cúp — phiếu bầu đã về đó.
  if (name === 'dau-truong') { location.replace('#/cup'); return; }
  const route = Object.prototype.hasOwnProperty.call(routes, name) ? routes[name] : null;

  // Thanh trên và thanh tab dưới cùng hiển thị mục đang mở giống nhau (mỗi breakpoints một thanh hiện).
  for (const a of document.querySelectorAll('.nav a, .p-bar a')) {
    if (route && route.nav && route.nav === a.getAttribute('href')) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  // nav tràn ngang trên điện thoại — tự cuộn tới mục đang mở (block:'nearest'
  // để không kéo dọc trang nếu nav đang thấy được).
  const curNav = document.querySelector('.nav a[aria-current=page]');
  if (curNav) curNav.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  // menu "Thêm": mục con đang mở thì sáng cả nút Thêm
  const navMore = document.getElementById('nav-more');
  if (navMore) navMore.classList.toggle('on', !!navMore.querySelector('a[aria-current=page]'));

  let title = route ? route.title : 'Không tìm thấy trang';
  if (name === 'truong' && segs[1]) { const s = state.byId.get(segs[1]); if (s) title = s.name; }
  document.title = `${title} · Trường Bạn Trường Tôi`;

  if (!route) { note('Không tìm thấy trang bạn muốn vào.'); return; }

  // Mỗi lượt vẽ một hộp RIÊNG: trang mới dựng trong hộp này. Hộp cũ đã bị gỡ từ đầu
  // hàm nên module cũ chờ mạng xong vẫn an toàn khi append vào hộp của mình.
  const box = h('div');
  mount = box;
  box.append(h('div', { class: 'page' }, h('div', { class: 'sheet empty' }, 'Đang tải trang…')));
  app.replaceChildren(box);
  try {
    const mod = await import(route.page);
    if (my !== token) return; // đã chuyển trang trong lúc tải
    if (typeof mod.default !== 'function') throw new Error('Trang không có hàm mặc định.');
    box.replaceChildren();
    const res = await mod.default(box, segs.slice(1), query);
    if (my !== token) { if (typeof res === 'function') { try { res(); } catch { /* bỏ qua */ } } return; }
    if (typeof res === 'function') cleanup = res;
  } catch (err) {
    if (my !== token) return;
    console.error(err);
    note('Trang này chưa tải được — có thể đang được xây dựng song song.', err);
  }
}

/* ---------- Thanh trên: Đăng nhập/biệt danh + "Trường tôi" + Chia sẻ ---------- */

const loginLink = document.getElementById('login-link');
const homeBtn = document.getElementById('home-btn');
const shareBtn = document.getElementById('share-btn');
const dlg = document.getElementById('home-dialog');
// Điện thoại (≤720px): hai nút trên ẩn, thay bằng nút gọn #top-quick mở hộp nhanh.
const quickBtn = document.getElementById('top-quick');
const quickDlg = document.getElementById('quick-dialog');
const quickHomeBtn = document.getElementById('quick-home');
const quickProfile = document.getElementById('quick-profile');

// Chưa đăng nhập → 'Đăng nhập' dẫn tới /auth/google (next về trang đang đứng);
// đã đăng nhập → ảnh đại diện + biệt danh, bấm vào đi tới trang "Tôi" (#/toi).
// Tên dài bị cắt bằng dấu ba chấm (CSS .p-topnick). Chỉ môi trường dev
// (devLogin:true) thì dẫn tới /auth/dev.
function updateLoginLink() {
  if (!loginLink) return;
  const me = state.me || {};
  const nick = me.user && me.user.nick ? String(me.user.nick).trim() : '';
  loginLink.classList.toggle('p-topname', !!me.user);
  if (me.user) {
    loginLink.hidden = false;
    loginLink.href = '#/toi';
    loginLink.title = `Hồ sơ của bạn — ${nick || ANON}`;
    loginLink.replaceChildren(meAvatar(), h('span', { class: 'p-topnick' }, nick || ANON));
  } else if (me.loginEnabled) {
    loginLink.hidden = false;
    loginLink.textContent = 'Đăng nhập';
    loginLink.href = '/auth/google';
    loginLink.title = 'Đăng nhập Google để bình luận và tranh luận';
  } else if (me.devLogin) {
    loginLink.hidden = false;
    loginLink.textContent = 'Đăng nhập';
    loginLink.href = '/auth/dev?name=ban';
    loginLink.title = 'Đăng nhập thử — chỉ dùng ở môi trường phát triển';
  } else {
    loginLink.hidden = true;
  }
  updateQuick();
}

// Nút gọn trên điện thoại: đã đăng nhập → biệt danh + crest, chưa → "Đăng nhập"
// (nếu có đăng nhập) hoặc "Chọn trường"; kèm tên trường ngắn sau dấu · khi đã chọn.
// Màn hẹp (≤480px) CSS ẩn biệt danh + tên trường, chỉ hiện ảnh đại diện và chữ
// "Tôi" (.tq-me) để biệt danh dài không bị cắt cụt trên màn nhỏ.
function updateQuick() {
  if (!quickBtn) return;
  const me = state.me || {};
  const nick = me.user && me.user.nick ? String(me.user.nick).trim() : '';
  const s = me.home ? state.byId.get(me.home) : null;
  quickBtn.replaceChildren();
  if (me.user) quickBtn.append(meAvatar(), h('span', { class: 'p-topnick' }, nick || ANON), h('span', { class: 'tq-me' }, 'Tôi'));
  else quickBtn.textContent = (me.loginEnabled || me.devLogin) ? 'Đăng nhập' : 'Chọn trường';
  if (s) quickBtn.append(h('span', { class: 'tq-short' }, ` · ${s.short} ▾`));
  quickBtn.title = me.user ? `Hồ sơ của bạn — ${nick || ANON}${s ? `, trường ${s.name}` : ''}`
    : s ? `Trường tôi: ${s.name}` : 'Đăng nhập và chọn trường của bạn';
  if (quickProfile) {
    if (me.user) { quickProfile.hidden = false; quickProfile.textContent = 'Hồ sơ của bạn'; quickProfile.href = '#/toi'; }
    else if (me.loginEnabled) { quickProfile.hidden = false; quickProfile.textContent = 'Đăng nhập Google'; quickProfile.href = '/auth/google'; }
    else if (me.devLogin) { quickProfile.hidden = false; quickProfile.textContent = 'Đăng nhập thử'; quickProfile.href = '/auth/dev?name=ban'; }
    else quickProfile.hidden = true;
  }
  if (quickHomeBtn) quickHomeBtn.textContent = s ? `Trường của bạn: ${s.short}` : 'Chọn trường của bạn';
}

function closeQuick() {
  if (typeof quickDlg.close === 'function' && quickDlg.open) quickDlg.close();
  else quickDlg.removeAttribute('open');
}

function updateHomeLabel() {
  const s = state.me && state.me.home ? state.byId.get(state.me.home) : null;
  homeBtn.title = s ? s.name : 'Bạn chưa chọn trường của mình';
  homeBtn.setAttribute('aria-label', s ? `Trường tôi: ${s.short}` : 'Trường tôi: chưa chọn trường');
  // Màn hẹp CSS ẩn phần gọn đầu "Trường tôi: " (.hb-pre) để nút không đẩy mất
  // nút Đăng nhập/Chia sẻ — chữ không bao giờ bị cắt; nghĩa đầy đủ nằm ở aria-label.
  homeBtn.replaceChildren(
    h('span', { class: 'hb-pre' }, s ? 'Trường tôi: ' : ''),
    s ? h('span', {}, s.short, h('span', { class: 'hb-more', 'aria-hidden': 'true' }, ' ▾')) : h('span', {}, 'Chọn trường', h('span', { class: 'hb-pre' }, ' của bạn')));
}

function closeDlg() {
  if (typeof dlg.close === 'function' && dlg.open) dlg.close();
  else dlg.removeAttribute('open');
}

// Mỗi lần mở hộp đều dựng ô chọn MỚI: ô chọn của schoolPicker gắn listener suốt vào
// document, giữ lại bản cũ thì sau khi đóng hộp nó vẫn "nhận thay" trường mình vừa gõ.
function openDlg() {
  const box = document.getElementById('home-picker');
  box.replaceChildren();
  const wrap = schoolPicker({
    label: 'Chọn “Trường tôi”',
    onpick: s => {
      if (!wrap.isConnected) return; // hộp đã đóng và dọn bỏ — bộ nghe cũ không được chọn hộ
      setHome(s.id)
        .then(() => { toast(`Đã chọn ${s.name} làm trường của bạn.`); closeDlg(); })
        .catch(err => toast(err.message));
    },
  });
  box.append(wrap);
  document.getElementById('home-clear').hidden = !state.me.home;
  if (typeof dlg.showModal === 'function') dlg.showModal();
  else dlg.setAttribute('open', '');
  // Nút ✕ đứng trước ô gõ nên trình duyệt mặc định focus ✕ khi mở hộp; chủ động
  // focus ô gõ để danh sách gợi ý mở sẵn theo ngay từ đầu.
  const inp = dlg.querySelector('#home-picker input');
  if (inp) inp.focus();
}

homeBtn.addEventListener('click', openDlg);
document.getElementById('home-close').addEventListener('click', closeDlg);
document.getElementById('home-x').addEventListener('click', closeDlg); // nút ✕ góc trên phải
document.getElementById('home-clear').addEventListener('click', () =>
  setHome(null).then(() => { toast('Đã bỏ chọn trường.'); closeDlg(); }).catch(err => toast(err.message)));
let outside = false; // chỉ đóng khi cả nhấn lẫn nhả đều ở ngoài hộp
dlg.addEventListener('mousedown', e => { const r = dlg.getBoundingClientRect(); outside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; });
dlg.addEventListener('click', e => { if (e.target === dlg && outside) closeDlg(); }); // bấm ra ngoài để đóng
// Esc đóng hộp ngay cả khi danh sách gợi ý đang mở — ô gõ của schoolPicker "nuốt"
// phím Esc để đóng danh sách trước, nên phải nghe ở pha capture để xử lý trước nó.
dlg.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  e.preventDefault(); e.stopImmediatePropagation(); closeDlg();
}, true);
// Đóng hộp là gỡ ô chọn cũ khỏi DOM — listener document còn sót của nó không còn
// "tự nhận" trường trên node đã rời tài liệu (mở hộp sau này dựng ô mới).
dlg.addEventListener('close', () => document.getElementById('home-picker').replaceChildren());

// Hộp nhanh (điện thoại): nút gọn mở hộp gộp chọn trường + đăng nhập/hồ sơ.
if (quickBtn && quickDlg) {
  quickBtn.addEventListener('click', () => {
    updateQuick(); // nhãn theo trạng thái hiện tại lúc mở
    if (typeof quickDlg.showModal === 'function') quickDlg.showModal();
    else quickDlg.setAttribute('open', '');
  });
  quickHomeBtn.addEventListener('click', () => { closeQuick(); openDlg(); });
  // Đóng hộp nhanh trước khi đi: #/toi cùng tài liệu nên hộp còn mở sẽ che trang mới;
  // liên kết /auth/ tải lại trang nên cũng không còn mở.
  quickProfile.addEventListener('click', closeQuick);
  document.getElementById('quick-close').addEventListener('click', closeQuick);
  let qOutside = false;
  quickDlg.addEventListener('mousedown', e => { const r = quickDlg.getBoundingClientRect(); qOutside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; });
  quickDlg.addEventListener('click', e => { if (e.target === quickDlg && qOutside) closeQuick(); });
}

window.addEventListener('home', () => {
  updateHomeLabel();
  updateLoginLink(); // ảnh đại diện trên nút tên theo crest trường mới
  // Trang đang mở phải theo trường mới. Bản đồ, hồ sơ, tranh luận tự lo để không mất chỗ đang xem hay bài đang viết.
  const name = parseHash().segs[0] || '';
  if (name === 'doi-thu') history.replaceState(null, '', '#/doi-thu');
  if (['doi-thu', 'xay-truong'].includes(name)) render();
});
window.addEventListener('nick', updateLoginLink);
// Đăng nhập xong về đúng trang đang đứng
document.addEventListener('click', e => {
  const a = e.target.closest?.('a[href^="/auth/"]'); if (!a) return;
  const u = new URL(a.href); u.searchParams.set('next', location.hash.startsWith('#/') ? location.hash : '#/'); a.href = u.pathname + u.search;
}, true);

/* ---------- Hộp "Thêm" của thanh tab dưới (điện thoại) ---------- */

const moreDlg = document.getElementById('more-dialog');
const moreBtn = document.getElementById('bar-more');
function closeMore() {
  if (typeof moreDlg.close === 'function' && moreDlg.open) moreDlg.close();
  else moreDlg.removeAttribute('open');
}
moreBtn.addEventListener('click', () => {
  if (typeof moreDlg.showModal === 'function') moreDlg.showModal();
  else moreDlg.setAttribute('open', '');
});
document.getElementById('more-close').addEventListener('click', closeMore);
// Bấm một mục trong hộp: đóng rồi để hashchange dẫn trang đi.
for (const a of moreDlg.querySelectorAll('a')) a.addEventListener('click', closeMore);
let moreOutside = false;
moreDlg.addEventListener('mousedown', e => { const r = moreDlg.getBoundingClientRect(); moreOutside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; });
moreDlg.addEventListener('click', e => { if (e.target === moreDlg && moreOutside) closeMore(); });

/* ---------- Menu "Thêm" trên máy tính: đóng khi bấm ra ngoài, Esc hoặc chọn mục ---------- */

const navMore = document.getElementById('nav-more');
if (navMore) {
  const closeNavMore = () => navMore.removeAttribute('open');
  for (const a of navMore.querySelectorAll('.nav-more-pop a')) a.addEventListener('click', closeNavMore);
  document.addEventListener('mousedown', e => { if (navMore.open && !navMore.contains(e.target)) closeNavMore(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && navMore.open) closeNavMore(); });
}

shareBtn.addEventListener('click', async () => {
  const data = {
    title: 'Trường Bạn Trường Tôi',
    text: 'Chấm điểm các trường đại học Việt Nam từ 1 đến 10 trên bản đồ!',
    url: location.href,
  };
  if (navigator.share) {
    try { await navigator.share(data); return; }
    catch (err) { if (err && err.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(location.href);
    toast('Đã sao chép liên kết.');
  } catch {
    toast('Trình duyệt không chia sẻ được — bạn chép địa chỉ trên thanh địa chỉ nhé.');
  }
});

/* ---------- Khởi động ---------- */

async function boot() {
  try {
    await loadBase();
  } catch (err) {
    // Không gọi được API: thử đọc danh sách tĩnh để vẫn xem được bản đồ (chỉ đọc).
    try {
      const res = await fetch('/data/universities.json');
      if (res.ok) {
        const arr = await res.json();
        if (Array.isArray(arr)) { state.schools = arr; state.byId = new Map(arr.map(s => [s.id, s])); }
      }
    } catch { /* im lặng, trang sẽ tự hiện trạng thái trống */ }
    console.warn('Không gọi được API — chạy ở chế độ xem thử.', err);
  }
  updateHomeLabel();
  updateLoginLink();
  // Lần đầu đăng nhập (hoặc tài khoản cũ chưa đặt tên): hỏi cách gọi.
  // Hộp tự mở sau khi trang đầu tiên vẽ xong để không che nội dung đang tải.
  window.addEventListener('hashchange', render);
  await render();
  maybeAskProfile();
}

boot();