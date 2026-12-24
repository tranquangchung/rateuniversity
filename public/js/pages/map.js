// Trang #/ — bản đồ Việt Nam (Leaflet, không tile) + bảng chấm điểm 1–10.
import { state, api, h, crest, scoreMark, scoreColor, schoolLink, toast, schoolPicker, rate, unrate, setHome, fmt, fmtScore, cheer } from '../core.js';

const ISLES = [
  { name: 'Quần đảo Hoàng Sa (Việt Nam)', lat: 16.5, lng: 112.0,
    dots: [[16.66, 111.86], [16.52, 111.97], [16.41, 112.11], [16.58, 112.16], [16.32, 111.96]] },
  { name: 'Quần đảo Trường Sa (Việt Nam)', lat: 9.5, lng: 113.0,
    dots: [[9.62, 112.82], [9.51, 112.94], [9.38, 113.08], [9.57, 113.19], [9.28, 113.0]] },
];

const cssVarCache = new Map();
const cssVar = name => {
  if (!cssVarCache.has(name)) cssVarCache.set(name, getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888');
  return cssVarCache.get(name);
};
// Màu tô chấm: scoreColor() trả var(--sN) — với SVG attribute phải giải ra màu thật.
const scoreFill = sc => sc == null ? cssVar('--s0') : cssVar('--s' + Math.min(10, Math.max(1, Math.round(sc))));

// Rời bản đồ rồi quay lại thì về đúng trường và khung nhìn đang xem.
// Chỉ lưu id + khung nhìn, KHÔNG lưu điểm — điểm có thể đổi trong lúc rời trang
// (một lượt chấm đang gửi về sẽ trở lại sau khi teardown đã lưu last), so điểm sẽ từ chối
// khôi phục và bảng hiện nhầm trường khác.
let last = null;
addEventListener('home', () => { last = null; });

export default async function mapPage(el) {
  const root = h('div', { class: 'p-map' });
  // Màn cảm ứng (chạm nhiều điểm hoặc con trỏ thô) — ưu tiên cuộn TRANG bằng
  // cử chỉ chạm thay vì thao tác bản đồ, và ẩn mẹo bàn phím.
  const isTouch = navigator.maxTouchPoints > 0 || matchMedia('(pointer:coarse)').matches;
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };

  /* ---------- trạng thái ---------- */
  let mode = 'all';
  try { const m = localStorage.getItem('rftt-map-mode'); if (m === 'mine' || m === 'all') mode = m; } catch { /* bỏ qua */ }
  let currentId = null;
  let saving = false;
  let locked = false; // khoá nút điểm một nhịp sau khi chấm, để chạm nhanh không chấm nhầm trường kế
  let cupc = null; // trạng thái Cúp cộng đồng cho thẻ "Cúp hôm nay"
  // stats khai báo Ở ĐÂY — loadLive chạy ngay sau khi dựng DOM mà renderLive
  // đọc stats; khai báo phía dưới là dính TDZ (bài học với markerRadius bên dưới).
  let stats = null, statsSeq = 0;
  let asked = false;
  try { asked = !!localStorage.getItem('rftt-asked'); } catch { /* bỏ qua */ }
  let asking = !asked && !(state.me && (state.me.home || Object.keys(state.me.ratings || {}).length)) && state.schools.length > 0;
  let map = null;
  let schoolLayer = null;
  // Rời trang thì teardown lật dead và nhả map/schoolLayer. Phần còn lại
  // sau await (doRate/undoRate/loadLive) phải dừng ngay khi dead: map.remove() đã xóa
  // _mapPane nên mọi lời gọi tọa độ sau đó ném "_leaflet_pos" và lỗi lộ ra thành toast trần.
  let dead = false;
  let allBounds = null;
  let geoOk = false;
  const history = []; // các trường đã rời tới, để nút Hoàn tác quay lại
  // sau khi chấm xong web tự chuyển sang trường kế tiếp — thẻ hiện nhãn cho biết đây là trường tự chuyển, không phải mình bấm
  let autoNext = false;

  const cur = () => state.byId.get(currentId) || null;
  const myScore = s => (state.me && state.me.ratings ? state.me.ratings[s.id] : undefined) ?? null;
  const scoreOf = s => (mode === 'mine' ? myScore(s) : (s.avg ?? null));
  // Chọn trường từ sớm (đặt sau myScore/order vì chúng bị pickStart gọi) để
  // hàng "chấm một chạm" trong hộp hỏi lần đầu biết mình đang chấm trường nào.
  pickStart();

  /* ---------- bảng chấm điểm (dựng trước, không phụ thuộc Leaflet) ---------- */
  const undoBtn = h('button', { class: 'btn', type: 'button', disabled: true, onclick: undo }, 'Trường trước');
  const skipBtn = h('button', { class: 'btn', type: 'button', onclick: skip }, 'Bỏ qua');
  const randBtn = h('button', { class: 'btn', type: 'button', onclick: randomPick }, 'Ngẫu nhiên');

  const curRow = h('div', { class: 'p-map-cur' });
  const progress = h('div', { class: 'p-map-progress' });
  const scoreGrid = h('div', { class: 'p-map-scores', role: 'group', 'aria-label': 'Chọn điểm từ 1 đến 10' });
  const scoreBtns = [];
  for (let i = 1; i <= 10; i++) {
    const b = h('button', {
      class: 'btn p-map-score', type: 'button', 'data-score': String(i),
      'aria-label': `Chấm ${i} điểm`, 'aria-pressed': 'false', onclick: () => doRate(i),
    }, scoreMark(i));
    scoreBtns.push(b); scoreGrid.append(b);
  }
  // Mẹo bàn phím chỉ dành cho máy có phím — màn cảm ứng KHÔNG render luôn
  // (CSS @media (hover:none),(pointer:coarse) là lớp bảo hiểm thứ hai).
  const hintKeys = isTouch ? null : h('p', { class: 'muted small p-map-keys' }, 'Mẹo: bấm phím 1–9, phím 0 là điểm 10.');
  // Ô bình luận chỉ hiện khi đã đăng nhập (state.me.user có giá trị — SPEC: /rate có
  // comment cần đăng nhập, không thì 401). Chưa đăng nhập: dòng nhỏ dẫn tới /auth/google,
  // chỉ khi server bật loginEnabled.
  const notes = new Map(); // bình luận gõ dở, giữ riêng cho từng trường
  let commentTa = null;
  let commentDetails = null;
  let commentArea = null;
  const meNow = state.me || {};
  if (meNow.user) {
    commentTa = h('textarea', { class: 'input', rows: 3, maxlength: 500, placeholder: 'Cảm nhận của bạn về trường này… (không bắt buộc)' });
    commentTa.addEventListener('input', () => notes.set(currentId, commentTa.value));
    commentDetails = h('details', { class: 'p-map-comment' }, h('summary', {}, 'Viết bình luận'), commentTa, h('p', { class: 'small muted' }, 'Bình luận được đăng cùng lúc bạn bấm điểm.'));
    commentArea = commentDetails;
  } else if (meNow.loginEnabled) {
    commentArea = h('p', { class: 'small muted' },
      h('a', { href: '/auth/google?next=' + encodeURIComponent('#/') }, 'Đăng nhập để bình luận'));
  }
  const actions = h('div', { class: 'row p-map-actions' }, undoBtn, skipBtn, randBtn);
  const doneRow = h('p', { class: 'p-map-done', role: 'status', hidden: true });
  const body = h('div', { class: 'p-map-body', hidden: asking },
    doneRow, h('h2', {}, 'Chấm điểm trường'), curRow, scoreGrid, progress,
    ...(hintKeys ? [hintKeys] : []), commentArea, actions);
  // Chấm được điểm đầu tiên chỉ với MỘT lần chạm — hàng số 1–10 nằm ngay trong
  // hộp hỏi lần đầu; chạm số nào là hết vòng hỏi, điểm của trường đang mời chấm được gửi luôn.
  // Hàng này bắt đầu trung tính ("Chấm trường một chạm") — không tự gán trường.
  // Chưa chọn trường (currentId null) thì hàng số mờ (p-map-quickoff), bấm số sẽ hiện lời
  // nhắc "Chọn trường trước đã" + đưa con trỏ tới ô "Gõ tên trường…".
  // Mạng chậm có cửa sổ "đang lưu trường": vừa bấm chọn trường trong hộp hỏi, setHome
  // còn bay chưa về thì currentId vẫn null. Cờ homePending phân biệt cửa sổ này với
  // "chưa chọn trường": điểm bấm trong lúc đang lưu được XẾP HÀNG (quickQueued),
  // không hiện lời nhắc ngược, không giật tiêu điểm — sự kiện 'home' về là ghi luôn.
  let homePending = false;
  let homePickId = null; // trường đang được lưu — chỉ xả cú bấm xếp hàng khi đúng trường đó về
  let quickQueued = null;
  const quickLabel = h('span', { class: 'muted small' }, 'Chấm trường một chạm');
  const quickHint = h('p', { class: 'small muted p-map-quickhint', role: 'status', hidden: true }, 'Chọn trường trước đã');
  const quickRow = h('div', { class: 'p-map-quick p-map-quickoff' }, quickLabel,
    h('div', { class: 'p-map-quickbtns', role: 'group', 'aria-label': 'Chấm điểm một chạm, từ 1 đến 10' },
      Array.from({ length: 10 }, (_, i) => h('button', {
        class: 'btn p-map-quickbtn', type: 'button', 'aria-label': `Chấm ${i + 1} điểm`,
        onclick: () => {
          if (homePending) { quickQueued = i + 1; return; } // trường đang lưu — xếp hàng cú bấm, 'home' về là ghi
          if (!currentId) {
            quickHint.hidden = false;
            const inp = askPick.querySelector('input');
            if (inp) {
              inp.focus(); // focus tự mở danh sách gợi ý — màn 360px danh sách phủ mất nút
              const ul = askPick.querySelector('.picker-list'); // "Để sau"; gõ chữ hoặc chạm lại ô là danh sách mở lại
              if (ul) { ul.hidden = true; inp.setAttribute('aria-expanded', 'false'); }
            }
            return;
          }
          endAsk(); doRate(i + 1);
        },
      }, String(i + 1)))));
  // Lần đầu vào: hỏi trường trước, để người mới không tưởng web tự gán trường cho mình.
  // Chọn trường trong hộp hỏi chỉ đặt "trường của tôi" + làm mới thẻ chấm
  // (pickedInAsk → onHome) — hộp vẫn mở, không zoom bản đồ: người dùng còn chọn chấm
  // một chạm hay "Để sau". setHome lỗi thì gỡ cờ và toast.
  let pickedInAsk = false;
  const askPick = schoolPicker({
    label: 'Bạn học trường nào?',
    onpick: s => {
      pickedInAsk = true;
      // đặt cờ TRƯỚC khi setHome bay — cú bấm điểm trong lúc chờ được xếp hàng,
      // không bị chốt chặn hiểu nhầm thành "chưa chọn trường".
      homePending = true; homePickId = s.id; quickQueued = null; // đổi trường mới → cú bấm xếp hàng của trường cũ vô hiệu
      setHome(s.id).catch(err => { toast(err.message); pickedInAsk = false; homePending = false; homePickId = null; quickQueued = null; });
    },
  });
  // Câu dẫn khớp với hàng một chạm — chọn trường trước, rồi mới chấm.
  const askBox = h('div', { class: 'stack p-map-ask', hidden: !asking },
    h('h2', {}, 'Bạn học trường nào?'),
    h('p', { class: 'muted small' }, `Sinh viên chấm ${fmt(state.schools.length)} trường đại học từ 1 đến 10 — chọn trường của bạn, rồi chấm một chạm bên dưới.`),
    askPick,
    quickRow,
    quickHint,
    h('button', { class: 'btn', type: 'button', onclick: endAsk }, 'Để sau, cho tôi chấm luôn'));
  const panel = h('aside', { class: 'sheet p-map-panel', 'aria-label': 'Bảng chấm điểm' }, askBox, body);
  function endAsk() {
    if (!asking) return;
    asking = false; askBox.hidden = true; body.hidden = false;
    try { localStorage.setItem('rftt-asked', '1'); } catch { /* bỏ qua */ }
    drawSchools();
  }

  /* ---------- toolbar + chú giải + khung bản đồ ---------- */
  const segAll = h('button', { class: 'btn', type: 'button', 'aria-pressed': String(mode === 'all'), onclick: () => setMode('all') }, 'Mọi người');
  const segMine = h('button', { class: 'btn', type: 'button', 'aria-pressed': String(mode === 'mine'), onclick: () => setMode('mine') }, 'Tôi chấm');
  const search = schoolPicker({
    label: 'Tìm trường trên bản đồ', clear: true,
    onpick: s => choose(s.id, true),
  });
  const toolbar = h('div', { class: 'p-map-toolbar' },
    h('div', { class: 'p-map-seg', role: 'group', 'aria-label': 'Chế độ tô màu bản đồ' }, segAll, segMine),
    h('div', { class: 'p-map-search grow' }, search));

  const noneText = h('span', {}, mode === 'mine' ? 'bạn chưa chấm' : 'chưa có điểm');
  const legend = h('div', { class: 'p-map-legend', 'aria-label': 'Chú giải màu theo điểm trung bình' },
    h('span', { class: 'p-map-lg' }, h('i', { class: 'p-map-sw', style: { background: scoreColor(null) } }), noneText),
    h('span', { class: 'p-map-lg' }, '1', h('span', { class: 'p-map-ramp' }, Array.from({ length: 10 }, (_, i) => h('i', { style: { background: scoreColor(i + 1) } }))), '10 điểm'),
    // Nói rõ số trong chấm là số trường trong cụm ngay trên chú giải — chỉ dựa tooltip khi rê chuột thì cảm ứng không thấy
    h('span', { class: 'p-map-lg' }, h('b', { class: 'p-map-cluster' }, '5'), 'số trong chấm là số trường trong cụm', h('span', { class: 'p-map-more' }, '(viền là điểm trung bình)')),
    h('span', { class: 'p-map-lg' }, h('i', { class: 'p-map-sw p-map-ring-home' }), 'vàng: trường của bạn'),
    h('span', { class: 'p-map-lg' }, h('i', { class: 'p-map-sw p-map-ring-cur' }), 'đỏ: trường đang chấm'));

  const wrap = h('div', { class: 'p-map-canvas' });
  const mapNote = h('p', { class: 'p-map-loading', role: 'status' }, 'Đang tải bản đồ…'); // mạng yếu: khung xanh trống vài giây nhìn như hỏng
  wrap.append(mapNote);
  const mapEl = h('div', { class: 'p-map-leaflet', 'aria-label': 'Bản đồ các trường đại học Việt Nam' });
  wrap.append(mapEl);
  // Cột trái (bảng chuyện đang diễn ra + toolbar + chú giải + bản đồ) và panel chấm điểm
  // là 2 con của lưới 2 cột; trên điện thoại(panel tự nhiên nằm ngay dưới bản đồ).
  // Mở ra thấy ngay chuyện đang diễn ra — bảng live đặt lên đầu, trên cả toolbar.
  const live = h('div', { class: 'p-map-live', 'aria-label': 'Chuyện đang diễn ra' });
  const left = h('div', { class: 'p-map-left' }, h('h1', { class: 'p-map-sr' }, 'Chấm điểm các trường trên bản đồ'), live, toolbar, legend, wrap);
  root.append(left, panel);
  // Nghe NGAY khi dựng xong khung, trước mọi await tải bản đồ: người bấm nhanh (hoặc mạng chậm)
  // chọn trường khi bản đồ chưa về thì sự kiện 'home' vẫn tới, cú bấm điểm xếp hàng không bị quên.
  addEventListener('home', onHome);
  el.replaceChildren(root);
  // Thẻ chấm điểm + bảng live không phụ thuộc Leaflet hay vn-provinces.json —
  // vẽ ngay sau khi chèn DOM, trước lần vẽ đầu tiên. Để tới lúc bản đồ tải xong mới chạy,
  // hai khối này điền chậm, đẩy cả trang xuống dưới (layout shift).
  renderCur(); loadLive();

  if (!window.L) {
    wrap.append(h('div', { class: 'empty' }, 'Thiếu Leaflet — không vẽ được bản đồ, nhưng bạn vẫn chấm điểm được bên dưới.'));
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); removeEventListener('home', onHome); };
  }

  /* ---------- khởi tạo Leaflet ---------- */
  map = L.map(mapEl, {
    zoomControl: false, attributionControl: false,
    zoomSnap: 0.25,
    minZoom: 4, maxZoom: 15,
    center: [16.2, 108.2], zoom: 5,
    maxBounds: [[2, 95], [30, 128]], maxBoundsViscosity: 0.7,
    // Mặc định Leaflet cho lăn chuột ZOOM bản đồ (scrollWheelZoom:!0 trong bundle)
    // nên cuộn trang ngang bản đồ làm đổi khung nhìn — tắt hẳn, lăn chuột chỉ cuộn trang;
    // zoom bằng nút +/- hoặc Ctrl+lăn (viewer thính: kéo-thả chuột vẫn pan được trên máy tính).
    // Màn cảm ứng tắt drag+pinch để vuốt một ngón cuộn được trang (tap vào
    // trường/tỉnh vẫn đăng ký riêng — tap handler độc lập với drag).
    scrollWheelZoom: false,
    dragging: !isTouch,
    touchZoom: !isTouch,
  });
  // Pane riêng cho nhãn tỉnh: trên hình tỉnh (overlayPane 400) nhưng DƯỚI cluster/
  // marker trường (markerPane 600) — zoom vừa nhãn tỉnh hiện mà không đè số cụm
  map.createPane('provpane');
  map.getPane('provpane').style.zIndex = 450;
  mapEl.addEventListener('wheel', e => {
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); map.setZoom(map.getZoom() + (e.deltaY < 0 ? 1 : -1)); }
  }, { passive: false });
  // Màn cảm ứng — một ngón vuốt trên bản đồ là cuộn TRANG (để nguyên native,
  // không preventDefault), HAI ngón kéo/chụm là di chuyển + phóng to/thu bản đồ như quen dùng.
  // Leaflet đã tắt drag/touchZoom ở cấu hình trên nên viết handler hai ngón riêng trên
  // mapEl: ≥2 ngón preventDefault (trang không cuộn, trình duyệt không tự pinch cả trang),
  // mỗi touchmove tính MỘT mục tiêu khung nhìn TUYỆT ĐỐI từ đầu cử chỉ (neo geoA dưới
  // trung điểm 2 ngón, zoom z0 + log2(d/d0) kẹp biên + theo lưới zoomSnap) rồi setView
  // một lần {animate:false}. Không cộng dồn từng bước (panBy + setZoomAround) vì
  // _rawPanBy không cập nhật _center: setView kế tiếp thấy tâm cũ và kéo view ngược lại,
  // hành trình chỉ còn ~1/3. Một ngón di chuyển >8px → hiện chip gợi ý "Dùng hai ngón để
  // di chuyển bản đồ" (không preventDefault nên vẫn cuộn trang + tap chọn trường được).
  // touch-action:pan-y chỉ áp dụng khi cảm ứng — trình duyệt giữ cuộn dọc native,
  // bỏ pinch-zoom native của trang.
  if (isTouch) {
    mapEl.style.touchAction = 'pan-y';
    // hidden từ đầu: chip CHỈ hiện khi người dùng vuốt một ngón (nếu không, chip nằm
    // che bản đồ ngay từ lúc tải trên máy cảm ứng)
    const hint2f = h('div', { class: 'p-map-2f', role: 'status', hidden: true }, 'Dùng hai ngón để di chuyển bản đồ');
    let hintT = 0, g = null, sx = 0, sy = 0;
    mapEl.append(hint2f);
    const mid2f = ps => ({ x: (ps[0].clientX + ps[1].clientX) / 2, y: (ps[0].clientY + ps[1].clientY) / 2 });
    const dist2f = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    mapEl.addEventListener('touchstart', e => {
      if (e.touches.length >= 2) {
        e.preventDefault();
        const r0 = mapEl.getBoundingClientRect();
        const m0 = mid2f(e.touches);
        g = {
          d0: dist2f(e.touches[0], e.touches[1]),
          z0: map.getZoom(),
          geoA: map.containerPointToLatLng(L.point(m0.x - r0.left, m0.y - r0.top)),
        };
      } else { g = null; sx = e.touches[0].clientX; sy = e.touches[0].clientY; }
    }, { passive: false });
    mapEl.addEventListener('touchmove', e => {
      if (e.touches.length >= 2 && g) {
        e.preventDefault();
        const r = mapEl.getBoundingClientRect();
        const m = mid2f(e.touches), d = dist2f(e.touches[0], e.touches[1]);
        // zt tính TUYỆT ĐỐI từ đầu cử chỉ, kẹp [minZoom,maxZoom] + làm tròn theo lưới
        // zoomSnap (setView cũng limit-y vậy; làm tròn trước để toán neo khớp đúng zoom
        // sẽ áp dụng — nếu không, tâm tính cho zt lẻ lại được áp ở zoom khác)
        const snap = map.options.zoomSnap;
        let zt = g.z0 + Math.log2(d / g.d0);
        zt = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), zt));
        if (snap) zt = Math.round(zt / snap) * snap;
        // neo: điểm địa lý geoA (dưới trung điểm 2 ngón lúc bắt đầu) phải đứng lại dưới
        // trung điểm hiện tại. Sau setView: container(A) = P(A,zt) − P(tâm,zt) + half
        //   ⇒ P(tâm mới,zt) = P(geoA,zt) − m + half  (px tuyệt đối từ gốc world;
        //   P(geoA,zt) = P(geoA,z0)·2^(zt−z0) vì Mercator scale tuyến tính theo zoom)
        const half = map.getSize().divideBy(2);
        const pa = map.project(g.geoA, g.z0).multiplyBy(Math.pow(2, zt - g.z0));
        const cLp = pa.subtract(L.point(m.x - r.left, m.y - r.top)).add(half);
        // một lời gọi duy nhất, animate:false → Leaflet chạy _resetView ĐỒNG BỘ
        // (không cộng dồn từng bước — lý do ở đầu khối cảm ứng)
        map.setView(map.unproject(cLp, zt), zt, { animate: false });
        return;
      }
      // một ngón trên bản đồ: người dùng định kéo bản đồ → gợi ý ngắn, nhưng vẫn cho
      // trình duyệt cuộn trang (không preventDefault)
      if (e.touches.length === 1 && !g &&
          Math.hypot(e.touches[0].clientX - sx, e.touches[0].clientY - sy) > 8) {
        hint2f.hidden = false;
        clearTimeout(hintT);
        hintT = later(() => { hint2f.hidden = true; }, 2200); // hẹn giờ có quản: teardown clears qua timers
      }
    }, { passive: false });
    const end2f = () => {
      if (!g) return;
      g = null;
      // panBy không kẹp theo maxBounds — sau cử chỉ hai ngón kéo về lại trong biên
      map.panInsideBounds(map.options.maxBounds, { animate: false });
    };
    mapEl.addEventListener('touchend', end2f);
    mapEl.addEventListener('touchcancel', end2f);
  }
  L.control.attribution({ prefix: false }).addAttribution('Nguồn: <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>, Wikidata, geoBoundaries').addTo(map);
  schoolLayer = L.layerGroup().addTo(map);

  // Nút phóng to/thu nhỏ + nhảy nhanh (phủ trên bản đồ, cùng cấp với leaflet container)
  const zoomBox = h('div', { class: 'p-map-zoombox' },
    h('button', { class: 'btn p-map-zoom', type: 'button', 'aria-label': 'Phóng to', onclick: () => map.zoomIn() }, '+'),
    h('button', { class: 'btn p-map-zoom', type: 'button', 'aria-label': 'Thu nhỏ', onclick: () => map.zoomOut() }, '−'));
  const jumpBtn = (label, fn) => h('button', { class: 'btn p-map-jumpbtn', type: 'button', onclick: fn }, label);
  // Đủ cả 5 vùng trên mọi màn hình, kể cả điện thoại; thêm Miền Tây vì dữ liệu
  // có 12 trường Cần Thơ/Vĩnh Long/Cà Mau…
  const jumps = h('div', { class: 'p-map-jumps', 'aria-label': 'Nhảy nhanh tới vùng' },
    jumpBtn('Hà Nội', () => map.setView([21.0285, 105.8542], 11)),
    jumpBtn('Miền Trung', () => map.setView([16.25, 107.95], 9)),
    jumpBtn('TP.HCM', () => map.setView([10.7769, 106.7009], 11)),
    jumpBtn('Miền Tây', () => map.setView([9.9, 105.7], 8.5)),
    jumpBtn('Cả nước', fitAll));
  wrap.append(zoomBox, jumps);
  // Hàng nút vùng LUÔN phủ trong bản đồ như desktop: ≤720px CSS dồn nó thành một
  // hàng cuộn ngang sát đáy bản đồ, nổi trên dòng ghi nguồn.
  // Chú giải điện thoại thu vào nút "?" góc trái-trên bản đồ: ≤720px legend ẩn mặc định,
  // bấm "?" hiện thành card gọn ngay TRÊN khung bản đồ (dòng in-flow trong cột trái,
  // không phải bảng nổi absolute trong khung — khung overflow:hidden nên bảng nổi dễ
  // bị khung cắt khi chiều cao khung khác với lúc mở).
  const lgBtn = h('button', { class: 'btn p-map-lgbtn', type: 'button', 'aria-label': 'Chú giải màu bản đồ', 'aria-expanded': 'false' }, '?');
  legend.id = 'p-map-legend-pop';
  lgBtn.setAttribute('aria-controls', 'p-map-legend-pop');
  lgBtn.addEventListener('click', () => {
    const open = left.classList.toggle('lg-open');
    lgBtn.setAttribute('aria-expanded', String(open));
  });
  wrap.append(lgBtn);
  const mqNarrow = matchMedia('(max-width:720px)');
  // về màn rộng legend luôn hiện lại mặc định, bỏ trạng thái mở của điện thoại
  const placeLegend = () => {
    if (!mqNarrow.matches) {
      left.classList.remove('lg-open');
      lgBtn.setAttribute('aria-expanded', 'false');
    }
  };
  mqNarrow.addEventListener('change', placeLegend);

  /* ---------- biển, đảo, ranh giới tỉnh ---------- */
  const islePts = ISLES.flatMap(i => [[i.lat, i.lng], ...i.dots]);

  // Khai báo TRƯỚC await — UI bấm được từ lúc dựng DOM, còn await fetch bên dưới
  // dừng mapPage vài giây với mạng chậm; bấm "Để sau"/tìm trường/bật "Tôi chấm"/"Ngẫu nhiên"
  // giữa lúc đó thì endAsk/choose/setMode/randomPick gọi drawSchools, mà const này nằm sau
  // await thì vẫn còn trong TDZ → "Cannot access 'markerRadius' before initialization".
  const markerRadius = z => Math.max(4.5, Math.min(13, 3.5 + (z - 5) * 1.7));

  try {
    const res = await fetch('/data/vn-provinces.json');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const geo = await res.json();
    const gj = L.geoJSON(geo, {
      style: () => ({ color: cssVar('--line'), weight: 1.2, opacity: 1, fillColor: cssVar('--land'), fillOpacity: 1 }),
      onEachFeature: (f, layer) => {
        const name = f && f.properties ? f.properties.name : null;
        if (!name) return;
        layer.bindTooltip(h('span', {}, String(name)), { permanent: true, direction: 'center', className: 'p-map-tip p-map-provtip', pane: 'provpane' });
      },
    }).addTo(map);
    allBounds = gj.getBounds();
    geoOk = true;
  } catch (err) {
    console.warn('Không tải được vn-provinces.json:', err);
  }
  mapNote.remove();
  // quần đảo vẽ SAU hình tỉnh: mạng chậm thì fetch trên về muộn, nhãn đảo vẽ trước
  // sẽ lơ lửng trên mặt biển trống không có đất liền làm mốc
  for (const i of ISLES) {
    for (const d of i.dots) {
      L.circleMarker(d, { radius: 2.4, stroke: false, fillColor: cssVar('--line'), fillOpacity: 1, interactive: false }).addTo(map);
    }
    // Nhãn quần đảo: divIcon rỗng, không dùng ảnh nào (thư mục images/ của Leaflet
    // vendored không có nên icon marker mặc định bị hỏng). Nhãn đặt bên phải
    // cụm chấm, chữ nhỏ xuống 2 dòng (CSS .p-map-isatip).
    const isle = L.marker([i.lat, i.lng], {
      icon: L.divIcon({ className: 'p-map-islept', iconSize: [2, 2], iconAnchor: [1, 1] }),
      interactive: false, keyboard: false,
    })
      .bindTooltip(h('span', {}, i.name), { permanent: true, direction: 'right', offset: [3, -4], className: 'p-map-tip p-map-isatip' })
      .addTo(map);
    map.on('moveend zoomend resize', () => isle.getTooltip().update()); // nhãn có thể lệch khi khung nhìn đổi giữa lúc đang phóng
  }
  if (allBounds) for (const p of islePts) allBounds = allBounds.extend(p);
  else allBounds = L.latLngBounds(islePts);
  // mốc zoom của lần fit = mốc so cho nhãn tỉnh (xem setZoomClass bên dưới)
  let fitZoom = 5, fitPending = true;
  if (geoOk) {
    const mb = allBounds.pad(0.55);
    mb.extend([mb.getNorth(), 122.5]); // cho phép kéo rộng ra biển Đông, hết nhãn quần đảo
    map.setMaxBounds(mb);
    fitAll(false);
  }

  // "Cả nước": khung 8.4..23.4°N — phía đông nới tới 116.5° để vừa nhãn hai quần đảo
  // đặt bên phải. Zoom vẫn do chiều cao khung quyết định nên trên điện thoại/máy rộng
  // đất liền chiếm gần trọn khung như fit đúng khung 102.1..109.5; khung hẹp (máy tính
  // nhỏ) tự lùi một bậc zoom để đủ cả đất liền lẫn nhãn đảo.
  // Nhãn "Quần đảo Trường Sa" (neo bên phải cụm chấm, ≤720px rộng 104px) tràn mép phải
  // ~14px ở khung 360px — màn hẹp nới phía đông thêm 2° (118.5°) đẩy đất liền sang trái,
  // nhãn rơi trọn trong khung.
  function fitAll(animate = true) {
    if (!geoOk) { map.setView([16.2, 108.2], 5); return; }
    const east = mqNarrow.matches ? 118.5 : 116.5;
    // Màn hẹp chừa lề dưới = chiều cao hàng nút vùng (38) + offset
    // bottom của nó (30) + dải ghi nguồn (14) + chừa 16 cho bán kính icon cụm 28px —
    // không thì cụm Cà Mau/Miền Tây nằm sau hàng nút. Desktop giữ nguyên
    // padding [8,8] (hàng nút desktop cao nhỏ, không che cụm nào).
    const pad = mqNarrow.matches
      ? { paddingTopLeft: [8, 8], paddingBottomRight: [8, (jumps.offsetHeight || 38) + 60] }
      : { padding: [8, 8] };
    map.fitBounds(L.latLngBounds([8.4, 102.1], [23.4, east]), { ...pad, animate: animate !== false });
    // fit không hoạt ảnh: zoom đích có ngay; còn lại chờ zoomend bắt mốc
    if (animate === false) { fitPending = false; fitZoom = map.getZoom(); }
    else fitPending = true;
  }

  // Tên tỉnh hiện sau ~2 bậc zoom so với khung cả nước — mốc fit khác nhau giữa
  // khung điện thoại/máy tính nên so tương đối, không so số zoom tuyệt đối
  const setZoomClass = () => root.classList.toggle('p-map-zlab', map.getZoom() >= fitZoom + 2 - 0.01);
  map.on('zoomend', () => {
    if (fitPending) { fitPending = false; fitZoom = map.getZoom(); }
    setZoomClass();
    drawSchools();
  });
  setZoomClass();

  /* ---------- vẽ các trường: chấm màu, cụm, toả tròn ---------- */
  function addSchoolMarker(s, latlng, r) {
    const sc = scoreOf(s);
    const m = L.circleMarker(latlng, {
      radius: r, color: cssVar('--sheet'), weight: 1.5,
      fillColor: scoreFill(sc), fillOpacity: 0.95,
      dashArray: s.approx ? '3 3' : null,
    });
    m.bindTooltip(h('span', {}, `${s.name} — ${sc == null ? (mode === 'mine' ? 'bạn chưa chấm' : 'chưa có điểm') : `${fmtScore(sc)} điểm`}${s.approx ? ' (vị trí gần đúng)' : ''}`),
      map.latLngToContainerPoint(latlng).y < 50
      ? { direction: 'bottom', offset: [0, r + 2], className: 'p-map-tip p-map-schooltip' }
      : { direction: 'top', offset: [0, -r - 2], className: 'p-map-tip p-map-schooltip' });
    m.on('click', () => choose(s.id));
    schoolLayer.addLayer(m);
    const dot = m.getElement();
    if (dot) {
      for (const [k, v] of [['tabindex', '0'], ['role', 'button'], ['aria-label', `Chọn ${s.name} để chấm`], ['data-school', s.id]]) dot.setAttribute(k, v);
      dot.addEventListener('keydown', e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault(); choose(s.id);
        mapEl.querySelector(`[data-school="${s.id}"]`)?.focus({ preventScroll: true }); // chấm được vẽ lại, trả con trỏ về chỗ cũ
      });
    }
    // vòng vàng = trường của bạn; vòng đỏ = trường đang chấm (chú giải giải thích hai vòng)
    if (state.me && state.me.home === s.id) schoolLayer.addLayer(L.circleMarker(latlng, { radius: r + 4, color: '#d9a520', weight: 2.5, fill: false, interactive: false }));
    if (s.id === currentId && !asking) schoolLayer.addLayer(L.circleMarker(latlng, { radius: r + 5, color: cssVar('--red'), weight: 3, fill: false, interactive: false }));
  }

  function drawSchools() {
    if (!map || !schoolLayer) return;
    schoolLayer.clearLayers();
    const z = map.getZoom();
    const r = markerRadius(z);
    const T = 26; // ngưỡng gom cụm theo pixel màn hình
    const pts = [];
    // Chỉ toả tròn khi các trường thật sự trùng chỗ; gần nhau mà phóng to tách được thì để cụm, kẻo chấm văng xa vị trí thật.
    const same = lls => { const q = lls.map(l => map.project(l, 13)); return q.every(a => Math.hypot(a.x - q[0].x, a.y - q[0].y) <= 6); };
    const fan = (its, c) => {
      if (its.length === 1) { addSchoolMarker(its[0].s, L.latLng(its[0].ll), r); return; }
      const R = (r + 1.5) / Math.sin(Math.PI / its.length); // vừa đủ để các chấm không đè lên nhau
      its.forEach((it, i) => {
        const g = (i / its.length) * Math.PI * 2 - Math.PI / 2;
        addSchoolMarker(it.s, map.unproject(L.point(c.x + Math.cos(g) * R, c.y + Math.sin(g) * R), z), r);
      });
    };
    for (const s of state.schools) {
      if (s.lat == null || s.lng == null) continue;
      pts.push({ s, ll: [s.lat, s.lng], p: map.project([s.lat, s.lng], z) });
    }
    const now = asking ? null : cur();
    let top = null; // trường đang chọn vẽ sau cùng để nằm trên mọi chấm khác
    const groups = [];
    for (const it of pts) {
      let hit = null;
      for (const g of groups) if (Math.hypot(g.cx - it.p.x, g.cy - it.p.y) <= T) { hit = g; break; }
      if (hit) {
        hit.items.push(it); hit.sx += it.p.x; hit.sy += it.p.y;
        hit.cx = hit.sx / hit.items.length; hit.cy = hit.sy / hit.items.length;
      } else groups.push({ items: [it], sx: it.p.x, sy: it.p.y, cx: it.p.x, cy: it.p.y });
    }
    for (const g of groups) {
      if (g.items.length === 1) { addSchoolMarker(g.items[0].s, L.latLng(g.items[0].ll), r); continue; }
      if (g.items.length <= 8 && (same(g.items.map(it => it.ll)) || z >= map.getMaxZoom() - 0.01)) {
        // Trùng/sát cùng toạ độ: toả thành vòng tròn nhỏ để chấm nào cũng bấm được
        fan(g.items, { x: g.cx, y: g.cy });
      } else {
        // Trường đang chọn tách khỏi cụm, và cụm né sang bên để không đè lên nó
        const mine = g.items.find(it => it.s === now);
        if (mine) {
          top = mine;
          g.items = g.items.filter(it => it !== mine);
          if (g.items.length === 1) { addSchoolMarker(g.items[0].s, L.latLng(g.items[0].ll), r); continue; }
          const dx = g.cx - mine.p.x, dy = g.cy - mine.p.y, d = Math.hypot(dx, dy), far = r + 22;
          if (d < far) { g.cx = mine.p.x + (d ? dx / d : 0) * far; g.cy = mine.p.y + (d ? dy / d : -1) * far; }
        }
        // Cụm: chấm ghi số trường, bấm vào thì zoom tới
        const icon = L.divIcon({ className: 'p-map-cluster', html: h('span', { class: 'p-map-count' }, String(g.items.length)), iconSize: [28, 28], iconAnchor: [14, 14] });
        const got = g.items.map(it => scoreOf(it.s)).filter(x => x != null); // viền cụm theo điểm trung bình các trường bên trong
        if (got.length) icon.options.html.style.borderColor = scoreFill(got.reduce((a, x) => a + x, 0) / got.length);
        const m = L.marker(map.unproject(L.point(g.cx, g.cy), z), { icon, title: `${g.items.length} trường ở khu vực này`, keyboard: true });
        m.bindTooltip(h('span', {}, `${g.items.length} trường ở khu vực này, bấm để phóng to`), { direction: 'top', offset: [0, -16], className: 'p-map-tip p-map-schooltip' });
        m.on('click', () => map.fitBounds(L.latLngBounds(g.items.map(it => it.ll)), { padding: [50, 50], maxZoom: z + 2 }));
        schoolLayer.addLayer(m);
      }
    }
    if (top) addSchoolMarker(top.s, L.latLng(top.ll), r);
  }

  /* ---------- luồng chấm điểm ---------- */
  // Thứ tự mời chấm: trường mình, cùng tỉnh, cùng miền, rồi tới phần còn lại.
  function order() {
    const me = state.me && state.me.home ? state.byId.get(state.me.home) : null;
    if (!me) return state.schools;
    const near = s => s === me ? 0 : s.province === me.province ? 1 : s.region === me.region ? 2 : 3;
    return [...state.schools].sort((a, b) => near(a) - near(b));
  }
  function firstUnrated(from) {
    const arr = order(), n = arr.length, fromIndex = arr.indexOf(from);
    if (!n) return null;
    for (let k = 1; k < n; k++) {
      const s = arr[(fromIndex + k + n) % n];
      if (myScore(s) == null) return s;
    }
    return null;
  }

  function pickStart() {
    const homeS = state.me && state.me.home ? state.byId.get(state.me.home) : null;
    // Chỉ tự chọn trường khi ĐÃ có "trường của tôi" — mời chấm home trước
    // (nếu chưa chấm), không thì chính nó. Khách mới (chưa home) currentId = null: bản đồ
    // không khoanh đỏ trường nào, thẻ chấm hiện lời mời thay vì một trường bất kỳ.
    let start = homeS ? (order().find(s => myScore(s) == null) || homeS) : null;
    // Khôi phục theo id MỘT MÌNH — điểm lưu lúc teardown có thể cũ (lượt chấm
    // đang gửi về trở lại sau đó), so điểm sẽ từ chối khôi phục và chọn nhầm trường khác.
    if (last && state.byId.has(last.id)) start = state.byId.get(last.id);
    currentId = start ? start.id : null;
  }

  // Người dùng chủ động chọn trường (ô tìm, chấm trên bản đồ, "Trường tôi"): thẻ chấm điểm phải đổi theo ngay.
  function choose(id, zoom = false) {
    if (saving || !state.byId.has(id)) return;
    autoNext = false; // mình chủ động chọn trường này — không còn là "trường tiếp theo"
    endAsk();
    if (currentId && currentId !== id) history.push(currentId);
    const s = state.byId.get(id);
    if (zoom && map) map.setView([s.lat, s.lng], Math.max(map.getZoom(), 11));
    setCurrent(id, false);
  }
  // pickedInAsk = vừa chọn trường trong hộp hỏi lần đầu — chỉ làm mới thẻ
  // chấm (setCurrent, không zoom), hộp vẫn mở; choose() sẽ endAsk + zoom bản đồ, quá
  // tay cho luồng này (người dùng còn có thể bấm "Để sau" hoặc chạm số).
  // Trường vừa lưu về mà có cú bấm điểm xếp hàng trong lúc chờ (homePending) thì
  // ghi luôn cú bấm đó — endAsk trước vì doRate từ chối khi hộp hỏi còn mở.
  function onHome(e) {
    if (!root.isConnected) return; // đã rời trang khi bản đồ còn đang tải
    if (homePending && e.detail.id === homePickId) {
      homePending = false; homePickId = null;
      pickedInAsk = false;
      setCurrent(e.detail.id, false);
      const q = quickQueued; quickQueued = null;
      if (q != null) { endAsk(); doRate(q); }
      return;
    }
    if (e.detail.id && pickedInAsk) { pickedInAsk = false; setCurrent(e.detail.id, false); return; }
    if (e.detail.id) choose(e.detail.id, true); else renderCur();
  }

  // Đưa trường đang chấm vào khung, nhảy thẳng tới chứ không trượt: đang trượt mà bấm +/− thì
  // bản đồ dừng giữa đường, trường nằm ngoài khung. Đang phóng dở thì chờ phóng xong,
  // vì lúc kết thúc Leaflet kéo khung về lại tâm cũ.
  function panToSchool(s) {
    if (!map || !s || s.lat == null || s.lng == null) return;
    if (map._animatingZoom) { map.once('zoomend', () => later(() => { if (s.id === currentId) panToSchool(s); }, 0)); return; }
    if (map.getBounds().pad(-0.08).contains([s.lat, s.lng])) return;
    map.panTo([s.lat, s.lng], { animate: false });
  }

  function setCurrent(id, pan = true) {
    currentId = id;
    if (commentTa) { commentTa.value = notes.get(id) || ''; commentDetails.open = !!commentTa.value; }
    const s = cur();
    if (pan) panToSchool(s);
    renderCur(); drawSchools();
  }

  function setBusy(d) {
    for (const b of scoreBtns) b.disabled = d || locked;
    skipBtn.disabled = d; randBtn.disabled = d;
    undoBtn.disabled = d || history.length === 0;
  }

  function stamp(score) {
    const ov = h('div', { class: 'p-map-stamp', 'aria-hidden': 'true' }, scoreMark(score, 'big'));
    panel.append(ov);
    later(() => ov.remove(), 760);
  }

  async function doRate(score) {
    const s = cur();
    if (!s || saving || locked || asking) return;
    const before = myScore(s);
    saving = locked = true; setBusy(true);
    stamp(score);
    try {
      const cmt = commentTa ? commentTa.value.trim() : '';
      const { post, below, above } = await rate(s.id, score, cmt || undefined);
      if (dead) return; // rời trang lúc POST đang gửi — không vẽ tiếp lên map đã gỡ
      if (post) toast('Đã đăng kèm bình luận của bạn.');
      if (commentTa) { notes.delete(s.id); commentTa.value = ''; commentDetails.open = false; }
      drawSchools();
      // Câu nói vui theo điểm + so với người khác. Nút trong .p-map-done
      // vẫn CHỈ là "Hoàn tác" — các thao tác khác đã nằm ở hàng nút riêng.
      // Chữ đầu bọc trong span để co được trên màn hẹp — text trần với
      // nowrap là flex item không co (min-width:auto), đẩy nút Hoàn tác tràn mép phải.
      doneRow.replaceChildren(h('span', {}, `Đã chấm ${s.short} ${score} điểm.`),
        h('span', { class: 'muted small' }, cheer(score, below, above)),
        h('button', { class: 'btn', type: 'button', onclick: () => undoRate(s.id, before, post) }, 'Hoàn tác'));
      doneRow.hidden = false;
      const next = firstUnrated(s);
      if (next) { autoNext = true; history.push(s.id); setCurrent(next.id); }
      else { autoNext = false; renderCur(); toast(`Bạn đã chấm hết ${fmt(state.schools.length)} trường. Cảm ơn bạn!`); }
      renderLive(); reloadStats();
    } catch (err) { if (!dead) toast(err.message); }
    finally {
      saving = false;
      if (!dead) {
        setBusy(false);
        for (const b of scoreBtns) b.disabled = true;
        later(() => { locked = false; for (const b of scoreBtns) b.disabled = saving; }, 600);
      }
    }
  }

  async function undoRate(id, before, post) {
    if (saving) return;
    saving = true;
    try {
      if (post) await api(`/posts/${post}/delete`, {}).catch(() => {}); // bình luận gửi kèm cũng rút lại
      await unrate(id, before);
      if (dead) return; // rời trang giữa lúc rút điểm — không đụng map/DOM đã gỡ
      doneRow.hidden = true; if (history[history.length - 1] === id) history.pop();
      autoNext = false;
      setCurrent(id); renderLive(); reloadStats();
      toast(before == null ? `Đã bỏ điểm của ${state.byId.get(id).short}.` : `${state.byId.get(id).short} trở lại ${before} điểm.`);
    } catch (err) { if (!dead) toast(err.message); }
    finally {
      saving = false;
      if (!dead) setBusy(false); // hết nhịp khoá sau khi chấm đúng lúc đang rút điểm thì nút vẫn mờ — mở lại ở đây
    }
  }

  function undo() {
    if (!history.length || saving) return;
    autoNext = false;
    setCurrent(history.pop());
  }

  function skip() {
    const s = cur();
    if (!s || saving) return;
    const next = firstUnrated(s);
    if (!next) { toast('Không còn trường chưa chấm nào để chuyển tiếp.'); return; }
    autoNext = false;
    history.push(s.id); setCurrent(next.id);
  }

  function randomPick() {
    if (saving) return;
    const others = state.schools.filter(s => s.id !== currentId);
    if (!others.length) return;
    const pool = others.filter(s => myScore(s) == null);
    const from = pool.length ? pool : others;
    const s = from[Math.floor(Math.random() * from.length)];
    if (cur()) history.push(cur().id);
    autoNext = false;
    setCurrent(s.id);
  }

  // Nhãn "Chấm … một chạm" theo trường đang chọn — chưa chọn: nhãn
  // trung tính + hàng số mờ; có trường: "Chấm <tên tắt> một chạm" + số sáng, và ẩn lời
  // nhắc "Chọn trường trước đã" nếu đang hiện.
  function syncQuick() {
    const s = cur();
    quickRow.classList.toggle('p-map-quickoff', !s);
    if (s) quickLabel.replaceChildren('Chấm ', h('b', {}, s.short), ' một chạm');
    else quickLabel.replaceChildren('Chấm trường một chạm');
    if (s) quickHint.hidden = true;
  }

  function renderCur() {
    const s = cur();
    undoBtn.disabled = history.length === 0;
    if (!s) {
      // Khách mới chưa chọn trường nào — không tự hiện trường nào cả,
      // thay bằng lời mời với ba ngả. Câu "chưa có dữ liệu" chỉ hiện khi thật sự không có trường nào.
      curRow.replaceChildren(state.schools.length
        ? h('div', { class: 'stack p-map-invite' },
          h('p', { class: 'empty' }, 'Bấm một chấm trên bản đồ, gõ tên trường, hoặc để web chọn giúp'),
          h('button', { class: 'btn', type: 'button', onclick: randomPick }, 'Ngẫu nhiên'))
        : h('p', { class: 'empty' }, 'Chưa có trường nào trong dữ liệu — cần file data/universities.json và server đang chạy.'));
      for (const x of [progress, scoreGrid, hintKeys, commentArea, actions]) if (x) x.hidden = true;
      syncQuick();
      return;
    }
    for (const x of [progress, scoreGrid, hintKeys, commentArea, actions]) if (x) x.hidden = false;
    const mine = myScore(s);
    curRow.replaceChildren(crest(s),
      h('div', { class: 'p-map-name', title: s.name },
        autoNext ? h('span', { class: 'p-map-nexttag' }, 'Trường tiếp theo') : null,
        schoolLink(s)),
      // Khoanh đỏ = điểm xếp hạng (cùng số với Xếp hạng/So sánh/trang trường) — một con số mọi trang;
      // chưa lên hạng (<3 lượt) thì chữ xám ghi trung bình kèm nhãn, không trộn hai con số.
      h('div', { class: 'p-map-scorebox' }, scoreMark(s.points),
        h('span', { class: 'muted small' }, s.points != null ? 'điểm xếp hạng' : (s.avg != null ? `chưa lên hạng · trung bình ${fmt(s.avg)}` : 'chưa có điểm')),
        h('span', { class: 'small muted num' }, `${fmt(s.count)} lượt`)),
      h('div', { class: 'p-map-meta small muted' },
        [s.province, s.id === (state.me && state.me.home) ? 'trường của bạn' : null, mine == null ? null : `bạn chấm ${mine}`].filter(Boolean).join(' · ') + ' · ',
        h('a', { class: 'p-map-profile', href: `#/truong/${s.id}` }, 'Xem hồ sơ')));
    for (const b of scoreBtns) b.setAttribute('aria-pressed', String(+b.dataset.score === mine));
    syncQuick(); // nhãn hàng một chạm theo trường đang chấm
    updateProgress();
  }

  function updateProgress() {
    const total = state.schools.length;
    const done = state.schools.filter(s => myScore(s) != null).length;
    const pct = total ? Math.round((done / total) * 100) : 0;
    progress.replaceChildren(
      h('div', { class: 'row' },
        h('span', { class: 'small num' }, `Đã chấm ${fmt(done)}/${fmt(total)}`),
        h('span', { class: 'grow' }),
        mode === 'mine' ? h('span', { class: 'small muted' }, 'bản đồ tô theo điểm của bạn') : null),
      h('div', { class: 'p-map-bar', role: 'progressbar', 'aria-valuenow': String(pct), 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': 'Tiến độ chấm điểm' },
        h('div', { class: 'p-map-barfill', style: { width: pct + '%' } })));
  }

  function setMode(m) {
    mode = m;
    segAll.setAttribute('aria-pressed', String(m === 'all'));
    segMine.setAttribute('aria-pressed', String(m === 'mine'));
    noneText.textContent = m === 'mine' ? 'bạn chưa chấm' : 'chưa có điểm';
    try { localStorage.setItem('rftt-map-mode', m); } catch { /* bỏ qua */ }
    drawSchools();
    if (cur()) renderCur();
  }

  /* ---------- bảng "chuyện đang diễn ra": mở ra thấy ngay, lấy từ dữ liệu thật ---------- */
  function renderLive() {
    const n = state.schools.reduce((a, s) => a + (s.count || 0), 0);
    // Bảng sống lấy points/rank từ /schools (cùng nguồn với Xếp hạng — rankMap trong worker.js) —
    // "dẫn đầu" = hạng 1, "bị chấm thấp" = hạng cuối bảng xếp hạng, không tự sắp theo điểm trung bình thô.
    // rank != null đã bao hàm ngưỡng 3 lượt của server (MIN), không cần lọc count riêng.
    const rl = state.schools.filter(s => s.rank != null && s.points != null).sort((a, b) => a.rank - b.rank);
    const top = rl[0] || null;
    const low = rl.length > 1 ? rl[rl.length - 1] : null;
    const pick = s => () => {
      choose(s.id, true);
      if (matchMedia('(max-width:919px)').matches) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    const schoolCard = (tag, s) => h('button', { class: 'p-map-livecard', type: 'button', onclick: pick(s), 'aria-label': `Chọn ${s.name} để chấm` },
      h('span', { class: 'p-map-livetag' }, tag),
      h('span', { class: 'p-map-livebody' }, crest(s, 'sm'), h('span', { class: 'p-map-livename' }, s.short), scoreMark(s.points)),
      h('span', { class: 'p-map-livesub num' }, `${fmt(s.count)} lượt chấm`));
    const parts = [];
    if (top) parts.push(schoolCard('Đang dẫn đầu', top));
    if (low) parts.push(schoolCard('Đang bị chấm thấp', low));
    // Giữ câu ngắn để không bị cắt giữa chừng trong thẻ — số lượt chấm lẻ
    // đã hiện ở thẻ "Cộng đồng" ngay bên cạnh.
    if (!top) parts.push(h('div', { class: 'p-map-livecard' },
      h('span', { class: 'p-map-livetag' }, 'Bảng sống'),
      h('span', { class: 'p-map-livesub' }, n
        ? 'Chưa trường nào đủ 3 lượt — bạn mở hàng đi!'
        : 'Chưa ai chấm — bạn mở hàng đi!')));
    // Thẻ Cúp hôm nay (thay thẻ Đấu trường đã bỏ) — trận đang mở phiếu gần nhất,
    // ưu tiên trận mình đã bầu; bấm vào sang trang Cúp.
    const cm = cupc && (cupc.todays.find(t => t.mine) || cupc.todays[0]);
    const sa = cm && state.byId.get(cm.a), sb = cm && state.byId.get(cm.b);
    if (sa && sb) parts.push(h('a', { class: 'p-map-livecard', href: '#/cup' },
      h('span', { class: 'p-map-livetag' }, 'Cúp hôm nay'),
      h('span', { class: 'p-map-livebody' }, crest(sa, 'sm'), h('span', { class: 'p-map-livevs' }, 'vs'), crest(sb, 'sm')),
      h('span', { class: 'p-map-livesub' }, cm.mine ? `Phiếu của bạn: ${(cm.mine === 'a' ? sa : sb).short} — chạm để đổi` : `${fmt(cupc.todays.length)} trận đang mở phiếu — vào bầu đi`)));
    else if (cupc) parts.push(h('a', { class: 'p-map-livecard', href: '#/cup' },
      h('span', { class: 'p-map-livetag' }, 'Cúp hôm nay'),
      h('span', { class: 'p-map-livesub' }, 'Vào xem Cúp cộng đồng đang bầu trận gì')));
    parts.push(h('div', { class: 'p-map-livecard' },
      h('span', { class: 'p-map-livetag' }, 'Cộng đồng'),
      h('span', { class: 'p-map-livebody' }, h('span', { class: 'p-map-livenum num' }, fmt(n)), h('span', { class: 'p-map-livesub' }, 'lượt chấm')),
      stats ? h('span', { class: 'p-map-livesub' }, `${fmt(stats.raters)} người chấm · ${fmt(stats.schools)} trường`) : null));
    live.replaceChildren(...parts);
  }
  async function loadLive() {
    renderLive();
    const [d, st] = await Promise.all([api('/cupc').catch(() => null), api('/stats').catch(() => null)]);
    if (dead) return; // số liệu về khi trang đã rời — không renderLive lên DOM đã gỡ
    cupc = d; stats = st;
    renderLive();
  }

  // Người mới chấm lượt đầu thì "N người chấm" cũng phải nhích (#62); chỉ nhận trả lời của lượt gọi cuối.
  async function reloadStats() {
    const seq = ++statsSeq, st = await api('/stats').catch(() => null);
    if (dead || !st || seq !== statsSeq) return;
    stats = st; renderLive();
  }

  /* ---------- bàn phím: 1–9, 0 = 10; không bắt khi đang gõ ---------- */
  function onKey(e) {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    if (document.querySelector('dialog[open]')) return;
    let sc = null;
    if (e.key >= '1' && e.key <= '9') sc = +e.key;
    else if (e.key === '0') sc = 10;
    // Chưa chọn trường (currentId null) thì 1–9, 0 không làm gì.
    if (sc == null || e.repeat || !currentId) return;
    e.preventDefault();
    doRate(sc);
  }

  /* ---------- khởi động trang ---------- */
  // renderCur + loadLive đã chạy ngay sau khi chèn DOM — ở đây chỉ vẽ bản đồ.
  drawSchools();
  document.addEventListener('keydown', onKey);
  map.invalidateSize();
  if (last && last.view && last.id === currentId) map.setView(...last.view, { animate: false });
  later(() => map.invalidateSize(), 80); // đợi font/layout settle

  return () => {
    dead = true; // phần còn lại sau await phải dừng ngay tại đây
    if (!asking && cur()) last = { id: currentId, view: [map.getCenter(), map.getZoom()] };
    document.removeEventListener('keydown', onKey); removeEventListener('home', onHome);
    mqNarrow.removeEventListener('change', placeLegend);
    for (const t of timers) clearTimeout(t);
    timers.clear();
    // đang phóng to dở mà rời trang: Leaflet còn hẹn giờ kết thúc hoạt ảnh trên bản đồ đã gỡ → báo lỗi
    if (map) map._animatingZoom = false;
    try { map.remove(); } catch { /* bỏ qua */ }
    map = schoolLayer = null; // chốt chặn thứ hai: drawSchools/panTo đều kiểm tra !map
  };
}