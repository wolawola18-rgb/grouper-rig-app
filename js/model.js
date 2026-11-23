// 報告「魚礁與石斑船釣竿子操作手法詳解」的計算模型，從 extra-ui.js 逐字移植。
// 只做三種修改：(1) 名稱拿掉 x 前綴並匯出；(2) rollCoef 刪掉手擒模式；(3) cageShape 的絲柱規格改成參數 rig。
// 數字來源標號（[V-xx]）沿用報告。

// 餌：活大白蝦約 30 公克一隻（使用者提供：1 台斤約 20 隻），30 公克白蝦平均體長約 13.5 公分 [V-21]
// 受水面積（平方公分）、含鉤在水中的淨重（公克）是假設值，沒有來源
export const BAIT = {
  live: { label: '活的大白蝦（約 30 公克）', area: 12, wet: 3, mass: 30, live: true },
  half: { label: '大白蝦剪半（死餌）', area: 6, wet: 2.5, mass: 15 },
  bit: { label: '剪成約 2 公分（死餌）', area: 2.5, wet: 2, mass: 4 },
};
// 號數標準直徑（公釐）[V-17]；PE 號數的粗細比照尼龍同號 [V-18]
export const DIA = { 3: 0.285, 4: 0.33, 5: 0.37, 6: 0.405, 8: 0.47, 10: 0.52, 12: 0.57, 14: 0.62, 16: 0.66, 18: 0.7, 20: 0.74 };
// 子線材質比重 [V-14, V-15]；使用者確認「漁業線」為尼龍材質
export const LINE_MAT = { nylon: { label: '尼龍（漁業線）', sg: 1.14 }, fluoro: { label: '氟碳', sg: 1.78 } };
// 物理常數：海水比重約 1.02 [V-14]、阻力係數 1.17 [V-19]、1 節約 0.514 公尺／秒 [V-13]、鉛 11.34 [V-16]、PE 0.97 [V-14]
export const PHYS = { rho: 1020, g: 9.81, cd: 1.17, knot: 0.514, lead: 11.34, pe: 0.97 };
export const ATTACH_3WAY = 0.1; // 子線接點（三叉轉環）離鉛底部高度（公尺，假設值）
// 使用者的主線：AMIKA WX836 8 股 PE。實際線徑 3 號 0.280、6 號 0.400 公釐 [V-30, V-31]
export const AMIKA = { 3: 0.28, 6: 0.4 };
// 竿尖下彎量（公分，竿子水平掛 1 台斤鉛時，假設值）：以 2.1 公尺竿為基準，換竿長時依比例換算
export const ROD = { 300: 12, 150: 35 };
export const ROD_LREF = 2.1;
// 誘餌籠散尾：蝦仁與活大白蝦的受水面積（平方公分，假設值）
export const CAGE_AREA = { peeled: 8, live: 12 };

const RCACHE = new Map();

// 浪面最大斜度（度）：由 ω² ＝ g·k·tanh(k·水深) 解出波數 k，斜度＝k × 振幅 [V-22]
export function waveSlope(p) {
  const w = (2 * Math.PI) / p.T, g = PHYS.g;
  let lo = Math.max((w * w) / g, w / Math.sqrt(g * p.D)), hi = lo * 10;
  for (let i = 0; i < 60; i++) { const k = (lo + hi) / 2; if (g * k * Math.tanh(k * p.D) > w * w) hi = k; else lo = k; }
  return (Math.atan((lo * p.A) / 2) * 180) / Math.PI;
}

