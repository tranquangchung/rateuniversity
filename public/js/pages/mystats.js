// Học bạ của tôi: điểm trung bình, histogram, chấm cao/thấp nhất,
// điểm theo vùng, chấm dễ hay khắt khe hơn mọi người, chuỗi ngày hoạt động.
import { api, h, state, loadBase, crest, schoolLink, scoreMark, fmt, fmtScore, toast, schoolLogo } from '../core.js';
import { ANON, meAvatar, openProfileDialog, logout } from '../profile.js';

const REGION_LABEL = { bac: 'Miền Bắc', trung: 'Miền Trung', nam: 'Miền Nam' };

// Tên trường trên thẻ — bỏ tiền tố "Trường Đại học/Đại học/Học viện/Cao đẳng",
// chỉ giữ phần định danh; tên mà sau khi bỏ tiền tố còn rỗng (hiếm) thì giữ tên cũ.
const stripSchoolPrefix = name => {
  const s = String(name || '').trim();
  return s.replace(/^(Trường Đại học|Trường|Đại học|Học viện|Cao đẳng)\s+/i, '').trim() || s;
};

/** Biểu đồ cột điểm 1–10 bằng div thuần (dùng chung kiểu với trang hồ sơ trường). */
function histogram(hist) {
  const max = Math.max(1, ...hist);
  const wrap = h('div', { class: 'p-hist', role: 'img', 'aria-label': 'Phân bố số lượt bạn chấm cho từng mức điểm từ 1 đến 10' });
  hist.forEach((n, i) => {
    const score = i + 1;
    wrap.append(h('div', { class: 'p-hist-col', title: `${fmt(n)} lượt bạn chấm ${score} điểm` },
      h('div', { class: 'p-hist-track' },
        h('div', { class: 'p-hist-bar', style: { height: `${n ? Math.max(3, Math.round((n / max) * 100)) : 0}%`, background: `var(--s${score})` } })),
      h('div', { class: 'p-hist-count num' }, n ? fmt(n) : ''),
      h('div', { class: 'p-hist-score num' }, String(score))));
  });
  return wrap;
}

/**
 * Thẻ hồ sơ nằm trên cùng trang "Tôi". Chưa đăng nhập → thẻ mời đăng nhập.
 * Đã đăng nhập → THẺ HỌC SINH thật: nền màu trường của bạn,
 * crest lớn, nhãn "SINH VIÊN", tên to, dòng thống kê bằng số thật, danh hiệu vui
 * theo cách chấm, nút "Khoe thẻ" xuất ảnh PNG + "Sửa hồ sơ", "Đăng xuất" chỉ là chữ nhỏ.
 */
