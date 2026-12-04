// 重算 sw.js 的預存清單和版本號。改了任何網頁檔案、commit 前都要跑一次：node tools/stamp-sw.js
// 版本號是所有預存檔案內容的 SHA-256 前 12 碼；內容一改，手機就會拿到新版本。
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const SKIP = new Set(['sw.js', 'package.json']);

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const p = join(dir, name);
    const rel = relative(root, p).split(sep).join('/');
    if (rel === 'test' || rel === 'tools') continue;
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (!SKIP.has(rel)) out.push(rel);
  }
  return out;
}

const files = walk(root).sort().map((f) => `./${f}`);
const h = createHash('sha256');
for (const f of files) h.update(readFileSync(join(root, f)));
const version = h.digest('hex').slice(0, 12);

const swPath = join(root, 'sw.js');
const sw = readFileSync(swPath, 'utf8')
  .replace(/const VERSION = '[0-9a-f]*';/, `const VERSION = '${version}';`)
  .replace(/const PRECACHE = \[[\s\S]*?\];/, `const PRECACHE = [\n${files.map((f) => `  '${f}',`).join('\n')}\n];`);
writeFileSync(swPath, sw);
console.log(`sw.js：${files.length} 個檔案，版本 ${version}`);
