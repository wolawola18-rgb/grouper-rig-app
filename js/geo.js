// GPS 位置計算：兩點之間的距離、速度、方向
const R = 6371008.8; // 地球平均半徑（公尺）
const NM = 1852; // 1 浬（公尺）
const rad = (d) => (d * Math.PI) / 180;

// 兩點之間的大圓距離（公尺）
export function distM(a, b) {
  const p1 = rad(a.lat), p2 = rad(b.lat), dp = p2 - p1, dl = rad(b.lon - a.lon);
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// 從 a 漂到 b，花了 ms 毫秒。回傳距離（公尺）、速度（節）、方向（往哪裡去，0 度是正北，順時針）
export function drift(a, b, ms) {
  if (!a || !b || !(ms > 0)) return null;
  const p1 = rad(a.lat), p2 = rad(b.lat), dl = rad(b.lon - a.lon);
  const dist = distM(a, b);
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  // 移動距離比兩次定位的誤差還小時，方向只是 GPS 雜訊（例如下錨），留空
  const noise = (a.acc || 0) + (b.acc || 0);
  const bearing = dist <= noise || dist < 1 ? null : (Math.round((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;
  return {
    distM: Math.round(dist),
    speedKn: Math.round((dist / NM / (ms / 3600000)) * 100) / 100,
    bearing,
  };
}

// 方向一律用「從哪裡來」（使用者決定：北風是從北邊吹來的風，流向也一樣）
// 去向（往哪裡去）轉成來向：加 180 度
export const fromDir = (deg) => (deg == null ? null : (Math.round(deg) + 180) % 360);

const WORDS = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
export const compass8 = (deg) => (deg == null ? null : WORDS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]);

// 送給外部服務的座標只保留小數第 2 位（約 1 公里），保護釣點
export const roundCoord = (x) => Math.round(x * 100) / 100;