function profileCard(stats) {
  const me = state.me || {};
  const u = me.user;
  if (!u) {
    const link = me.loginEnabled ? h('a', { class: 'btn primary', href: '/auth/google' }, 'Đăng nhập Google')
      : me.devLogin ? h('a', { class: 'btn primary', href: '/auth/dev?name=ban' }, 'Đăng nhập thử')
      : null;
    return h('div', { class: 'sheet stack p-mystats-invite' },
      h('div', { class: 'row p-mystats-profile' },
        h('span', { class: 'crest p-avatar', 'aria-hidden': 'true', title: 'Chưa đăng nhập' }, '?'),
        h('span', { class: 'stack p-mystats-id' },
          h('strong', {}, 'Đăng nhập chỉ để viết bài tranh luận.'),
          h('span', { class: 'muted small' }, 'Chấm điểm không cần đăng nhập, điểm vẫn được giữ trên trình duyệt này. Web không lưu email; tên hiển thị do bạn tự đặt.'))),
      link ? h('div', { class: 'row p-mystats-cta' }, link) : null);
  }
  const nick = String(u.nick || '').trim() || ANON;
  const school = me.home ? state.byId.get(me.home) : null;
  const bg = school ? school.color : '#2a1f6b'; // chưa chọn trường → tím mực của web
  const logoutBtn = h('button', { class: 'p-idcard-logout', type: 'button' }, 'Đăng xuất');
  logoutBtn.addEventListener('click', () => logout(logoutBtn));
  const showBtn = h('button', { class: 'btn p-idcard-btn', type: 'button' }, 'Khoe thẻ');
  showBtn.addEventListener('click', () => showCard(stats, showBtn));
  const title = funTitle(stats);
  // Hình mờ sau chữ như con dấu trên thẻ sinh viên: có logo trường thì lấy logo đặt bên
  // phải; không có trường thì chữ cái đầu biệt danh đè xuống góc phải dưới — ghim lên góc
  // trên phải thì mép thẻ cắt ngang thân chữ, nhìn như lỗi vẽ.
  const wmSrc = school ? schoolLogo(school) : null;
  const wm = wmSrc
    ? h('img', { class: 'p-idcard-wm p-idcard-wm-logo', src: wmSrc, alt: '', 'aria-hidden': 'true' })
    : h('span', { class: 'p-idcard-wm', 'aria-hidden': 'true' }, [...nick][0].toUpperCase());
  return h('div', { class: 'p-idcard', style: { background: bg, color: inkOn(bg) } },
    wm,
    h('div', { class: 'p-idcard-head' },
      meAvatar('lg p-idcard-crest'), // crest 72px — logo thật nếu trường có
      h('span', { class: 'stack p-idcard-id' },
        h('span', { class: 'p-idcard-kind' }, 'Sinh viên'),
        h('strong', { class: 'p-idcard-nick' }, nick),
        // Tên trên thẻ bỏ tiền tố; nguyên tên đầy đủ vẫn nằm trong title (bấm giữ/chuột trỏ vào)
        h('span', { class: 'p-idcard-school', title: school ? school.name : null }, school ? stripSchoolPrefix(school.name) : 'Chưa chọn trường'))),
    h('p', { class: 'p-idcard-stats' }, statsLine(stats)),
    title ? h('span', { class: 'p-idcard-title' }, title)
      : stats && stats.count > 0 && stats.count < 5 ? h('span', { class: 'p-idcard-soon' }, `Chấm thêm ${5 - stats.count} trường để mở danh hiệu.`) : '',
    h('div', { class: 'p-idcard-row' },
      showBtn,
      h('button', { class: 'btn p-idcard-btn', type: 'button', onclick: () => openProfileDialog(false) }, 'Sửa hồ sơ'),
      h('span', { class: 'grow' }),
      logoutBtn));
}

/* ---------- Danh hiệu vui + dòng thống kê của thẻ ---------- */

// Danh hiệu vui theo cách chấm — chỉ có sau khi chấm ≥5 trường. Xét theo thứ tự, lấy cái khớp đầu tiên:
//   trung bình ≥ 8,5            → "Trái tim nhân hậu"   (chấm toàn điểm cao, yêu trường lắm)
//   trung bình ≤ 4              → "Giám khảo khó tính"  (chấm rất khắt khe)
//   điểm cao nhất − thấp nhất ≥ 8 → "Người chấm thẳng tay" (yêu thương rõ ràng, ghét cũng rõ ràng)
//   trung bình ≥ 6,5            → "Chấm có tình có lý"
//   còn lại                     → "Giữ vững trung dung"
const TITLES = ['Trái tim nhân hậu', 'Giám khảo khó tính', 'Người chấm thẳng tay', 'Chấm có tình có lý', 'Giữ vững trung dung'];
function funTitle(d) {
  if (!d || !d.count || d.count < 5) return null;
  const avg = d.average;
  if (avg >= 8.5) return TITLES[0];
  if (avg <= 4) return TITLES[1];
  const scored = (d.histogram || []).map((n, i) => (n ? i + 1 : 0)).filter(Boolean); // mức điểm đã chấm
  const hi = Math.max(...scored), lo = Math.min(...scored);
  if (hi - lo >= 8) return TITLES[2];
  if (avg >= 6.5) return TITLES[3];
  return TITLES[4];
}

