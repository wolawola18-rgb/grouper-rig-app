// 釣況紀錄的資料與流程：段、釣獲、選單、海況、匯出欄位
// 所有函式直接修改傳入的 state，不碰畫面、不碰儲存，方便用 node --test 測試
import { twDate, lunarDay, tideName } from './moon.js';
import { findExtremes, tideAt, dayRange } from './tide.js';
import { drift, distM, fromDir, compass8 } from './geo.js';

export const STATE_VERSION = 1;
const DAY = 86400000, TW = 8 * 3600000;
export const REMIND_DAYS = 14;
const LISTS = ['method', 'rig', 'terrain', 'species'];

export function emptyState() {
  return {
    v: STATE_VERSION,
    segments: [],
    catches: [],
    lists: { method: [], rig: [], terrain: [], species: [] },
    settings: { rodSide: 'right', dur: 120, lastExport: null, lastBackup: null },
    openId: null,
  };
}

// ── 讀取時逐筆檢查格式（手機裡的資料或別人給的備份檔都一樣）──
// 格式不對就整份拒絕：壞資料一旦存進手機，每次打開都會出錯；也擋掉藏在文字欄位裡的網頁程式碼
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const numOrNull = (v) => v == null || isNum(v);
const isStr = (v) => typeof v === 'string';
const SEG_ID = /^\d{8}-\d{2,}$/;
const CATCH_ID = /^\d{8}-\d{2,}-\d+$/;
const isPos = (p) => p == null || (typeof p === 'object' && isNum(p.lat) && isNum(p.lon) && isNum(p.acc) && isNum(p.t));
const STATUSES = ['待補', '已補', '補不到'];
const QUALITIES = ['好', '普通', '不好'];