// 左右搖係數：船繞船身中線轉動，竿尖移動量投影到主線方向，就是竿尖拉線（正）或放線（負）的量
// 座標：x＝沿船身、y＝竿子那側往船外、z＝往上；原點＝船身轉動中心
export function rollCoef(p) {
  const key = [p.mode, p.R, p.bh, p.hh, p.rph, p.rdir, p.ldir, p.theta, p.Lr, p.d0, p.W, p.U, p.D, p.pe, p.peD, p.bw, p.bait, p.A, p.M].join('|');
  const hit = RCACHE.get(key);
  if (hit) return hit;
  const ls = lineShape(p), sp = Math.sin(ls.phiTop), cp = Math.cos(ls.phiTop);
  // 主線從竿尖往鉛錘的方向
  const u = p.ldir === 'out' ? [0, sp, -cp] : p.ldir === 'in' ? [0, -sp, -cp] : [sp, 0, -cp];
  const th = (p.theta * Math.PI) / 180;
  const e = p.rdir === 'along' ? [Math.cos(th), 0, Math.sin(th)] : [0, Math.cos(th), Math.sin(th)];
  const H = [0, p.bh, p.hh];
  // 下彎量和拉力成正比：d0 是水平時掛著鉛錘（空氣中）的下彎量
  const flex = (p.d0 / 100) * (ls.top / ((p.W / 1000) * PHYS.g));
  const rot = (v, a) => [v[0], v[1] * Math.cos(a) - v[2] * Math.sin(a), v[1] * Math.sin(a) + v[2] * Math.cos(a)];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const tip = (a) => {
    const h = rot(H, a), ee = rot(e, a), ue = dot(u, ee);
    return [0, 1, 2].map((i) => h[i] + p.Lr * ee[i] + flex * (u[i] - ue * ee[i]));
  };
  const t0 = tip(0);
  const pull = (a) => { const t1 = tip(a); return -dot([t1[0] - t0[0], t1[1] - t0[1], t1[2] - t0[2]], u); };
  // 用最大角度兩側的精確值擬合成二次式，模擬時不用每一步都重算幾何
  const Rm = (p.R * p.M * Math.PI) / 180, R0 = (p.R * Math.PI) / 180;
  let c1 = 0, c2 = 0;
  if (Rm > 1e-6) { const fp = pull(Rm), fm = pull(-Rm); c1 = (fp - fm) / (2 * Rm); c2 = (fp + fm) / (2 * Rm * Rm); }
  const ps = (p.rph * Math.PI) / 180, amp0 = p.A / 2;
  // 平常的浪一個週期內，竿尖拉線量的最高與最低點：決定鉛碰底的基準
  let hi = -Infinity, lo = Infinity;
  for (let i = 0; i < 360; i++) {
    const w = (2 * Math.PI * i) / 360, a = R0 * Math.sin(w + ps), z = cp * amp0 * Math.sin(w) + c1 * a + c2 * a * a;
    hi = Math.max(hi, z); lo = Math.min(lo, z);
  }
  const rc = { c1, c2, ch: cp, ps, hi, lo, roll1: R0 > 0 ? (pull(R0) - pull(-R0)) / 2 : 0 };
  if (RCACHE.size > 300) RCACHE.clear();
  RCACHE.set(key, rc);
  return rc;
}

// 主線最多算到多長：4 倍水深，至少 400 公尺（再長就當成「放再多線也到不了」）
export const lineCap = (D) => Math.max(D * 4, 400);

// 主線在流中的形狀：從鉛錘往上逐段累加張力（鉛錘水中重量、餌與鉛的阻力、每段線的水流阻力與浮力），直到水深 D
// rec（選用）：傳入陣列時，依序記下 [累計線長, 上升高度, …]
export function lineShape(p, rec) {
  const { rho, g, cd, knot, lead, pe } = PHYS;
  const U = p.U * knot, q = 0.5 * rho * cd * U * U;
  const Wn = (p.W / 1000) * g * (1 - rho / (lead * 1000));
  const rS = Math.cbrt((3 * (p.W / 1000 / (lead * 1000))) / (4 * Math.PI));
  const Fs = q * Math.PI * rS * rS;
  const bt = BAIT[p.bait] || BAIT.live;
  const Fb = (q * bt.area) / 1e4;
  const d = (p.peD || DIA[p.pe] || 0.285) / 1000; // peD：指定產品的實際線徑（公釐），沒有就用號數標準直徑
  const wl = (pe * 1000 - rho) * g * (Math.PI * d * d) / 4; // 負值＝主線在海水中有浮力
  let Tx = Fs + Fb, Tz = Wn + ((p.bw ?? bt.wet) / 1000) * g, x = 0, z = 0, s = 0, phi = 0, phiBot = null;
  const ds = Math.max(0.1, p.D / 300);
  while (z < p.D && s < lineCap(p.D)) {
    phi = Math.atan2(Tx, Math.max(Tz, 1e-6));
    if (phiBot == null) phiBot = phi;
    const c = Math.cos(phi), sn = Math.sin(phi), f = q * d * c * c;
    Tx += f * c * ds; Tz += (wl - f * sn) * ds;
    x += sn * ds; z += c * ds; s += ds;
    if (rec) rec.push(s, z);
  }
  const over = Math.max(0, z - p.D), c = Math.max(0.05, Math.cos(phi));
  const S = s - over / c, X = x - (over / c) * Math.sin(phi);
  // capped：放到 lineCap 的長度還到不了指定深度（流太快或鉛太輕）
  return { X, S, extra: Math.max(0, S - p.D), phiTop: phi, phiBot: phiBot || 0, push: Tx, wet: Wn, ratio: Tx / Wn, top: Math.hypot(Tx, Tz), capped: z < p.D };
}

