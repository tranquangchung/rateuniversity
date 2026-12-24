// Tranh luận — khách đọc được, viết thì cần đăng nhập Google; school.js nhúng qua debateBox().
import { api, h, state, loadBase, crest, schoolLink, scoreMark, ago, toast, act, schoolPicker } from '../core.js';
import { ANON, openProfileDialog, personAvatar } from '../profile.js';

const TABS = [['hot', 'Nổi bật'], ['new', 'Mới nhất'], ['mine', 'Của tôi']];
const REMINDER = 'Tranh luận về trường, đừng công kích người.';
const NEED_LOGIN_MSG = 'Bạn đăng nhập Google để bình luận nhé.';
const schoolOf = x => (typeof x === 'string' ? state.byId.get(x) : x) || null;

// Biểu tượng vẽ SVG cùng nét với thanh điều hướng dưới (index.html .p-bar, stroke 1.8 bo tròn):
// emoji 👍👎💬 hiện thành ô vuông trên hệ thống không có font emoji.
const svgNS = 'http://www.w3.org/2000/svg';
const svgPath = d => { const p = document.createElementNS(svgNS, 'path'); p.setAttribute('d', d); return p; };
// Cỡ và nét vẽ đặt ngay trên icon: thẻ bài viết dùng ở nhiều trang, không trông vào CSS từng trang (#63).
const ICON = { width: 17, height: 17, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
const svgEl = (...kids) => { const s = document.createElementNS(svgNS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); for (const [k, v] of Object.entries(ICON)) s.setAttribute(k, v); s.append(...kids); return s; };
const THUMB_UP = ['M7 10.5l3.6-6.4a1.7 1.7 0 0 1 3.2 1.1L13 9.5h4.7a2 2 0 0 1 2 2.3l-1 6a2 2 0 0 1-2 1.7H7z', 'M7 10.5H4.3a1.3 1.3 0 0 0-1.3 1.3v6.9a1.3 1.3 0 0 0 1.3 1.3H7z'];
const iconThumbUp = () => svgEl(...THUMB_UP.map(svgPath));
const iconThumbDown = () => { const g = document.createElementNS(svgNS, 'g'); g.setAttribute('transform', 'rotate(180 12 12)'); g.append(...THUMB_UP.map(svgPath)); return svgEl(g); };
const iconReply = () => svgEl(svgPath('M5 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z'));

/**
 * Bài viết rút gọn cho trang khác dùng (trang so sánh hiện "Sinh viên nói gì"):
 * cùng kiểu vẽ với bài ở trang Tranh luận nhưng không có nút hành động (bỏ phiếu/trả lời/báo cáo).
 * opts.topic=false thì ẩn nhãn "→ trường" (dùng khi cả danh sách đã gắn sẵn trường ở tiêu đề).
 */
export function postCard(p, opts = {}) {
  const writer = p.home ? schoolOf(p.home) : null;
  const topic = opts.topic !== false && p.school ? schoolOf(p.school) : null;
  return h('article', { class: 'p-debate-post p-cmp-post' },
    h('div', { class: 'row p-debate-head' },
      writer ? crest(writer) : personAvatar(p, 'p-debate-guest'),
      h('div', { class: 'grow stack p-debate-meta' },
        h('div', { class: 'row p-debate-meta-row' },
          p.nick ? h('span', { class: 'small p-debate-nick' }, p.nick) : null,
          writer ? h('span', { class: 'small muted p-debate-wschool' }, '· ', schoolLink(writer)) : null,
          topic
            ? h('span', { class: 'row p-debate-topic' },
              h('span', { class: 'muted', 'aria-hidden': 'true' }, '→'),
              schoolLink(topic))
            : null),
        h('span', { class: 'row p-debate-timerow' },
          h('span', { class: 'small muted' }, ago(p.at))))), // dấu ) thứ 5 đóng p-debate-head; text/acts là anh em của head trong article
    h('div', { class: 'p-debate-text' }, p.text),
    // không khoe "Thích 0" — chỉ hiện số thích khi có thật
    p.up ? h('div', { class: 'row p-debate-acts' }, iconThumbUp(), h('span', { class: 'num p-debate-icount' }, String(p.up))) : null);
}

// Chữ đang gõ dở, giữ qua chuyển tab lẫn chuyển trang (mất khi tải lại)
const drafts = new Map();

/** Ô tranh luận đầy đủ (soạn tin + tab + danh sách). schoolId: chỉ lấy bài của trường đó (tuỳ chọn).
 *  opts.openCompose: mở sẵn ô soạn tin thay vì dòng gọn ("#…&write=1" từ trang so sánh). */
export async function debateBox(el, schoolId, opts = {}) {
  if (!state.schools.length) { try { await loadBase(); } catch { /* danh sách trống */ } }

  const filterSchool = schoolId || null;
  let sort = 'hot';
  let posts = [];
  let next = null;
  let dupNicks = new Set(); // biệt danh có từ 2 mã khác nhau trong danh sách — chỉ những biệt danh này được hiện badge "#"
  let target = filterSchool ? schoolOf(filterSchool) : null; // trường "nói tới" trong ô soạn
  const openReplies = new Set();
  const expandedReplies = new Set();
  const reportedIds = new Set(); // bài mình đã bấm "Báo cáo" trong phiên này — cùng với p.reported (server trả về) để nút thành "Đã báo cáo"

  const listBox = h('div', { class: 'stack' });
  const composeBox = h('div', { class: 'sheet stack p-debate-compose' });
  el.append(composeBox, listBox);

  // ---- Trạng thái đăng nhập ----
  const me = () => state.me || {};
  const isGuest = () => !me().user;
  const loginHref = () => '/auth/google?next=' + encodeURIComponent(location.hash || '#/tranh-luan');
  const needLogin = () => {
    if (!isGuest()) return true;
    toast(NEED_LOGIN_MSG);
    return false;
  };

  // ---- Ô soạn tin (đổi theo trạng thái đăng nhập) ----
  // Thu gọn ô viết còn đúng một dòng "Bạn nghĩ gì về trường?", bấm mới mở — màn đầu
  // của trang là danh sách bài viết như bảng tin, không bị ô soạn to đùng đẩy xuống.
  let draft = drafts.get('bai:' + filterSchool) || '';
  let composing = !!opts.openCompose; // false: một dòng gọn — true: mở trọn ô soạn (write=1 mở sẵn từ trang khác)
  function renderCompose() {
    const user = me().user;
    if (!composing) {
      composeBox.replaceChildren(
        h('button', {
          class: 'p-debate-strip', type: 'button', 'aria-expanded': 'false',
          onclick: () => { composing = true; renderCompose(); composeBox.querySelector('textarea')?.focus(); },
        },
          h('span', { class: 'p-debate-strip-q' }, 'Bạn nghĩ gì về trường?'),
          h('span', { class: 'small muted p-debate-strip-hint' },
            !user ? 'Đăng nhập để viết' : draft.trim() ? 'Bài đang viết dở — bấm để viết tiếp' : 'Viết bài…')));
      return;
    }
    if (!user) {
      // Khách bấm mở dòng mời: hiện lời mời đăng nhập, đóng lại được.
      composeBox.replaceChildren(
        h('div', { class: 'row p-debate-authrow' },
          h('p', { class: 'muted small grow' }, 'Khách vẫn đọc được mọi bài viết. Đăng nhập để chia sẻ cảm nhận của bạn:'),
          h('button', { class: 'btn', type: 'button', onclick: () => { composing = false; renderCompose(); } }, 'Đóng')),
        me().loginEnabled
          ? h('a', { class: 'btn primary', href: loginHref() }, 'Đăng nhập Google để bình luận')
          : me().devLogin
            ? h('a', { class: 'btn p-debate-devlink', href: '/auth/dev?name=thu' }, 'Đăng nhập để viết bài')
            : h('p', { class: 'p-debate-soon' }, 'Sắp mở phần viết bài. Bạn quay lại sau nhé.'),
        h('p', { class: 'small muted p-debate-reminder' }, REMINDER));
      return;
    }

    const ta = h('textarea', { class: 'input', maxlength: 500, rows: 4, placeholder: 'Bạn nghĩ gì về trường hôm nay? Viết bằng tiếng Việt, thân thiện nhé…' });
    const counter = h('span', { class: 'small muted num p-debate-counter', 'aria-live': 'polite' }, '0/500');
    ta.addEventListener('input', () => {
      draft = ta.value; drafts.set('bai:' + filterSchool, draft);
      counter.textContent = `${ta.value.length}/500`;
      submit.disabled = !ta.value.trim();
    });

    const home = me().home ? schoolOf(me().home) : null;
    const identity = home
      ? h('p', { class: 'small' }, 'Bài sẽ ghi bạn học ', h('strong', {}, home.name), '.')
      : h('p', { class: 'small muted' }, 'Bạn chưa chọn trường nên bài sẽ không ghi trường. ',
        h('button', { class: 'p-debate-edit', type: 'button', onclick: () => document.getElementById('home-btn').click() }, 'Chọn trường của bạn'));

    const targetRow = h('div', { class: 'stack' },
      h('span', { class: 'small muted' }, 'Trường bạn muốn nói tới (không bắt buộc)'),
      schoolPicker({ value: target ? target.id : null, label: 'Trường nói tới', onpick: s => { target = s; } }));

    const submit = h('button', { class: 'btn primary p-debate-send', disabled: true }, 'Đăng bài');
    submit.addEventListener('click', act(async () => {
      const text = ta.value.trim();
      if (!text || !needLogin()) return;
      const r = await api('/posts', { text, school: target ? target.id : undefined });
      posts.unshift(r.post);
      ta.value = draft = ''; drafts.delete('bai:' + filterSchool);
      composing = false; renderCompose(); // đăng xong: thu gọn lại, danh sách bài chiếm lại màn hình
      renderList();
      toast('Đã đăng bài của bạn.');
    }));

    ta.value = draft; counter.textContent = `${draft.length}/500`; submit.disabled = !draft.trim(); // đổi trường không làm mất bài đang viết
    composeBox.replaceChildren(
      h('div', { class: 'row p-debate-compose-head' },
        h('h2', { class: 'grow' }, 'Viết bài tranh luận'),
        h('button', { class: 'btn small', type: 'button', onclick: () => { composing = false; renderCompose(); } }, 'Thu gọn')),
      identity,
      // Đổi tên/ảnh đại diện giờ nằm trong hộp "Sửa hồ sơ" (dùng chung với trang "Tôi").
      h('p', { class: 'small p-debate-asrow' }, 'Đăng với tên ',
        h('strong', { class: 'p-debate-nick' }, user.nick || ANON), ' · ',
        h('button', { class: 'p-debate-edit', type: 'button', onclick: () => openProfileDialog(false) }, 'Sửa')),
      targetRow,
      ta,
      h('div', { class: 'row' }, counter, h('span', { class: 'grow' }), submit),
      h('p', { class: 'small muted p-debate-reminder' }, REMINDER));
  }

  // ---- Tab ----
  const tabRow = h('div', { class: 'row p-debate-tabs', role: 'tablist', 'aria-label': 'Lọc bài viết' },
    TABS.map(([v, label]) => h('button', {
      class: 'btn', role: 'tab', 'aria-selected': sort === v ? 'true' : 'false',
      onclick: () => { sort = v; [...tabRow.children].forEach(b => b.setAttribute('aria-selected', b.dataset.v === v ? 'true' : 'false')); loadList(); }
    }, label)));
  [...tabRow.children].forEach((b, i) => { b.dataset.v = TABS[i][0]; });

  // ---- Bài viết ----
  function voteButtons(p) {
    // biểu tượng ngón cái SVG kèm số thay cho chữ "Thích/Không thích" cho nhẹ hàng nút.
    // đừng khoe "Thích 0 / Không thích 0" — không có phiếu thì để trống, có rồi mới hiện số
    const paints = [];
    const mk = (v, icon, label) => {
      const count = h('span', { class: 'num p-debate-icount' });
      const btn = h('button', { class: 'btn small p-debate-icobtn', type: 'button', 'aria-label': label, title: label },
        icon, count);
      const paint = () => {
        const n = v > 0 ? p.up : p.down;
        count.textContent = n ? String(n) : '';
        btn.setAttribute('aria-pressed', p.myVote === v ? 'true' : 'false');
      };
      paints.push(paint); paint();
      btn.addEventListener('click', act(async () => {
        if (!needLogin()) return;
        const r = await api(`/posts/${p.id}/vote`, { v: p.myVote === v ? 0 : v });
        Object.assign(p, { up: r.up, down: r.down, myVote: r.myVote });
        paints.forEach(fn => fn());
      }));
      if (p.mine) { btn.disabled = true; btn.title = 'Đây là bài của bạn'; }
      return btn;
    };
    return h('div', { class: 'row p-debate-acts' }, mk(1, iconThumbUp(), 'Thích'), mk(-1, iconThumbDown(), 'Không thích'));
  }

  function replyForm(p) {
    const rta = h('textarea', { class: 'input', 'data-reply': p.id, maxlength: 500, rows: 2, placeholder: 'Trả lời tử tế nhé…' });
    rta.value = drafts.get(p.id) || '';
    rta.addEventListener('input', () => drafts.set(p.id, rta.value));
    return h('div', { class: 'stack p-debate-replyform' },
      rta,
      h('div', { class: 'row' },
        h('button', {
          class: 'btn primary',
          onclick: act(async () => {
            const text = rta.value.trim();
            if (!needLogin()) return;
            if (!text) { toast('Bạn viết gì đó rồi hãy gửi nhé.'); rta.focus(); return; }
            const r = await api('/posts', { text, parent: p.id });
            (p.replies = p.replies || []).push(r.post);
            openReplies.delete(p.id); drafts.delete(p.id);
            renderList();
            toast('Đã gửi trả lời.');
          })
        }, 'Gửi trả lời'),
        h('button', { class: 'btn', onclick: () => { openReplies.delete(p.id); drafts.delete(p.id); renderList(); } }, 'Huỷ')));
  }

  function renderPost(p, parentPost) {
    const writer = p.home ? schoolOf(p.home) : null;
    const topic = !parentPost && p.school ? schoolOf(p.school) : null; // trả lời không lặp lại "→ trường" của bài gốc
    const replies = p.replies || [];
    const showAll = expandedReplies.has(p.id);
    const visible = showAll ? replies : replies.slice(0, 3);

    const remove = () => {
      if (parentPost) {
        const i = parentPost.replies.indexOf(p);
        if (i >= 0) parentPost.replies.splice(i, 1);
      } else {
        const i = posts.indexOf(p);
        if (i >= 0) posts.splice(i, 1);
      }
      renderList();
    };

    // hàng nút nhẹ đi — 👍/👎/💬 thành biểu tượng kèm số, Báo cáo/Xoá dồn vào nút "⋯"
    const acts = [voteButtons(p)];
    if (!parentPost) {
      const replyLabel = openReplies.has(p.id) ? 'Đóng trả lời' : 'Trả lời';
      acts.push(h('button', {
        class: 'btn small p-debate-icobtn', type: 'button', 'aria-label': replyLabel, title: replyLabel,
        onclick: () => {
          if (!needLogin()) return;
          openReplies.has(p.id) ? openReplies.delete(p.id) : openReplies.add(p.id);
          renderList();
          listBox.querySelector(`[data-reply="${p.id}"]`)?.focus();
        }
      }, iconReply(), replies.length ? h('span', { class: 'num' }, String(replies.length)) : null));
    }
    const menuItems = [];
    if (!p.mine) {
      // báo cáo mở cho cả khách chưa đăng nhập; chỉ người đã báo cáo thấy nhãn —
      // bài không bị gắn "đang chờ duyệt" cho mọi người (server trả p.reported cho đúng người đã báo cáo)
      menuItems.push(h('button', {
        class: 'p-debate-menuitem', type: 'button',
        disabled: reportedIds.has(p.id) || p.reported,
        onclick: async () => {
          try {
            await api(`/posts/${p.id}/report`, {});
            reportedIds.add(p.id); p.reported = true;
            toast('Đã ghi nhận báo cáo, chờ duyệt — cảm ơn bạn đã giữ tranh luận sạch sẽ.');
            renderList(); // vẽ lại để mục thành "Đã báo cáo"
          } catch (err) { toast(err.message); }
        }
      }, reportedIds.has(p.id) || p.reported ? 'Đã báo cáo' : 'Báo cáo bài này'));
    }
    if (p.mine && !isGuest()) menuItems.push(h('button', {
      class: 'p-debate-menuitem p-debate-del', type: 'button',
      onclick: async () => {
        if (!confirm('Xoá bài viết này? Không thể hoàn tác.')) return;
        try { await api(`/posts/${p.id}/delete`, {}); remove(); toast('Đã xoá bài viết.'); }
        catch (err) { toast(err.message); }
      }
    }, 'Xoá bài'));
    let moreWrap = null;
    if (menuItems.length) {
      const menu = h('div', { class: 'p-debate-moremenu', hidden: true }, menuItems);
      const moreBtn = h('button', { class: 'btn small p-debate-icobtn', type: 'button', 'aria-label': 'Thao tác khác', title: 'Thao tác khác', 'aria-expanded': 'false' }, h('span', { 'aria-hidden': 'true' }, '⋯'));
      const wrap = h('span', { class: 'row p-debate-morewrap' }, moreBtn, menu);
      const closeMenu = () => { menu.hidden = true; moreBtn.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', onDoc, true); };
      const onDoc = e => { if (!wrap.contains(e.target)) closeMenu(); };
      moreBtn.addEventListener('click', () => {
        if (menu.hidden) { menu.hidden = false; moreBtn.setAttribute('aria-expanded', 'true'); document.addEventListener('click', onDoc, true); }
        else closeMenu();
      });
      moreWrap = wrap;
    }
    if (moreWrap) acts.push(moreWrap);

    return h('article', { class: `p-debate-post ${parentPost ? 'p-debate-reply' : ''}` },
      h('div', { class: 'row p-debate-head' },
        writer ? crest(writer) : personAvatar(p, 'p-debate-guest'),
        h('div', { class: 'grow stack p-debate-meta' },
          h('div', { class: 'row p-debate-meta-row' },
            p.nick ? h('span', { class: 'small p-debate-nick' }, p.nick) : null,
            // trường của người viết — bài viết ghi rõ đến từ trường nào
            writer ? h('span', { class: 'small muted p-debate-wschool' }, '· ', schoolLink(writer)) : null,
            // trên cảm ứng không hover được title — badge "#" chỉ hiện khi có thật sự trùng biệt danh, lúc đó mục đích tự nói lên
            p.tag && dupNicks.has(p.nick) ? h('span', { class: 'small muted num', title: 'Mã riêng để phân biệt những người trùng biệt danh' }, `#${p.tag}`) : null,
            // điểm luôn nằm cùng hàng với tên trường (nhóm không rời)
            topic || p.score != null
              ? h('span', { class: 'row p-debate-topic' },
                topic ? h('span', { class: 'muted', 'aria-hidden': 'true' }, '→') : null,
                topic ? schoolLink(topic) : null,
                p.score != null ? scoreMark(p.score) : null)
              : null),
          // cờ "đang chờ duyệt" chỉ hiện với chủ bài, khi bài của chính mình bị hệ thống đánh dấu rác
          h('span', { class: 'row p-debate-timerow' },
            h('span', { class: 'small muted' }, ago(p.at)),
            p.pending ? h('span', { class: 'p-debate-pending', title: 'Bài này bị hệ thống đánh dấu là rác — quản lý sẽ xem xét lại' }, 'đang chờ duyệt') : null,
            // người đã báo cáo thấy nhãn ngay trên bài — không phải mở menu ⋯ mới biết;
            // vừa bấm báo cáo xong renderList() vẽ lại là nhãn hiện ra ngay
            (p.reported || reportedIds.has(p.id)) ? h('span', { class: 'p-debate-reported', title: 'Cảm ơn bạn đã báo cáo — quản lý sẽ xem xét' }, 'Bạn đã báo cáo') : null))),
      h('div', { class: 'p-debate-text' }, p.text),
      h('div', { class: 'row p-debate-actrow' }, ...acts),
      replies.length ? h('div', { class: 'p-debate-replies' },
        visible.map(r => renderPost(r, p)),
        replies.length > 3 && !showAll
          ? h('button', { class: 'btn small', onclick: () => { expandedReplies.add(p.id); renderList(); } }, `Xem thêm ${replies.length - 3} trả lời nữa`)
          : null) : null,
      !parentPost && openReplies.has(p.id) ? replyForm(p) : null);
  }

  function loginPrompt(text) {
    return h('div', { class: 'empty' },
      h('p', {}, text),
      me().loginEnabled
        ? h('a', { class: 'btn', href: loginHref() }, 'Đăng nhập Google để bình luận')
        : me().devLogin ? null : h('p', { class: 'small muted' }, 'Phần bình luận sắp mở.'));
  }

  function emptyNode() {
    if (sort === 'mine' && isGuest()) return loginPrompt('Bạn chưa đăng nhập — đây là nơi hiện bài viết của bạn.');
    return sort === 'mine'
      ? h('div', { class: 'empty' }, h('p', {}, 'Bạn chưa viết bài nào.'),
        h('p', { class: 'small muted' }, 'Hãy chia sẻ cảm nhận của bạn về trường bạn yêu (hoặc… không yêu) ở ô trên!'))
      : h('div', { class: 'empty' }, h('p', {}, 'Chưa có bài viết nào.'),
        isGuest() && !me().loginEnabled && !me().devLogin ? null : h('p', { class: 'small muted' }, 'Cuộc tranh luận đang chờ, bạn mở đầu nhé?'));
  }

  function renderList() {
    // quét danh sách sắp vẽ (bài gốc + trả lời) tìm biệt danh trùng mã để quyết định hiện badge "#" ở đâu
    const tagsByNick = new Map();
    const scanTag = p => {
      if (!p) return;
      if (p.nick && p.tag) { const t = tagsByNick.get(p.nick) || new Set(); t.add(p.tag); tagsByNick.set(p.nick, t); }
      (p.replies || []).forEach(scanTag);
    };
    posts.forEach(scanTag);
    dupNicks = new Set([...tagsByNick].filter(([, t]) => t.size > 1).map(([n]) => n));
    listBox.replaceChildren(
      tabRow,
      posts.length
        ? h('div', { class: 'stack' },
          posts.map(p => renderPost(p, null)),
          next ? h('button', { class: 'btn p-debate-more', onclick: act(() => loadMore()) }, 'Xem thêm bài cũ hơn')
            : h('p', { class: 'small muted', style: { textAlign: 'center' } }, 'Đã xem hết các bài.'))
        : emptyNode());
  }

  async function fetchPosts(cursor) {
    const q = new URLSearchParams({ sort, limit: '20' });
    if (filterSchool) q.set('school', filterSchool);
    if (cursor) q.set('before', cursor);
    return api('/posts?' + q.toString());
  }

  async function loadList() {
    if (sort === 'mine' && isGuest()) { // khách: không gọi API, hiện lời mời đăng nhập
      listBox.replaceChildren(tabRow, emptyNode());
      return;
    }
    listBox.replaceChildren(tabRow, h('div', { class: 'empty' }, 'Đang tải bài viết…'));
    try {
      const d = await fetchPosts(null);
      posts = d.posts || []; next = d.next || null;
    } catch (err) {
      listBox.replaceChildren(tabRow, h('div', { class: 'empty' },
        h('p', {}, err.message),
        h('button', { class: 'btn', onclick: () => loadList() }, 'Thử lại')));
      return;
    }
    renderList();
  }

  async function loadMore() {
    if (!next) return;
    try {
      const d = await fetchPosts(next);
      posts.push(...(d.posts || [])); next = d.next || null;
      renderList();
    } catch (err) { toast(err.message); }
  }

  const onHome = () => renderCompose();
  addEventListener('home', onHome);
  addEventListener('hashchange', () => removeEventListener('home', onHome), { once: true });
  // Đổi biệt danh (qua hộp "Sửa hồ sơ") → soạn lại ô đăng và tải lại danh sách để bài viết hiện tên mới
  const onNick = () => { renderCompose(); loadList(); };
  addEventListener('nick', onNick);
  addEventListener('hashchange', () => removeEventListener('nick', onNick), { once: true });
  renderCompose();
  await loadList();
}

export default async function (el, params, query) {
  try { await loadBase(); } catch { /* danh sách trống */ }
  const focus = query && query.get('t') ? schoolOf(query.get('t')) : null;
  const root = h('div', { class: 'p-debate page' });
  const box = h('div', { class: 'stack' });
  root.append(
    h('header', { class: 'stack' },
      h('h1', {}, focus ? `Tranh luận về ${focus.name}` : 'Tranh luận'),
      // giới thiệu còn đúng một dòng
      h('p', { class: 'muted' }, REMINDER)),
    box);
  el.append(root);
  // nút "Viết về <trường>" ở trang so sánh dẫn tới #/tranh-luan?t=<mã>&write=1
  // → mở sẵn ô soạn tin với trường đã chọn sẵn; chưa đăng nhập thì mời đăng nhập rồi về đúng chỗ này.
  await debateBox(box, focus ? focus.id : null, { openCompose: query && query.get('write') === '1' });
}