function validSeg(g) {
  if (!g || typeof g !== 'object' || !isStr(g.id) || !SEG_ID.test(g.id)) return false;
  if (!g.start || !isNum(g.start.t) || !isPos(g.start.pos)) return false;
  if (g.end != null && (!isNum(g.end.t) || !isPos(g.end.pos))) return false;
  if (!['method', 'rig', 'terrain'].every((k) => isStr(g[k])) || !numOrNull(g.flowManual)) return false;
  const w = g.wave;
  if (w != null && !(isNum(w.A) && numOrNull(w.Hmed) && numOrNull(w.Hmean) && isNum(w.T) && isNum(w.R) && isNum(w.waves) && QUALITIES.includes(w.quality) && isNum(w.t))) return false;
  const o = g.ocean;
  if (!o || !STATUSES.includes(o.status) || (o.reason != null && !isStr(o.reason))) return false;
  if (o.status === '已補') {
    if (!['waveH', 'waveT', 'swellH', 'swellT', 'curKn', 'curDir', 'windKn', 'windDir'].every((k) => numOrNull(o[k]))) return false;
    if (!isNum(o.fetchedAt) || !o.grid || !isNum(o.grid.lat) || !isNum(o.grid.lon)) return false;
    if (o.port != null && !(typeof o.port === 'object' && isStr(o.port.name) && isNum(o.port.distKm))) return false;
    if (!Array.isArray(o.extremes) || !o.extremes.every((e) => e && isNum(e.t) && isNum(e.h) && (e.type === '滿潮' || e.type === '乾潮'))) return false;
    if (!o.ranges || typeof o.ranges !== 'object' || !Object.entries(o.ranges).every(([d, v]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && numOrNull(v))) return false;
  }
  return true;
}
const validCatch = (c) => !!c && isStr(c.id) && CATCH_ID.test(c.id) && isStr(c.segId) && SEG_ID.test(c.segId) && isNum(c.t) && isPos(c.pos) && isStr(c.species);
const validOption = (x) => !!x && isStr(x.text) && isNum(x.last) && isNum(x.count);

// raw：手機裡存的文字。讀不懂時回傳空白紀錄和原因，呼叫端要先把原本的文字另存，不能覆蓋
export function loadState(raw) {
  if (raw == null) return { state: emptyState(), error: null };
  let o;
  try { o = JSON.parse(raw); } catch { return { state: emptyState(), error: '手機裡的紀錄讀不懂' }; }
  if (!o || typeof o !== 'object') return { state: emptyState(), error: '手機裡的紀錄讀不懂' };
  if (o.v !== STATE_VERSION) return { state: emptyState(), error: `紀錄的版本（v${o.v}）和這一版 APP 不同` };
  const s = emptyState();
  if (!Array.isArray(o.segments) || !Array.isArray(o.catches)) return { state: s, error: '手機裡的紀錄讀不懂' };
  const lists = o.lists || {};
  if (!o.segments.every(validSeg) || !o.catches.every(validCatch)
    || !LISTS.every((k) => lists[k] == null || (Array.isArray(lists[k]) && lists[k].every(validOption)))) {
    return { state: emptyState(), error: '紀錄的格式不對' };
  }
  s.segments = o.segments;
  s.catches = o.catches;
  for (const k of LISTS) if (Array.isArray(lists[k])) s.lists[k] = lists[k];
  // 設定值不對就用預設值，不用整份拒絕
  const st = o.settings || {};
  if (st.rodSide === 'left' || st.rodSide === 'right') s.settings.rodSide = st.rodSide;
  if (st.dur === 120 || st.dur === 180) s.settings.dur = st.dur;
  if (isNum(st.lastExport)) s.settings.lastExport = st.lastExport;
  if (isNum(st.lastBackup)) s.settings.lastBackup = st.lastBackup;
  s.openId = s.segments.some((g) => g.id === o.openId) ? o.openId : null;
  return { state: s, error: null };
}

export const serialize = (s) => JSON.stringify(s);

// ── 選單 ──
// 前後空白去掉、全形半形視為相同（ＰＥ３ = PE3）
export const normText = (t) => (t == null ? '' : String(t).normalize('NFKC').trim().replace(/\s+/g, ' '));

function remember(s, list, text, t) {
  const v = normText(text);
  if (!v) return;
  const e = s.lists[list].find((x) => x.text === v);
  if (e) { e.last = Math.max(e.last, t); e.count += 1; } else s.lists[list].push({ text: v, last: t, count: 1 });
}

// 魚種按次數排（常釣到的在前），其他按最近用過排
export function listOptions(s, list) {
  const arr = [...s.lists[list]];
  if (list === 'species') arr.sort((a, b) => b.count - a.count || b.last - a.last);
  else arr.sort((a, b) => b.last - a.last);
  return arr.map((x) => x.text);
}

export function lastValue(s, list) {
  let best = null;
  for (const x of s.lists[list]) if (!best || x.last > best.last) best = x;
  return best ? best.text : '';
}

// 只從選單刪，已經存進紀錄的文字不改
export function removeOption(s, list, text) {
  s.lists[list] = s.lists[list].filter((x) => x.text !== text);
}

// ── 段與釣獲 ──
export const openSegment = (s) => s.segments.find((g) => g.id === s.openId) || null;
const findSeg = (s, id) => s.segments.find((g) => g.id === id);

function nextId(s, t) {
  const prefix = twDate(t).replace(/-/g, '');
  let max = 0;
  for (const g of s.segments) if (g.id.startsWith(`${prefix}-`)) max = Math.max(max, +g.id.slice(9));
  return `${prefix}-${String(max + 1).padStart(2, '0')}`;
}

// 上一段沒結束就開始：上一段自動結束在這個時間，結束位置留空（船已經移動了）
export function startSegment(s, { t, method, rig, terrain, flowManual = null }) {
  let autoEnded = null;
  const open = openSegment(s);
  if (open) {
    open.end = { t, pos: null };
    open.autoEnd = true;
    autoEnded = open;
  }
  const seg = {
    id: nextId(s, t),
    start: { t, pos: null },
    end: null,
    method: normText(method), rig: normText(rig), terrain: normText(terrain),
    flowManual: Number.isFinite(flowManual) ? flowManual : null,
    wave: null,
    ocean: { status: '待補' },
    autoStart: false, autoEnd: false, edited: false,
  };
  s.segments.push(seg);
  s.openId = seg.id;
  remember(s, 'method', method, t);
  remember(s, 'rig', rig, t);
  remember(s, 'terrain', terrain, t);
  return { seg, autoEnded };
}

export function endSegment(s, { t }) {
  const open = openSegment(s);
  if (!open) return null;
  open.end = { t, pos: null };
  s.openId = null;
  return open;
}

// 沒開始就按釣獲：用上次的釣法、釣組、地形自動開一段
export function addCatch(s, { t, species }) {
  let seg = openSegment(s), autoStarted = null;
  if (!seg) {
    seg = startSegment(s, { t, method: lastValue(s, 'method'), rig: lastValue(s, 'rig'), terrain: lastValue(s, 'terrain') }).seg;
    seg.autoStart = true;
    autoStarted = seg;
  }
  let n = 0;
  for (const c of s.catches) if (c.segId === seg.id) n = Math.max(n, +c.id.slice(seg.id.length + 1));
  const c = { id: `${seg.id}-${n + 1}`, segId: seg.id, t, pos: null, species: normText(species) };
  s.catches.push(c);
  remember(s, 'species', species, t);
  return { catch: c, autoStarted };
}

// pos：{ lat, lon, acc, t }；null 代表 60 秒內沒定位
export function setPosition(s, ref, pos) {
  if (ref.kind === 'catch') {
    const c = s.catches.find((x) => x.id === ref.id);
    if (c) c.pos = pos;
    return;
  }
  const seg = findSeg(s, ref.id);
  if (!seg) return;
  if (ref.kind === 'start') {
    seg.start.pos = pos;
    if (!pos) seg.ocean = { status: '補不到', reason: '開始時沒定位' };
  } else if (ref.kind === 'end' && seg.end) {
    seg.end.pos = pos;
  }
}

export function setWave(s, id, r, t) {
  const seg = findSeg(s, id);
  // A：最高三分之一的平均（示性值，海上用）；Hmed、Hmean：中間值和平均（陸上用已知高度驗證時比這兩個）
  if (seg && r && r.ok) seg.wave = { A: r.A, Hmed: r.Hmed ?? null, Hmean: r.Hmean ?? null, T: r.T, R: r.R, waves: r.waves, quality: r.quality, t };
}

// ── 海況 ──
export const needsOcean = (s) => s.segments.filter((g) => g.ocean.status === '待補' && g.start.pos);

export function setOcean(s, id, p, fetchedAt) {
  const seg = findSeg(s, id);
  if (!seg) return;
  if (!p || !p.ok) { markOceanFail(s, id, (p && p.reason) || '查不到這個時間的資料'); return; }
  const ranges = {};
  for (const d of new Set(p.series.map((x) => twDate(x.t)))) ranges[d] = dayRange(p.series, d);
  seg.ocean = {
    // port：原地查不到浪，改查最近港口時才有值
    status: '已補', fetchedAt, grid: p.grid, port: p.port ? { name: p.port.name, distKm: p.port.distKm } : null,
    waveH: p.waveH, waveT: p.waveT, swellH: p.swellH, swellT: p.swellT,
    curKn: p.curKn, curDir: p.curDir, windKn: p.windKn, windDir: p.windDir,
    extremes: findExtremes(p.series), ranges,
  };
}

// 畫面上的海況狀態。已補時一律寫 Open-Meteo 實際用的格點，距離是開始位置到格點（改查港口時也一樣）
export function oceanText(seg) {
  const o = seg.ocean;
  if (o.status === '已補') {
    const port = o.port ? `原地查不到，改查${o.port.name}；` : '';
    const far = seg.start.pos ? `，離開始位置 ${Math.round(distM(seg.start.pos, o.grid) / 100) / 10} 公里` : '';
    return `海況：已補（${port}模型格點 ${o.grid.lat}, ${o.grid.lon}${far}）`;
  }
  if (o.status === '補不到') return `海況：補不到（${o.reason}）`;
  return seg.start.pos ? '海況：待補' : '海況：等定位';
}

export function markOceanFail(s, id, reason) {
  const seg = findSeg(s, id);
  if (seg) seg.ocean = { status: '補不到', reason };
}

// ── 修改與刪除 ──
export function editSegment(s, id, patch) {
  const seg = findSeg(s, id);
  if (!seg) return;
  const startT = patch.startT ?? seg.start.t;
  const endT = patch.endT ?? (seg.end && seg.end.t);
  if (endT != null && endT < startT) throw new Error('結束時間不能早於開始時間');
  if (patch.startT != null && patch.startT !== seg.start.t) {
    seg.start.t = patch.startT;
    if (seg.start.pos) seg.ocean = { status: '待補' };
  }
  if (patch.endT != null) seg.end = { t: patch.endT, pos: seg.end ? seg.end.pos : null };
  for (const k of ['method', 'rig', 'terrain']) if (patch[k] != null) { seg[k] = normText(patch[k]); remember(s, k, patch[k], seg.start.t); }
  if ('flowManual' in patch) seg.flowManual = Number.isFinite(patch.flowManual) ? patch.flowManual : null;
  if (patch.refetch && seg.start.pos) seg.ocean = { status: '待補' };
  seg.edited = true;
}

export function editCatch(s, id, patch) {
  const c = s.catches.find((x) => x.id === id);
  if (!c) return;
  if (patch.t != null) c.t = patch.t;
  if (patch.species != null) { c.species = normText(patch.species); remember(s, 'species', patch.species, c.t); }
  c.edited = true;
}

export function deleteSegment(s, id) {
  s.segments = s.segments.filter((g) => g.id !== id);
  s.catches = s.catches.filter((c) => c.segId !== id);
  if (s.openId === id) s.openId = null;
}

export function deleteCatch(s, id) {
  s.catches = s.catches.filter((c) => c.id !== id);
}

export function reminderDue(s, now) {
  if (s.segments.length === 0) return false;
  const ref = Math.max(s.settings.lastExport || 0, s.settings.lastBackup || 0) || Math.min(...s.segments.map((g) => g.start.t));
  return now - ref > REMIND_DAYS * DAY;
}

// ── 匯出 ──
function tideInfo(seg, t) {
  const date = twDate(t);
  const o = seg && seg.ocean;
  const ok = o && o.status === '已補';
  const tide = ok ? tideAt(o.extremes, t) : null;
  return {
    tideName: tideName(date), lunar: lunarDay(date),
    tideLabel: tide ? tide.label : null, tideDir: tide ? tide.dir : null, tideFen: tide ? tide.fen : null,
    prev: tide ? tide.prev : null, next: tide ? tide.next : null,
    range: ok && o.ranges[date] != null ? o.ranges[date] : null,
  };
}

export function segmentRows(s) {
  const count = {};
  for (const c of s.catches) count[c.segId] = (count[c.segId] || 0) + 1;
  return [...s.segments].sort((a, b) => a.start.t - b.start.t).map((g) => {
    const o = g.ocean.status === '已補' ? g.ocean : {};
    return {
      id: g.id, startT: g.start.t, endT: g.end ? g.end.t : null,
      minutes: g.end ? Math.round((g.end.t - g.start.t) / 60000) : null,
      startPos: g.start.pos, endPos: g.end ? g.end.pos : null,
      method: g.method, rig: g.rig, terrain: g.terrain, flowManual: g.flowManual, wave: g.wave,
      waveH: o.waveH ?? null, waveT: o.waveT ?? null, swellH: o.swellH ?? null, swellT: o.swellT ?? null,
      curKn: o.curKn ?? null, curDir: o.curDir ?? null, windKn: o.windKn ?? null, windDir: o.windDir ?? null,
      grid: o.grid || null, port: o.port || null, status: g.ocean.status, reason: g.ocean.reason || null, fetchedAt: o.fetchedAt || null,
      ...tideInfo(g, g.start.t),
      drift: g.end && g.start.pos && g.end.pos ? drift(g.start.pos, g.end.pos, g.end.t - g.start.t) : null,
      catchCount: count[g.id] || 0,
      autoStart: g.autoStart, autoEnd: g.autoEnd, edited: g.edited,
    };
  });
}

export function catchRows(s) {
  return [...s.catches].sort((a, b) => a.t - b.t).map((c) => ({
    id: c.id, segId: c.segId, t: c.t, pos: c.pos, species: c.species, edited: !!c.edited,
    ...tideInfo(findSeg(s, c.segId), c.t),
  }));
}

export const fmtTime = (ms) => (ms == null ? null : new Date(ms + TW).toISOString().slice(0, 16).replace('T', ' '));
const r5 = (x) => (x == null ? null : Math.round(x * 1e5) / 1e5);
const yes = (b) => (b ? '是' : '');
const pv = (p, k) => (p ? (k === 'acc' ? Math.round(p.acc) : r5(p[k])) : null);

export const SEG_COLUMNS = [
  { label: '段落編號', get: (r) => r.id },
  { label: '開始時間', get: (r) => fmtTime(r.startT) },
  { label: '結束時間', get: (r) => fmtTime(r.endT) },
  { label: '釣了幾分鐘', get: (r) => r.minutes },
  { label: '釣法', get: (r) => r.method },
  { label: '釣組', get: (r) => r.rig },
  { label: '地形', get: (r) => r.terrain },
  { label: '潮名', get: (r) => r.tideName },
  { label: '農曆日', get: (r) => r.lunar },
  { label: '潮汐', get: (r) => r.tideLabel },
  { label: '潮向', get: (r) => r.tideDir },
  { label: '潮分', get: (r) => r.tideFen },
  { label: '前一次潮', get: (r) => (r.prev ? r.prev.type : null) },
  { label: '前一次潮時間', get: (r) => (r.prev ? fmtTime(Math.round(r.prev.t / 60000) * 60000) : null) },
  { label: '下一次潮', get: (r) => (r.next ? r.next.type : null) },
  { label: '下一次潮時間', get: (r) => (r.next ? fmtTime(Math.round(r.next.t / 60000) * 60000) : null) },
  { label: '模型潮差（公尺）', get: (r) => r.range },
  { label: '流速手動（節）', get: (r) => r.flowManual },
  { label: '模型流速（節）', get: (r) => r.curKn },
  // Open-Meteo 的流向是去向，這裡轉成來向
  { label: '模型流向（來向，度）', get: (r) => fromDir(r.curDir) },
  { label: '模型流向（來向）', get: (r) => compass8(fromDir(r.curDir)) },
  { label: '量浪上下起伏（公尺）', get: (r) => (r.wave ? Math.round(r.wave.A * 100) / 100 : null) },
  { label: '量浪中間值（公尺）', get: (r) => (r.wave && r.wave.Hmed != null ? Math.round(r.wave.Hmed * 100) / 100 : null) },
  { label: '量浪平均（公尺）', get: (r) => (r.wave && r.wave.Hmean != null ? Math.round(r.wave.Hmean * 100) / 100 : null) },
  { label: '量浪週期（秒）', get: (r) => (r.wave ? Math.round(r.wave.T * 10) / 10 : null) },
  { label: '量浪晃動角度（度）', get: (r) => (r.wave ? Math.round(r.wave.R * 10) / 10 : null) },
  { label: '量浪道數', get: (r) => (r.wave ? r.wave.waves : null) },
  { label: '量浪品質', get: (r) => (r.wave ? r.wave.quality : null) },
  { label: '量浪時間', get: (r) => (r.wave ? fmtTime(r.wave.t) : null) },
  { label: '模型浪高（公尺）', get: (r) => r.waveH },
  { label: '模型浪週期（秒）', get: (r) => r.waveT },
  { label: '模型湧浪高（公尺）', get: (r) => r.swellH },
  { label: '模型湧浪週期（秒）', get: (r) => r.swellT },
  { label: '模型風速（節）', get: (r) => r.windKn },
  { label: '模型風向（來向，度）', get: (r) => r.windDir },
  { label: '模型風向（來向）', get: (r) => compass8(r.windDir) },
  { label: '釣獲數', get: (r) => r.catchCount },
  { label: '漂流距離（公尺）', get: (r) => (r.drift ? r.drift.distM : null) },
  { label: '漂流速度（節）', get: (r) => (r.drift ? r.drift.speedKn : null) },
  // 漂流也用來向，和流、風同一種說法，數字相同就代表方向一致
  { label: '漂流方向（來向，度）', get: (r) => (r.drift ? fromDir(r.drift.bearing) : null) },
  { label: '漂流方向（來向）', get: (r) => (r.drift ? compass8(fromDir(r.drift.bearing)) : null) },
  { label: '開始緯度', get: (r) => pv(r.startPos, 'lat') },
  { label: '開始經度', get: (r) => pv(r.startPos, 'lon') },
  { label: '開始精度（公尺）', get: (r) => pv(r.startPos, 'acc') },
  { label: '結束緯度', get: (r) => pv(r.endPos, 'lat') },
  { label: '結束經度', get: (r) => pv(r.endPos, 'lon') },
  { label: '結束精度（公尺）', get: (r) => pv(r.endPos, 'acc') },
  { label: '模型格點緯度', get: (r) => (r.grid ? r.grid.lat : null) },
  { label: '模型格點經度', get: (r) => (r.grid ? r.grid.lon : null) },
  // 有值代表原地查不到浪，海況改用這個港口的；分析時可以篩掉
  { label: '海況取自港口', get: (r) => (r.port ? r.port.name : null) },
  { label: '開始位置到港口（公里）', get: (r) => (r.port ? r.port.distKm : null) },
  { label: '海況狀態', get: (r) => r.status },
  { label: '海況說明', get: (r) => r.reason },
  { label: '海況抓取時間', get: (r) => fmtTime(r.fetchedAt) },
  { label: '自動開始', get: (r) => yes(r.autoStart) },
  { label: '自動結束', get: (r) => yes(r.autoEnd) },
  { label: '修改過', get: (r) => yes(r.edited) },
];

export const CATCH_COLUMNS = [
  { label: '段落編號', get: (r) => r.segId },
  { label: '時間', get: (r) => fmtTime(r.t) },
  { label: '魚種', get: (r) => r.species },
  { label: '潮名', get: (r) => r.tideName },
  { label: '農曆日', get: (r) => r.lunar },
  { label: '潮汐', get: (r) => r.tideLabel },
  { label: '潮向', get: (r) => r.tideDir },
  { label: '潮分', get: (r) => r.tideFen },
  { label: '緯度', get: (r) => pv(r.pos, 'lat') },
  { label: '經度', get: (r) => pv(r.pos, 'lon') },
  { label: '精度（公尺）', get: (r) => pv(r.pos, 'acc') },
  { label: '修改過', get: (r) => yes(r.edited) },
];
