import { Fail, randomToken, randomTag, sha, s256, cookies, cookie, jsCookie } from './util.js';
const YEAR = 365 * 86400;
const safeNext = n => typeof n === 'string' && n.startsWith('#/') && n.length <= 200 ? n : '#/tranh-luan';
const go = (to, set = []) => { const h = new Headers({ Location: to, 'Cache-Control': 'no-store' }); set.forEach(c => h.append('Set-Cookie', c)); return new Response(null, { status: 302, headers: h }); };
export const loginEnabled = env => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
export const devLogin = (env, url) => env.DEV_LOGIN === '1' && ['localhost', '127.0.0.1'].includes(url.hostname);
/** Đọc phần nội dung của id_token. atob trả về từng byte, phải giải mã UTF-8 thì tên có dấu mới đúng ("Trần" chứ không phải "Tráº§n"). */
export const readClaims = jwt => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')), ch => ch.charCodeAt(0))));
/**
 * Chọn gợi ý tên từ claim của Google: ưu tiên given_name nếu name dài quá 20 ký tự.
 * Pure nên test được không cần Google thật. Không ghi vào CSDL, không log.
 */
export const nameSuggestion = c => {
  const norm = s => typeof s === 'string' ? s.normalize('NFC').replace(/\s+/g, ' ').trim() : '';
  const name = norm(c.name), given = norm(c.given_name);
  const s = [...name].length > 20 && given ? given : name;
  return [...s].slice(0, 20).join('');
};

export async function currentPerson(req, env) {
  const sid = cookies(req).sid;
  if (!sid || sid.length < 20) return null;
  const p = await env.DB.prepare('SELECT p.*,EXISTS(SELECT 1 FROM logouts o WHERE o.hash=s.hash) AS out FROM sessions s JOIN persons p ON p.id=s.person WHERE s.hash=?').bind(await sha(sid)).first();
  if (p) p.member = !!p.sub && !p.out; // member = đang đăng nhập; sub có mà out thì chỉ là thiết bị cũ
  return p;
}
async function newSession(env, url, person) {
  const sid = randomToken();
  await env.DB.prepare('INSERT INTO sessions VALUES(?,?,?)').bind(await sha(sid), person, Date.now()).run();
  return cookie(url, 'sid', sid, YEAR);
}
/** Tạo khách mới; trả về {person, setCookie}. */
export async function createGuest(req, env, url) {
  if (env.NEW_LIMIT && !(await env.NEW_LIMIT.limit({ key: req.headers.get('CF-Connecting-IP') || 'local' })).success) throw new Fail(429, 'Mạng này có quá nhiều lượt mới, bạn chờ một phút nhé.');
  const person = await env.DB.prepare('INSERT INTO persons(tag,created) VALUES(?,?) RETURNING *').bind(randomTag(), Date.now()).first();
  return { person, setCookie: await newSession(env, url, person.id) };
}

