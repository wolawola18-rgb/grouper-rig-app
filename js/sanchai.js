// G1 三叉釣組：鉛在浪谷碰底後，最少要收幾公尺線，活蝦在 90% 的浪裡最低點都還在目標高度以上。
// 基準點：鉛在「示性波高那種浪」的浪谷碰底的那一刻（設計說明 7.2）。
import { rollCoef, lineShape, lineCap, reelForLift } from './model.js';
import { waveFactors, seaSeries, SEA_SEED } from './sea.js';
import { chord3, tailRun } from './tail.js';

export const G1_DUR = 1200; // 模擬 20 分鐘
export const G1_DT = 0.02;
const X_MAX = 10; // 鉛最多抬到 10 公尺
const ITER = 16; // 二分搜尋次數：精度約 0.00015 公尺

// 回傳 { ok: true, liftH 鉛在浪谷時離底多少, reel 要收多少線, stats 活蝦的統計 }
// 或 { ok: false, reason: 'capped'（流太快到不了底）| 'unreachable'（抬 10 公尺也不夠）, lineCap }
export function solveSanchai(p, target) {
  if (lineShape(p).capped) return { ok: false, reason: 'capped', lineCap: lineCap(p.D) };
  const rc = rollCoef(p);
  const z = seaSeries(p, rc, waveFactors(SEA_SEED, Math.ceil(G1_DUR / p.T) + 2), G1_DUR, G1_DT);
  const ch = chord3(p);
  // 鉛在示性浪谷碰底後再升高 X：鉛碰底的門檻 zc ＝ rc.lo − X
  const run = (X) => tailRun(ch, z, rc.lo - X, G1_DT, p.T);
  const top = run(X_MAX);
  if (top.p10 < target) return { ok: false, reason: 'unreachable', lineCap: lineCap(p.D) };
  const zero = run(0);
  if (zero.p10 >= target) return { ok: true, liftH: 0, reel: 0, stats: zero };
  let lo = 0, hi = X_MAX, best = top;
  for (let i = 0; i < ITER; i++) {
    const m = (lo + hi) / 2, r = run(m);
    if (r.p10 >= target) { hi = m; best = r; } else lo = m;
  }
  return { ok: true, liftH: hi, reel: reelForLift(p, hi), stats: best };
}

// 「看細節」的小表：不同子線長度各要收多少
export function sanchaiTable(p, target, lengths = [1.6, 2.5, 4]) {
  return lengths.map((Ll) => ({ Ll, result: solveSanchai({ ...p, Ll }, target) }));
}
