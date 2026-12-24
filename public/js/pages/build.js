// Xây trường — mỗi ngày góp 1 viên gạch; công trình SVG dựng dần theo 6 mốc.
import { api, h, state, loadBase, crest, schoolLink, fmt, toast, act, schoolPicker } from '../core.js';
// replaceChildren(null) sẽ in ra chữ 'null' nên phải lọc trước
const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter(k => k != null && k !== false));

const STAGES = ['Móng', 'Tầng trệt', 'Tầng 2', 'Mái', 'Cổng', 'Cột cờ'];
// Mốc đầu gần để thấy công trình lên sớm; mốc cuối vẫn là đủ gạch
const MARKS = [0.005, 0.03, 0.1, 0.25, 0.5, 1];
const schoolOf = x => (typeof x === 'string' ? state.byId.get(x) : x) || null;
/** Phần trăm kiểu Việt Nam: 0 → '0%', 12.5 → '12,5%', 52 → '52%'. */
const fmtPct = p => { const r = Math.round(p * 10) / 10; return (Number.isInteger(r) ? String(Math.round(r)) : String(r).replace('.', ',')) + '%'; };
const SVG_NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs, ...kids) => {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
  n.append(...kids);
  return n;
};

/** Công trình dựng dần: mỗi phần là một nhóm; chưa xây = nét đứt mực tím (xem .p-build-svg trong build.css). */
function schoolSvg(stage) {
  const part = (isBuilt, ...shapes) => svg('g', { class: isBuilt ? 'bp-g on' : 'bp-g' }, ...shapes.filter(Boolean));
  const built = k => stage > k; // stage = số mốc đã xây (0..6)
  return svg('svg', { viewBox: '0 0 320 230', class: 'p-build-svg', role: 'img',
    'aria-label': `Công trình trường: đã xây ${stage}/6 mốc — ${STAGES.slice(0, stage).join(', ') || 'chưa có mốc nào'}` },
  svg('line', { x1: 8, y1: 206, x2: 312, y2: 206, class: 'p-build-ground' }),
  // 1. Móng
  part(built(0), svg('rect', { x: 70, y: 192, width: 180, height: 16, class: 'bp', rx: 2 })),
  // 2. Tầng trệt: thân + 2 cửa sổ + cửa chính
  part(built(1),
    svg('rect', { x: 80, y: 132, width: 160, height: 60, class: 'bp' }),
    svg('rect', { x: 96, y: 146, width: 22, height: 22, class: 'bp win' }),
    svg('rect', { x: 202, y: 146, width: 22, height: 22, class: 'bp win' }),
    svg('rect', { x: 148, y: 160, width: 24, height: 32, class: 'bp door' })),
  // 3. Tầng 2: thân + 3 cửa sổ
  part(built(2),
    svg('rect', { x: 80, y: 80, width: 160, height: 52, class: 'bp' }),
    svg('rect', { x: 96, y: 92, width: 22, height: 22, class: 'bp win' }),
    svg('rect', { x: 149, y: 92, width: 22, height: 22, class: 'bp win' }),
    svg('rect', { x: 202, y: 92, width: 22, height: 22, class: 'bp win' })),
  // 4. Mái
  part(built(3), svg('polygon', { points: '66,80 160,38 254,80', class: 'bp' })),
  // 5. Cổng
  part(built(4),
    svg('rect', { x: 24, y: 162, width: 8, height: 44, class: 'bp' }),
    svg('rect', { x: 52, y: 162, width: 8, height: 44, class: 'bp' }),
    svg('rect', { x: 24, y: 162, width: 36, height: 8, class: 'bp' })),
  // 6. Cột cờ
  part(built(5),
    svg('rect', { x: 288, y: 52, width: 4, height: 154, class: 'bp' }),
    svg('polygon', { points: '292,56 318,64 292,72', class: 'bp flag' }),
    svg('rect', { x: 280, y: 200, width: 20, height: 6, class: 'bp' })));
}

