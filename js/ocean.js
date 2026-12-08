// Open-Meteo 海況：組查詢網址、解析回應、抓資料
// 2026-12-03 實際查詢確認：可跨網域呼叫、wind_speed_unit=kn 讓流速也改用節、start_date／end_date 查得到過去的日期
import { roundCoord } from './geo.js';
import { nearestPort } from './ports.js';

const H = 3600000, TW = 8 * H, DAY = 24 * H;
const MARINE = 'https://marine-api.open-meteo.com/v1/marine';
const WIND = 'https://api.open-meteo.com/v1/forecast';
const MARINE_VARS = 'wave_height,wave_period,swell_wave_height,swell_wave_period,ocean_current_velocity,ocean_current_direction,sea_level_height_msl';

const twDay = (ms) => new Date(ms + TW).toISOString().slice(0, 10);
export const twTimeToMs = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13), +s.slice(14, 16)) - TW;

// 查開始前一天到結束後一天：算滿乾潮需要前後的資料
export function oceanUrls(pos, startMs, endMs) {
  const common = {
    latitude: roundCoord(pos.lat), longitude: roundCoord(pos.lon),
    start_date: twDay(startMs - DAY), end_date: twDay(endMs + DAY),
    timezone: 'Asia/Taipei', wind_speed_unit: 'kn',
  };
  const q = (o) => new URLSearchParams({ ...common, ...o }).toString();
  return {
    marine: `${MARINE}?${q({ hourly: MARINE_VARS })}`,
    wind: `${WIND}?${q({ hourly: 'wind_speed_10m,wind_direction_10m' })}`,
  };
}

const num = (v) => (Number.isFinite(v) ? v : null);
const at = (block, key, idx) => (idx >= 0 && block && block[key] ? num(block[key][idx]) : null);

// 取開始時間最接近的整點；值是空的就留空，不拿別的時間頂替
export function parseOcean(marine, wind, startMs) {
  const hm = marine && marine.hourly;
  if (!hm || !Array.isArray(hm.time)) return { ok: false };
  const target = Math.round(startMs / H) * H;
  const idx = hm.time.findIndex((s) => twTimeToMs(s) === target);
  const series = hm.time.map((s, i) => ({ t: twTimeToMs(s), h: num(hm.sea_level_height_msl && hm.sea_level_height_msl[i]) }));
  const hw = wind && wind.hourly;
  const widx = hw && Array.isArray(hw.time) ? hw.time.findIndex((s) => twTimeToMs(s) === target) : -1;
  const r = {
    grid: { lat: Math.round(marine.latitude * 1e4) / 1e4, lon: Math.round(marine.longitude * 1e4) / 1e4 },
    waveH: at(hm, 'wave_height', idx), waveT: at(hm, 'wave_period', idx),
    swellH: at(hm, 'swell_wave_height', idx), swellT: at(hm, 'swell_wave_period', idx),
    curKn: at(hm, 'ocean_current_velocity', idx), curDir: at(hm, 'ocean_current_direction', idx),
    windKn: at(hw, 'wind_speed_10m', widx), windDir: at(hw, 'wind_direction_10m', widx),
    series,
  };
  const anySea = series.some((p) => p.h != null);
  const anyWave = (hm.wave_height || []).some((v) => Number.isFinite(v));
  r.ok = idx >= 0 && (anySea || anyWave);
  // 整段時間一小時的浪都沒有：這一格不在海上（內陸或河口），不是某個小時剛好缺資料
  r.hasWave = anyWave;
  return r;
}

// 查一個位置。網路斷掉或伺服器故障會丟出錯誤；伺服器拒絕請求時回傳 { ok: false, reason }
async function fetchAt(pos, startMs, endMs, fetchFn) {
  const u = oceanUrls(pos, startMs, endMs);
  const res = await fetchFn(u.marine);
  // 伺服器暫時故障：丟出錯誤，維持待補，下次再試
  if (res.status >= 500) throw new Error(`Open-Meteo 暫時故障（${res.status}）`);
  if (!res.ok) return { ok: false, reason: `Open-Meteo 回應 ${res.status}` };
  const marine = await res.json();
  let wind = null;
  try {
    const w = await fetchFn(u.wind);
    if (w.ok) wind = await w.json();
  } catch { /* 風的資料抓不到時，海況照樣存 */ }
  return parseOcean(marine, wind, startMs);
}

// 抓資料。網路斷掉會丟出錯誤（呼叫端標成「待補」）；伺服器回錯誤時回傳 ok: false（標成「補不到」）
// 原地整段時間都沒有浪的資料時，改查最近的港口，回傳值多一個 port: { name, distKm }
export async function fetchOcean(pos, startMs, endMs, fetchFn = fetch) {
  const here = await fetchAt(pos, startMs, endMs, fetchFn);
  if (here.reason || here.hasWave) return here;
  const port = nearestPort(pos);
  const there = await fetchAt(port, startMs, endMs, fetchFn);
  if (there.reason) return there;
  if (!there.ok) return { ok: false, reason: `原地和最近的港口（${port.name}）都查不到這個時間的資料` };
  return { ...there, port: { name: port.name, distKm: port.distKm } };
}
