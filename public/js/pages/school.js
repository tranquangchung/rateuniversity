// Hồ sơ trường: phiếu điểm, chấm điểm 1–10, histogram, trung vị, xu hướng 30 ngày,
// nhóm chấm cao/thấp nhất, góp gạch + tranh luận (nhúng module khác, hỏng thì bỏ qua).
import { api, h, state, loadBase, crest, schoolLink, scoreMark, fmt, rate, unrate, setHome, toast, act, cheer } from '../core.js';
import { shareRow } from '../shareui.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs) => {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
  return n;
};
const TYPE_LABEL = { cong: 'Công lập', tu: 'Tư thục' };

/** Biểu đồ cột điểm 1–10 bằng div thuần: cột màu theo --s1..--s10, có nhãn số lượt và số điểm. */
function histogram(hist) {
  const max = Math.max(1, ...hist);
  const wrap = h('div', { class: 'p-hist', role: 'img', 'aria-label': 'Phân bố số lượt chấm cho từng mức điểm từ 1 đến 10' });
  hist.forEach((n, i) => {
    const score = i + 1;
    wrap.append(h('div', { class: 'p-hist-col', title: `${fmt(n)} lượt chấm ${score} điểm` },
      h('div', { class: 'p-hist-track' },
        h('div', { class: 'p-hist-bar', style: { height: `${n ? Math.max(3, Math.round((n / max) * 100)) : 0}%`, background: `var(--s${score})` } })),
      h('div', { class: 'p-hist-count num' }, n ? fmt(n) : ''),
      h('div', { class: 'p-hist-score num' }, String(score))));
  });
  return wrap;
}

/** Xu hướng 30 ngày: đường SVG nhỏ, mỗi chấm là một ngày có chấm điểm. */
function trendSvg(trend) {
  const W = 320, H = 64, pad = 6, n = trend.length;
  const xs = i => pad + (n === 1 ? (W - 2 * pad) / 2 : (i * (W - 2 * pad)) / (n - 1));
  const ys = v => H - pad - (Math.min(10, Math.max(0, v)) / 10) * (H - 2 * pad);
  const s = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'p-trend-svg', role: 'img', 'aria-label': 'Xu hướng điểm trung bình 30 ngày gần nhất' });
  s.append(svgEl('line', { x1: pad, y1: H - pad, x2: W - pad, y2: H - pad, class: 'p-trend-base' }));
  if (n > 1) s.append(svgEl('polyline', { points: trend.map((d, i) => `${xs(i).toFixed(1)},${ys(d.avg).toFixed(1)}`).join(' '), class: 'p-trend-line' }));
  for (const [i, d] of trend.entries()) s.append(svgEl('circle', { cx: xs(i).toFixed(1), cy: ys(d.avg).toFixed(1), r: 2.4, class: 'p-trend-dot' }));
  return s;
}

const dateLabel = iso => { try { return new Date(iso).toLocaleDateString('vi-VN'); } catch { return String(iso); } };