/**
 * Ô xây trường: tiến độ /goal, công trình SVG, các mốc, nút góp gạch mỗi ngày.
 * schoolId: trường chỉ định (school.js nhúng); nếu null hiện ô chọn trường.
 * opts.onBrick?: gọi sau khi góp thành công (trang chủ dùng làm mới bảng xếp hạng).
 */
export async function buildBox(el, schoolId, opts = {}) {
  if (!state.schools.length) { try { await loadBase(); } catch { /* danh sách trống */ } }

  let builds = null;       // {goal, items, mine}
  let selId = schoolId || null;
  const root = h('div', { class: 'stack p-build-box' });
  el.append(root);

  const bricksOf = id => {
    const it = (builds?.items || []).find(x => schoolOf(x.school)?.id === id);
    return it ? { bricks: it.bricks || 0, builders: it.builders || 0 } : { bricks: 0, builders: 0 };
  };
  const stageOf = bricks => {
    const goal = builds?.goal || 10000;
    let n = 0;
    for (let k = 1; k <= 6; k++) if (bricks >= Math.round(goal * MARKS[k - 1])) n = k;
    return n;
  };

  function render() {
    if (!builds) {
      fill(root, h('div', { class: 'empty' }, 'Đang tải dữ liệu xây trường…'));
      return;
    }
    const goal = builds.goal || 10000;
    const mine = builds.mine || { today: false, school: null, streak: 0 };
    if (!selId) selId = (state.me && state.me.home) || mine.school || null; // mặc định: trường tôi
    const school = selId ? schoolOf(selId) : null;
    const { bricks, builders } = school ? bricksOf(selId) : { bricks: 0, builders: 0 };
    const stage = stageOf(bricks);
    const pct = Math.min(100, goal > 0 ? bricks * 100 / goal : 0);

    const pickerRow = schoolId ? null : h('div', { class: 'stack' },
      h('span', { class: 'small muted' }, 'Trường bạn muốn xây'),
      schoolPicker({ value: selId, label: 'Trường muốn xây', onpick: s => { selId = s.id; render(); } }));

    const nextStage = stage < 6 ? STAGES[stage] : null;
    const nextAt = stage < 6 ? Math.round(goal * MARKS[stage]) : goal;

    const contribute = h('button', {
      class: 'btn primary p-build-give',
      disabled: (!school || mine.today) ? true : null,
      onclick: act(async () => {
        const r = await api('/brick', { school: selId });
        const it = (builds.items || []).find(x => schoolOf(x.school)?.id === selId);
        if (it) Object.assign(it, { bricks: r.bricks, builders: r.builders });
        else (builds.items = builds.items || []).push({ school: selId, bricks: r.bricks, builders: r.builders });
        builds.items.sort((a, b) => b.bricks - a.bricks || (a.school < b.school ? -1 : 1)); // cùng thứ tự với máy chủ
        builds.mine = { today: true, school: selId, streak: r.streak };
        render();
        if (opts.onBrick) opts.onBrick();
        toast(stageOf(r.bricks) > stage ? `Viên gạch mới! Công trình lên mốc “${STAGES[stageOf(r.bricks) - 1]}”.` : 'Cảm ơn bạn đã góp 1 viên gạch!');
      })
    }, mine.today ? `Hôm nay bạn đã góp cho ${schoolOf(mine.school)?.short || 'một trường'}, mai góp tiếp nhé` : 'Góp 1 viên gạch 🧱');

    const steps = h('ol', { class: 'p-build-steps' }, STAGES.map((name, i) => h('li', {
      class: i < stage ? 'p-build-step done' : i === stage ? 'p-build-step cur' : 'p-build-step'
    }, h('span', {}, name), h('span', { class: 'small muted num' }, `${fmt(Math.round(goal * MARKS[i]))} viên`))));

    fill(root, 
      pickerRow,
      h('div', { class: 'row p-build-now' },
        school ? [crest(school), h('div', { class: 'grow' }, h('strong', {}, school.name),
          h('div', { class: 'muted small' }, `${fmt(bricks)} / ${fmt(goal)} viên · ${fmt(builders)} người góp`))]
          : [h('span', { class: 'muted' }, 'Chưa chọn trường — chọn trường để bắt đầu xây.')]),
      h('div', { class: 'p-build-track', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': goal, 'aria-valuenow': Math.min(bricks, goal),
        'aria-label': `Tiến độ xây trường ${school ? school.name : ''}` },
        h('div', { class: 'p-build-fill', style: { width: pct.toFixed(1) + '%' } }),
        // có gạch mà làm tròn ra 0% thì ghi "<1%" — số gạch thật đã hiện ở dòng trên
        h('span', { class: 'p-build-pct num' }, bricks > 0 && pct < 1 ? '<1%' : fmtPct(pct))),
      schoolSvg(stage),
      steps,
      h('p', { class: 'small muted p-build-next' },
        stage >= 6 ? 'Công trình đã hoàn thành — trọn vẹn 10.000 viên gạch!'
          : `Còn ${fmt(Math.max(0, nextAt - bricks))} viên nữa đến mốc “${nextStage}”.`),
      h('div', { class: 'row' }, contribute,
        h('span', { class: 'small num ' + (mine.streak > 0 ? 'p-build-streak' : 'muted') },
          mine.streak > 0 ? `Chuỗi ngày góp: ${fmt(mine.streak)} ngày` : 'Góp đều mỗi ngày để mở chuỗi ngày')),
      !schoolId && school ? h('p', { class: 'small muted' }, rankNote(selId)) : null);
  }

  function rankNote(id) {
    const i = (builds?.items || []).findIndex(x => schoolOf(x.school)?.id === id);
    return i >= 0 ? `Trường này đang xếp thứ ${i + 1} trong bảng gạch.` : builds.mine?.today ? 'Trường này chưa có viên gạch nào.' : 'Trường này chưa có viên gạch nào, bạn mở hàng nhé!';
  }

  try { builds = await api('/builds'); } catch (err) {
    fill(root, h('div', { class: 'empty' }, h('p', {}, err.message),
      h('button', { class: 'btn', onclick: async () => { try { builds = await api('/builds'); render(); } catch (e2) { toast(e2.message); } } }, 'Thử lại')));
    return;
  }
  render();
}