function statsLine(stats) {
  // Không khoe số 0 — chuỗi góp gạch 0 ngày thì bỏ hẳn vế đó khỏi câu.
  if (stats && stats.count) {
    const parts = [`Đã chấm ${fmt(stats.count)} trường`, `tay chấm trung bình ${fmtScore(stats.average)}`];
    if (stats.streak) parts.push(`chuỗi góp gạch ${fmt(stats.streak)} ngày`);
    return parts.join(' · ');
  }
  return 'Bắt đầu chấm trường trên bản đồ — cách chấm và danh hiệu của bạn sẽ hiện lên đây.';
}

/* ---------- Màu chữ tương phản trên nền thẻ (thẻ dùng màu trường bất kỳ) ---------- */

const hexToRgb = hex => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)) : null; };
/** Màu chữ đọc được trên nền `hex`: nền sáng → mực tím đen, nền tối → trắng. */
const inkOn = hex => { const c = hexToRgb(hex); return c && .299 * c[0] + .587 * c[1] + .114 * c[2] > 160 ? '#221f33' : '#fff'; };
const rgba = (hex, a) => { const c = hexToRgb(hex) || [255, 255, 255]; return `rgba(${c[0]},${c[1]},${c[2]},${a})`; };
// decode() thay cho onload: onload có thể chạy trước khi ảnh giải mã xong — lúc đó drawImage
// vẽ ra AIR TRẮNG TRƠN (cờ "completely available" chưa đặt), hộp logo thành ô trống.
const loadImg = async src => { const i = new Image(); i.src = src; try { await i.decode(); } catch { throw new Error('Không tải được ảnh.'); } return i; };

/* ---------- "Khoe thẻ": xuất ảnh PNG 1080×1350 ---------- */

// Ảnh thẻ: màu trường + crest/logo + tên + dòng thống kê ở nửa trên;
// danh hiệu làm chữ to nhất; hai cột "Yêu nhất"/"Chê nhất" (logo lớn, điểm khoanh đỏ);
// chân ảnh: logo web + địa chỉ web chữ to. Không vẽ hình mờ đè lên tên.
async function showCard(stats, btn) {
  if (btn) btn.disabled = true;
  try {
    const blob = await drawCard(stats);
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: 'ho-so-cua-ban.png' });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast('Đã tạo ảnh thẻ — máy sẽ tự tải về nhé.');
  } catch (err) { toast(err.message || 'Không tạo được ảnh thẻ, bạn thử lại nhé.'); }
  finally { if (btn) btn.disabled = false; }
}

