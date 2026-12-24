// Bảng xếp hạng: Cao nhất / Thấp nhất / Nhiều lượt nhất, lọc vùng – loại – ngành, có ô tìm kiếm.
import { api, h, state, loadBase, crest, schoolLink, scoreMark, fmt, searchSchools } from '../core.js';

const REGIONS = [['', 'Mọi vùng'], ['bac', 'Miền Bắc'], ['trung', 'Miền Trung'], ['nam', 'Miền Nam']];
const TYPES = [['', 'Mọi loại trường'], ['cong', 'Công lập'], ['tu', 'Tư thục']];
const FIELDS = [
  ['', 'Mọi ngành'],
  ['ky-thuat', 'Kỹ thuật – Công nghệ'], ['kinh-te', 'Kinh tế'], ['y-duoc', 'Y – Dược'],
  ['su-pham', 'Sư phạm'], ['nghe-thuat', 'Nghệ thuật'], ['luat-xa-hoi', 'Luật – Xã hội'],
  ['nong-lam', 'Nông – Lâm nghiệp'], ['quan-su-cong-an', 'Quân sự – Công an'], ['da-nganh', 'Đa ngành']];
// Nhãn ngắn gọn — "Điểm xếp hạng: cao nhất" dài quá làm hàng nút quá khổ.
const SORTS = [['top', 'Cao nhất'], ['low', 'Thấp nhất'], ['most', 'Nhiều lượt']];
const SORT_VALUES = SORTS.map(([v]) => v);
// Nhớ vị trí cuộn của trang xếp hạng khi rời đi, khôi phục khi quay lại (bộ lọc đã được
// syncHash ghi vào URL nên back giữ nguyên bộ lọc sẵn; chỉ thiếu vị trí cuộn).
const SCROLL_KEY = 'scroll:#/xep-hang';

