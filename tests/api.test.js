// Khách mới: các lượt gửi đầu tiên phải nối đuôi nhau, nếu không máy chủ tạo hai người (#64).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const src = (await readFile(new URL('../public/js/core.js', import.meta.url), 'utf8'));
const part = src.slice(src.indexOf('let known ='), src.indexOf('/** h('));
const load = fetch => new Function('fetch', part.replace('export async', 'async') + '; return api;')(fetch);
const reply = ok => ({ ok, json: async () => (ok ? {} : { error: 'hỏng' }) });

test('trước lượt gửi thành công đầu tiên không có hai lượt gửi song song; sau đó thì được', async () => {
  let now = 0, max = 0; const sent = [];
  const api = load(async (url, o) => { sent.push(o?.body); now++; max = Math.max(max, now); await new Promise(r => setTimeout(r, 15)); now--; return reply(true); });
  await Promise.all([api('/a', { i: 1 }), api('/a', { i: 2 }), api('/a', { i: 3 })]);
  assert.equal(max, 1); assert.deepEqual(sent, ['{"i":1}', '{"i":2}', '{"i":3}']);
  await Promise.all([api('/a', { i: 4 }), api('/a', { i: 5 })]);
  assert.equal(max, 2);
});
test('lượt đầu hỏng (lỗi máy chủ hoặc mất mạng) không chặn lượt sau; đọc dữ liệu không phải chờ', async () => {
  let k = 0;
  const api = load(async (url, o) => { if (!o) return reply(true); k++; if (k === 1) throw new Error('mất mạng'); return reply(k !== 2); });
  const r = await Promise.allSettled([api('/a', {}), api('/a', {}), api('/a', {})]);
  assert.deepEqual(r.map(x => x.status), ['rejected', 'rejected', 'fulfilled']);
  await api('/doc');
});
