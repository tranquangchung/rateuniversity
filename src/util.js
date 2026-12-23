export class Fail extends Error { constructor(status, msg, extra) { super(msg); this.status = status; this.extra = extra; } }
export const vnDay = (ms = Date.now()) => new Date(ms + 7 * 3600e3).toISOString().slice(0, 10);
export const dayStart = day => Date.parse(day + 'T00:00:00+07:00');
// Đồng hồ dùng chung (docs/CUP.md): chỉ test mới đặt CUP_FAKE_NOW (helper --var),
// cấu hình thật không có biến này nên nowOf(env) luôn === Date.now() — không đường nào trên web thật đổi được ngày.
export const nowOf = env => { const n = Number(env && env.CUP_FAKE_NOW); return Number.isFinite(n) && n > 0 ? n : Date.now(); };
export const r1 = x => Math.round(x * 10) / 10;
export const avg = (sum, n) => n > 0 ? r1(sum / n) : null;
const b64 = u8 => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
export const randomToken = (n = 32) => b64(crypto.getRandomValues(new Uint8Array(n)));
export const randomTag = () => [...crypto.getRandomValues(new Uint8Array(3))].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 5);
const digest = s => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)).then(b => new Uint8Array(b));
export const sha = async s => [...await digest(s)].map(x => x.toString(16).padStart(2, '0')).join('');
export const s256 = async s => b64(await digest(s));
export const cookies = req => Object.fromEntries((req.headers.get('Cookie') || '').split(/;\s*/).filter(Boolean).map(c => { const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)]; }));
export const cookie = (url, name, value, age, path = '/') => `${name}=${value}; Path=${path}; Max-Age=${age}; HttpOnly; SameSite=Lax${url.protocol === 'https:' ? '; Secure' : ''}`;
// Cookie cho phép JS đọc (dùng cho gợi ý tên tạm, xoá sau khi dùng) — không HttpOnly.
export const jsCookie = (url, name, value, age, path = '/') => `${name}=${value}; Path=${path}; Max-Age=${age}; SameSite=Lax${url.protocol === 'https:' ? '; Secure' : ''}`;

const LINK = /https?:|www\.|(?<![\p{L}\d])[\w-]+\.(com|vn|net|org|io|me|ly|co|info|xyz|top|shop|site|online|link|gg|tk|app|dev)(?![\p{L}\d])/iu;
const BAD = /(?<![\p{L}\d])(địt|đụ|đjt|lồn|cặc|buồi|đéo|đĩ|đm|đmm|đcm|dcm|dkm|đkm|vcl|vkl|clgt|óc chó|dit me|đit me|du ma|địt mẹ|con cac|cai lon|fuck|bitch|nigger|faggot)(?![\p{L}\d])/iu;
export function cleanText(raw, min, max, what) {
  if (typeof raw !== 'string') throw new Fail(400, `${what} chưa hợp lệ.`);
  const t = raw.normalize('NFC').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  const len = [...t].length;
  if (len < min || len > max) throw new Fail(400, `${what} cần từ ${min} đến ${max} ký tự.`);
  if (LINK.test(t)) throw new Fail(400, `${what} không được chứa đường link.`);
  if (BAD.test(t)) throw new Fail(400, `${what} có từ tục, bạn viết lại nhẹ nhàng hơn nhé.`);
  if (/(.)\1{9,}/u.test(t)) throw new Fail(400, `${what} lặp ký tự quá nhiều.`);
  return t;
}