export default async function (el, params, query) {
  try { await loadBase(); } catch { /* danh sách trống */ }
  const root = h('div', { class: 'p-build page' });
  const box = h('div', { class: 'sheet stack' });
  const boardBox = h('div', { class: 'sheet stack' });
  root.append(
    h('header', { class: 'stack' },
      h('h1', {}, 'Xây trường'),
      h('p', { class: 'muted' }, 'Mỗi ngày góp 1 viên gạch cho trường mình yêu — cùng nhau xây đến 10.000 viên, công trình hiện ra từng mốc.')),
    box, boardBox);
  el.append(root);

  async function loadBoard() {
    let d;
    try { d = await api('/builds'); } catch { return; }
    const items = d.items || [];
    const me = d.mine || {};
    fill(boardBox, 
      h('h2', {}, 'Bảng xếp hạng những trường nhiều gạch'),
      items.length
        ? h('ol', { class: 'list p-build-board' }, items.map((it, i) => {
          const s = schoolOf(it.school);
          return h('li', { class: 'row' + (s && s.id === me.school ? ' p-build-me' : '') },
            h('span', { class: 'num p-build-rank' }, String(i + 1)),
            s ? crest(s) : h('span', { class: 'crest p-build-unknown', 'aria-hidden': 'true' }, '?'),
            h('span', { class: 'grow' }, s ? schoolLink(s) : String(it.school)),
            h('strong', { class: 'num' }, `${fmt(it.bricks)} viên`),
            h('span', { class: 'small muted' }, `${fmt(it.builders)} người góp`));
        }))
        : h('div', { class: 'empty' },
          h('p', {}, 'Chưa có viên gạch nào.'),
          h('p', { class: 'small muted' }, 'Viên gạch đầu tiên sẽ được ghi vào lịch sử — góp ngay hôm nay nhé!')));
  }

  await buildBox(box, query && query.get('t') ? query.get('t') : null, { onBrick: loadBoard });
  await loadBoard();
}