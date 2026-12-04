import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findExtremes, tideAt, dayRange, MIN_SWING } from '../js/tide.js';

const H = 3600000, MIN = 60000;
const T0 = Date.UTC(2026, 11, 3, 0) - 8 * H; // 台灣時間 2026-12-03 00:00
const P2 = 12.42 * H; // 半日潮週期

// 每小時取樣一次，共 n 小時
const series = (fn, n = 72) => Array.from({ length: n }, (_, i) => ({ t: T0 + i * H, h: Math.round(fn(i * H) * 100) / 100 }));
const semi = (t) => 0.5 * Math.cos((2 * Math.PI * (t - 3 * H)) / P2); // 03:00 滿潮

test('半日潮：滿潮、乾潮時間誤差 10 分鐘以內，而且交替出現', () => {
  const ex = findExtremes(series(semi));
  assert.ok(ex.length >= 5);
  const first = ex.find((e) => e.type === '滿潮');
  assert.ok(Math.abs(first.t - (T0 + 3 * H)) <= 10 * MIN, `第一次滿潮差 ${(first.t - T0 - 3 * H) / MIN} 分鐘`);
  const low = ex.find((e) => e.type === '乾潮' && e.t > first.t);
  assert.ok(Math.abs(low.t - (T0 + 3 * H + P2 / 2)) <= 10 * MIN);
  for (let i = 1; i < ex.length; i++) assert.notEqual(ex[i].type, ex[i - 1].type);
});

test('漲幾分：乾潮到滿潮的 3/10 是「漲 3 分」', () => {
  const ex = findExtremes(series(semi));
  const lo = ex.find((e) => e.type === '乾潮');
  const hi = ex.find((e) => e.type === '滿潮' && e.t > lo.t);
  const r = tideAt(ex, lo.t + 0.3 * (hi.t - lo.t));
  assert.equal(r.dir, '漲');
  assert.equal(r.label, '漲3分');
  assert.ok(Math.abs(r.fen - 3) < 0.05);
  assert.equal(r.prev.type, '乾潮');
  assert.equal(r.next.type, '滿潮');
});

test('退幾分：滿潮到乾潮的 7/10 是「退 7 分」', () => {
  const ex = findExtremes(series(semi));
  const hi = ex.find((e) => e.type === '滿潮');
  const lo = ex.find((e) => e.type === '乾潮' && e.t > hi.t);
  assert.equal(tideAt(ex, hi.t + 0.7 * (lo.t - hi.t)).label, '退7分');
});

test('剛過乾潮寫「乾潮」，快到滿潮寫「滿潮」', () => {
  const ex = findExtremes(series(semi));
  const lo = ex.find((e) => e.type === '乾潮');
  const hi = ex.find((e) => e.type === '滿潮' && e.t > lo.t);
  assert.equal(tideAt(ex, lo.t + 0.04 * (hi.t - lo.t)).label, '乾潮');
  assert.equal(tideAt(ex, lo.t + 0.96 * (hi.t - lo.t)).label, '滿潮');
});

test('混合潮：一天兩次漲退大小不一，小的那次也要算', () => {
  // 2026-12-03 Open-Meteo 東北角格點的實際 48 小時海面高度（公尺）
  const h = [0.37, 0.3, 0.21, 0.11, 0.01, -0.06, -0.1, -0.07, 0.01, 0.12, 0.24, 0.35, 0.43, 0.5, 0.54, 0.54, 0.51, 0.47, 0.42, 0.39, 0.4, 0.43, 0.46, 0.47, 0.46, 0.44, 0.4, 0.35, 0.28, 0.2, 0.12, 0.08, 0.09, 0.15, 0.24, 0.33, 0.42, 0.48, 0.52, 0.53, 0.51, 0.45, 0.38, 0.3, 0.25, 0.25, 0.27, 0.31];
  const ex = findExtremes(h.map((v, i) => ({ t: T0 + i * H, h: v })));
  assert.deepEqual(ex.map((e) => e.type), ['乾潮', '滿潮', '乾潮', '滿潮', '乾潮', '滿潮', '乾潮']);
  // 兩格一樣高（14、15 時都是 0.54）：滿潮落在兩者之間
  assert.ok(Math.abs(ex[1].t - (T0 + 14.5 * H)) <= 30 * MIN);
  // 19 時 0.39 到 23 時 0.47，只差 8 公分，仍然算一次乾潮和滿潮
  assert.ok(Math.abs(ex[2].t - (T0 + 19 * H)) <= 40 * MIN);
});

test(`小於 ${MIN_SWING * 100} 公分的起伏不算一次滿潮或乾潮`, () => {
  // 退到 0.30 後回升到 0.32（2 公分），再一路退到 -0.15 才是真正的乾潮
  const h = [0.5, 0.45, 0.4, 0.35, 0.3, 0.32, 0.28, 0.2, 0.1, 0, -0.1, -0.15, -0.1, 0, 0.1, 0.2, 0.3];
  const ex = findExtremes(h.map((v, i) => ({ t: T0 + i * H, h: v })));
  assert.deepEqual(ex.map((e) => [e.type, Math.round((e.t - T0) / H)]), [['乾潮', 11]]);
});

test('時間超出資料範圍：回傳 null', () => {
  const ex = findExtremes(series(semi, 24));
  assert.equal(tideAt(ex, T0 - 2 * H), null);
  assert.equal(tideAt(ex, T0 + 40 * H), null);
  assert.equal(tideAt([], T0), null);
});

test('當天潮差：那天最高減最低', () => {
  const s = series(semi);
  assert.equal(dayRange(s, '2026-12-03'), 1);
  assert.equal(dayRange(s, '2027-01-01'), null);
});
