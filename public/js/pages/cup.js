// CÚP CỘNG ĐỒNG (docs/CUP.md) — giải đấu mỗi tuần của cộng đồng: 32 trường,
// phiếu bầu theo ngày (giờ Việt Nam), bình luận cộng thêm 3 điểm phiếu; 3 ngày vòng bảng
// rồi loại trực tiếp tới chung kết Chủ nhật. Dữ liệu từ GET /api/cupc (server tự tính khi
// mở — không cron), bầu qua POST /api/cupc/vote. Đồng hồ giả CHỈ tồn tại trong test
// (CUP_FAKE_NOW) — trang này không có đường nào đổi được ngày. Bảng vàng vô địch đọc từ
// st.champions (cc_champion).
// 4 tab sticky nằm trong hash (#/cup?tab=…) — Hôm nay ·
// Bảng đấu · Nhánh · Lịch & luật, mặc định mở "Hôm nay" để Back/chia sẻ mở đúng tab;
// mỗi trận là thẻ bấm bầu được ngay trên thẻ; sau khi bầu: cần kéo giật về phía mình,
// số nhảy lên, logo bật nhẹ + câu blvd đổi theo tình thế; rủ bạn kéo phiếu qua liên kết
// Facebook đọc được /s/cup/<A>/<B> (shareui.js).
import { act, api, crest, fmt, h, loadBase, state, toast } from '../core.js';
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
const schoolOf = x => (typeof x === 'string' ? state.byId.get(x) : x) || null;
// Tên rút gọn: bỏ tiền tố "Trường Đại học"/"Đại học", "Học viện" thành "HV" (title/aria giữ tên đủ).
function shortName(s) {
  return String(s.name).replace(/^Trường Đại học\s+/, '').replace(/^Đại học\s+/, '').replace(/^Học viện\s+/, 'HV ').trim();
}
const NS = 'http://www.w3.org/2000/svg';
function trophy() {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 64 64'); s.setAttribute('width', '72'); s.setAttribute('height', '72');
  s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
  s.setAttribute('class', 'p-cup-trophy');
  const add = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); s.append(n); };
  add('circle', { cx: 11, cy: 17, r: 7, fill: 'none', stroke: 'currentColor', 'stroke-width': 4 });
  add('circle', { cx: 53, cy: 17, r: 7, fill: 'none', stroke: 'currentColor', 'stroke-width': 4 });
  add('path', { d: 'M16 6h32v12c0 9-7 16-16 16s-16-7-16-16V6z', fill: 'currentColor' });
  add('rect', { x: 28, y: 33, width: 8, height: 10, fill: 'currentColor' });
  add('rect', { x: 20, y: 43, width: 24, height: 5, rx: 2, fill: 'currentColor' });
  add('rect', { x: 16, y: 50, width: 32, height: 7, rx: 2, fill: 'currentColor' });
  return s;
}
import { shareCupRow, shareRow } from '../shareui.js';
import { switchBar } from './giai.js'; // công tắc "Cúp tuần này | Giải sinh viên" dùng chung

const STAGE_DAYS = { r16: 3, qf: 4, sf: 5, f: 6 };
const STAGES = [
  { key: 'r16', label: 'Vòng 1/8' },
  { key: 'qf', label: 'Tứ kết' },
  { key: 'sf', label: 'Bán kết' },
  { key: 'f', label: 'Chung kết' },
];
// 8 cặp vòng 1/8: [hạt giống, bảng 0..7] — Nhất/Nhì các bảng theo cặp A-B, C-D, E-F, G-H rồi chéo
const R16_SEEDS = [[0, 1], [2, 3], [4, 5], [6, 7], [1, 0], [3, 2], [5, 4], [7, 6]];
const RANK_LABEL = ['Nhất', 'Nhì'];
// 4 tab — vị trí tab nằm trong hash (#/cup?tab=…) nên nút Back và link chia
// sẻ mở đúng tab; không biết tab nào thì mặc định "Hôm nay". Mỗi tab thêm nhãn
// ngắn (cột 3) — màn hẹp (<480px) CSS đổi sang nhãn ngắn để 4 tab vừa một hàng.
const TABS = [
  ['hom-nay', 'Hôm nay', 'Hôm nay'],
  ['bang-dau', 'Bảng đấu', 'Bảng'],
  ['nhanh', 'Nhánh', 'Nhánh'],
  ['lich-luat', 'Lịch & luật', 'Lịch'],
];