// 一條線在流中的穩定形狀：從尾端往上逐段累加受力。F0＝尾端受力 [水平, 垂直]，loads＝中途掛的分支
export function cable(U, L, d, sg, F0, loads = [], n = 160) {
  const { rho, g, cd } = PHYS;
  const wl = ((sg * 1000 - rho) * g * Math.PI * d * d) / 4; // 每公尺水中重量（牛頓）
  let [Fx, Fz] = F0, x = 0, z = 0;
  const ds = L / n, pts = [[0, 0]], marks = {}, todo = loads.map((l) => ({ ...l }));
  for (let i = 0; i < n; i++) {
    const m = Math.hypot(Fx, Fz);
    const tx = m > 1e-9 ? -Fx / m : 0, tz = m > 1e-9 ? -Fz / m : 1;
    x += tx * ds; z += tz * ds; pts.push([x, z]);
    const vt = U * tx, vnx = U - vt * tx, vnz = -vt * tz, vn = Math.hypot(vnx, vnz);
    Fx += 0.5 * rho * cd * d * vn * vnx * ds;
    Fz += 0.5 * rho * cd * d * vn * vnz * ds - wl * ds;
    const s = (i + 1) * ds;
    for (const l of todo) if (!l.done && s >= l.s - 1e-9) { Fx += l.Fx; Fz += l.Fz; l.done = true; marks[l.id] = i + 1; }
  }
  return { x, z, Fx, Fz, pts, marks };
}

// 子線與活蝦在流中的穩定形狀（不管海底）。回傳 drop＝活蝦比三叉低多少、bx＝活蝦在三叉下游多遠
export function driftFree(p, wb, n = 160) {
  const { rho, g, cd, knot } = PHYS;
  const U = p.U * knot;
  const bt = BAIT[p.bait] || BAIT.live;
  const d = (DIA[p.ld] || 0.74) / 1000;
  const sgL = (LINE_MAT[p.lm] || LINE_MAT.nylon).sg;
  const c = cable(U, p.Ll, d, sgL, [(0.5 * rho * cd * bt.area * U * U) / 1e4, -(wb / 1000) * g], [], n);
  // 換成以三叉為原點：x 往下游為正、z 往上為正
  return { drop: c.z, bx: -c.x, pts: c.pts.map(([px, pz]) => [px - c.x, pz - c.z]) };
}

// h＝鉛離底高度（公尺）。回傳蝦離底高度、蝦在三叉下游的距離、「蝦要離底，鉛至少要離底多少」與子線形狀
export function driftShape(p) {
  const bw = p.bw ?? (BAIT[p.bait] || BAIT.live).wet;
  const ha = p.h + ATTACH_3WAY;
  const free = driftFree(p, bw);
  const need = Math.max(0, free.drop - ATTACH_3WAY);
  if (free.drop <= ha) return { onBottom: false, baitZ: ha - free.drop, bx: free.bx, need, ha, pts: free.pts };
  // 蝦碰到海底：海底撐住一部分重量。找出剛好讓蝦停在海底的「剩餘重量」
  const zero = driftFree(p, 0);
  if (zero.drop > ha) {
    // 連蝦的重量都扣掉，子線還是垂到海底：低於海底的那一段子線，改成順著水流平躺在海底上
    const P = zero.pts, ds = p.Ll / (P.length - 1);
    let j = 0;
    while (j < P.length - 1 && P[j + 1][1] < -ha) j++;
    const xc = P[j + 1][0];
    const lay = p.U > 0.01 ? ds : 0; // 沒有相對水流時，多出來的子線堆在落點
    const pts = P.map(([px, pz], i) => (i <= j + 1 ? [xc + (j + 1 - i) * lay, -ha] : [px, pz]));
    return { onBottom: true, lineOnBottom: true, baitZ: 0, bx: pts[0][0], need, ha, pts };
  }
  let lo = 0, hi = bw, s = zero;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; s = driftFree(p, mid); if (s.drop > ha) hi = mid; else lo = mid; }
  return { onBottom: true, lineOnBottom: false, baitZ: 0, bx: s.bx, need, ha, pts: s.pts };
}