function wrapText(x, text, maxW) {
  const lines = []; let line = '';
  const chop = w => { // từ quá dài (biệt danh không khoảng trắng): cắt cứng theo ký tự
    let chunk = '';
    for (const ch of w) { if (chunk && x.measureText(chunk + ch).width > maxW) { lines.push(chunk); chunk = ch; } else chunk += ch; }
    return chunk;
  };
  for (const w0 of String(text).split(/\s+/).filter(Boolean)) {
    let w = w0;
    if (x.measureText(w).width > maxW) { if (line) { lines.push(line); line = ''; } w = chop(w); }
    const t = line ? line + ' ' + w : w;
    if (line && x.measureText(t).width > maxW) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

async function drawCard(stats) {
  const me = state.me || {};
  const nick = String((me.user && me.user.nick) || '').trim() || ANON;
  const school = me.home ? state.byId.get(me.home) : null;
  const bg = school ? school.color : '#2a1f6b';
  const ink = inkOn(bg);
  const W = 1080, H = 1350, CX = 80, CY = 90, CW = 920, CH = 1170, CR = 30;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  try { await document.fonts.ready; } catch { /* font chưa kịp tải: vẫn vẽ bằng font dự phòng */ }

  // Nền giấy ô ly như trang web
  x.fillStyle = '#fdfdff'; x.fillRect(0, 0, W, H);
  x.strokeStyle = '#e3e6f5'; x.lineWidth = 1;
  for (let i = 36; i < W; i += 36) { x.beginPath(); x.moveTo(i + .5, 0); x.lineTo(i + .5, H); x.stroke(); }
  for (let j = 36; j < H; j += 36) { x.beginPath(); x.moveTo(0, j + .5); x.lineTo(W, j + .5); x.stroke(); }

  // Thẻ chính
  x.beginPath(); x.roundRect(CX, CY, CW, CH, CR); x.fillStyle = bg; x.fill();

  // Không vẽ hình mờ chữ trường trên ảnh thẻ — chữ viết tắt mờ đè lên biệt danh, nhìn như vệt lỗi.

  // Crest: logo thật nếu trường có, không thì vòng tròn chữ
  const r = 80, cx = CX + 60 + r, cy = CY + 64 + r;
  let logoImg = null;
  const logoSrc = school ? schoolLogo(school) : null;
  if (logoSrc) { try { logoImg = await loadImg(logoSrc); } catch { logoImg = null; } }
  if (logoImg) {
    x.beginPath(); x.roundRect(cx - r, cy - r, r * 2, r * 2, 18);
    x.fillStyle = '#fff'; x.fill();
    x.strokeStyle = rgba(ink, .3); x.lineWidth = 3; x.stroke();
    const s = Math.min((r * 2 - 24) / logoImg.width, (r * 2 - 24) / logoImg.height);
    x.drawImage(logoImg, cx - logoImg.width * s / 2, cy - logoImg.height * s / 2, logoImg.width * s, logoImg.height * s);
  } else {
    x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2);
    x.fillStyle = rgba(ink, .18); x.fill();
    x.strokeStyle = rgba(ink, .6); x.lineWidth = 5; x.stroke();
    x.fillStyle = ink; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = '800 34px "Be Vietnam Pro", sans-serif';
    x.fillText(school ? school.short.slice(0, 5) : [...nick][0].toUpperCase(), cx, cy + 2);
    x.textBaseline = 'alphabetic';
  }

  const LX = cx + r + 40; // cột chữ bên phải crest
  x.textAlign = 'left'; x.fillStyle = ink;
  x.globalAlpha = .85; x.font = '800 28px "Be Vietnam Pro", sans-serif';
  x.letterSpacing = '8px';
  x.fillText('SINH VIÊN', LX, CY + 96);
  x.letterSpacing = '0px'; x.globalAlpha = 1;
  // Biệt danh to, tự xuống dòng khi quá dài
  const nickMaxW = CX + CW - 60 - LX;
  x.font = '800 72px "Be Vietnam Pro", sans-serif';
  const nickLines = wrapText(x, nick, nickMaxW);
  nickLines.forEach((ln, i) => x.fillText(ln, LX, CY + 190 + i * 80));
  // Đoạn văn: đặt đúng font trước để wrapText đo bằng font đó
  const para = (text, maxW, font, lh, alpha, x0, y0) => {
    x.font = font; x.fillStyle = ink; x.globalAlpha = alpha;
    const lines = wrapText(x, text, maxW);
    lines.forEach((ln, i) => x.fillText(ln, x0, y0 + i * lh));
    x.globalAlpha = 1;
    return y0 + (lines.length - 1) * lh;
  };
  const FW = CW - 120; // chiều rộng chữ toàn thẻ
  // Tên trường bỏ tiền tố, tối đa hai dòng — vẫn quá dài thì thay bằng tên viết tắt
  let schoolName = 'Chưa chọn trường';
  if (school) {
    x.font = '600 36px "Be Vietnam Pro", sans-serif';
    const plain = stripSchoolPrefix(school.name);
    schoolName = wrapText(x, plain, FW).length <= 2 ? plain : (school.short || plain);
  }
  let y = Math.max(CY + 262, CY + 190 + (nickLines.length - 1) * 80 + 62);
  y = para(schoolName, FW, '600 36px "Be Vietnam Pro", sans-serif', 46, .95, CX + 60, y);
  // Chưa chấm trường nào: bỏ dòng stats vì statsLine() chính là lời mời — lời mời sẽ canh
  // giữa thẻ bên dưới, in hai lần cùng một câu sẽ bị lặp.
  const newb = !stats || !stats.count;
  if (!newb) y = para(statsLine(stats), FW, '400 32px "Be Vietnam Pro", sans-serif', 42, .9, CX + 60, y + 74);

  // ----- Nửa dưới thẻ: lấp bằng nội dung đáng xem — danh hiệu là chữ to
  // nhất cả thẻ, rồi hai cột "Yêu nhất" / "Chê nhất" với logo lớn + điểm khoanh đỏ.
  // Người mới chưa chấm trường nào: một lời mời canh giữa khoảng trống.
  if (newb) {
    const gapTop = y + 60, gapBot = CY + CH - 170;
    if (gapBot - gapTop > 240) {
      x.textAlign = 'center'; x.fillStyle = ink; x.globalAlpha = .8;
      x.font = '600 34px "Be Vietnam Pro", sans-serif';
      const lines = wrapText(x, 'Bắt đầu chấm trường trên bản đồ — cách chấm, danh hiệu và những trường bạn yêu thích sẽ hiện lên đây.', FW - 160);
      const mid = (gapTop + gapBot) / 2;
      lines.forEach((ln, i) => x.fillText(ln, CX + CW / 2, mid + (i - (lines.length - 1) / 2) * 48));
      x.globalAlpha = 1; x.textAlign = 'left';
    }
  } else {
    x.textAlign = 'center'; x.fillStyle = ink;
    let ty = y + 80;
    const title = funTitle(stats);
    if (title) {
      x.globalAlpha = .65; x.font = '700 26px "Be Vietnam Pro", sans-serif'; x.letterSpacing = '6px';
      x.fillText('DANH HIỆU CỦA BẠN', CX + CW / 2, ty);
      x.letterSpacing = '0px'; x.globalAlpha = 1;
      x.font = '800 62px "Be Vietnam Pro", sans-serif';
      const tLines = wrapText(x, title, FW - 60);
      tLines.forEach((ln, i) => x.fillText(ln, CX + CW / 2, ty + 64 + i * 70));
    } else {
      x.globalAlpha = .8; x.font = '600 30px "Be Vietnam Pro", sans-serif';
      x.fillText(`Chấm thêm ${5 - stats.count} trường để mở danh hiệu.`, CX + CW / 2, ty + 20);
    }
    // Hai cột yêu nhất / chê nhất — Neo theo đáy thẻ (tránh chân ảnh) để biệt danh dài
    // trường tên dài không đẩy cột đè lên phân cách chân thẻ.
    const colW = CW / 2;
    const cyc = CY + CH - 206; // tâm vòng khoanh đỏ
    const drawCol = async (centerX, label, entry) => {
      const s = entry ? state.byId.get(entry.school) : null;
      let img = null;
      const src = s ? schoolLogo(s) : null;
      if (src) { try { img = await loadImg(src); } catch { img = null; } }
      // tên bỏ tiền tố, tối đa hai dòng; vẫn quá dài thì dùng tên viết tắt — không cắt cụt
      let nLines = [];
      if (entry) {
        const sc = state.byId.get(entry.school);
        const nm = sc ? stripSchoolPrefix(sc.name) : String(entry.school);
        x.font = '700 30px "Be Vietnam Pro", sans-serif';
        nLines = wrapText(x, nm, colW - 60);
        if (nLines.length > 2) nLines = [sc ? (sc.short || nm) : nm];
      }
      const nameBot = cyc - 74; // dòng cuối cùng của tên, căn trên đỉnh vòng khoanh
      const nameTop = nameBot - (nLines.length - 1) * 38;
      const box = 170, boxBot = nameTop - 26, boxY = boxBot - box;
      x.textAlign = 'center'; x.fillStyle = ink;
      x.globalAlpha = .65; x.font = '700 26px "Be Vietnam Pro", sans-serif'; x.letterSpacing = '5px';
      x.fillText(label, centerX, boxY - 26);
      x.letterSpacing = '0px'; x.globalAlpha = 1;
      if (!entry) return;
      x.beginPath(); x.roundRect(centerX - box / 2, boxY, box, box, 24);
      x.fillStyle = '#fff'; x.fill();
      x.strokeStyle = rgba(ink, .22); x.lineWidth = 3; x.stroke();
      if (img) {
        const sc = Math.min((box - 40) / img.width, (box - 40) / img.height);
        x.drawImage(img, centerX - img.width * sc / 2, boxY + box / 2 - img.height * sc / 2, img.width * sc, img.height * sc);
      } else {
        // Không có logo (trường chưa có logo hoặc ảnh tải lỗi): nền màu trường + chữ viết tắt
        // màu tương phản — phải tô nền ô trước, không thì chữ mực sáng trên hộp trắng là vô hình.
        x.beginPath(); x.roundRect(centerX - box / 2, boxY, box, box, 24);
        x.fillStyle = s ? s.color : 'rgba(120,120,140,.4)'; x.fill();
        x.fillStyle = s ? inkOn(s.color) : '#fff'; x.font = '800 64px "Be Vietnam Pro", sans-serif'; x.textBaseline = 'middle';
        x.fillText(s ? s.short.slice(0, 5) : '?', centerX, boxY + box / 2 + 4);
        x.textBaseline = 'alphabetic';
      }
      x.fillStyle = ink; x.font = '700 30px "Be Vietnam Pro", sans-serif';
      nLines.forEach((ln, i) => x.fillText(ln, centerX, nameTop + i * 38));
      x.beginPath(); x.arc(centerX, cyc, 54, 0, Math.PI * 2);
      x.fillStyle = '#c81e34'; x.fill();
      x.fillStyle = '#fff'; x.font = '800 56px "Be Vietnam Pro", sans-serif'; x.textBaseline = 'middle';
      x.fillText(String(entry.score), centerX, cyc + 3);
      x.textBaseline = 'alphabetic';
    };
    await drawCol(CX + colW / 2, 'YÊU NHẤT', (stats.topRated || [])[0]);
    await drawCol(CX + colW * 1.5, 'CHÊ NHẤT', (stats.lowRated || [])[0]);
    x.textAlign = 'left';
  }

  // Chân ảnh: phân cách + logo web + địa chỉ web (URL chính thức của web, không phải host dev)
  x.beginPath(); x.moveTo(CX + 60, CY + CH - 140); x.lineTo(CX + CW - 60, CY + CH - 140);
  x.strokeStyle = rgba(ink, .25); x.lineWidth = 2; x.stroke();
  try {
    const icon = await loadImg('/icon.svg');
    x.drawImage(icon, CX + 60, CY + CH - 112, 76, 76);
  } catch { /* thiếu logo thì bỏ qua, vẫn có địa chỉ web */ }
  // Địa chỉ web chính thức (og:url của trang) — không in host dev localhost ra ảnh chia sẻ.
  // Chữ to nhất có thể để đọc được cả ở ảnh thu nhỏ trên mạng xã hội.
  const site = String((document.querySelector('meta[property="og:url"]') || {}).content || '')
    .replace(/^https?:\/\//, '').replace(/\/.*$/, '') || location.host;
  // Tên miền dài có thể phải nhỏ dần để vừa một hàng — hai dòng sẽ đè lên câu chào chân thẻ.
  let siteFs = 52;
  x.font = `800 ${siteFs}px "Be Vietnam Pro", sans-serif`;
  while (siteFs > 24 && x.measureText(site).width > FW - 160) { siteFs -= 2; x.font = `800 ${siteFs}px "Be Vietnam Pro", sans-serif`; }
  para(site, FW - 160, `800 ${siteFs}px "Be Vietnam Pro", sans-serif`, 56, .95, CX + 160, CY + CH - 72);
  para('Chấm điểm đại học Việt Nam từ 1 đến 10', FW - 160, '400 24px "Be Vietnam Pro", sans-serif', 30, .75, CX + 160, CY + CH - 28);

  const blob = await new Promise(res => cv.toBlob(res, 'image/png'));
  if (!blob) throw new Error('Trình duyệt không xuất được ảnh.');
  return blob;
}

export default async function (el, params, query) {
  try { await loadBase(); } catch { /* danh sách trống — vẫn hiện được học bạ */ }

  const root = h('div', { class: 'p-mystats page' });
  el.append(root);

  // Thẻ hồ sơ luôn ở trên cùng — kể cả khi học bạ tải lỗi hay chưa chấm trường nào.
  const cardBox = h('div', { class: 'stack p-mystats-cardbox' });
  let stats = null; // kết quả /mystats — thẻ học sinh hiện số thật + danh hiệu
  const refreshCard = () => cardBox.replaceChildren(profileCard(stats));
  refreshCard();
  window.addEventListener('nick', refreshCard);
  window.addEventListener('home', refreshCard);
  const cleanup = () => { window.removeEventListener('nick', refreshCard); window.removeEventListener('home', refreshCard); };

  root.append(cardBox, h('div', { class: 'sheet empty' }, 'Đang tải học bạ của bạn…'));

  let d;
  try { d = await api('/mystats'); stats = d; refreshCard(); }
  catch (err) { root.replaceChildren(cardBox, h('div', { class: 'sheet empty' }, err.message || 'Không tải được học bạ.')); return cleanup; }

  const header = h('header', { class: 'stack' },
    h('h1', {}, 'Học bạ của tôi'),
    h('p', { class: 'muted' }, 'Tóm tắt những gì bạn đã chấm và đã chơi.'));

  if (!d.count) {
    root.replaceChildren(cardBox, header,
      h('div', { class: 'sheet empty' },
        h('p', {}, 'Bạn chưa chấm trường nào cả.'),
        h('p', { class: 'muted small' }, 'Vào bản đồ, bấm một trường và chấm từ 1 đến 10 điểm — không cần đăng ký vẫn chấm được.'),
        h('div', { class: 'row p-mystats-cta' }, h('a', { class: 'btn primary', href: '#/' }, 'Chấm điểm ngay'))));
    return cleanup;
  }

  const ratedRow = (x) => {
    const s = state.byId.get(x.school);
    return h('li', { class: 'p-mystats-row' },
      s ? crest(s) : null,
      h('span', { class: 'p-mystats-name' }, s ? schoolLink(s) : h('span', { class: 'muted' }, x.school)),
      scoreMark(x.score));
  };
  const ratedList = (arr, emptyMsg) => (arr && arr.length)
    ? h('ul', { class: 'list' }, arr.map(ratedRow))
    : h('div', { class: 'empty' }, emptyMsg);

  // ----- Điểm theo vùng -----
  const regionRows = (d.byRegion || []).map(r => h('li', { class: 'p-mystats-row' },
    h('span', { class: 'p-mystats-name' }, REGION_LABEL[r.region] || r.region),
    h('span', { class: 'p-mystats-side' },
      h('span', { class: 'muted small num' }, `${fmt(r.count)} lượt`),
      scoreMark(r.avg))));

  // ----- Dễ hay khắt khe -----
  let harshBody;
  if (d.harsh && d.harsh.mine != null && d.harsh.crowd != null) {
    const diff = d.harsh.mine - d.harsh.crowd;
    const verdict = diff > 0.15 ? 'Bạn chấm dễ hơn mặt bằng chung' : diff < -0.15 ? 'Bạn chấm khắt khe hơn mọi người' : 'Bạn chấm na ná mọi người';
    harshBody = h('div', { class: 'stack' },
      h('p', {}, verdict + '.'),
      h('p', { class: 'row p-mystats-harsh-vals' },
        h('span', { class: 'stack', style: { gap: '2px', justifyItems: 'center' } }, scoreMark(d.harsh.mine), h('span', { class: 'muted small' }, 'điểm của bạn')),
        h('span', { class: 'stack', style: { gap: '2px', justifyItems: 'center' } }, scoreMark(d.harsh.crowd), h('span', { class: 'muted small' }, 'mọi người'))));
  } else {
    harshBody = h('p', { class: 'muted' }, 'Chưa so được — cần thêm lượt chấm từ bạn và từ mọi người đã.');
  }

  // ----- Hoạt động -----
  const statTile = (label, value) => h('div', { class: 'p-mystats-tile' },
    h('span', { class: 'num p-mystats-tile-num' }, fmt(value || 0)),
    h('span', { class: 'muted small' }, label));
  // Không khoe số 0 — ô nào bằng 0 thì ẩn; cả bốn ô đều 0 thì thay bằng lời mời.
  // số bài tranh luận chỉ hiện khi đang đăng nhập — khách (vừa đăng xuất) không thấy số bài của người trước
  const tileData = [['Chuỗi ngày góp gạch', d.streak], ['Trận đấu đã tham gia', d.battles],
    ['Viên gạch đã góp', d.bricks],
    ...(state.me && state.me.user ? [['Bài tranh luận đã viết', d.posts]] : [])].filter(([, v]) => v);
  const tilesBox = tileData.length
    ? h('div', { class: 'stack p-mystats-tiles' }, tileData.map(([label, v]) => statTile(label, v)))
    : h('div', { class: 'stack p-mystats-tiles' },
        h('p', { class: 'muted small' }, 'Bạn đã chấm điểm — giờ góp một viên gạch xây trường của bạn nhé.'),
        h('div', { class: 'row' }, h('a', { class: 'btn primary', href: '#/xay-truong' }, 'Góp viên gạch đầu tiên')));

  root.replaceChildren(cardBox, header,
    h('div', { class: 'sheet p-mystats-summary' },
      scoreMark(d.average, 'big'),
      h('div', {},
        h('p', {}, `Điểm trung bình của bạn: `, h('b', { class: 'num' }, d.average == null ? '–' : d.average.toFixed(1).replace('.', ','))),
        h('p', { class: 'muted small num' }, `Đã chấm ${fmt(d.count)} trường`)),
      tilesBox),
    h('div', { class: 'sheet stack' },
      h('h2', {}, 'Bạn chấm điểm thế nào?'),
      histogram(d.histogram || []),
      h('p', { class: 'muted small' }, 'Mỗi cột là số trường bạn đã chấm ở mức điểm đó.')),
    d.count > 1 ? h('details', { class: 'sheet p-mystats-all' }, h('summary', {}, `Xem cả ${fmt(d.count)} trường bạn đã chấm`),
      ratedList(Object.entries(state.me.ratings).map(([school, score]) => ({ school, score })).sort((a, b) => b.score - a.score), '')) : '',
    h('div', { class: 'cols' },
      h('div', { class: 'sheet stack' }, h('h2', {}, 'Trường bạn chấm cao nhất'), ratedList(d.topRated, 'Chưa có gì ở đây cả.')),
      h('div', { class: 'sheet stack' }, h('h2', {}, 'Trường bạn chấm thấp nhất'), ratedList(d.lowRated, 'Chấm thêm vài trường nữa để so được cao thấp nhé.'))),
    h('div', { class: 'cols' },
      h('div', { class: 'sheet stack' },
        h('h2', {}, 'Điểm bạn chấm theo vùng'),
        regionRows.length ? h('ul', { class: 'list' }, regionRows) : h('div', { class: 'empty' }, 'Chưa chấm trường nào theo vùng cả.')),
      h('div', { class: 'sheet stack' },
        h('h2', {}, 'Bạn dễ hay khắt khe?'),
        h('p', { class: 'muted small' }, d.harsh && d.harsh.count ? `Chỉ so ở ${fmt(d.harsh.count)} trường đã có cả bạn và người khác chấm, nên có thể khác điểm trung bình phía trên.` : 'So điểm bạn chấm với điểm người khác chấm cho cùng trường.'),
        harshBody)));
  return cleanup;
}