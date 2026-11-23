// 等效單擺：尾端活蝦隨船搖的時間模擬與統計。
// 把子線（三叉）或絲柱（誘餌籠）換成一條直線：長度與角度取穩定狀態的形狀，所以沒有浪時，
// 活蝦停的位置和報告的穩定狀態完全相同。積分方法沿用報告 xBaitRun：半隱式阻力、線可鬆不可伸長、
// 碰到海底就停住、先靜置 20 秒。（設計說明第 5 節：沒有浪時要和報告一致；xBaitRun 最多差 7.5 公分）
import { PHYS, BAIT, DIA, LINE_MAT, ATTACH_3WAY, CAGE_AREA, driftFree, cable } from './model.js';

const TOUCH_AT = 0.02; // 活蝦離底 2 公分以內算碰底（沿用報告）
const LEAVE_AT = 0.05; // 要回到 5 公分以上，才算下一次碰底
const WARMUP = 20; // 開始前先靜置幾秒

// 每公尺線的水中重量（牛頓）
const lineWet = (sg, d) => ((sg * 1000 - PHYS.rho) * PHYS.g * Math.PI * d * d) / 4;

// 三叉：從三叉轉環到活蝦的直線
export function chord3(p) {
  const { rho, g, cd, knot } = PHYS;
  const bt = BAIT[p.bait] || BAIT.live;
  const bw = p.bw ?? bt.wet;
  const fr = driftFree(p, bw);
  const dl = (DIA[p.ld] || 0.74) / 1000, sgL = (LINE_MAT[p.lm] || LINE_MAT.nylon).sg;
  return {
    cx: fr.bx, cz: -fr.drop,
    W: (bw / 1000) * g + (lineWet(sgL, dl) * p.Ll) / 2, // 餌＋一半子線的水中重量（同 xBaitRun）
    m: (bt.mass / 1000) * 2, // 質量加上等量的附加水質量（假設值，同 xBaitRun）
    U: p.U * knot,
    kPhys: (0.5 * rho * cd * bt.area) / 1e4,
    att: ATTACH_3WAY,
  };
}

// 誘餌籠：從天秤（絲柱接點）到尾鉤活蝦的直線；分支的重量依離天秤的距離比例分給尾端
export function chordCage(p, rig) {
  const { rho, g, cd, knot } = PHYS, U = p.U * knot, q = 0.5 * rho * cd * U * U;
  const dT = DIA[rig.trunkNo] / 1000, dB = DIA[rig.branchNo] / 1000;
  const sgT = LINE_MAT.nylon.sg, sgB = LINE_MAT.fluoro.sg;
  const br = cable(U, p.lb, dB, sgB, [(q * CAGE_AREA.peeled) / 1e4, -(p.wd / 1000) * g]);
  const loads = rig.at.map((a, i) => ({ id: i, s: rig.trunk - a, Fx: br.Fx, Fz: br.Fz }));
  const c = cable(U, rig.trunk, dT, sgT, [(q * CAGE_AREA.live) / 1e4, -(p.wl / 1000) * g], loads);
  const branchW = (p.wd / 1000) * g + lineWet(sgB, dB) * p.lb;
  return {
    cx: -c.x, cz: -c.z,
    W: (p.wl / 1000) * g + (lineWet(sgT, dT) * rig.trunk) / 2 + rig.at.reduce((s, a) => s + branchW * (a / rig.trunk), 0),
    m: (BAIT.live.mass / 1000) * 2,
    U,
    kPhys: (0.5 * rho * cd * CAGE_AREA.live) / 1e4,
    att: p.ht,
  };
}

// 模擬：z＝竿尖拉線量序列（seaSeries），zc＝鉛碰底的門檻（z 低於 zc 時鉛在海底），dt＝時間間隔，T＝週期
export function tailRun(c, z, zc, dt, T) {
  const Lc = Math.sqrt(c.cx * c.cx + c.cz * c.cz);
  // 等效阻力：靜止時「水平力 ÷ 重量」＝ cx ÷ (−cz)，平衡位置就是穩定狀態的尾端
  const kA = c.U > 0.01 ? (c.W * c.cx) / Math.max(-c.cz, 1e-6) / (c.m * c.U * c.U) : c.kPhys / c.m;
  const U = c.U, wm = c.W / c.m;
  const az = (i) => c.att + Math.max(0, z[i] - zc); // 接點離底高度
  let a0 = az(0), bx = c.cx, bz = a0 + c.cz, vx = 0, vz = 0;
  if (bz < 0) { bz = 0; bx = Math.sqrt(Math.max(0, Lc * Lc - a0 * a0)); }
  const step = (A) => {
    const rx = U - vx, k = kA * Math.sqrt(rx * rx + vz * vz);
    const nvx = (vx + dt * k * U) / (1 + dt * k), nvz = (vz - dt * wm) / (1 + dt * k);
    let nx = bx + nvx * dt, nz = bz + nvz * dt;
    const dz = nz - A, dd = Math.sqrt(nx * nx + dz * dz);
    if (dd > Lc) { nx = (nx / dd) * Lc; nz = A + (dz / dd) * Lc; } // 線可鬆，不可伸長
    if (nz < 0) { // 不會穿過海底
      nz = 0;
      const lim = Math.sqrt(Math.max(0, Lc * Lc - A * A));
      if (Math.abs(nx) > lim) nx = Math.sign(nx) * lim;
    }
    vx = (nx - bx) / dt; vz = (nz - bz) / dt; bx = nx; bz = nz;
  };
  for (let i = 0; i < WARMUP / dt; i++) step(a0);

  const per = Math.round(T / dt), skip = 3 * per; // 前 3 道浪不算，讓狀態穩定
  let sum = 0, sumX = 0, n = 0, touch = 0, up = bz > TOUCH_AT, minAll = Infinity;
  let wMin = Infinity, wMax = -Infinity, wKnock = false, wCount = 0;
  const mins = [], maxs = [];
  let knocks = 0;
  for (let i = 0; i < z.length; i++) {
    if (i > 0) step(az(i));
    if (i < skip) { up = bz > TOUCH_AT; continue; }
    sum += bz; sumX += bx; n++;
    if (bz < minAll) minAll = bz;
    if (bz < wMin) wMin = bz;
    if (bz > wMax) wMax = bz;
    if (z[i] - zc <= 0) wKnock = true;
    if (up && bz <= TOUCH_AT) { touch++; up = false; } else if (!up && bz > LEAVE_AT) up = true;
    if (++wCount === per) {
      mins.push(wMin); maxs.push(wMax); if (wKnock) knocks++;
      wMin = Infinity; wMax = -Infinity; wKnock = false; wCount = 0;
    }
  }
  const mean = n ? sum / n : bz;
  mins.sort((a, b) => a - b);
  const at = (q) => (mins.length ? mins[Math.floor(mins.length * q)] : mean);
  return {
    mean,
    meanX: n ? sumX / n : bx,
    peakMean: maxs.length ? maxs.reduce((s, v) => s + v, 0) / maxs.length : mean,
    p10: at(0.1), // 90% 的浪，活蝦最低點都在這個高度以上
    p1: at(0.01), // 最大的浪（約每 100 道 1 道）讓活蝦降到的高度
    minAll: n ? minAll : mean,
    touchPerMin: n ? touch / ((n * dt) / 60) : 0,
    knock: mins.length ? knocks / mins.length : 0, // 鉛有碰底的浪道比例
  };
}
