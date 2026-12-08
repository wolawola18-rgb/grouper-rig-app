// 原地查不到海況時（人在內陸或河口，Open-Meteo 那一格沒有浪的資料），改查最近的港口。
// 使用者 2026-12-08 決定：只在查不到時改用港口，海上照常用原地的資料。
// 清單：沿海縣市各取一個主要港口（Claude 決定）。
// 座標：OpenStreetMap Nominatim，2026-12-08 查詢。
// 每個港口都在 2026-12-08 實際查過 Open-Meteo：四捨五入到 0.01 度後，浪、流、海面高度 72 小時都有值。
import { distM } from './geo.js';

export const PORTS = [
  { name: '基隆港', lat: 25.14624, lon: 121.75561 },
  { name: '臺北港', lat: 25.15161, lon: 121.368 },
  { name: '竹圍漁港', lat: 25.11745, lon: 121.24201 },
  { name: '新竹漁港', lat: 24.84766, lon: 120.92197 },
  { name: '外埔漁港', lat: 24.65106, lon: 120.77102 },
  { name: '臺中港', lat: 24.2579, lon: 120.5045 },
  { name: '王功漁港', lat: 23.96903, lon: 120.32454 },
  { name: '箔子寮漁港', lat: 23.61807, lon: 120.13449 },
  { name: '布袋港', lat: 23.37878, lon: 120.1382 },
  { name: '安平港', lat: 22.98314, lon: 120.16039 },
  { name: '高雄港', lat: 22.57253, lon: 120.30573 },
  { name: '東港漁港', lat: 22.46547, lon: 120.44408 },
  { name: '後壁湖漁港', lat: 21.94529, lon: 120.74085 },
  { name: '富岡漁港', lat: 22.79083, lon: 121.19048 },
  { name: '花蓮港', lat: 23.98778, lon: 121.63432 },
  { name: '蘇澳港', lat: 24.59108, lon: 121.87355 },
  { name: '烏石港', lat: 24.87065, lon: 121.83588 },
  { name: '馬公港', lat: 23.56636, lon: 119.57292 },
  { name: '料羅港', lat: 24.40982, lon: 118.42816 },
  { name: '福澳港', lat: 26.16179, lon: 119.9388 },
];

// 直線距離最近的港口；distKm 取整數公里
export function nearestPort(pos) {
  let best = null;
  for (const p of PORTS) {
    const d = distM(pos, p);
    if (!best || d < best.d) best = { ...p, d };
  }
  const { d, ...port } = best;
  return { ...port, distKm: Math.round(d / 1000) };
}
