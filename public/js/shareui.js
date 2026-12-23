// Nút chia sẻ dùng chung: hồ sơ trường, trang Yêu–chê, kết quả so sánh.
// "Chia sẻ Facebook" là một thẻ <a> thường mở Facebook sharer ở tab mới (noopener) —
// KHÔNG nạp SDK hay script nào của Facebook, CSP của web giữ nguyên. Liên kết là đường
// dẫn thật (Facebook không đọc phần sau dấu #): /s/<mã trường> cho lời mời, /s/<A>/<B>
// cho cặp đang so, /s/<mã>?ve=truong cho hồ sơ trường, /s/cup/<A>/<B> cho trận đang
// mở phiếu của Cúp cộng đồng.
// "Chia sẻ khác" dùng navigator.share nếu trình duyệt có, không thì sao chép liên kết.
import { h, state, toast } from './core.js';

// Liên kết chia sẻ trên host đang mở (localhost khi phát triển, chamdiemtruong.pages.dev khi chạy thật).
const shareLink = id => new URL(`/s/${encodeURIComponent(id)}`, location.origin).href;
const shareLinkPair = (a, b) => new URL(`/s/${encodeURIComponent(a)}/${encodeURIComponent(b)}`, location.origin).href;
const shareLinkTruong = id => new URL(`/s/${encodeURIComponent(id)}?ve=truong`, location.origin).href;

// shareRow(id) — lời mời sang trang Yêu–chê; shareRow(id, { b }) — chia sẻ CẶP đang so;
// shareRow(id, { ve: 'truong' }) — chia sẻ từ hồ sơ trường.
export function shareRow(id, opts = {}) {
  const s = state.byId.get(id);
  const short = s ? s.short : id;
  let link, who, text, fbTitle;
  if (opts.b) {
    const s2 = state.byId.get(opts.b);
    const short2 = s2 ? s2.short : opts.b;
    link = shareLinkPair(id, opts.b);
    who = `${short} và ${short2}`;
    text = `${short} hay ${short2}? Vào so điểm hai trường nhé.`;
    fbTitle = `Chia sẻ cặp ${short}–${short2} lên Facebook — mở tab mới`;
  } else if (opts.ve === 'truong') {
    link = shareLinkTruong(id);
    who = s ? s.name : id;
    text = `Bạn chấm ${short} mấy điểm? Vào chấm 1–10 điểm nhé.`;
    fbTitle = `Chia sẻ ${short} lên Facebook — mở tab mới`;
  } else {
    link = shareLink(id);
    who = s ? s.name : id;
    text = `Ai yêu, ai ghét ${short}? Vào chấm 1–10 điểm nhé.`;
    fbTitle = `Chia sẻ ${short} lên Facebook — mở tab mới`;
  }
  return h('div', { class: 'row p-share-row', 'aria-label': `Chia sẻ ${who}` },
    h('a', {
      class: 'btn p-share-fb',
      href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}`,
      target: '_blank', rel: 'noopener noreferrer',
      title: fbTitle,
    }, 'Chia sẻ Facebook'),
    h('button', {
      class: 'btn', type: 'button',
      title: 'Chia sẻ qua ứng dụng khác hoặc sao chép liên kết',
      onclick: async () => {
        const data = { title: 'Trường Bạn Trường Tôi', text, url: link };
        if (navigator.share) {
          try { await navigator.share(data); return; }
          catch (err) { if (err && err.name === 'AbortError') return; /* người dùng bấm huỷ — im lặng */ }
        }
        try { await navigator.clipboard.writeText(link); toast('Đã sao chép liên kết — gửi cho bạn bè nhé.'); }
        catch { toast('Trình duyệt không chia sẻ được — bạn chép địa chỉ trên thanh địa chỉ nhé.'); }
      },
    }, 'Chia sẻ khác'));
}

// Rủ bạn kéo phiếu cho MỘT TRẬN đang mở phiếu của Cúp cộng đồng.
// Facebook đọc được /s/cup/<A>/<B> (tiêu đề kèm tỉ số live khi cặp này có trận hôm nay —
// xem src/share.js); "Chia sẻ khác" thì mở đúng trận đó trong app (#/cup?a=&b=) vì
// Facebook và các app khác không đọc phần sau dấu #.
const shareLinkCup = (a, b) => new URL(`/s/cup/${encodeURIComponent(a)}/${encodeURIComponent(b)}`, location.origin).href;
export function shareCupRow(a, b) {
  const s1 = state.byId.get(a), s2 = state.byId.get(b);
  const short = s1 ? s1.short : a, short2 = s2 ? s2.short : b;
  const link = shareLinkCup(a, b);
  const appUrl = location.origin + location.pathname + `#/cup?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`;
  const text = `${short} và ${short2} đang tranh phiếu Cúp cộng đồng — vào kéo phiếu cho hai trường nhé!`;
  return h('div', { class: 'row p-share-row', 'aria-label': `Chia sẻ trận ${short} gặp ${short2}` },
    h('a', {
      class: 'btn p-share-fb',
      href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}`,
      target: '_blank', rel: 'noopener noreferrer',
      title: `Chia sẻ trận ${short}–${short2} lên Facebook — mở tab mới`,
    }, 'Chia sẻ Facebook'),
    h('button', {
      class: 'btn', type: 'button',
      title: 'Chia sẻ qua ứng dụng khác hoặc sao chép liên kết vào đúng trận',
      onclick: async () => {
        const data = { title: 'Cúp cộng đồng', text, url: appUrl };
        if (navigator.share) {
          try { await navigator.share(data); return; }
          catch (err) { if (err && err.name === 'AbortError') return; /* người dùng bấm huỷ — im lặng */ }
        }
        try { await navigator.clipboard.writeText(appUrl); toast('Đã sao chép liên kết rủ bầu — gửi cho bạn bè nhé.'); }
        catch { toast('Trình duyệt không chia sẻ được — bạn chép địa chỉ trên thanh địa chỉ nhé.'); }
      },
    }, 'Chia sẻ khác'));
}