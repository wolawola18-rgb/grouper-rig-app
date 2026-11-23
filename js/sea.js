// 大小不一的浪：每一道浪的高度依固定比例隨機產生，再算出竿尖隨時間拉線多少。
// 報告原本簡化成「每 10 道一道 1.3 倍大浪」；這裡改成逐道不同（設計說明 7.3）。

export const SEA_SEED = 20261123; // 固定種子：同一組輸入每次算出一樣的答案
export const MAX_FACTOR = 2; // 最大的浪不超過示性波高的 2 倍 [WMO]

// 固定種子的亂數（mulberry32），回傳 0 到 1 之間的數
export function mulberry32(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 每道浪是示性波高的幾倍：Rayleigh 分布（超過 h 倍的機率＝e^(−2h²)），
// 平均 0.63、最高 10% 1.27、最高 1% 1.67 倍，和 [V-07] 的 0.64／1.27／1.67 相符
export function waveFactors(seed, count) {
  const r = mulberry32(seed), f = new Float64Array(count);
  for (let i = 0; i < count; i++) f[i] = Math.min(MAX_FACTOR, Math.sqrt(-Math.log(1 - r()) / 2));
  return f;
}

// 竿尖拉線量的時間序列（公尺，相對平均位置）：第 i 個是時間 i·dt 的值。
// 公式沿用報告 xSimAt：z ＝ ch·起伏 ＋ c1·角度 ＋ c2·角度²；起伏和左右搖都乘上該道浪的因子。
export function seaSeries(p, rc, factors, dur, dt) {
  const n = Math.round(dur / dt) + 1;
  const need = Math.floor(dur / p.T + rc.ps / (2 * Math.PI)) + 1;
  if (factors.length < need) throw new Error(`浪的因子不夠：需要 ${need} 道，只有 ${factors.length} 道`);
  const z = new Float64Array(n), R0 = (p.R * Math.PI) / 180, amp = p.A / 2;
  for (let i = 0; i < n; i++) {
    const t = i * dt, w = (2 * Math.PI * t) / p.T;
    // k＝第幾道起伏、j＝第幾道左右搖（用自己的週期起點，角度才不會在交界跳動，沿用報告做法）
    const k = Math.floor(t / p.T), j = Math.floor(t / p.T + rc.ps / (2 * Math.PI));
    const zb = amp * factors[k] * Math.sin(w), a = R0 * factors[j] * Math.sin(w + rc.ps);
    z[i] = rc.ch * zb + rc.c1 * a + rc.c2 * a * a;
  }
  return z;
}
