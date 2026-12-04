// 潮汐：從每小時海面高度找滿潮、乾潮，再算「漲幾分、退幾分」
// 定義（使用者 2026-12-04 確認）：前一次乾潮到下一次滿潮的時間平均切成 10 份，走到第幾份就是漲幾分；退潮同理。

export const MIN_SWING = 0.03; // 小於 3 公分的起伏是數值雜訊，不算一次滿潮或乾潮
const TW = 8 * 3600000;

// series：[{ t: 毫秒, h: 公尺 }]，時間等間隔、由早到晚
export function findExtremes(series) {
  const pts = series.filter((p) => Number.isFinite(p.h));
  // 相同高度連在一起的點合成一段（例如 0.54、0.54）
  const runs = [];
  for (let i = 0; i < pts.length; i++) {
    const last = runs[runs.length - 1];
    if (last && pts[i].h === last.h) last.j = i;
    else runs.push({ h: pts[i].h, i, j: i });
  }
  let ex = [];
  for (let r = 1; r < runs.length - 1; r++) {
    const a = runs[r - 1].h, b = runs[r].h, c = runs[r + 1].h;
    const type = b > a && b > c ? '滿潮' : b < a && b < c ? '乾潮' : null;
    if (!type) continue;
    const { i, j } = runs[r];
    let t, h;
    if (i === j) {
      // 前後三點畫拋物線，細算到分鐘
      const y0 = pts[i - 1].h, y1 = pts[i].h, y2 = pts[i + 1].h;
      const den = y0 - 2 * y1 + y2;
      const d = den === 0 ? 0 : (0.5 * (y0 - y2)) / den;
      const dt = pts[i + 1].t - pts[i].t;
      t = pts[i].t + d * dt;
      h = y1 - 0.25 * (y0 - y2) * d;
    } else {
      t = (pts[i].t + pts[j].t) / 2;
      h = b;
    }
    ex.push({ t, h, type });
  }
  // 去掉太小的起伏：資料頭尾當成端點一起比，每次處理高度差最小的相鄰兩點，直到都超過門檻。
  // 兩點都是真的極值就一起刪（一高一低，刪完仍然高低交替）；其中一點是端點就只刪真的那一點。
  if (pts.length === 0) return [];
  const arr = [{ h: pts[0].h, end: true }, ...ex, { h: pts[pts.length - 1].h, end: true }];
  for (;;) {
    let k = -1, min = Infinity;
    for (let n = 0; n < arr.length - 1; n++) {
      if (arr[n].end && arr[n + 1].end) continue;
      const d = Math.abs(arr[n].h - arr[n + 1].h);
      if (d < min) { min = d; k = n; }
    }
    if (k < 0 || min >= MIN_SWING) break;
    if (arr[k].end) arr.splice(k + 1, 1);
    else if (arr[k + 1].end) arr.splice(k, 1);
    else arr.splice(k, 2);
  }
  return arr.filter((e) => !e.end);
}

// 某個時刻的潮汐狀態；資料沒有涵蓋前後兩次滿乾潮時回傳 null
export function tideAt(extremes, t) {
  let n = -1;
  for (let i = 0; i < extremes.length - 1; i++) if (extremes[i].t <= t && t < extremes[i + 1].t) { n = i; break; }
  if (n < 0) return null;
  const prev = extremes[n], next = extremes[n + 1];
  const dir = prev.type === '乾潮' ? '漲' : '退';
  const fen = Math.round(((t - prev.t) / (next.t - prev.t)) * 100) / 10;
  const r = Math.round(fen);
  const label = r === 0 ? prev.type : r === 10 ? next.type : `${dir}${r}分`;
  return { dir, fen, label, prev, next };
}

// 某一天（台灣日期）的潮差：那天最高減最低，公尺
export function dayRange(series, dateStr) {
  const hs = series.filter((p) => Number.isFinite(p.h) && new Date(p.t + TW).toISOString().slice(0, 10) === dateStr).map((p) => p.h);
  if (hs.length === 0) return null;
  return Math.round((Math.max(...hs) - Math.min(...hs)) * 100) / 100;
}
