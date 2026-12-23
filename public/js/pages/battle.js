// Đấu trường hôm nay — hai trường đối đầu, bấm để bầu, đếm ngược tới hết ngày.
import { api, h, state, loadBase, crest, schoolLink, fmt, toast, act } from '../core.js';

let tick = null; // interval của đồng hồ đếm ngược; dọn dẹp phải clearInterval

const fmtDate = d => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : (d || '');
};

function countdownText(ms) {
  if (ms <= 0) return '00:00:00';
  const s = Math.floor(ms / 1000);
  const p = n => String(n).padStart(2, '0');
  const days = Math.floor(s / 86400);
  const rest = s % 86400;
  const core = `${p(Math.floor(rest / 3600))}:${p(Math.floor(rest / 60) % 60)}:${p(rest % 60)}`;
  return days > 0 ? `${days} ngày ${core}` : core;
}

function sideCard(d, school, mine, onVote) {
  const total = (d.votesA || 0) + (d.votesB || 0);
  const chosen = mine === school.side;
  const isA = school.side === 'a';
  const v = isA ? d.votesA : d.votesB;
  const pct = total > 0 ? Math.round(v * 100 / total) : 0;
  const s = state.byId.get(school.id);
  return h('div', { class: `p-battle-side sheet ${chosen ? 'p-battle-chosen' : ''}` },
    h('div', { class: 'p-battle-id' },
      s ? crest(s) : h('span', { class: 'crest p-battle-unknown', 'aria-hidden': 'true' }, '?'),
      h('div', { class: 'p-battle-names' },
        s ? schoolLink(s) : h('strong', {}, school.id),
        s ? h('div', { class: 'muted small' }, s.province) : null)),
    mine
      ? h('div', { class: 'p-battle-bar', role: 'img', 'aria-label': `${pct}% phiếu cho ${s ? s.short : school.id}` },
        h('div', { class: 'p-battle-fill', style: { width: pct + '%' } }),
        h('span', { class: 'p-battle-pct num' }, total > 0 ? `${pct}%` : '–'))
      : null,
    mine && total > 0 ? h('div', { class: 'muted small num' }, `${fmt(v)} phiếu`) : null,
    h('button', {
      class: `btn ${chosen ? 'primary' : ''} p-battle-vote`,
      'aria-pressed': chosen ? 'true' : 'false',
      onclick: act(() => onVote(school.side))
    }, chosen ? 'Phiếu của bạn' : 'Bầu cho trường này'));
}

function historyRow(item) {
  const a = state.byId.get(item.a), b = state.byId.get(item.b);
  const name = (s, fallback) => s ? s.short : fallback;
  const win = item.votesA > item.votesB ? a : item.votesB > item.votesA ? b : null;
  return h('li', { class: 'p-battle-hist-row' },
    h('span', { class: 'muted small num p-battle-hist-date' }, fmtDate(item.date)),
    h('div', { class: 'grow' },
      h('div', {}, `${name(a, item.a)} vs ${name(b, item.b)}`),
      h('div', { class: 'muted small num' }, `${fmt(item.votesA)} – ${fmt(item.votesB)}`)),
    h('span', { class: 'small p-battle-hist-win' }, win ? `Thắng: ${win.short}` : 'Hòa'));
}

export default async function (el, params, query) {
  if (!state.schools.length) await loadBase();

  const root = h('div', { class: 'p-battle page' });
  el.append(root);

  const duelBox = h('div', { class: 'sheet stack' });
  const clockBox = h('div', { class: 'row p-battle-clock' });
  const histBox = h('div', { class: 'sheet stack' });
  root.append(
    h('header', { class: 'stack' },
      h('h1', {}, 'Đấu trường hôm nay'),
      h('p', { class: 'muted' }, 'Mỗi ngày một cặp trường so tài — bạn bầu một bên, đổi phiếu được tới hết ngày.')),
    clockBox, duelBox, histBox);

  let data = null;

  function startCountdown(endsAt) {
    clearInterval(tick);
    const out = h('span', { class: 'num p-battle-count', 'aria-live': 'off' }, '…');
    clockBox.replaceChildren(
      h('span', { class: 'muted' }, 'Cặp đấu này còn:'), out,
      h('button', { class: 'btn small p-battle-refresh', hidden: true, onclick: act(() => load() ) }, 'Xem cặp mới nhất'));
    const refreshBtn = clockBox.lastChild;
    const target = new Date(endsAt).getTime();
    if (Number.isNaN(target)) { out.textContent = '—'; clearInterval(tick); tick = null; return; }
    const paint = () => {
      const left = target - Date.now();
      out.textContent = countdownText(left);
      if (left <= 0) {
        clearInterval(tick); tick = null;
        out.textContent = 'Đã hết giờ — cảm ơn phiếu của bạn!';
        refreshBtn.hidden = false;
      }
    };
    paint();
    if (!Number.isNaN(target) && target - Date.now() > 0) tick = setInterval(paint, 1000);
  }

  async function onVote(side) {
    data = await api('/battle/vote', { side });
    render();
    toast('Đã ghi nhận phiếu bầu của bạn.');
  }

  function render() {
    if (!data || !data.a || !data.b) {
      duelBox.replaceChildren(h('div', { class: 'empty' },
        h('p', {}, 'Chưa có cặp đấu nào hôm nay.'),
        h('p', { class: 'small muted' }, 'Cặp đấu mới được chọn mỗi ngày — quay lại sau nhé!')));
      clockBox.replaceChildren();
      return;
    }
    const a = { id: data.a, side: 'a' }, b = { id: data.b, side: 'b' };
    startCountdown(data.endsAt);
    duelBox.replaceChildren(
      h('div', { class: 'p-battle-duel' },
        sideCard(data, a, data.mine, onVote),
        h('div', { class: 'p-battle-vs', 'aria-hidden': 'true' }, 'vs'),
        sideCard(data, b, data.mine, onVote)),
      h('p', { class: 'muted small' }, data.mine
        ? 'Thích bên khác? Bấm nút bên kia để đổi phiếu — vẫn tính tới hết ngày hôm nay.'
        : 'Bấm “Bầu” ở một trong hai bên. Sau khi bầu sẽ thấy tỉ lệ phiếu.'));
  }

  async function load() {
    try {
      data = await api('/battle');
    } catch (err) {
      duelBox.replaceChildren(h('div', { class: 'empty' }, h('p', {}, err.message)));
      return;
    }
    render();
    histBox.replaceChildren(
      h('h2', {}, '7 ngày gần đây'),
      (data.history && data.history.length)
        ? h('ul', { class: 'list' }, data.history.map(historyRow))
        : h('div', { class: 'empty' }, h('p', {}, 'Chưa có trận nào kết thúc.'),
          h('p', { class: 'small muted' }, 'Kết quả các trận trước sẽ hiện ở đây — hôm nay là khởi đầu!')));
  }

  await load();
  return () => clearInterval(tick);
}