// Helper dùng chung cho tests: khởi động wrangler dev thật (D1 local) + client giữ cookie.
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm, open, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const NODE_BIN = path.join(ROOT, '.tools', 'node22', 'bin');
export const WRANGLER = path.join(ROOT, 'node_modules', '.bin', 'wrangler');
export const sleep = ms => new Promise(r => setTimeout(r, ms));

async function waitFor(fn, timeoutMs, what) {
  const t0 = Date.now();
  let lastErr;
  while (Date.now() - t0 < timeoutMs) {
    try { const v = await fn(); if (v) return v; } catch (e) { lastErr = e; }
    await sleep(500);
  }
  throw new Error(`Hết ${Math.round(timeoutMs / 1000)}s chờ ${what}${lastErr ? ': ' + lastErr.message : ''}`);
}

function freePort() {
  return new Promise((res, rej) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
    s.on('error', rej);
  });
}

function run(cmd, args, env) {
  return new Promise((res, rej) => {
    const p = spawn(cmd, args, { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', d => { out += d; });
    p.on('error', rej);
    p.on('close', code => res({ code, out }));
  });
}

/**
 * Khởi động một server wrangler dev riêng (D1 local, dữ liệu trong thư mục tạm).
 * Dùng config tạm KHÔNG có ratelimits: workerd local không đặt CF-Connecting-IP
 * nên mọi request trong mỗi server dùng chung key 'local' — giới hạn 20 khách
 * mới/phút (NEW_LIMIT) và 60 POST/phút (POST_LIMIT) sẽ chặn test. Config tạm
 * phải dùng đường dẫn tuyệt đối vì wrangler giải quyết main/assets theo vị trí
 * file config.
 */
export async function startServer(opts = {}) {
  // Các bộ test chạy song song có thể vớ trùng một cổng trống: thử lại với cổng khác.
  for (let lan = 1; ; lan++) {
    try { return await startOnce(opts); } catch (e) {
      if (lan >= 4 || !/Address already in use/.test(e.message)) throw e;
    }
  }
}

async function startOnce(opts) {
  // opts.vars: thêm --var khi chạy dev (vd { CUP_FAKE_NOW: <ms> } cho đồng hồ giả của Cúp cộng đồng).
  // opts.reuse: thư mục dữ liệu có sẵn — bỏ qua apply schema (bảng đã có, chạy lại sẽ lỗi) và giữ
  // thư mục khi stop, để "khởi động lại sang ngày khác" mà không mất dữ liệu.
  // opts.keep: giữ thư mục khi stop kể cả khi không reuse (server đầu tạo thư mục + schema,
  // các server sau reuse nó — test tự dọn hết trong after()).
  const tmp = opts.reuse || await mkdtemp(path.join(os.tmpdir(), 'rateuni-test-'));
  const logPath = path.join(tmp, 'wrangler.log');
  const logFd = await open(logPath, 'w');
  const env = {
    ...process.env,
    PATH: NODE_BIN + ':' + process.env.PATH,
    CI: '1',
    WRANGLER_SEND_METRICS: 'false',
    NO_COLOR: '1',
  };

  // data/universities.json có thể chưa được tạo xong — chờ tối đa 8 phút.
  await waitFor(async () => {
    try {
      const raw = await readFile(path.join(ROOT, 'data', 'universities.json'), 'utf8');
      return Array.isArray(JSON.parse(raw));
    } catch { return false; }
  }, 8 * 60e3, 'data/universities.json hợp lệ');

  const cfgPath = path.join(tmp, 'wrangler.test.json');
  await writeFile(cfgPath, JSON.stringify({
    name: 'truong-ban-truong-toi-test',
    main: path.join(ROOT, 'src', 'worker.js'),
    compatibility_date: '2026-12-01',
    workers_dev: true,
    assets: { directory: path.join(ROOT, 'public'), binding: 'ASSETS', run_worker_first: ['/api/*', '/auth/*', '/s/*'] },
    d1_databases: [{ binding: 'DB', database_name: 'truong-ban-truong-toi', database_id: '00000000-0000-0000-0000-000000000000' }],
    vars: { GOOGLE_CLIENT_ID: '', ...(opts.vars || {}) },
  }, null, 2));

  // 1) apply schema vào D1 local (chỉ lần đầu — dùng lại thư mục thì bảng đã tồn tại)
  if (!opts.reuse) {
    const apply = await run(WRANGLER, [
      'd1', 'execute', 'truong-ban-truong-toi',
      '--local', '--persist-to', tmp,
      '--file', path.join(ROOT, 'schema.sql'),
      '--config', cfgPath,
    ], env);
    if (apply.code !== 0) throw new Error('wrangler d1 execute thất bại:\n' + apply.out.slice(-3000));
  }

  // 2) wrangler dev
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const varArgs = Object.entries(opts.vars || {}).flatMap(([k, v]) => ['--var', `${k}:${v}`]);
  const dev = spawn(WRANGLER, [
    'dev', '--local', '--ip', '127.0.0.1', '--port', String(port),
    '--persist-to', tmp, '--var', 'DEV_LOGIN:1', ...varArgs,
    '--config', cfgPath,
  ], { cwd: ROOT, env, detached: true, stdio: ['ignore', logFd, logFd] });

  let stopped = false;
  const stop = async () => {
    if (stopped) return; stopped = true;
    try { process.kill(-dev.pid, 'SIGKILL'); } catch { /* đã chết */ }
    try { process.kill(dev.pid, 'SIGKILL'); } catch { /* noop */ }
    await sleep(200);
    try { await logFd.close(); } catch { /* noop */ }
    if (!opts.reuse && !opts.keep) await rm(tmp, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
  };

  try {
    // 3) chờ server sẵn sàng, tối đa 150s
    await waitFor(async () => {
      if (dev.exitCode !== null) throw new Error('wrangler dev thoát sớm (exit ' + dev.exitCode + ')');
      const r = await fetch(url + '/api/me', { signal: AbortSignal.timeout(2000) });
      return r.status === 200;
    }, 150e3, 'server sẵn sàng');
  } catch (e) {
    let log = '';
    try { log = (await readFile(logPath, 'utf8')).slice(-3000); } catch { /* noop */ }
    await stop();
    throw new Error(e.message + '\n--- wrangler.log ---\n' + log);
  }

  return { url, stop, tmp };
}

/**
 * Client HTTP giữ cookie; mỗi client mang CF-Connecting-IP riêng (nếu server
 * nhận header này).
 */
export function makeClient(url, ip) {
  const jar = new Map();
  const base = ip ? { 'CF-Connecting-IP': ip } : {};
  async function request(method, p, body, opts = {}) {
    const h = { ...base, ...(opts.headers || {}) };
    if (jar.size) h.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    let payload;
    if (body !== undefined) {
      payload = typeof body === 'string' ? body : JSON.stringify(body);
      if (!h['Content-Type']) h['Content-Type'] = 'application/json';
    }
    const res = await fetch(url + p, { method, headers: h, body: payload, redirect: 'manual', signal: AbortSignal.timeout(15000) });
    for (const c of res.headers.getSetCookie?.() || []) {
      const kv = c.split(';')[0]; const i = kv.indexOf('=');
      const name = kv.slice(0, i).trim(), val = kv.slice(i + 1).trim();
      if (val === '') jar.delete(name); else jar.set(name, val);
    }
    let json = null;
    if ((res.headers.get('content-type') || '').includes('json')) json = await res.json().catch(() => null);
    return { status: res.status, json, headers: res.headers, location: res.headers.get('location'), setCookie: res.headers.getSetCookie?.() || [] };
  }
  return {
    request,
    get: (p, o) => request('GET', p, undefined, o),
    post: (p, b, o) => request('POST', p, b === undefined ? {} : b, o),
    jar,
  };
}

let ipCounter = 1;
/** Client mới với IP giả ngẫu nhiên riêng (khách khác IP để tránh trùng). */
export function newClient(url) {
  return makeClient(url, `203.0.113.${(ipCounter = (ipCounter % 250) + 1)}`);
}

/** Đăng nhập dev, trả về client đã có phiên. */
export async function devLogin(url, name) {
  const c = newClient(url);
  const r = await c.get('/auth/dev?name=' + encodeURIComponent(name));
  if (r.status !== 302) throw new Error('/auth/dev trả ' + r.status);
  return c;
}

/** Lấy danh sách trường từ /api/schools. */
export async function getSchools(url) {
  const r = await fetch(url + '/api/schools');
  const j = await r.json();
  return j.schools;
}

/** Ngày tính theo giờ Việt Nam (UTC+7), định dạng YYYY-MM-DD. */
export const vnDay = (ms = Date.now()) => new Date(ms + 7 * 3600e3).toISOString().slice(0, 10);