export default async function (el, params, query) {
  try { await loadBase(); } catch { /* danh sách trống — phần dưới tự hiện trạng thái trống */ }

  const known = (opts, k) => opts.some(([v]) => v === query.get(k)) ? query.get(k) : ''; // địa chỉ ghi bậy thì bỏ qua
  const sel = {
    sort: SORT_VALUES.includes(query.get('sort')) ? query.get('sort') : 'top',
    region: known(REGIONS, 'region'), type: known(TYPES, 'type'), field: known(FIELDS, 'field'),
  };
  const PROVINCES = [['', 'Mọi tỉnh thành'], ...[...new Set(state.schools.map(s => s.province))].sort((a, b) => a.localeCompare(b, 'vi')).map(p => [p, p])];
  sel.province = known(PROVINCES, 'province');
  let q = (query.get('q') || '').slice(0, 80);
  let items = [];

  const root = h('div', { class: 'p-rankings page' });
  const listBox = h('div', { class: 'sheet stack' });
  el.append(root);

  const syncHash = () => {
    const p = new URLSearchParams({ sort: sel.sort });
    for (const k of ['region', 'province', 'type', 'field']) if (sel[k]) p.set(k, sel[k]);
    if (q.trim()) p.set('q', q.trim());
    // lượt vẽ cũ về muộn (đã rời trang) không được ghi đè địa chỉ của trang mới
    if (el.isConnected) history.replaceState(null, '', `#/xep-hang?${p}`);
    // Nút "Lọc" (điện thoại) hiện số bộ lọc đang bật để biết có gì đang áp dụng
    const n = ['region', 'province', 'type', 'field'].filter(k => sel[k]).length;
    filterBtn.replaceChildren(h('span', {}, n ? `Lọc · ${n}` : 'Lọc'));
  };

  const select = (opts, value, onchange) => {
    const s = h('select', { class: 'input', 'aria-label': 'Bộ lọc', onchange }, opts.map(([v, t]) => h('option', { value: v }, t)));
    s.value = value; return s;
  };

  const tabs = h('div', { class: 'row p-rank-tabs' });
  // dòng gợi ý ngay dưới tab — nói rõ tab nào tính mọi trường, tab nào cần đủ lượt chấm
  const sortHint = h('p', { class: 'muted small p-rank-hint' }, '');
  const paintTabs = () => { for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.dataset.sort === sel.sort)); };
  for (const [v, t] of SORTS) {
    tabs.append(h('button', {
      class: 'btn', type: 'button', 'data-sort': v, 'aria-pressed': 'false',
      onclick: () => { sel.sort = v; paintTabs(); syncHash(); reload(); },
    }, t));
  }

  const search = h('input', {
    class: 'input grow', type: 'search', placeholder: 'Tìm trường…', 'aria-label': 'Tìm trường',
    value: q, oninput: e => { q = e.target.value; syncHash(); paint(); },
  });

  // Chọn vùng thì chỉ còn các tỉnh thuộc vùng đó
  const provinceSel = select([], '', e => { sel.province = e.target.value; syncHash(); reload(); });
  function fillProvinces() {
    const has = p => !p || !sel.region || state.schools.some(s => s.province === p && s.region === sel.region);
    if (!has(sel.province)) sel.province = '';
    provinceSel.replaceChildren(...PROVINCES.filter(([p]) => has(p)).map(([v, t]) => h('option', { value: v }, t)));
    provinceSel.value = sel.province;
  }
  fillProvinces();
  // Điện thoại (≤720px): 4 bộ lọc vùng/tỉnh/loại/ngành gom vào hộp "Bộ lọc" mở bằng nút
  // "Lọc", nhường chỗ cho danh sách ngay màn đầu. Màn rộng selBox là display:contents
  // nên 4 ô vẫn nằm thẳng hàng; ô tìm kiếm luôn ở hàng lọc cho cả hai.
  const selBox = h('div', { class: 'p-rank-selbox' },
    select(REGIONS, sel.region, e => { sel.region = e.target.value; fillProvinces(); syncHash(); reload(); }),
    provinceSel,
    select(TYPES, sel.type, e => { sel.type = e.target.value; syncHash(); reload(); }),
    select(FIELDS, sel.field, e => { sel.field = e.target.value; syncHash(); reload(); }));
  const filterBtn = h('button', { class: 'btn p-rank-filterbtn', type: 'button', 'aria-haspopup': 'dialog' });
  const filters = h('div', { class: 'row p-rank-filters' }, selBox, search, filterBtn);

  // Hộp "Bộ lọc": chỉ chứa 4 ô khi hẹp; đổi ô nào áp dụng ngay, nút "Xong" để đóng.
  const fBody = h('div', { class: 'stack' });
  const fdlg = h('dialog', { id: 'rank-fdlg', 'aria-label': 'Bộ lọc bảng xếp hạng' },
    h('h2', {}, 'Bộ lọc'),
    fBody,
    h('div', { class: 'row' }, h('span', { class: 'grow' }),
      h('button', { class: 'btn primary', type: 'button', onclick: () => closeF() }, 'Xong')));
  document.body.append(fdlg);
  function closeF() {
    if (typeof fdlg.close === 'function' && fdlg.open) fdlg.close();
    else fdlg.removeAttribute('open');
  }
  filterBtn.addEventListener('click', () => {
    if (typeof fdlg.showModal === 'function') fdlg.showModal();
    else fdlg.setAttribute('open', '');
  });
  const mqN = matchMedia('(max-width:720px)');
  function placeFilters() {
    if (mqN.matches) { if (selBox.parentElement !== fBody) fBody.append(selBox); }
    else { if (selBox.parentElement !== filters) filters.insertBefore(selBox, search); if (fdlg.open) closeF(); }
  }
  placeFilters();
  const onMQ = () => { placeFilters(); paint(); }; // đổi bề rộng: giải thích ngắn/dài và chỗ đặt bộ lọc theo
  mqN.addEventListener('change', onMQ);

  // Câu giải thích đổi theo tab — số khoanh đỏ luôn là số quyết định thứ tự của tab đó.
  // Mỗi tab tối đa MỘT câu — giải thích dài đẩy nội dung xuống dưới màn đầu.
  const expl = h('p', { class: 'muted' }, '');
  // Bục 3 trường đầu bảng — điểm nhấn riêng của trang này, nhìn là hiểu không cần đọc
  const podiumBox = h('div', { class: 'p-rank-podium', hidden: true, 'aria-label': 'Ba trường đầu bảng' });

  root.append(
    h('header', { class: 'stack' },
      h('h1', {}, 'Bảng xếp hạng'),
      expl),
    filters, tabs, sortHint, podiumBox, listBox);

  async function reload() {
    listBox.replaceChildren(h('div', { class: 'empty' }, 'Đang tải bảng xếp hạng…'));
    const p = new URLSearchParams({ sort: sel.sort });
    for (const k of ['region', 'province', 'type', 'field']) if (sel[k]) p.set(k, sel[k]);
    try { items = (await api('/rankings?' + p)).items || []; }
    catch (err) { items = []; listBox.replaceChildren(h('div', { class: 'empty' }, err.message || 'Không tải được bảng xếp hạng.')); return; }
    paint();
  }

  function paint() {
    // Điện thoại: một câu ngắn gọn nhất còn ý chính (chú giải khoanh đỏ), màn rộng đầy đủ.
    // Khoanh đỏ là điểm xếp hạng ở MỌI tab — tab "Nhiều lượt" cần nói rõ thứ tự là theo lượt chấm.
    expl.textContent = sel.sort === 'most'
      ? (mqN.matches ? 'Số khoanh đỏ là điểm xếp hạng; bảng này xếp theo số lượt chấm.' : 'Xếp theo số lượt chấm; số khoanh đỏ là điểm xếp hạng.')
      : (mqN.matches ? 'Số khoanh đỏ là điểm xếp hạng.' : 'Số khoanh đỏ là điểm xếp hạng — đã cân bằng theo lượt chấm.');
    const sortLabel = (SORTS.find(([v]) => v === sel.sort) || [])[1] || '';
    sortHint.textContent = sel.sort === 'most'
      ? `"${sortLabel}" tính mọi trường.`
      : `"${sortLabel}" chỉ tính trường đủ 3 lượt chấm.`;
    const hits = q.trim() ? new Set(searchSchools(q).map(s => s.id)) : null;
    const rows = items.filter(it => {
      return !hits || hits.has(it.id);
    });
    // Bục 3 trường đầu (hạng 2 – 1 – 3 để cột giữa cao nhất); dưới 3 trường thì ẩn bục
    const pod3 = rows.slice(0, 3);
    if (pod3.length === 3) {
      const podCard = (it, cls) => {
        const s = state.byId.get(it.id);
        // Khoanh đỏ trên bục = điểm xếp hạng, cùng một số với mọi trang kể cả tab "Nhiều lượt".
        const pts = it.points;
        return h('a', { class: `p-rank-pod ${cls}`, href: s ? `#/truong/${it.id}` : '#/xep-hang',
          'aria-label': `Hạng ${it.rank ?? '?'}: ${s ? s.name : it.id}` },
          h('span', { class: 'p-rank-podnum num' }, it.rank == null ? '–' : fmt(it.rank)),
          s ? crest(s) : h('span', { class: 'crest', 'aria-hidden': 'true', style: { background: 'var(--s0)', color: 'var(--ink)' } }, '?'),
          h('span', { class: 'p-rank-podname' }, s ? s.short : it.id),
          h('span', { class: 'muted small num' }, `${fmt(it.count)} lượt`),
          scoreMark(pts));
      };
      podiumBox.hidden = false;
      podiumBox.replaceChildren(podCard(pod3[1], 'p2'), podCard(pod3[0], 'p1'), podCard(pod3[2], 'p3'));
    } else { podiumBox.hidden = true; podiumBox.replaceChildren(); }
    // Đang lọc, đang tìm hoặc bảng trống thì nêu cả trường chưa đủ lượt, kẻo tưởng web thiếu trường
    const f = ['region', 'province', 'type', 'field'].filter(k => sel[k]), shown = new Set(items.map(x => x.id));
    const waiting = (hits || f.length || !items.length)
      ? (hits ? searchSchools(q) : [...state.schools].sort((a, b) => b.count - a.count)).filter(s => !shown.has(s.id) && f.every(k => s[k] === sel[k])) : [];
    const rest = waiting.length ? [
      h('p', {}, sel.sort === 'most' ? 'Chưa ai chấm, bạn mở hàng nhé:' : 'Chưa đủ 3 lượt chấm để lên hạng:'),
      h('ul', { class: 'list' }, waiting.slice(0, 10).map(s => h('li', { class: 'p-rank-row' }, crest(s), h('span', { class: 'p-rank-name' }, schoolLink(s), h('span', { class: 'muted small' }, `${s.province} · ${fmt(s.count)} lượt`))))),
      waiting.length > 10 ? h('p', { class: 'muted small' }, `Còn ${fmt(waiting.length - 10)} trường nữa, bạn lọc hoặc gõ tên để tìm.`) : null].filter(Boolean) : [];
    if (!rows.length) {
      listBox.replaceChildren(...(rest.length ? rest : [h('div', { class: 'empty' }, 'Không có trường nào khớp. Bạn thử bỏ bớt bộ lọc hoặc gõ ít chữ hơn nhé.')]));
      return;
    }
    const list = h('ul', { class: 'list' });
    for (const it of rows) {
      const s = state.byId.get(it.id);
      // Khoanh đỏ = điểm xếp hạng ở MỌI tab — cùng một số với trang đầu/So sánh/trang trường.
      // Không hiện dòng "trung bình X" — màn đầu không thấy nổi 6 trường.
      list.append(h('li', { class: 'p-rank-row' },
        h('span', { class: 'num p-rank-pos', 'aria-label': `Hạng ${it.rank ?? 'chưa có'}` }, it.rank == null ? '–' : fmt(it.rank)),
        s ? crest(s) : h('span', { class: 'crest', 'aria-hidden': 'true', style: { background: 'var(--s0)', color: 'var(--ink)' } }, '?'),
        h('span', { class: 'p-rank-name' },
          s ? schoolLink(s) : h('span', {}, it.id),
          s ? h('span', { class: 'muted small' }, s.province) : null),
        h('span', { class: 'p-rank-side' },
          h('span', { class: 'muted small num p-rank-meta' }, `${fmt(it.count)} lượt`),
          scoreMark(it.points))));
    }
    // chú thích cuối trang bỏ — dòng gợi ý dưới tab đã nói cùng ý, giữ một chỗ cho dễ tìm
    listBox.replaceChildren(list, ...rest);
  }

  paintTabs();
  syncHash();
  // Quay về trang (nút back/forward) — sau khi vẽ xong danh sách lần đầu thì khôi phục vị
  // trí cuộn lúc rời đi; chỉ khôi phục một lần, đổi bộ lọc sau đó không kéo trang nhảy lên.
  reload().then(() => {
    try {
      const y = sessionStorage.getItem(SCROLL_KEY);
      if (y != null && el.isConnected) { sessionStorage.removeItem(SCROLL_KEY); window.scrollTo(0, Number(y) || 0); }
    } catch { /* sessionStorage không dùng được — cứ để trang ở đầu */ }
  });

  // Router gọi cleanup trước khi phá DOM trang cũ nên lúc này window.scrollY còn là vị trí cũ — ghi lại.
  return () => {
    try { sessionStorage.setItem(SCROLL_KEY, String(Math.round(window.scrollY))); } catch { /* bỏ qua */ }
    mqN.removeEventListener('change', onMQ);
    fdlg.remove(); // hộp bộ lọc dán vào body, rời trang phải gỡ theo
  };
}