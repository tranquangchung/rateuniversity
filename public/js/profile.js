// Hồ sơ cá nhân: biệt danh + ảnh đại diện + hộp "Chào bạn!" lần đầu và "Sửa hồ sơ".
// Tên hiển thị "Sinh viên giấu tên" và quy tắc nhận diện tên cũ do server quyết định (xem src/worker.js);
// phía client chỉ hiển thị đúng những gì /api/me và /api/posts trả về.
import { state, api, h, crest, schoolPicker, toast, act, setHome } from './core.js';

export const ANON = 'Sinh viên giấu tên';
const SKIP_KEY = 'ho-so-bo-qua';

/**
 * Đọc rồi xoá cookie tạm "goi_y_ten" (tên xin từ Google, chỉ sống 10 phút).
 * Trả về tên gợi ý để điền sẵn ô biệt danh, hoặc '' nếu không có.
 */
function takeSuggestion() {
  let v = '';
  for (const c of (document.cookie || '').split(';')) {
    const i = c.indexOf('=');
    if (i < 0) continue;
    if (c.slice(0, i).trim() === 'goi_y_ten') {
      v = c.slice(i + 1).trim();
      break;
    }
  }
  if (v) {
    document.cookie = 'goi_y_ten=; Path=/; Max-Age=0; SameSite=Lax';
    try { v = decodeURIComponent(v); } catch { /* giá trị lỗi: coi như không có */ }
  }
  return [...v].slice(0, 20).join('');
}

/** Ảnh đại diện: crest trường đã chọn; chưa chọn trường thì chữ cái đầu của biệt danh. */
export function personAvatar(p, cls = '') {
  const s = p && p.home ? state.byId.get(p.home) : null;
  if (s) return crest(s, cls);
  const nick = (p && p.nick ? String(p.nick).trim() : '') || ANON;
  return h('span', { class: `crest p-avatar ${cls}`.trim(), 'aria-hidden': 'true', title: nick }, [...nick][0].toUpperCase());
}

/** Ảnh đại diện của chính mình (dùng ở thanh trên và thẻ hồ sơ). */
export const meAvatar = cls => personAvatar({ home: state.me && state.me.home, nick: state.me && state.me.user && state.me.user.nick }, cls);

/** Đăng xuất: giữ điểm đã chấm, chỉ xoá phiên đăng nhập trên trình duyệt này. */
export function logout(btn) {
  return act(async () => {
    if (!confirm('Đăng xuất? Điểm bạn đã chấm vẫn được giữ trên trình duyệt này. Khi muốn viết bài, bạn đăng nhập lại.')) return;
    const res = await fetch('/auth/logout', { method: 'POST' }); // không nằm dưới /api
    if (!res.ok) throw new Error('Đăng xuất chưa được, bạn thử lại nhé.');
    location.reload();
  })({ currentTarget: btn });
}

/**
 * Hộp hồ sơ. setup=true: lần đầu sau đăng nhập — "Chào bạn! Mọi người gọi bạn là gì?" kèm "Để sau";
 * setup=false: sửa hồ sơ — điền sẵn biệt danh đang dùng. Trường chọn sẵn theo "Trường tôi" hiện tại.
 * Trả về hàm đóng hộp thoại.
 */