async function signIn(req, env, url, sub, next, suggest = '') {
  const db = env.DB, me = await currentPerson(req, env);
  let acc = await db.prepare('SELECT * FROM persons WHERE sub=?').bind(sub).first();
  if (!acc) {
    const nick = 'Bạn ' + randomTag();
    if (me && !me.sub) await db.prepare('UPDATE persons SET sub=?,nick=? WHERE id=? AND sub IS NULL').bind(sub, nick, me.id).run();
    else await db.prepare('INSERT INTO persons(tag,sub,nick,created) VALUES(?,?,?,?) ON CONFLICT(sub) DO NOTHING').bind(randomTag(), sub, nick, Date.now()).run();
    acc = await db.prepare('SELECT * FROM persons WHERE sub=?').bind(sub).first();
  } else if (me && !me.sub && me.id !== acc.id) {
    const q = (s, ...a) => db.prepare(s).bind(...a), G = me.id, X = acc.id;
    await db.batch([ // batch là một transaction; trigger giữ bảng tổng hợp đúng
      q('DELETE FROM ratings WHERE person=?1 AND EXISTS(SELECT 1 FROM ratings g WHERE g.person=?2 AND g.school=ratings.school AND g.at>ratings.at)', X, G),
      q('DELETE FROM ratings WHERE person=?2 AND EXISTS(SELECT 1 FROM ratings x WHERE x.person=?1 AND x.school=ratings.school)', X, G),
      q('INSERT INTO ratings SELECT ?1,school,score,home,day,at FROM ratings WHERE person=?2', X, G),
      q('DELETE FROM ratings WHERE person=?', G),
      // Phiếu Cúp đi theo tài khoản; trận nào tài khoản đã bầu thì bỏ phiếu của khách để không tính hai lần.
      q('DELETE FROM cc_vote WHERE person=?2 AND EXISTS(SELECT 1 FROM cc_vote x WHERE x.person=?1 AND x.week=cc_vote.week AND x.day=cc_vote.day AND x.idx=cc_vote.idx)', X, G),
      q('UPDATE cc_vote SET person=?1 WHERE person=?2', X, G),
      // Phiếu đoán giải + báo cáo giải cũng đi theo tài khoản; trận/giải tài khoản đã có thì bỏ của khách.
      q('DELETE FROM gd_vote WHERE person=?2 AND tran IN(SELECT tran FROM gd_vote WHERE person=?1)', X, G),
      q('UPDATE gd_vote SET person=?1 WHERE person=?2', X, G),
      q('DELETE FROM gd_report WHERE person=?2 AND giai IN(SELECT giai FROM gd_report WHERE person=?1)', X, G),
      q('UPDATE gd_report SET person=?1 WHERE person=?2', X, G),
      q('UPDATE OR IGNORE bricks SET person=?1 WHERE person=?2', X, G),
      q('UPDATE persons SET home=COALESCE(home,?2) WHERE id=?1', X, me.home),
      q('DELETE FROM sessions WHERE person=?', G),
    ]);
  }
  const old = cookies(req).sid;
  if (old) { const o = await sha(old); await db.batch([db.prepare('DELETE FROM sessions WHERE hash=?').bind(o), db.prepare('DELETE FROM logouts WHERE hash=?').bind(o)]); }
  // goi_y_ten: cookie tạm 10 phút cho trang chủ điền sẵn ô biệt danh; KHÔNG lưu tên này vào CSDL hay log.
  const sug = suggest ? [jsCookie(url, 'goi_y_ten', encodeURIComponent(suggest), 600)] : [];
  return go('/' + next, [await newSession(env, url, acc.id), cookie(url, 'oauth', '', 0, '/auth'), ...sug]);
}

export async function handleAuth(req, env, url) {
  const p = url.pathname, get = req.method === 'GET';
  if (p === '/auth/dev' && get && devLogin(env, url)) return signIn(req, env, url, 'dev:' + (url.searchParams.get('name') || 'thu').slice(0, 30), safeNext(url.searchParams.get('next')), nameSuggestion({ name: url.searchParams.get('name') || 'thu' }));
  if (p === '/auth/google' && get) {
    if (!loginEnabled(env)) return go('/#/tranh-luan?loi=dang-nhap');
    const state = randomToken(), verifier = randomToken(48), next = safeNext(url.searchParams.get('next'));
    const q = new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, redirect_uri: url.origin + '/auth/callback', response_type: 'code', scope: 'openid profile', state, code_challenge: await s256(verifier), code_challenge_method: 'S256', prompt: 'select_account' });
    return go('https://accounts.google.com/o/oauth2/v2/auth?' + q, [cookie(url, 'oauth', `${state}.${verifier}.${encodeURIComponent(next)}`, 600, '/auth')]);
  }
  if (p === '/auth/callback' && get) {
    const bad = go('/#/tranh-luan?loi=dang-nhap', [cookie(url, 'oauth', '', 0, '/auth')]);
    const [state, verifier, next] = (cookies(req).oauth || '').split('.');
    const code = url.searchParams.get('code');
    if (!loginEnabled(env) || !state || !verifier || !code || state !== url.searchParams.get('state')) return bad;
    try {
      const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: url.origin + '/auth/callback', grant_type: 'authorization_code', code_verifier: verifier }) });
      if (!r.ok) return bad;
      // id_token nhận thẳng từ Google qua TLS nên không cần kiểm chữ ký (OIDC Core 3.1.3.7)
      const c = readClaims((await r.json()).id_token);
      if (!['https://accounts.google.com', 'accounts.google.com'].includes(c.iss) || c.aud !== env.GOOGLE_CLIENT_ID || !(c.exp * 1000 > Date.now()) || !c.sub) return bad;
      return await signIn(req, env, url, 'google:' + c.sub, safeNext(decodeURIComponent(next || '')), nameSuggestion(c));
    } catch (e) { console.error('oauth', e.message); return bad; }
  }
  if (p === '/auth/logout' && req.method === 'POST') {
    // Giữ phiên, chỉ đánh dấu đã đăng xuất: xoá hẳn thì cùng một người chấm lại được thành lượt thứ hai.
    const me = await currentPerson(req, env);
    if (me?.member) await env.DB.prepare('INSERT INTO logouts VALUES(?) ON CONFLICT DO NOTHING').bind(await sha(cookies(req).sid)).run();
    return Response.json({ ok: true });
  }
  return new Response('Không tìm thấy', { status: 404 });
}
