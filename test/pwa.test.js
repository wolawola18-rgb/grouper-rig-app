// 離線與加入主畫面：預存清單、版本雜湊、manifest、圖示
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const sw = readFileSync(join(root, 'sw.js'), 'utf8');
const PRECACHE = JSON.parse(sw.match(/const PRECACHE = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"').replace(/,\s*\]/, ']'));
const VERSION = sw.match(/const VERSION = '([0-9a-f]+)';/)[1];
const SKIP = new Set(['sw.js', 'package.json']);

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.')) continue; // .git、.gitignore、.nojekyll、.superpowers
    const p = join(dir, name);
    const rel = relative(root, p).split(sep).join('/');
    if (rel === 'test' || rel === 'tools') continue;
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (!SKIP.has(rel)) out.push(rel);
  }
  return out;
}

test('倉庫裡每個網頁用到的檔案都在預存清單，清單裡每一項都存在', () => {
  const files = walk(root).map((f) => `./${f}`).sort();
  assert.deepEqual([...PRECACHE].sort(), files);
  for (const f of PRECACHE) assert.ok(existsSync(join(root, f)), f);
});

test('版本號等於預存檔案內容的 SHA-256 前 12 碼（忘了跑 stamp-sw.js 就會失敗）', () => {
  const h = createHash('sha256');
  for (const f of PRECACHE) h.update(readFileSync(join(root, f)));
  assert.equal(VERSION, h.digest('hex').slice(0, 12), '請執行 node tools/stamp-sw.js');
});

test('釣況紀錄的 manifest：獨立視窗、從 log.html 開啟、有 192 和 512 圖示', () => {
  const m = JSON.parse(readFileSync(join(root, 'log.webmanifest'), 'utf8'));
  assert.equal(m.display, 'standalone');
  assert.equal(m.start_url, './log.html');
  assert.equal(m.scope, './');
  assert.equal(m.lang, 'zh-Hant-TW');
  assert.equal(m.name, '釣況紀錄');
  const sizes = m.icons.map((i) => i.sizes);
  assert.ok(sizes.includes('192x192') && sizes.includes('512x512'));
});

test('三個圖示是 PNG，尺寸正確', () => {
  for (const n of [180, 192, 512]) {
    const b = readFileSync(join(root, `icons/icon-${n}.png`));
    assert.deepEqual([...b.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], `icon-${n} 檔頭`);
    assert.equal(b.readUInt32BE(16), n);
    assert.equal(b.readUInt32BE(20), n);
  }
});

test('log.html 有連到 manifest 和 iPhone 圖示', () => {
  const html = readFileSync(join(root, 'log.html'), 'utf8');
  assert.match(html, /rel="manifest" href="log.webmanifest"/);
  assert.match(html, /rel="apple-touch-icon" href="icons\/icon-180.png"/);
});
