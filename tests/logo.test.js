// Mọi trường đều phải có logo hiện được: có tệp ảnh và hasLogo() nhận ra id.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

test('mỗi trường có tệp logo và được core.js nhận ra', async () => {
  const schools = JSON.parse(await readFile(path.join(ROOT, 'data/universities.json'), 'utf8'));
  const files = new Set((await readdir(path.join(ROOT, 'public/logos'))).map(f => f.replace(/\.webp$/, '')));
  const src = await readFile(path.join(ROOT, 'public/js/core.js'), 'utf8');
  const line = src.match(/const LOGO_IDS = (new Set\(.*\));/);
  assert.ok(line, 'không thấy LOGO_IDS');
  const ids = new Function(`return ${line[1]}`)();
  assert.deepEqual(schools.filter(s => !files.has(s.id)).map(s => s.id), [], 'thiếu tệp');
  assert.deepEqual(schools.filter(s => !ids.has(s.id)).map(s => s.id), [], 'thiếu trong LOGO_IDS');
  assert.equal(ids.size, schools.length);
});