export default async function (el, params, query) {
  const id = (params[0] || '').toLowerCase();
  try { await loadBase(); } catch { /* danh sách trống — vẫn gọi được API hồ sơ trường */ }

  const root = h('div', { class: 'p-school page' });
  el.append(root);

  if (!id) {
    root.append(h('div', { class: 'sheet empty' }, 'Thiếu tên trường trong địa chỉ. Về bản đồ và chọn một trường nhé.'));
    return;
  }

  // Hai hộp nhúng (xây trường, tranh luận) tạo một lần; module hỏng thì để nguyên ẩn.
  // Hộp xây chỉ bỏ ẩn SAU khi buildBox đã vẽ xong nội dung: buildBox chờ gọi
  // /builds mới render, mà ẩn-bỏ ngay từ đầu thì trong lúc chờ hiện ra một thẻ
  // trắng rỗng giữa hàng nút chia sẻ và ô soạn tranh luận.
  const buildSheet = h('div', { class: 'sheet stack', hidden: true });
  const debateSheet = h('div', { class: 'sheet stack', hidden: true });
  import('./build.js').then(async m => { await m.buildBox(buildSheet, id, { onBrick: refresh }); buildSheet.hidden = false; }).catch(() => { /* chưa có build.js */ });
  import('./debate.js').then(m => { m.debateBox(debateSheet, id); debateSheet.hidden = false; }).catch(() => { /* chưa có debate.js */ });

  // Câu khen của lượt chấm gần nhất (toast một dòng trên điện thoại không đủ chỗ hiện
  // trọn câu so sánh) — giữ lại để in bền xuống thẻ chấm sau khi refresh.
  const lastCheer = new Map();

  async function refresh() {
    if (!root.firstChild) root.append(h('div', { class: 'sheet empty' }, 'Đang tải hồ sơ trường…'));
    let data;
    try { data = await api('/school/' + encodeURIComponent(id)); }
    catch (err) {
      root.replaceChildren(h('div', { class: 'sheet empty' },
        h('p', {}, state.schools.length && !state.byId.has(id) ? 'Không có trường nào ở địa chỉ này.' : err.message || 'Không tải được hồ sơ trường này.'),
        h('p', {}, h('a', { class: 'btn', href: '#/' }, 'Về bản đồ tìm trường'))));
      return;
    }
    render(data);
  }

  function render(data) {
    const s = data.school;
    const mine = state.me.ratings ? state.me.ratings[id] : undefined;

    // ----- Phiếu điểm -----
    const head = h('div', { class: 'sheet p-school-head' },
      crest(s, 'lg'),
      h('div', { class: 'p-school-headinfo' },
        h('h1', {}, s.name),
        h('p', { class: 'muted' },
          [s.province, s.founded ? `Thành lập năm ${s.founded}` : null, TYPE_LABEL[s.type]].filter(Boolean).join(' · ')),
        h('p', { class: 'row p-school-chips' },
          h('span', { class: 'p-school-chip' }, data.rank ? `Hạng ${fmt(data.rank)} cả nước` : `Còn ${Math.max(1, 3 - s.count)} lượt chấm nữa để lên hạng`),
          h('span', { class: 'p-school-chip' }, `${fmt(s.count)} lượt chấm`))),
      // Khoanh đỏ to = điểm xếp hạng (cùng số với Xếp hạng/trang đầu/So sánh);
      // chưa lên hạng thì chữ xám ghi trung bình kèm nhãn, không trộn hai con số.
      h('div', { class: 'p-school-score' },
        scoreMark(s.points, 'big'),
        h('span', { class: 'muted small' }, s.points != null ? 'điểm xếp hạng' : (s.avg != null ? `chưa lên hạng · trung bình ${fmt(s.avg)}` : 'chưa có điểm'))));

    // ----- Chấm điểm -----
    const btns = h('div', { class: 'p-rate-row', role: 'group', 'aria-label': 'Chấm điểm từ 1 đến 10' });
    for (let n = 1; n <= 10; n++) {
      btns.append(h('button', {
        class: 'btn p-rate-btn', type: 'button',
        'aria-pressed': mine === n ? 'true' : 'false',
        'aria-label': `Chấm ${n} điểm`,
        title: n <= 3 ? 'Quá tệ' : n <= 6 ? 'Tàm tạm' : n <= 8 ? 'Tốt' : 'Tuyệt vời',
        onclick: act(async () => {
          const r = await rate(id, n);
          // Câu nói vui theo điểm + so với người chấm khác.
          const line = cheer(n, r.below, r.above);
          lastCheer.set(id, line);
          toast(`Cảm ơn bạn đã chấm ${n} điểm cho ${s.short}. ${line}`);
          await refresh();
        }),
      }, String(n)));
    }
    const rateCard = h('div', { class: 'sheet stack' },
      h('h2', {}, 'Bạn chấm trường này mấy điểm?'),
      h('p', { class: 'muted small' }, 'Thang 1 (quá tệ) đến 10 (tuyệt vời). Bấm một ô số là xong, không cần đăng nhập. Mỗi người chỉ tính một điểm gần nhất cho mỗi trường.'),
      btns,
      mine != null ? h('div', { class: 'row small' }, 'Bạn đã chấm:', scoreMark(mine),
        h('button', { class: 'btn', type: 'button', onclick: act(async () => { await unrate(id); toast(`Đã bỏ điểm của ${s.short}.`); await refresh(); }) }, 'Bỏ điểm này')) : null,
      // Câu khen in bền dưới nút (xuống dòng trọn câu) — điện thoại toast một dòng không đủ chỗ.
      mine != null && lastCheer.has(id) ? h('p', { class: 'muted small' }, lastCheer.get(id)) : null);

    // ----- Phân bố điểm -----
    const statsBody = !s.count
      ? h('div', { class: 'empty' }, 'Chưa có lượt chấm nào cho trường này. Bạn là người đầu tiên chứ?')
      : h('div', { class: 'stack' },
          histogram(Array.isArray(data.histogram) ? data.histogram : []),
          h('p', { class: 'muted small' }, 'Mỗi cột là số người chấm mức điểm đó.'),
          data.median == null || s.count < 5 ? null : h('p', {}, 'Điểm ở giữa khi xếp từ thấp tới cao là ', h('b', { class: 'num' }, fmt(data.median)), ': nửa số người chấm cho ', fmt(data.median), ' điểm trở xuống, nửa còn lại cho ', fmt(data.median), ' điểm trở lên.'),
          h('p', { class: 'muted small' },
            `${fmt(data.supporters || 0)} người cho điểm 10 · ${fmt(data.bricks || 0)} viên gạch · ${fmt(data.builders || 0)} người góp gạch`));
    const statsCard = h('div', { class: 'sheet stack' }, h('h2', {}, 'Mọi người chấm thế nào?'), statsBody);

    // ----- Xu hướng 30 ngày -----
    const trend = Array.isArray(data.trend) ? data.trend : [];
    const trendCard = h('div', { class: 'sheet stack' },
      h('h2', {}, 'Xu hướng 30 ngày'),
      trend.length >= 2
        ? h('div', { class: 'stack' },
            trendSvg(trend),
            h('p', { class: 'muted small' }, `Từ ${dateLabel(trend[0].date)} đến ${dateLabel(trend[trend.length - 1].date)} — mỗi chấm là một ngày có người chấm.`))
        : h('p', { class: 'muted' }, 'Cần ít nhất 2 ngày có lượt chấm để vẽ xu hướng — quay lại sau ít nhất một ngày nữa bạn nhé.'));

    // ----- Nhóm chấm cao nhất / thấp nhất -----
    const groupRow = g => {
      const gs = state.byId.get(g.school);
      return h('li', { class: 'p-group-row' },
        gs ? crest(gs) : null,
        h('span', { class: 'p-group-name' }, gs ? schoolLink(gs) : h('span', { class: 'muted' }, g.school)),
        h('span', { class: 'p-group-side' },
          h('span', { class: 'muted small num' }, `${fmt(g.count)} lượt`),
          scoreMark(g.avg)));
    };
    const groupList = (arr, emptyMsg) => (arr && arr.length)
      ? h('ul', { class: 'list' }, arr.map(groupRow))
      : h('div', { class: 'empty' }, emptyMsg);
    const GROUP_SUB = 'Gom người chấm theo trường họ học. Mỗi trường cần ít nhất 3 người chấm mới hiện.';
    const groupsCard = h('div', { class: 'sheet stack' },
      h('h2', {}, 'Người trường nào chấm cao, trường nào chấm thấp?'),
      h('p', { class: 'muted small' }, GROUP_SUB),
      h('div', { class: 'cols' },
        h('div', { class: 'stack' },
          h('h3', {}, 'Từ 5,5 trở lên'),
          groupList(data.highest, 'Chưa có trường nào.')),
        h('div', { class: 'stack' },
          h('h3', {}, 'Dưới 5,5'),
          groupList(data.lowest, 'Chưa có trường nào.'))));

    // ----- Hành động -----
    const isHome = state.me.home === id;
    const actions = h('div', { class: 'row p-school-actions' },
      h('a', { class: 'btn', href: `#/so-sanh?a=${encodeURIComponent(id)}` }, 'So sánh với trường khác'),
      h('a', { class: 'btn', href: `#/doi-thu?t=${encodeURIComponent(id)}` }, 'Đồng minh và đối thủ'),
      isHome
        ? h('button', { class: 'btn primary', type: 'button', disabled: true, 'aria-pressed': 'true' }, 'Đây là trường của bạn')
        : h('button', {
            class: 'btn', type: 'button',
            onclick: act(async () => {
              await setHome(id);
              toast(`Đã đặt ${s.name} làm trường của bạn.`);
            }),
          }, 'Tôi học trường này'));

    // Hàng nút chia sẻ nằm ngay dưới hàng hành động, trên hai hộp nhúng.
    // Đây là chia sẻ từ HỒ SƠ trường — liên kết /s/<mã>?ve=truong, tiêu đề hợp với việc
    // chấm điểm, không phải lời mời "ai yêu, ai ghét".
    root.replaceChildren(head, rateCard, statsCard, trendCard, groupsCard, actions, shareRow(id, { ve: 'truong' }), buildSheet, debateSheet);
  }

  addEventListener('home', refresh);
  await refresh();
  return () => removeEventListener('home', refresh);
}