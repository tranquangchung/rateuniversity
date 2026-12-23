// Đồng minh và đối thủ: ai yêu trường này, ai chê trường này,
// người của trường này yêu/chê ai, và quan hệ hai chiều.
// Tiêu đề ngắn, giải thích một dòng; thiếu dữ liệu gộp MỘT khung có nút rủ bạn cùng trường chấm.
// Nút chia sẻ đặt ngay dưới "Đang xem" để màn 360x740 thấy được mà không cần cuộn;
// mỗi khung một câu đời thường, luật chung chỉ nói MỘT lần ở cuối.
import { api, h, state, loadBase, crest, schoolLink, scoreMark, fmt, schoolPicker } from '../core.js';
import { shareRow } from '../shareui.js'; // nút chia sẻ Facebook + "Chia sẻ khác"

const WEAK_N = 10; // dưới 10 lượt chấm điểm còn dao động mạnh — tô mờ điểm + nhắc "chưa đủ người chấm"

export default async function (el, params, query) {
  try { await loadBase(); } catch { /* danh sách trống — phần dưới tự hiện trạng thái trống */ }

  let cur = query.get('t') || state.me.home || null;

  const root = h('div', { class: 'p-rivals page' });
  const listBox = h('div', { class: 'stack' });
  el.append(root);

  const picker = schoolPicker({
    value: cur, label: 'Chọn trường',
    onpick: s => { cur = s.id; sync(); },
  });
  const pickerInput = picker.querySelector('input');

  root.append(
    h('header', { class: 'stack' },
      // tiêu đề hỏi ngay điều người xem muốn biết, giải thích một dòng
      h('h1', {}, 'Ai yêu, ai ghét trường bạn?'),
      h('p', { class: 'muted' }, 'Chọn trường để xem ai chấm cao, ai chấm thấp — và ngược lại.')),
    h('div', { class: 'sheet' }, picker),
    listBox);

  function sync() {
    if (cur && el.isConnected) history.replaceState(null, '', `#/doi-thu?t=${encodeURIComponent(cur)}`);
    load();
  }

  const shortOf = s => (s && s.short) || 'trường này';
  // bỏ tiền tố chung để tiêu đề gọi tên tự nhiên —
  // "Trường Đại học Y Hà Nội" → "Y Hà Nội" (dữ liệu chỉ có 3 kiểu tiền tố này)
  const plainName = s => String(s || '').replace(/^(Trường Đại học|Đại học|Học viện)\s+/, '');

  function entryRow(x) {
    const s = state.byId.get(x.school);
    // dưới 10 lượt thì điểm mờ đi, số lượt hiện rõ — ít lượt không được nhìn như kết luận
    const weak = x.count < WEAK_N;
    return h('li', { class: 'p-riv-row' },
      s ? crest(s) : null,
      h('span', { class: 'p-riv-name' }, s ? schoolLink(s) : h('span', { class: 'muted' }, x.school)),
      h('span', { class: 'p-riv-side' },
        h('span', { class: 'num p-riv-count' }, `${fmt(x.count)} lượt`),
        scoreMark(x.avg, weak ? 'weak' : '')),
      weak ? h('span', { class: 'muted small p-riv-weak' }, `chưa đủ người chấm (dưới ${WEAK_N} lượt) — điểm còn dao động mạnh`) : null);
  }

  function mutualRow(m) {
    const sX = state.byId.get(m.school);
    const sCur = state.byId.get(cur);
    return h('li', { class: 'p-riv-row' },
      sX ? crest(sX) : null,
      h('span', { class: 'p-riv-name' }, sX ? schoolLink(sX) : h('span', { class: 'muted' }, m.school)),
      h('span', { class: 'p-riv-pair' },
        h('span', { class: 'p-riv-pair-cell' }, scoreMark(m.given), h('span', { class: 'muted small' }, `người ${shortOf(sCur)} chấm`)),
        h('span', { class: 'p-riv-pair-cell' }, scoreMark(m.received), h('span', { class: 'muted small' }, `người ${shortOf(sX)} chấm`))));
  }

  function listSheet(title, sub, arr, renderItem, emptyMsg) {
    return h('div', { class: 'sheet stack' },
      h('h2', {}, title),
      sub ? h('p', { class: 'muted small' }, sub) : null,
      arr && arr.length
        ? h('ul', { class: 'list' }, arr.map(renderItem))
        : h('div', { class: 'empty' }, emptyMsg));
  }

  async function load() {
    if (!cur) {
      // thay khung trống bằng 4 nút logo trường nhiều lượt chấm — bấm một chạm là xem
      const top = [...state.schools].sort((x, y) => (y.count || 0) - (x.count || 0)).slice(0, 4);
      listBox.replaceChildren(h('div', { class: 'sheet stack p-riv-quick' },
        h('p', { class: 'muted' }, 'Chọn hoặc gõ tên trường ở ô phía trên, hoặc bấm nhanh một trường nhiều lượt chấm:'),
        h('div', { class: 'row p-riv-quick-row' }, top.map(s => h('button', {
          class: 'btn p-riv-quick-btn', type: 'button', title: s.name,
          onclick: () => { cur = s.id; pickerInput.value = s.short; sync(); },
        }, crest(s), h('span', {}, s.short))))));
      return;
    }
    listBox.replaceChildren(h('div', { class: 'sheet empty' }, 'Đang tải dữ liệu chấm điểm…'));
    let d;
    try { d = await api('/rivals?school=' + encodeURIComponent(cur)); }
    catch {
      // Lỗi mạng thì err.message là chữ tiếng Anh thô của trình duyệt ("Failed to fetch")
      // — không đưa lỗi JS thô ra màn hình, luôn hiện chữ tiếng Việt cố định.
      listBox.replaceChildren(h('div', { class: 'sheet empty' },
        'Không tải được dữ liệu — bạn kiểm tra mạng rồi thử lại nhé.'));
      return;
    }

    const sCur = state.byId.get(cur);
    const name = sCur ? sCur.name : cur;
    // xếp danh sách theo số lượt giảm dần — mục ít phiếu chìm xuống cuối
    const byCount = a => [...(a || [])].sort((x, y) => y.count - x.count);

    // chưa có dữ liệu gì thì gộp MỘT lời mời rủ bạn vào chấm kèm nút Facebook —
    // không bày 5 khung rỗng.
    const hasAny = [d.loves, d.hates, d.lovedBy, d.hatedBy, d.mutual].some(l => l && l.length);
    if (!hasAny) {
      listBox.replaceChildren(
        h('div', { class: 'sheet stack p-riv-nodata' },
          // nói thẳng người xem muốn biết, không dùng câu hành chính "chưa được chấm đủ 3 lượt cho cặp nào"
          h('h2', {}, `Chưa đủ người chấm để biết ai yêu, ai ghét ${plainName(name)}`),
          h('p', { class: 'muted' }, 'Rủ người bạn cùng trường mở trang này chấm vài trường — chỉ cần 3 lượt một cặp là danh sách yêu/chê hiện ra.'),
          shareRow(cur),
          h('div', { class: 'row p-riv-nodata-row' },
            h('a', { class: 'btn primary', href: `#/truong/${encodeURIComponent(cur)}` }, 'Chấm trường này'))));
      return;
    }

    // nút chia sẻ nằm ngay dưới dòng "Đang xem" — trên điện thoại 360x740 thấy được
    // mà không cần cuộn. Mỗi khung một câu đời thường; luật chung (3 lượt/cặp,
    // dưới 10 lượt còn dao động) chỉ nói MỘT lần ở dòng cuối cho đỡ lặp.
    listBox.replaceChildren(
      h('h2', { class: 'p-riv-current' }, sCur ? `Đang xem: ${name}` : `Đang xem: ${cur}`),
      shareRow(cur),
      h('div', { class: 'cols' },
        listSheet(`Người của ${shortOf(sCur)} yêu quý`, `Người của ${shortOf(sCur)} chấm điểm cao những trường này.`, byCount(d.loves), x => entryRow(x),
          `Chưa có ai trong ${shortOf(sCur)} chấm cao trường khác.`),
        listSheet(`Người của ${shortOf(sCur)} hay chê`, `Người của ${shortOf(sCur)} chấm điểm thấp những trường này.`, byCount(d.hates), x => entryRow(x),
          'Chưa trường nào bị chấm thấp đủ 3 lượt.')),
      h('div', { class: 'cols' },
        listSheet(`${name} được những ai yêu quý`, `${name} được người ở các trường khác chấm điểm cao.`, byCount(d.lovedBy), x => entryRow(x),
          'Chưa có ai chấm cao trường này đủ lượt.'),
        listSheet(`${name} bị những ai chê`, `${name} bị người ở các trường khác chấm điểm thấp.`, byCount(d.hatedBy), x => entryRow(x),
          'Chưa ai chấm thấp trường này đủ lượt.')),
      listSheet('Quan hệ hai chiều', 'Hai trường cùng chấm nhau đủ để so điểm.',
        d.mutual, mutualRow,
        'Chưa cặp nào có đủ lượt ở cả hai chiều.'),
      h('p', { class: 'muted small' }, 'Mỗi cặp trường cần ít nhất 3 lượt chấm; dưới 10 lượt thì điểm còn dao động.'));
  }

  load();
}