// 誘餌籠散尾的穩定形狀。rig＝{ trunk 絲柱長（公尺）, at 分支離天秤的距離（公尺）, trunkNo 絲柱號數, branchNo 子線號數 }
// p：U 流速、h 鉛離底、ht 絲柱接點離鉛底、lb 子線長、wd 蝦仁含鉤水中重（公克）、wl 活蝦含鉤水中重（公克）
export function cageShape(p, rig) {
  const { rho, g, cd, knot } = PHYS, U = p.U * knot, q = 0.5 * rho * cd * U * U;
  const dT = DIA[rig.trunkNo] / 1000, dB = DIA[rig.branchNo] / 1000;
  const sgT = LINE_MAT.nylon.sg, sgB = LINE_MAT.fluoro.sg;
  // 分支：碳纖子線＋蝦仁（含鉤）
  const br = cable(U, p.lb, dB, sgB, [(q * CAGE_AREA.peeled) / 1e4, -(p.wd / 1000) * g]);
  const brPts = br.pts.map(([px, pz]) => [px - br.x, pz - br.z]); // 以分支接點為原點，下游為正
  const loads = rig.at.map((a, i) => ({ id: i, s: rig.trunk - a, Fx: br.Fx, Fz: br.Fz }));
  const ht = p.h + p.ht; // 天秤轉角（絲柱接點）離底高度
  const run = (wt) => cable(U, rig.trunk, dT, sgT, [(q * CAGE_AREA.live) / 1e4, -(wt / 1000) * g], loads);
  // 以天秤為原點：x 往下游為正、z＝離底高度
  const place = (c) => c.pts.map(([px, pz]) => [px - c.x, ht + (pz - c.z)]);
  let c = run(p.wl), pts = place(c), tailOnBottom = false;
  if (pts[0][1] < 0) {
    tailOnBottom = true;
    const zero = run(0), pz = place(zero);
    if (pz[0][1] < 0) {
      // 連活蝦的重量都扣掉還碰底：低於海底的那一段絲柱，順著水流平躺在海底上（沒有相對水流時堆在落點）
      const ds = rig.trunk / (pz.length - 1);
      let j = 0;
      while (j < pz.length - 1 && pz[j + 1][1] < 0) j++;
      const xc = pz[j + 1][0], lay = p.U > 0.01 ? ds : 0;
      c = zero; pts = pz.map(([px, z], i) => (i <= j + 1 ? [xc + (j + 1 - i) * lay, 0] : [px, z]));
    } else {
      let lo = 0, hi = p.wl;
      for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; const s = place(run(mid)); if (s[0][1] < 0) hi = mid; else lo = mid; }
      c = run(lo); pts = place(c);
    }
  }
  const hooks = rig.at.map((a, i) => {
    const [ax, az] = pts[c.marks[i]];
    const raw = brPts[0], bz = az + raw[1];
    return { name: `第 ${i + 1} 鉤（${a} 公尺，蝦仁）`, ax, az, x: ax + raw[0], z: Math.max(0, bz), onBottom: bz <= 0.005 };
  });
  hooks.push({ name: `尾鉤（${rig.trunk} 公尺，活大白蝦）`, x: pts[0][0], z: Math.max(0, pts[0][1]), onBottom: tailOnBottom || pts[0][1] <= 0.005 });
  return { ht, pts, hooks, brPts };
}

// 穩定狀態下，活蝦離底至少 target 公尺時，鉛要離底多少（二分搜尋 [0, 10] 公尺）
export function liftForBait(p, target) {
  let lo = 0, hi = 10;
  for (let i = 0; i < 50; i++) {
    const m = (lo + hi) / 2, r = driftShape({ ...p, h: m });
    if (r.onBottom || r.baitZ < target) lo = m; else hi = m;
  }
  return hi;
}

// 鉛離底 h 公尺時，比「剛好到底」少放多少線＝鉛到底後要收的線（主線斜，所以比 h 多）
export function reelForLift(p, h) {
  return lineShape(p).S - lineShape({ ...p, D: p.D - h }).S;
}

// 鉤數規則：低於 2 公尺單鈎；2 到未滿 4 公尺雙鈎（1 公尺處一支）；4 公尺以上三鈎（1、2 公尺處各一支）
export function hookLayout(trunk) {
  const at = trunk < 2 ? [] : trunk < 4 ? [1] : [1, 2];
  return { at, hooks: at.length + 1 };
}
