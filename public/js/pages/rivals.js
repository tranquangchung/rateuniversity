// Đồng minh và đối thủ: ai yêu trường này, ai chê trường này,
// người của trường này yêu/chê ai, và quan hệ hai chiều.
// Tiêu đề ngắn, giải thích một dòng; thiếu dữ liệu gộp MỘT khung có nút rủ bạn cùng trường chấm.
// Nút chia sẻ đặt ngay dưới "Đang xem" để màn 360x740 thấy được mà không cần cuộn;
// mỗi khung một câu đời thường, luật chung chỉ nói MỘT lần ở cuối.
// Bình luận là MỘT khu "Sinh viên nói gì" duy nhất dưới 4 thẻ danh sách (không lặp
// trong từng thẻ), 2 nút chuyển chiều, mỗi bài chỉ hiện một lần.
import { api, h, state, loadBase, crest, schoolLink, scoreMark, fmt, fmtScore, schoolPicker } from '../core.js';
import { shareRow } from '../shareui.js'; // nút chia sẻ Facebook + "Chia sẻ khác"
import { postCard } from './debate.js'; // bình luận vẽ cùng kiểu với trang Tranh luận — không hệ mới

const WEAK_N = 10; // dưới 10 lượt chấm điểm còn dao động mạnh — tô mờ điểm (dòng nhắc chữ đã bỏ, cuối trang có một câu chung)
const SHOW_N = 5; // 5 bài đầu mỗi chiều; nút "Xem thêm" mỗi lần thêm SHOW_N bài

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
        scoreMark(x.avg, weak ? 'weak' : '')));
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

  function listSheet(title, sub, arr, renderItem, emptyMsg, extra) {
    return h('div', { class: 'sheet stack' },
      h('h2', {}, title),
      sub ? h('p', { class: 'muted small' }, sub) : null,
      arr && arr.length
        ? h('ul', { class: 'list' }, arr.map(renderItem))
        : h('div', { class: 'empty' }, emptyMsg),
      extra || null);
  }

  /* ---- "Sinh viên nói gì": MỘT khu duy nhất dưới 4 thẻ danh sách ----
     Dùng lại bảng posts + Tranh luận hiện có: mỗi lần load chỉ gọi HAI lần
     /posts (bài về trường đang xem + bài người trường đang xem viết), lọc tại
     máy. Mỗi bài chỉ hiện MỘT lần:
     - tab "Họ nói về X": bài về X (p.school=X) do người KHÁC trường viết (p.home khác X);
     - tab "X nói về họ": bài do người X viết (p.home=X) về trường KHÁC (p.school khác X),
       mỗi bài có nhãn "Về <trường>" bấm được; bài X nói về chính X không lọt vào. */
  let gen = 0; // lần load hiện tại — kết quả về muộn của load cũ không đè lên
  let aboutPosts = null, byPosts = null;

  function talkSheet(d, short, name) {
    const c = cur; // chốt trường tại lần load này — đổi trường giữa chừng không lẫn dữ liệu cũ
    const mutualScore = new Map((d.mutual || []).map(m => [m.school, m.received]));
    let tab = 'about';
    let showN = SHOW_N;
    const body = h('div', { class: 'stack p-riv-talk-list' },
      h('p', { class: 'muted small' }, 'Đang tải bình luận…'));
    const btns = {};
    for (const [id, label] of [['about', `Họ nói về ${short}`], ['by', `${short} nói về họ`]]) {
      btns[id] = h('button', { class: 'btn small', type: 'button', onclick: () => { tab = id; paint(); } }, label);
    }
    const sheet = h('div', { class: 'sheet stack p-riv-talk' },
      h('h2', {}, 'Sinh viên nói gì'),
      h('p', { class: 'muted small' }, 'Bình luận của sinh viên hai bên về nhau.'),
      h('div', { class: 'row p-riv-talk-tabs' }, btns.about, btns.by),
      body,
      // MỘT nút viết cho cả khu — không cặp nút lặp lại trong từng danh sách
      h('div', { class: 'row p-riv-talk-foot' },
        h('a', { class: 'btn small primary', href: `#/tranh-luan?t=${encodeURIComponent(c)}&write=1`, title: `Mở ô soạn bài về ${name}` }, `Viết về ${short}`)));

    // bài của người trường yêu/chê được chấm HUST: nhãn nhỏ điểm trường đó chấm
    const aboutItem = p => {
      const sc = mutualScore.get(p.home);
      const sW = state.byId.get(p.home);
      return h('div', { class: 'stack p-riv-talk-item' },
        sc != null ? h('span', { class: 'small p-riv-cmt-score' },
          `${shortOf(sW)} chấm ${short} ${fmtScore(sc)}`) : null,
        postCard(p, { topic: false }));
    };
    // bài người của trường đang xem viết về trường khác: ghi rõ "Về <trường>", bấm được
    const byItem = p => {
      const sX = state.byId.get(p.school);
      return h('div', { class: 'stack p-riv-talk-item' },
        h('span', { class: 'small p-riv-cmt-about' }, 'Về ', sX ? schoolLink(sX) : h('span', {}, String(p.school))),
        postCard(p, { topic: false }));
    };

    function paint() {
      for (const id in btns) btns[id].classList.toggle('primary', id === tab);
      if (aboutPosts === null || byPosts === null) {
        body.replaceChildren(h('p', { class: 'muted small' }, 'Đang tải bình luận…'));
        return;
      }
      const pool = tab === 'about'
        ? aboutPosts.filter(p => p.school === c && p.home && p.home !== c)
        : byPosts.filter(p => p.home === c && p.school && p.school !== c);
      const items = pool.slice(0, showN).map(p => (tab === 'about' ? aboutItem(p) : byItem(p)));
      // mảng phải trải vào replaceChildren — truyền mảng trực tiếp sẽ in ra "[object HTMLElement]";
      // cũng không được đưa null vào replaceChildren — nó sẽ hiện chữ "null" trên màn hình
      const empty = [h('p', { class: 'muted small' },
        tab === 'about'
          ? `Chưa có sinh viên trường khác viết về ${name} — bấm "Viết về ${short}" bên dưới mở hàng.`
          : `Người ${short} chưa viết gì về trường khác — kể chuyện trường bạn đi, bấm "Viết về ${short}" bên dưới.`)];
      const more = pool.length > showN
        ? [h('button', { class: 'btn small', type: 'button', onclick: () => { showN += SHOW_N; paint(); } }, 'Xem thêm')]
        : [];
      body.replaceChildren(...(items.length ? items : empty), ...more);
    }
    return { sheet, paint };
  }

  async function load() {
    gen++; aboutPosts = null; byPosts = null;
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
    const my = gen;
    const short = shortOf(sCur);
    const talk = talkSheet(d, short, name);
    listBox.replaceChildren(
      h('h2', { class: 'p-riv-current' }, sCur ? `Đang xem: ${name}` : `Đang xem: ${cur}`),
      shareRow(cur),
      h('div', { class: 'cols' },
        listSheet(`Người của ${short} yêu quý`, `Người của ${short} chấm điểm cao những trường này.`,
          byCount(d.loves), x => entryRow(x), `Chưa có ai trong ${short} chấm cao trường khác.`),
        listSheet(`Người của ${short} hay chê`, `Người của ${short} chấm điểm thấp những trường này.`,
          byCount(d.hates), x => entryRow(x), 'Chưa trường nào bị chấm thấp đủ 3 lượt.')),
      h('div', { class: 'cols' },
        listSheet(`${name} được những ai yêu quý`, `${name} được người ở các trường khác chấm điểm cao.`,
          byCount(d.lovedBy), x => entryRow(x), 'Chưa có ai chấm cao trường này đủ lượt.'),
        listSheet(`${name} bị những ai chê`, `${name} bị người ở các trường khác chấm điểm thấp.`,
          byCount(d.hatedBy), x => entryRow(x), 'Chưa ai chấm thấp trường này đủ lượt.')),
      talk.sheet, // khu "Sinh viên nói gì" — ngay dưới 4 thẻ, trước quan hệ hai chiều
      listSheet('Quan hệ hai chiều', 'Hai trường cùng chấm nhau đủ để so điểm.',
        d.mutual, mutualRow,
        'Chưa cặp nào có đủ lượt ở cả hai chiều.'),
      h('p', { class: 'muted small' }, 'Mỗi cặp trường cần ít nhất 3 lượt chấm; dưới 10 lượt thì điểm còn dao động.'));
    // hai lời /posts cho cả trang; về kịp theo lượt load hiện tại thì mới điền
    api('/posts?school=' + encodeURIComponent(cur) + '&sort=hot&limit=50')
      .then(r => { if (my !== gen) return; aboutPosts = r.posts || []; talk.paint(); })
      .catch(() => { if (my !== gen) return; aboutPosts = []; talk.paint(); });
    api('/posts?home=' + encodeURIComponent(cur) + '&sort=hot&limit=50')
      .then(r => { if (my !== gen) return; byPosts = r.posts || []; talk.paint(); })
      .catch(() => { if (my !== gen) return; byPosts = []; talk.paint(); });
  }

  load();
}