export default async function (el, params, query) {
  try { await loadBase(); } catch { /* không tải được ds trường vẫn xem được cúp */ }

  let st = null;
  let heroIdx = null;
  let loadErr = null;
  let countEl = null;
  const invM = query && query.get('m') != null && query.get('m') !== '' && Number.isInteger(Number(query.get('m')))
    ? Number(query.get('m')) : null;
  const invS = query && (query.get('s') === 'a' || query.get('s') === 'b') ? query.get('s') : null;
  // link rủ bầu cho đúng một trận ?a=<mã A>&b=<mã B> (từ /s/cup/<A>/<B>)
  const qa = query && query.get('a'), qb = query && query.get('b');
  const invPair = qa && qb ? [qa, qb] : null;
  // giữ tham số rủ bầu khi đổi tab — không thì dòng "bạn đã được rủ" biến mất sau khi bấm tab
  const invParams = (() => {
    const q = new URLSearchParams();
    if (invM != null) q.set('m', invM);
    if (invS) q.set('s', invS);
    if (qa && qb) { q.set('a', qa); q.set('b', qb); }
    const s = q.toString();
    return s ? '&' + s : '';
  })();
  const tab = TABS.some(([k]) => k === (query && query.get('tab'))) ? query.get('tab') : 'hom-nay';

  const root = h('div', { class: 'p-cup page p-cupc' },
    switchBar('cup'),
    h('header', {},
      h('h1', {}, 'Cúp cộng đồng'),
      // giới thiệu còn một dòng trên điện thoại — câu thứ hai (.p-cupc-intro2)
      // chỉ hiện màn ≥701px
      h('p', { class: 'p-cupc-intro' }, 'Phiếu bầu và bình luận cộng điểm theo ngày.',
        h('span', { class: 'p-cupc-intro2' }, ' Hết giờ Việt Nam là chốt kết quả.'))),
    h('nav', { class: 'p-cupc-tabs', 'aria-label': 'Mục trang cúp' },
      ...TABS.map(([k, label, short]) => h('a', {
        href: `#/cup?tab=${k}${invParams}`,
        class: k === tab ? 'on' : '',
        'aria-current': k === tab ? 'page' : null,
      },
        h('span', { class: 'p-cupc-tl' }, label),
        h('span', { class: 'p-cupc-ts' }, short)))),
    h('div', { class: 'p-cupc-body' }, h('div', { class: 'sheet empty' }, h('p', {}, 'Đang tải dữ liệu cúp…'))));
  const bodyEl = root.querySelector('.p-cupc-body');
  el.append(root);

  // tên dùng chung: luôn là tên rút gọn đọc được, khớp với tên trên thẻ trận
  const nameOf = id => { const s = schoolOf(id); return s ? shortName(s) : String(id); };
  const fullName = id => { const s = schoolOf(id); return s ? s.name : String(id); };
  const fmtDay = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const motionOK = () => !matchMedia('(prefers-reduced-motion: reduce)').matches;
  // trường không logo: vòng tròn chữ viết tắt (crest tự lo); không rõ trường: dấu ?
  const markOf = (s, cls) => s ? crest(s, cls)
    : h('span', { class: `crest ${cls} p-cup-unknown`, 'aria-hidden': 'true' }, '?');
  const focusKey = () => { const a = document.activeElement; return a && a.dataset ? a.dataset.fk : null; };
  function restoreFocus(fk) {
    if (!fk) return;
    const b = root.querySelector(`[data-fk="${CSS.escape(fk)}"]`);
    if (b) b.focus();
  }
  // đồng hồ giờ:phút:giây chạy trực tiếp (tick 1 giây dưới đây).
  // đếm ngược theo giờ MÁY CHỦ — clockOffset = now máy chủ − Date.now() máy
  // người dùng, đồng bộ lại mỗi lần nhận st; máy người dùng sai giờ vẫn đúng. luôn ≤24 giờ
  // (endsAt là hết ngày giờ Việt Nam); về 0 thì tick tự làm mới kết quả ngày mới.
  const pad2 = n => String(n).padStart(2, '0');
  let clockOffset = 0;
  let prevLeftMs = null;
  const syncClock = () => { if (st && typeof st.now === 'number') clockOffset = st.now - Date.now(); };
  // sang ngày mới các trận đổi hết — bỏ ghim thẻ chính của hôm trước
  const nhanSt = moi => { if (st && st.today !== moi.today) heroIdx = null; st = moi; syncClock(); };
  const leftMs = () => (st ? Math.min(st.endsAt - (Date.now() + clockOffset), 86400e3) : 0);
  const leftText = () => {
    if (!st) return '';
    const ms = leftMs();
    if (ms <= 0) return 'Sắp chốt kết quả…';
    const hh = Math.floor(ms / 3600e3), mm = Math.floor((ms % 3600e3) / 60e3), ss = Math.floor((ms % 60e3) / 1000);
    return `còn ${pad2(hh)}:${pad2(mm)}:${pad2(ss)}`;
  };
  const reasonFull = r => r === 'comments'
    ? 'Thắng nhờ nhiều người bình luận hơn'
    : 'Thắng nhờ hạt giống cao hơn';
  const dayRound = () => (st && st.schedule[st.dayIdx]) ? st.schedule[st.dayIdx].round : '';
  const pairHas = (m, pair) => pair
    && ((m.a === pair[0] || m.a === pair[1]) && (m.b === pair[0] || m.b === pair[1]));

  // "Nóng nhất" = trận nhiều điểm nhất trong ngày (phiếu + bình luận), rồi trận sát nút hơn.
  // Không xét sát nút trước: trận 0–0 chưa ai bầu sẽ luôn đứng đầu.
  function hotMatch() {
    const ts = st ? st.todays : [];
    if (!ts.length) return null;
    return ts.reduce((best, x) => {
      const t = x.ap + x.bp, bt = best.ap + best.bp;
      if (t !== bt) return t > bt ? x : best;
      const d = Math.abs(x.ap - x.bp), bd = Math.abs(best.ap - best.bp);
      if (d !== bd) return d < bd ? x : best;
      return x.idx < best.idx ? x : best;
    }, ts[0]);
  }
  function heroMatch() {
    const ts = st ? st.todays : [];
    if (!ts.length) return null;
    let m = heroIdx != null ? ts.find(x => x.idx === heroIdx) : null;
    if (!m && invM != null) m = ts.find(x => x.idx === invM);
    if (!m && invPair) m = ts.find(x => pairHas(x, invPair)) || null;
    if (!m) {
      const home = state.me ? state.me.home : null;
      m = ts.find(x => x.a === home || x.b === home) || null;
    }
    if (!m) m = hotMatch();
    return m;
  }
  const heroKind = m => invM === m.idx || pairHas(m, invPair) ? 'Link rủ bầu'
    : (state.me && state.me.home && (m.a === state.me.home || m.b === state.me.home)) ? 'Trận của bạn'
      : m.ap + m.bp === 0 ? 'Trận mở màn' : m.idx === hotMatch().idx ? 'Nóng nhất' : 'Đang bầu';
  // câu blvd đổi theo tình thế — chỉ hiện khi mình đã bầu
  const taunt = m => {
    if (!m.mine) return null;
    if (m.ap === m.bp) return `Hai bên đang hoà ${m.ap}–${m.bp} — một phiếu hay một bình luận cũng có thể đổi kèo!`;
    const gap = Math.abs(m.ap - m.bp);
    const mine = nameOf(m.mine === 'a' ? m.a : m.b);
    const opp = nameOf(m.mine === 'a' ? m.b : m.a);
    return m.ap > m.bp === (m.mine === 'a')
      ? `${mine} đang dẫn ${opp} ${gap} điểm — giữ vững phong độ nhé!`
      : `${mine} đang bị dẫn ${gap} điểm, một bình luận là lật kèo!`;
  };

  async function doVote(m, side) {
    const id = side === 'a' ? m.a : m.b;
    // giữ nguyên thẻ chính sau khi bầu — nhảy sang trận khác thì người bầu không thấy tỉ số vừa tăng
    const cur = heroMatch();
    if (cur) heroIdx = cur.idx;
    const r = await api('/cupc/vote', { day: st.today, idx: m.idx, school: id });
    const i = st.todays.findIndex(x => x.idx === m.idx);
    if (i >= 0) st.todays[i] = r.match;
    toast(m.mine ? `Đã đổi phiếu sang ${nameOf(id)}.` : `Đã bầu cho ${nameOf(id)} — cảm ơn bạn!`);
    render();
    playVoteFx(m.idx, side);
  }
  // sau khi bầu — cần kéo giật về phía mình, số nhảy lên, logo bật nhẹ.
  // prefers-reduced-motion: không chạy (CSS cũng đã tắt animation toàn trang .p-cup).
  function playVoteFx(idx, side) {
    if (!motionOK()) return;
    const sel = side === 'a' ? '.p-cupc-side.a, .p-cupc-cside.a' : '.p-cupc-side.b, .p-cupc-cside.b';
    for (const node of root.querySelectorAll(`[data-idx="${idx}"]`)) {
      const tug = node.querySelector('.p-cupc-tug, .p-cupc-ctug');
      if (tug) {
        tug.classList.add(side === 'a' ? 'jerkL' : 'jerkR');
        setTimeout(() => tug.classList.remove('jerkL', 'jerkR'), 650);
      }
      for (const b of node.querySelectorAll('.p-cupc-score b, .p-cupc-cscore b')) {
        b.classList.add('pop');
        setTimeout(() => b.classList.remove('pop'), 600);
      }
      const crestEl = node.querySelector(sel) && node.querySelector(sel).querySelector('.crest');
      if (crestEl) {
        crestEl.classList.add('p-cupc-bounceEl');
        setTimeout(() => crestEl.classList.remove('p-cupc-bounceEl'), 700);
      }
    }
  }
  // gợi ý "trận kế tiếp chưa bầu" — cuộn tới thẻ, khôngpromotion lên thẻ chính
  function gotoMatch(idx) {
    const card = root.querySelector(`.p-cupc-card[data-idx="${idx}"]`);
    if (card) {
      card.scrollIntoView({ behavior: motionOK() ? 'smooth' : 'auto', block: 'center' });
      card.classList.add('p-cupc-flash');
      setTimeout(() => card.classList.remove('p-cupc-flash'), 1300);
    } else {
      heroIdx = idx;
      render();
      const hero = root.querySelector('.p-cupc-hero');
      if (hero) hero.scrollIntoView({ behavior: motionOK() ? 'smooth' : 'auto', block: 'center' });
    }
  }

  // ---- các khối ----
  function statusBar() {
    const s = st.schedule[st.dayIdx];
    const label = st.dayIdx <= 2 ? `Vòng bảng · ngày ${st.dayIdx + 1}/3` : s.round;
    countEl = h('span', { class: 'p-cupc-count' }, leftText());
    // thứ + đếm ngược chung MỘT dòng với "Vòng bảng · ngày 3/3" — màn ≤700px
    // CSS ẩn chữ "Đang bầu" (.p-cupc-livetxt) và số ngày (.p-cupc-dnum), chỉ giữ chấm nhấp nháy.
    return h('div', { class: 'p-cupc-status' },
      h('span', { class: 'p-cupc-live' },
        h('i', { 'aria-hidden': 'true' }),
        h('span', { class: 'p-cupc-livetxt' }, 'Đang bầu')),
      h('strong', {}, label),
      h('span', { class: 'p-cupc-day' }, s.name,
        h('span', { class: 'p-cupc-dnum' }, ` · ${fmtDay(s.day)}`)),
      countEl);
  }

  function heroCard(m) {
    if (!m) return h('div', { class: 'sheet empty' }, h('p', {}, 'Hôm nay không còn trận nào đang mở phiếu.'));
    const a = schoolOf(m.a), b = schoolOf(m.b);
    const sum = m.ap + m.bp;
    const wa = sum > 0 ? (100 * m.ap / sum) : 50;
    const n = st.schedule[st.dayIdx].n;
    const hLabel = st.dayIdx <= 2 ? `Bảng ${LETTERS[m.grp]} · trận ${m.idx + 1}/${n}` : `${dayRound()} · trận ${m.idx + 1}/${n}`;
    const vs = side => {
      const s = side === 'a' ? a : b;
      const v = side === 'a' ? m.av : m.bv, c = side === 'a' ? m.ac : m.bc;
      return h('div', { class: `p-cupc-side ${side}` },
        markOf(s, 'lg'),
        h('span', { class: 'p-cupc-sname', title: s ? s.name : null }, s ? shortName(s) : String(side === 'a' ? m.a : m.b)),
        h('span', { class: 'p-cupc-scount' }, `${fmt(v)} phiếu`),
        h('span', { class: 'p-cupc-scount' }, `${fmt(c)} bình luận`));
    };
    const voteBtn = side => {
      const id = side === 'a' ? m.a : m.b;
      return h('button', {
        class: 'btn', 'data-fk': `v${m.idx}${side}`, 'aria-pressed': m.mine === side ? 'true' : 'false',
        onclick: act(() => doVote(m, side)),
      }, `Bầu cho ${nameOf(id)}`);
    };
    const blBtn = side => {
      const id = side === 'a' ? m.a : m.b;
      // nút ngắn "Bình luận HDU" — luật 3 phiếu đã có một dòng chung phía trên
      return h('a', { class: 'btn ghost sm', href: `#/tranh-luan?t=${encodeURIComponent(id)}&write=1` },
        `Bình luận ${nameOf(id)}`);
    };
    const invited = invM === m.idx || pairHas(m, invPair);
    const t = taunt(m);
    return h('section', { class: 'p-cupc-hero', 'data-idx': m.idx, 'aria-label': 'Trận đang mở phiếu' },
      h('div', { class: 'p-cupc-herotop' },
        h('span', { class: 'p-cupc-hlabel' }, heroKind(m)),
        h('span', { class: 'p-cupc-hsub' }, hLabel),
        invited
          ? h('span', { class: 'p-cupc-inv' }, invS
            ? `Link rủ bầu — ${nameOf(invS === 'a' ? m.a : m.b)} đang cần phiếu, rủ bạn bè bấm nút chia sẻ bên dưới nhé.`
            : 'Link rủ bầu — trận này đang mở phiếu, chọn một trong hai bên nhé.')
          : null),
      h('div', { class: 'p-cupc-vs' },
        vs('a'),
        h('div', { class: 'p-cupc-score' },
          h('b', {}, `${fmt(m.ap)} – ${fmt(m.bp)}`),
          h('i', {}, 'tỉ số')),
        vs('b')),
      h('div', { class: 'p-cupc-tug', role: 'img', 'aria-label': sum > 0
        ? `Cần kéo phiếu: ${nameOf(m.a)} ${Math.round(wa)}%, ${nameOf(m.b)} ${100 - Math.round(wa)}%`
        : 'Chưa có phiếu bên nào' },
        h('i', { class: 'ta', style: { width: `${wa}%`, background: sum > 0 ? ((a && a.color) || 'var(--ink)') : 'var(--line)' } }),
        h('i', { class: 'tb', style: { width: `${100 - wa}%`, background: sum > 0 ? ((b && b.color) || '#d9a520') : 'var(--line)' } })),
      sum === 0 ? h('p', { class: 'p-cupc-empty' }, 'Chưa ai bầu, bạn mở tỉ số đi!') : null,
      // không hiện dòng "N phiếu · N người bình luận" — số đã hiện rõ dưới mỗi logo
      t ? h('p', { class: 'p-cupc-taunt' }, t) : null,
      h('div', { class: 'p-cupc-voterow' }, voteBtn('a'), voteBtn('b')),
      h('p', { class: 'p-cupc-vhint' }, m.mine
        ? `Phiếu của bạn: ${nameOf(m.mine === 'a' ? m.a : m.b)} — bấm bên kia để đổi phiếu (đổi tới hết ngày).`
        : 'Mỗi người một phiếu mỗi trận — đổi ý được tới hết ngày hôm nay (giờ Việt Nam).'),
      // một dòng chung cho cả hai nút bình luận bên dưới
      h('p', { class: 'p-cupc-blhint' }, 'Mỗi người bình luận = 3 phiếu'),
      h('div', { class: 'p-cupc-blrow' }, blBtn('a'), blBtn('b')),
      h('div', { class: 'p-cupc-invite' }, shareCupRow(m.a, m.b)));
  }

  // mỗi trận một thẻ — 2 logo, tên viết tắt dễ đọc, tỉ số, cần kéo nhỏ và
  // bấm bầu được ngay trên thẻ (không phải bấm chọn rồi cuộn lên thẻ chính). Máy tính 2–3 cột.
  function matchCard(m) {
    const a = schoolOf(m.a), b = schoolOf(m.b);
    const sum = m.ap + m.bp;
    const wa = sum > 0 ? (100 * m.ap / sum) : 50;
    const side = s2 => {
      const sc = s2 === 'a' ? a : b;
      return h('button', {
        class: `p-cupc-cside ${s2}${m.mine === s2 ? ' mine' : ''}`,
        'data-fk': `c${m.idx}${s2}`,
        'aria-pressed': m.mine === s2 ? 'true' : 'false',
        title: `Bầu cho ${nameOf(s2 === 'a' ? m.a : m.b)} — bấm để bầu`,
        onclick: act(() => doVote(m, s2)),
      },
        h('span', { class: 'p-cupc-ccheck', 'aria-hidden': 'true' }, m.mine === s2 ? '✓' : ''),
        markOf(sc, 'sm'),
        h('span', { class: 'p-cupc-cname', title: sc ? sc.name : null }, sc ? shortName(sc) : String(s2 === 'a' ? m.a : m.b)));
    };
    const t = taunt(m);
    return h('div', { class: 'p-cupc-card', 'data-idx': m.idx },
      h('div', { class: 'p-cupc-ctop' },
        m.grp != null
          ? h('span', { class: `p-cupc-ml g${LETTERS[m.grp]}` }, LETTERS[m.grp])
          : h('span', { class: 'p-cupc-ml' }, String(m.idx + 1)),
        side('a'),
        h('span', { class: 'p-cupc-cscore', 'aria-label': `Tỉ số ${fmt(m.ap)} – ${fmt(m.bp)}` },
          h('b', {}, fmt(m.ap)), h('i', {}, '–'), h('b', {}, fmt(m.bp))),
        side('b')),
      h('div', { class: 'p-cupc-ctug', role: 'img', 'aria-label': sum > 0
        ? `Cần kéo phiếu: ${nameOf(m.a)} ${Math.round(wa)}%, ${nameOf(m.b)} ${100 - Math.round(wa)}%`
        : 'Chưa có phiếu bên nào' },
        h('i', { class: 'ta', style: { width: `${wa}%`, background: sum > 0 ? ((a && a.color) || 'var(--ink)') : 'var(--line)' } }),
        h('i', { class: 'tb', style: { width: `${100 - wa}%`, background: sum > 0 ? ((b && b.color) || '#d9a520') : 'var(--line)' } })),
      t ? h('p', { class: 'p-cupc-chint' }, t) : null);
  }

  function matchesSection() {
    if (!st.todays.length) return null;
    return h('section', { class: 'sheet stack' },
      h('h2', {}, 'Các trận hôm nay'),
      h('p', { class: 'small muted' }, 'Bấm thẳng vào phía bạn muốn thắng để bầu ngay trên thẻ. Mỗi người một phiếu mỗi trận, đổi ý được tới hết ngày (giờ Việt Nam).'),
      h('div', { class: 'p-cupc-cards' }, ...st.todays.map(matchCard)));
  }

  // đếm tiến độ bầu + gợi ý trận kế tiếp chưa bầu; bầu đủ thì chúc mừng + rủ bạn
  function progressBlock() {
    const ts = st.todays;
    if (!ts.length) return null;
    const voted = ts.filter(m => m.mine).length, n = ts.length;
    if (voted >= n) {
      const hot = hotMatch() || ts[0];
      return h('section', { class: 'p-cupc-done' },
        h('p', { class: 'p-cupc-donetxt' }, `Bạn đã bầu đủ ${n}/${n} trận hôm nay — cảm ơn bạn đã kéo phiếu cả ngày!`),
        shareCupRow(hot.a, hot.b));
    }
    const next = ts.find(m => !m.mine);
    return h('section', { class: 'p-cupc-prog' },
      h('span', { class: 'p-cupc-progchip' }, `Đã bầu ${voted}/${n} trận`),
      next ? h('span', { class: 'p-cupc-prognext' }, `Trận kế tiếp chưa bầu: ${nameOf(next.a)} – ${nameOf(next.b)}`) : null,
      next ? h('button', { class: 'btn ghost sm', 'data-fk': 'pnext', onclick: () => gotoMatch(next.idx) }, 'Tới trận này') : null);
  }

  // trường mình không dự giải — nói rõ + đường thoát (rủ bạn chấm, tuần sau vào giải)
  function homeBanner() {
    const home = state.me ? state.me.home : null;
    if (!home || st.roster.some(t => t.school === home)) return null; // chỉ hiện khi trường mình KHÔNG có tên trong 32 đội
    const name = nameOf(home);
    return h('section', { class: 'p-cupc-norole' },
      h('p', {}, `Tuần này ${name} không dự giải.`),
      h('p', {}, `Rủ bạn chấm ${name} — 32 trường được chấm nhiều nhất tuần sẽ vào giải tới.`),
      shareRow(home, { ve: 'truong' }));
  }

  // dải "Nóng nhất" khi thẻ chính không phải trận nóng nhất
  function hotStrip(hm) {
    const hot = hotMatch();
    if (!hot || hot.ap + hot.bp === 0 || (hm && hm.idx === hot.idx)) return null;
    return h('div', { class: 'p-cupc-hot' },
      h('span', { class: 'p-cupc-hottag' }, 'Nóng nhất'),
      h('span', { class: 'p-cupc-hotname' }, `${nameOf(hot.a)} ${fmt(hot.ap)}–${fmt(hot.bp)} ${nameOf(hot.b)}`),
      h('button', { class: 'btn ghost sm', 'data-fk': 'phot', onclick: () => gotoMatch(hot.idx) }, 'Bầu trận này'));
  }

  // máy tính 2 cột (4 bảng/cột); cột gọi thẳng tên; hiện cột "Điểm" và "Hiệu số"
  // thay cho "HS +0"/"2 đ"; đánh dấu 2 đội đầu mỗi bảng đang đi tiếp.
  function groupsSection() {
    return h('section', { class: 'sheet stack' },
      h('h2', {}, 'Bảng đấu'),
      h('p', { class: 'small muted' }, 'Thắng 3 điểm, hoà 1, thua 0 · đồng điểm thì xét hiệu số, rồi tổng điểm, sau cùng là hạt giống. Hai đội đầu mỗi bảng đi tiếp.'),
      h('div', { class: 'p-cupc-ggrid' }, ...st.groups.map((g, gi) => h('div', { class: `p-cup-gcard cur g${LETTERS[gi]}` },
        h('div', { class: 'p-cup-ghead' },
          h('span', {}, `Bảng ${LETTERS[gi]}`),
          h('span', { class: 'p-cup-gdone' }, `${g.length ? g[0].played : 0}/3 ngày`)),
        // không có cột "Hạt giống" — hạt giống là chấm vàng cạnh tên; còn 5 cột
        h('div', { class: 'p-cupc-gcolhead', 'aria-hidden': 'true' },
          h('span', {}, '#'),
          h('span', {}, ''),
          h('span', {}, 'Trường'),
          h('span', { class: 'p-cupc-gcnum' }, 'Điểm'),
          h('span', { class: 'p-cupc-gcnum' }, 'Hiệu số')),
        ...g.map(t => {
          const s = schoolOf(t.school);
          const qual = t.pos <= 2;
          return h('div', {
            class: `p-cup-gteam${qual ? ' p-cupc-qual' : ''}`,
            title: qual ? 'Hiện đang trong hai suất đi tiếp của bảng' : null,
          },
            h('span', { class: 'p-cupc-pos' }, String(t.pos)),
            markOf(s, 'sm'),
            h('a', { class: 'p-cup-gname', href: `#/truong/${t.school}`, title: s ? s.name : null },
              s ? shortName(s) : String(t.school),
              // chấm vàng hạt giống ngay cạnh tên (thay cột "Hạt giống")
              t.seed <= 8
                ? h('span', { class: 'p-cupc-seeddot', title: `Hạt giống số ${t.seed}`, 'aria-label': `Hạt giống số ${t.seed}` })
                : null,
              qual ? h('span', { class: 'p-cupc-qchip' }, 'đi tiếp') : null),
            h('span', { class: 'p-cupc-gnum' }, fmt(t.mp)),
            h('span', { class: 'p-cupc-gnum' }, `${t.diff >= 0 ? '+' : ''}${fmt(t.diff)}`));
        })))),
      // điện thoại không hiện nhãn "đi tiếp" (CSS ẩn ≤1099px) và cột hạt giống — một
      // dòng chú thích giải thích vạch xanh + chấm vàng thay cho hai dấu hiệu đó.
      h('p', { class: 'p-cupc-gnote' }, 'Vạch xanh bên trái: hai đội đang có vé đi tiếp · chấm vàng cạnh tên: hạt giống.'));
  }

  // ---- nhánh đấu loại trực tiếp (chỉ đọc; ghi phiếu ở thẻ trận hôm nay) ----
  function koSection() {
    const resMap = new Map(st.results.map(r => [`${r.day}|${r.idx}`, r]));
    const stageOf = key => st.bracket[key] || [];
    const waitLabel = (key, i, k) => {
      if (key === 'r16') { const g = R16_SEEDS[i][k]; return `Chờ ${RANK_LABEL[k]} bảng ${LETTERS[g]}`; }
      if (key === 'qf') return `Chờ thắng 1/8 trận ${2 * i + 1 + k}`;
      if (key === 'sf') return `Chờ thắng TK trận ${2 * i + 1 + k}`;
      return `Chờ thắng bán kết ${i * 2 + k + 1}`;
    };
    const teamRow = (key, m, k, big) => {
      const id = k === 0 ? m.a : m.b;
      if (!id) return h('span', { class: 'p-cup-cteam p-cup-cwait' }, waitLabel(key, m.idx, k));
      const s = schoolOf(id);
      // nhánh đấu desktop ô hẹp — thẻ tự hiện mã ngắn nên tên ở đây giữ mã ngắn
      const nm = s ? (s.short || shortName(s)) : String(id);
      const win = m.winner === (k === 0 ? 'a' : 'b');
      const lose = !!m.winner && !win;
      return h('a', {
        class: `p-cup-cteam${win ? ' win' : lose ? ' lose' : ''}`,
        href: `#/truong/${id}`, title: s ? s.name : null,
      },
        markOf(s, 'sm'),
        h('span', { class: `p-cup-cname${!big && nm.length >= 7 ? ' long' : ''}` }, nm),
        // tên đội thắng luôn đọc nguyên — lý do chuyển xuống dòng nhỏ bên
        // dưới, viết đủ chữ "hạt giống"/"bình luận" (không viết tắt "hs"/"bl").
        win && m.reason && m.reason !== 'pts'
          ? h('span', { class: 'p-cupc-rsub' }, m.reason === 'comments'
            ? 'đi tiếp nhờ nhiều bình luận hơn'
            : 'đi tiếp nhờ hạt giống cao hơn')
          : null);
    };
    const matchCell = (key, m, big) => h('div', { class: 'p-cup-match' }, teamRow(key, m, 0, big), teamRow(key, m, 1, big));

    // máy tính (≥1100px): sân tối 7 cột — cột 0..2 nửa trái, 3 chung kết, 4..6 nửa phải
    const cols = [];
    for (let k = 0; k <= 6; k++) {
      const isC = k === 3;
      const round = isC ? 3 : (k < 3 ? k : 6 - k);
      const side = isC ? 'c' : (k < 3 ? 'l' : 'r');
      const stage = STAGES[round];
      const ms = stageOf(stage.key);
      const half = ms.length / 2;
      const roundDiv = h('div', { class: `p-cup-round${isC ? ' p-cup-round-c' : ''}` });
      if (isC) {
        const m = ms[0];
        if (m) roundDiv.append(h('div', { class: `p-cup-slot full${m.winner ? ' w' : ''}` },
          h('div', { class: 'p-cup-matchbox' }, matchCell(stage.key, m, true))));
      } else {
        for (let i = 0; i < ms.length; i++) {
          if ((i < half) !== (side === 'l')) continue;
          const m = ms[i];
          const head = ms.length === 2 ? i === 0 : (i % half) % 2 === 0;
          roundDiv.append(h('div', { class: `p-cup-slot ${side}${head ? ' head' : ''}${m.winner ? ' w' : ''}` },
            h('span', { class: 'p-cup-lk', 'aria-hidden': 'true' }),
            h('div', { class: 'p-cup-matchbox' }, matchCell(stage.key, m, false))));
        }
      }
      cols.push(h('div', { class: `p-cup-col${isC ? ' p-cup-col-c' : ''}`, style: { gridColumn: k + 1, gridRow: 2 } },
        h('div', { class: 'p-cup-colhead' }, isC ? 'Chung kết' : stage.label),
        roundDiv));
    }
    // chú thích đặt NGOÀI lưới nhánh (gridColumn '1/-1' trong lưới cột
    // ẩn sẽ co chú thích vào cột trái) — vẫn nằm trong sân tối nên giữ màu chữ sáng.
    const kodeskw = h('div', { class: 'p-cupc-kodeskw' },
      h('div', { class: 'p-cup-field' },
        h('div', { class: 'p-cup-bracket' }, ...cols,
          h('div', { class: 'p-cup-trophywrap', style: { gridColumn: 4, gridRow: 1 } }, trophy())),
        h('p', { class: 'p-cupc-kolegend' },
          'Vòng loại hoà điểm: nhiều người bình luận hơn thắng; vẫn hoà — hạt giống cao hơn đi tiếp. Ô kết quả ghi lý do ngay dưới tên đội thắng.')));

    // vòng bảng chưa đấu xong thì điện thoại KHÔNG hiện 15 ô "Chờ…" — chỉ xem
    // "nếu giải dừng hôm nay thì cặp 1/8 là…" theo bảng hiện tại, ghi rõ là tạm tính.
    const groupsOpen = st.dayIdx <= 2;
    const provTeam = (id, label) => {
      if (!id) return h('span', { class: 'p-cup-cteam p-cup-cwait' }, 'Chờ xếp hạng bảng');
      const s = schoolOf(id);
      return h('span', { class: 'p-cup-cteam' },
        markOf(s, 'sm'),
        h('span', { class: 'p-cupc-provwrap' },
          h('span', { class: 'p-cup-cname' }, s ? (s.short || shortName(s)) : String(id)),
          h('span', { class: 'p-cupc-provsub' }, label)));
    };
    const komob = groupsOpen
      ? h('div', { class: 'p-cupc-komob' },
        h('div', { class: 'p-cupc-kostage' },
          h('p', { class: 'p-cup-kolabel' }, 'Vòng 1/8 — tạm tính'),
          // tên thứ lấy từ lịch (st.schedule[2].name = "Thứ Tư") — không viết tay
          // vì dễ sai (vòng bảng kết thúc hết thứ Tư).
          h('p', { class: 'p-cupc-provnote' }, `Vòng bảng chưa đấu xong nên nhánh chưa có cặp thật. Nếu giải dừng ngay hôm nay thì các cặp 1/8 dưới đây sẽ là cặp dựa trên bảng đấu hiện tại — cặp thật chốt sau khi vòng bảng kết thúc (hết ngày ${st.schedule[2].name}).`),
          h('div', { class: 'p-cupc-kolist prov' }, ...R16_SEEDS.map(([g1, g2], i) => {
            const top = st.groups[g1] && st.groups[g1][0] ? st.groups[g1][0].school : null;
            const run = st.groups[g2] && st.groups[g2][1] ? st.groups[g2][1].school : null;
            return h('div', { class: 'p-cupc-korow prov' },
              h('div', { class: 'p-cup-match' },
                provTeam(top, `Nhất bảng ${LETTERS[g1]}`),
                provTeam(run, `Nhì bảng ${LETTERS[g2]}`)),
              h('div', { class: 'p-cupc-kof' }, h('span', {}, `Cặp ${i + 1}/8`)));
          })),
          h('p', { class: 'small muted' }, 'Tứ kết, bán kết và chung kết hiện ra ở đây sau khi vòng 1/8 đấu xong.')))
      : h('div', { class: 'p-cupc-komob' }, ...STAGES.map(stg => {
        const d = STAGE_DAYS[stg.key];
        const isToday = st.dayIdx === d;
        return h('div', { class: 'p-cupc-kostage' },
          h('p', { class: 'p-cup-kolabel' },
            `${stg.label}${isToday ? ' · hôm nay' : st.schedule[d].done ? ' · đã đấu' : ''}`),
          h('div', { class: 'p-cupc-kolist' }, ...stageOf(stg.key).map(m => {
            const r = resMap.get(`${d}|${m.idx}`);
            return h('div', { class: 'p-cupc-korow' },
              h('div', { class: 'p-cup-match' }, teamRow(stg.key, m, 0, true), teamRow(stg.key, m, 1, true)),
              h('div', { class: 'p-cupc-kof' },
                r ? h('span', {}, `Tỉ số: ${fmt(r.ap)} – ${fmt(r.bp)} điểm`) : null,
                r && r.winner ? h('span', { class: 'p-cupc-kowin' }, `${nameOf(r.winner === 'a' ? r.a : r.b)} thắng`) : null,
                r && r.reason && r.reason !== 'pts' ? h('span', { class: 'p-cupc-rchip' }, reasonFull(r.reason)) : null,
                !r && m.a && m.b ? h('span', {}, isToday ? 'Đang mở phiếu hôm nay — xem thẻ trận hôm nay ở trên' : 'Chờ ngày đấu') : null,
                !r && (!m.a || !m.b) ? h('span', {}, 'Chờ các trận trước') : null));
          })));
      }));
    return h('section', { class: 'sheet stack' },
      h('h2', {}, 'Nhánh đấu loại trực tiếp'),
      kodeskw, komob);
  }

  function scheduleSection() {
    return h('section', { class: 'sheet stack' },
      h('h2', {}, 'Lịch tuần'),
      h('div', { class: 'p-cupc-sched' }, ...st.schedule.map(s => h('div', { class: `p-cupc-srow${s.today ? ' today' : ''}` },
        h('span', { class: 'p-cupc-sd' }, fmtDay(s.day)),
        h('span', { class: 'p-cupc-sn' }, s.name),
        h('span', { class: 'p-cupc-sr' }, `${s.round} · ${s.n} trận`),
        s.today ? h('span', { class: 'p-cupc-schip now' }, 'Đang bầu')
          : s.done ? h('span', { class: 'p-cupc-schip done' }, 'Đã chốt ✓') : null))));
  }

  function champsSection() {
    return h('section', { class: 'sheet stack' },
      h('h2', {}, 'Bảng vàng vô địch'),
      st.champions.length
        ? h('div', { class: 'p-cupc-champs' }, ...st.champions.map((c, i) => {
          const cs = schoolOf(c.school);
          return h('div', { class: 'p-cupc-crow' },
            h('span', { class: 'p-cupc-ctiny' }, i === 0 ? trophy() : h('span', { class: 'p-cupc-cdot', 'aria-hidden': 'true' }, String(i + 1))),
            h('span', { class: 'p-cupc-cwk' }, `Tuần ${fmtDay(c.week)}`),
            h('span', { class: 'p-cupc-cmain' }, cs
              ? h('a', { href: `#/truong/${cs.id}`, title: cs.name }, shortName(cs))
              : String(c.school)),
            h('span', { class: 'p-cupc-crun', title: c.runner_up ? fullName(c.runner_up) : null },
              c.runner_up ? `á quân: ${nameOf(c.runner_up)}` : ''));
        }))
        : h('div', { class: 'empty' },
          h('p', {}, 'Chưa có nhà vô địch nào.'),
          // tên thứ lấy từ lịch (st.schedule[6].name = "Chủ nhật")
          h('p', { class: 'small muted' }, `Tuần đầu tiên đang đá — chung kết ${st.schedule[6].name} này sẽ ghi cái tên đầu tiên vào bảng vàng.`)));
  }

  // viết như nói chuyện với học sinh — không dùng "server chốt kết quả", "→", "+3đ", "điểm trận"
  function rulesSection() {
    return h('section', { class: 'sheet stack' },
      h('h2', {}, 'Luật chơi nhanh'),
      h('p', { class: 'small' }, 'Mỗi người một phiếu mỗi trận, đổi ý thoải mái tới hết ngày (giờ Việt Nam). Điểm một trận = số phiếu kéo được, cộng thêm 3 phiếu cho mỗi người bình luận về trường trong ngày trận. Vòng bảng: thắng 3 điểm, hoà 1, thua 0; đồng điểm thì xét hiệu số, rồi tổng điểm, sau cùng là hạt giống.'),
      h('p', { class: 'small' }, 'Vòng loại trực tiếp không có hoà: đội nhiều người bình luận hơn thắng; vẫn hoà thì hạt giống cao hơn đi tiếp — kết quả luôn ghi rõ lý do.'),
      h('p', { class: 'small muted' }, '32 suất dự giải: trước hết là lượt chấm 7 ngày trước khai mạc; chưa đủ thì trường được nhiều người chọn là "trường mình" hơn trước, rồi đến tổng lượt chấm mọi thời; chỉ còn lại mới bốc thăm cố định theo tuần. 8 hạt giống chia mỗi bảng một trường, chốt từ đầu tuần.'));
  }

  function render() {
    const fk = focusKey();
    const y = window.scrollY;
    bodyEl.replaceChildren();
    if (loadErr) {
      bodyEl.append(h('div', { class: 'sheet empty' },
        h('p', {}, 'Chưa tải được dữ liệu cúp.'),
        h('p', { class: 'small muted' }, loadErr),
        h('button', { class: 'btn primary', onclick: () => load() }, 'Thử lại')));
      return;
    }
    if (!st) {
      bodyEl.append(h('div', { class: 'sheet empty' }, h('p', {}, 'Đang tải dữ liệu cúp…')));
      return;
    }
    if (heroIdx != null && !st.todays.some(m => m.idx === heroIdx)) heroIdx = null;
    // mỗi tab chỉ dựng khối của mình — trang "Hôm nay" không còn là cuộn vô tận
    const parts = [];
    if (tab === 'hom-nay') {
      const hm = heroMatch();
      parts.push(homeBanner(), statusBar(), hotStrip(hm), heroCard(hm), progressBlock(), matchesSection());
    } else if (tab === 'bang-dau') {
      parts.push(groupsSection());
    } else if (tab === 'nhanh') {
      parts.push(koSection());
    } else {
      parts.push(scheduleSection(), champsSection(), rulesSection());
    }
    // phần nào null thì bỏ qua — append(null) sẽ in chữ "null" vào trang
    for (const p of parts) if (p) bodyEl.append(p);
    restoreFocus(fk);
    if (y && root.isConnected) window.scrollTo(0, y);
  }

  async function load() {
    loadErr = null;
    try { nhanSt(await api('/cupc')); } catch (err) { loadErr = err.message || 'Lỗi không rõ'; }
    render();
  }

  // đồng hồ chạy từng giây (giờ:phút:giây); tự làm mới ~20s; dừng khi tab ẩn, mở lại tab thì
  // refresh ngay; dọn hết khi rời trang. Khi đếm ngược vượt qua 0 — tự tải kết
  // quả ngày mới, không cần người dùng bấm lại.
  const tick = setInterval(() => {
    if (!countEl || !countEl.isConnected) return;
    countEl.textContent = leftText();
    const ms = leftMs();
    if (prevLeftMs != null && ms <= 0 && prevLeftMs > 0) refreshNow();
    prevLeftMs = ms;
  }, 1000);
  const timer = setInterval(async () => {
    if (document.hidden || !st) return;
    try { nhanSt(await api('/cupc')); render(); } catch { /* giữ số cũ, lần sau thử lại */ }
  }, 20000);
  const onVis = () => { if (!document.hidden && st) refreshNow(); };
  async function refreshNow() {
    try { nhanSt(await api('/cupc')); render(); } catch { /* bỏ qua */ }
  }
  document.addEventListener('visibilitychange', onVis);

  await load();
  return () => {
    clearInterval(tick);
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVis);
  };
}