export function openProfileDialog(setup) {
  const user = (state.me && state.me.user) || null;
  const dlg = h('dialog', { id: 'profile-dialog', 'aria-labelledby': 'profile-dialog-title' });
  let school = state.me && state.me.home ? state.byId.get(state.me.home) || null : null;
  let picked = false; // người dùng vừa chủ động chọn trường trong hộp này
  const close = () => { if (dlg.open) dlg.close(); dlg.remove(); };

  // Tiêu đề không kèm emoji — font hệ thống không có glyph, sẽ vẽ thành ô vuông.
  const title = h('h2', { id: 'profile-dialog-title' }, setup ? 'Chào bạn! Mọi người gọi bạn là gì?' : 'Sửa hồ sơ');
  const nick = h('input', { class: 'input', id: 'profile-nick', maxlength: 20, placeholder: 'Biệt danh của bạn (2–20 ký tự)', 'aria-label': 'Biệt danh', autocomplete: 'off' });
  // Lần đầu: điền sẵn tên từ Google (cookie tạm 10 phút, đọc xong xoá). Sửa: điền biệt danh đang dùng,
  // còn "tên cũ" dạng mã (server trả ANON) thì để trống — không hiện mã ra ngoài.
  const suggest = setup ? takeSuggestion() : '';
  nick.value = setup ? suggest : (user && user.named ? user.nick : '');
  // Một câu giới thiệu duy nhất — nhiều đoạn giải thích dài sẽ khiến hộp rối mắt.
  const blurb = suggest
    ? h('p', { class: 'muted small' }, 'Điền sẵn theo tên bạn đăng nhập — sửa thoải mái, mọi người sẽ thấy tên này bên cạnh bài viết của bạn.')
    : setup ? h('p', { class: 'muted small' }, 'Mọi người sẽ thấy tên này bên cạnh bài viết của bạn — muốn đổi sau cũng được.')
      : h('p', { class: 'muted small' }, 'Đổi tên hiển thị của bạn — bài viết cũ sẽ hiện tên mới.');

  // Xem trước lớn nằm TRÊN CÙNG, đổi ngay khi gõ hoặc chọn trường.
  const avatarBox = h('span');
  const prevNick = h('strong', {});
  const prevSchool = h('span', { class: 'small muted' });
  const preview = h('div', { class: 'row p-profile-preview', 'aria-label': 'Xem trước hồ sơ' }, avatarBox,
    h('span', { class: 'stack p-profile-prevtext' }, prevNick, prevSchool));
  const paint = () => {
    avatarBox.replaceChildren(personAvatar({ home: school ? school.id : null, nick: nick.value.trim() || ANON }, 'lg'));
    prevNick.textContent = nick.value.trim() || ANON;
    prevSchool.textContent = school ? school.name : 'Chưa chọn trường';
    preview.style.background = school ? `color-mix(in srgb, ${school.color} 10%, #fff)` : '';
  };

  const picker = schoolPicker({
    // clear:false — chọn xong ô hiện "TRƯỜNG NGẮN · tên đầy đủ" của trường đã chọn.
    value: school ? school.id : null, label: 'Trường của bạn', clear: false,
    onpick: s => { school = s; picked = true; paint(); },
  });

  const err = h('p', { class: 'small p-profile-err', role: 'alert', hidden: true });
  const showErr = m => { err.textContent = m; err.hidden = !m; };
  nick.addEventListener('input', () => { showErr(''); paint(); });

  const done = h('button', { class: 'btn primary', type: 'button' }, 'Xong');
  done.addEventListener('click', act(async () => {
    const n = nick.value.trim();
    if ([...n].length < 2) { showErr('Biệt danh cần từ 2 đến 20 ký tự nhé.'); nick.focus(); return; }
    await api('/nick', { nick: n });
    state.me = await api('/me'); // server quyết định tên hiển thị (tên cũ dạng mã → ANON)
    if (picked && school && school.id !== state.me.home) await setHome(school.id);
    dispatchEvent(new Event('nick'));
    close();
    toast(setup ? 'Chào ' + n + '! Hồ sơ của bạn đã xong.' : 'Đã cập nhật hồ sơ.');
  }));
  const row = h('div', { class: 'row' });
  if (setup) row.append(h('button', {
    class: 'btn', type: 'button',
    onclick: () => { try { sessionStorage.setItem(SKIP_KEY, '1'); } catch { /* trình duyệt chặn storage: bỏ qua */ } close(); },
  }, 'Để sau'));
  row.append(h('span', { class: 'grow' }), done);

  // Thứ tự: tiêu đề → một câu giới thiệu → thẻ xem trước lớn → biệt danh → trường → lỗi → nút.
  dlg.append(title, blurb, preview,
    h('div', { class: 'stack' }, h('label', { class: 'p-field-label', for: 'profile-nick' }, 'Biệt danh'), nick),
    h('div', { class: 'stack' }, h('span', { class: 'p-field-label' }, 'Trường của bạn (không bắt buộc)'), picker),
    err, row);

  let outside = false; // chỉ đóng khi cả nhấn lẫn nhả đều ở ngoài hộp (giống hộp "Trường tôi")
  dlg.addEventListener('mousedown', e => { const r = dlg.getBoundingClientRect(); outside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; });
  dlg.addEventListener('click', e => { if (e.target === dlg && outside) close(); });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
  paint();
  nick.focus();
  return close;
}

/**
 * Gọi sau khi biết trạng thái đăng nhập: tài khoản chưa đặt tên (lần đầu, hoặc tên cũ
 * dạng mã "Bạn xxxxx") thì hiện hộp hỏi. Đã bấm "Để sau" rồi thì phiên này im lặng.
 */
export function maybeAskProfile() {
  const u = state.me && state.me.user;
  if (!u || u.named) return;
  let skip = false;
  try { skip = sessionStorage.getItem(SKIP_KEY) === '1'; } catch { /* bỏ qua */ }
  if (skip) return;
  openProfileDialog(true);
}