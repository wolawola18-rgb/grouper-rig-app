// 和報告原始碼逐一比對：用 200 組隨機輸入，確認 js/model.js 和報告的 extra-ui.js 算出一樣的數字
// 用法：node tools/parity-report.js <extra-ui.js 路徑>
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as M from '../js/model.js';

const src = readFileSync(process.argv[2], 'utf8').split('\n');

// 從某一行開始，收到大括號平衡、而且這一行結束為止（函式或多行常數）
function grab(re) {
  const i = src.findIndex((l) => re.test(l));
  if (i < 0) throw new Error(`報告裡找不到：${re}`);
  let j = i, depth = 0;
  do { for (const ch of src[j]) { if (ch === '{') depth++; if (ch === '}') depth--; } j++; } while (depth > 0 && j < src.length);
  return src.slice(i, j).join('\n');
}
const consts = ['XSIM_BAIT', 'XSIM_DIA', 'XSIM_LM', 'XPHYS', 'XSIM_ATTACH', 'XD_AMIKA', 'XCAGE_RIG', 'XCAGE_AREA', 'XSIM_RCACHE', 'xLineCap']
  .map((n) => grab(new RegExp(`^const ${n} =`)));
const funcs = ['xWaveSlope', 'xRollCoef', 'xLineShape', 'xCable', 'xDriftFree', 'xDriftShape', 'xCageShape']
  .map((n) => grab(new RegExp(`^function ${n}\\(`)));
const ctx = vm.createContext({ Math, Map, Object, Array, Number });
const R = vm.runInContext(`${consts.join('\n')}\n${funcs.join('\n')}\n({ xWaveSlope, xRollCoef, xLineShape, xCable, xDriftFree, xDriftShape, xCageShape })`, ctx);

// 固定種子亂數
let seed = 20261123;
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const between = (a, b) => a + rnd() * (b - a);

let maxDiff = 0, fails = 0;
function same(a, b, path) {
  if (typeof a === 'number' && typeof b === 'number') {
    const d = Math.abs(a - b);
    if (Number.isNaN(a) !== Number.isNaN(b) || d > 1e-12) { fails++; if (fails < 10) console.log(`不一致 ${path}: APP ${a} 報告 ${b}`); }
    else if (Number.isFinite(d)) maxDiff = Math.max(maxDiff, d);
    return;
  }
  if (Array.isArray(a) && Array.isArray(b)) { if (a.length !== b.length) { fails++; console.log(`長度不同 ${path}`); return; } a.forEach((v, i) => same(v, b[i], `${path}[${i}]`)); return; }
  if (a && b && typeof a === 'object') { for (const k of Object.keys(b)) if (k !== 'name') same(a[k], b[k], `${path}.${k}`); return; }
  if (a !== b) { fails++; if (fails < 10) console.log(`不一致 ${path}: APP ${a} 報告 ${b}`); }
}

const N = 200;
const rig4 = { trunk: 4, at: [1, 2], trunkNo: 16, branchNo: 10 };
for (let i = 0; i < N; i++) {
  const pe = pick([3, 6]);
  const p = {
    mode: 'boat', bait: 'live', bw: 3, U: between(0, 1.5), Ll: between(0.5, 6), h: between(0, 4), D: between(20, 100), W: pick([600, 900]),
    pe, peD: M.AMIKA[pe], ld: pick([10, 16, 20]), lm: pick(['nylon', 'fluoro']), R: between(0, 8), A: between(0, 2), T: between(4, 9), M: 1.3,
    rph: 90, theta: 15, bh: 1.5, hh: 1.0, Lr: pick([2.1, 2.4]), d0: pick([12, 35]), rdir: 'out', ldir: 'along',
    ht: 0.2, lb: 0.6, wd: 2.5, wl: 3,
  };
  same(M.lineShape(p), R.xLineShape(p), `#${i} lineShape`);
  same(M.driftFree(p, 3), R.xDriftFree(p, 3), `#${i} driftFree`);
  same(M.driftShape(p), R.xDriftShape(p), `#${i} driftShape`);
  same(M.rollCoef(p), R.xRollCoef(p), `#${i} rollCoef`);
  same(M.waveSlope(p), R.xWaveSlope(p), `#${i} waveSlope`);
  same(M.cageShape(p, rig4), R.xCageShape(p), `#${i} cageShape`);
}
console.log(fails ? `parity FAIL：${fails} 處不一致` : `parity OK ${N}/${N}（最大差距 ${maxDiff.toExponential(2)}）`);
process.exit(fails ? 1 : 0);
