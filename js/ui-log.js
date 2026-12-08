// 釣況紀錄頁面：畫面切換、開始／釣獲／結束流程、GPS、海況補資料、量浪、匯出與備份
import {
  loadState, serialize, startSegment, endSegment, addCatch, openSegment, setPosition, setWave, setOcean,
  needsOcean, editSegment, editCatch, deleteSegment, deleteCatch, listOptions, lastValue, removeOption,
  segmentRows, catchRows, SEG_COLUMNS, CATCH_COLUMNS, reminderDue, fmtTime, normText, REMIND_DAYS,
} from './logstore.js';
import { fetchOcean } from './ocean.js';
import { toCSV } from './csv.js';
import { tideAt } from './tide.js';
import { tideName, lunarDay, twDate } from './moon.js';
import { compass8, fromDir } from './geo.js';
import { sensorSupport, requestSensors } from './wave-sensor.js';
import { runMeasurement, waitForMotion, REASON } from './wave-run.js';

const KEY = 'fishlog';
const GPS_TIMEOUT = 60000;
const TW = 8 * 3600000;
const LIST_NAMES = { method: '釣法', rig: '釣組', terrain: '地形', species: '魚種' };
const NO_SENSOR = '這台裝置沒有動作感測器。請用 iPhone 從主畫面圖示開啟。';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const segNo = (id) => Number(id.slice(9));
const hhmm = (ms) => (ms == null ? '' : fmtTime(ms).slice(11));
const toInput = (ms) => new Date(ms + TW).toISOString().slice(0, 16);
const fromInput = (v) => (v ? Date.UTC(+v.slice(0, 4), +v.slice(5, 7) - 1, +v.slice(8, 10), +v.slice(11, 13), +v.slice(14, 16)) - TW : null);
const num = (v, d = 1) => (v == null ? '—' : (Math.round(v * 10 ** d) / 10 ** d).toString());

let state;
let storageError = null;
let blockSave = false; // 讀不懂的舊資料沒能另存時，不准覆蓋
let pending = null; // 按下按鍵後、確認前的時間與定位
let backTo = 'v-home';
let editId = null;
let syncing = false;
let lastSyncError = null;
const flashes = [];

// ── 儲存 ──
function load() {
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch {
    storageError = '這支手機不允許網頁存資料，紀錄無法保存。請確認不是用「私密瀏覽」開啟。';
  }
  const r = loadState(raw);
  state = r.state;
  if (r.error) {
    try {
      localStorage.setItem(`${KEY}-broken-${Date.now()}`, raw);
      flash(`${r.error}。原本的資料另外存了一份，沒有刪掉。請到「匯出與備份」匯出那份資料交給 Claude 檢查。`, 0);
    } catch {
      blockSave = true;
      storageError = `${r.error}，而且沒辦法另存一份。為了不蓋掉原本的資料，這次不會存檔。請先別記錄，把這個畫面截圖交給 Claude。`;
    }
  }
}

function save() {
  if (blockSave) return false;
  try {
    localStorage.setItem(KEY, serialize(state));
    if (storageError && storageError.startsWith('存檔失敗')) storageError = null;
    return true;
  } catch (e) {
    storageError = `存檔失敗（${e.name}）。剛才的紀錄還在畫面上，請立刻到「匯出與備份」按「備份」。`;
    renderNotices();
    return false;
  }
}

// ── 提示 ──
// ms = 0：一直顯示，直到重新開啟頁面
function flash(msg, ms = 6000) {
  const f = { msg, until: ms ? Date.now() + ms : Infinity };
  flashes.push(f);
  renderNotices();
  if (ms) setTimeout(renderNotices, ms + 100);
}

const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

function renderNotices() {
  const out = [];
  if (storageError) out.push(`<div class="alert notice">${esc(storageError)}</div>`);
  const now = Date.now();
  for (const f of flashes) if (f.until > now) out.push(`<div class="alert notice">${esc(f.msg)}</div>`);
  if (!standalone()) {
    out.push('<div class="alert notice">請從主畫面圖示開啟：Safari 裡的紀錄和主畫面圖示的紀錄是分開的。加入方法：按 Safari 的「分享」→「加入主畫面」。</div>');
  }
  const waiting = state.segments.filter((g) => g.ocean.status === '待補').length;
  if (waiting) {
    const why = syncing ? '正在補…' : navigator.onLine ? (lastSyncError ? `上次沒補成：${lastSyncError}` : '') : '目前沒有網路，連上網路後會自動補。';
    out.push(`<div class="alert notice">有 ${waiting} 段的海況待補。${esc(why)}${navigator.onLine && !syncing ? '<button class="btn" type="button" data-act="sync">現在補資料</button>' : ''}</div>`);
  }
  if (reminderDue(state, now)) {
    out.push(`<div class="alert notice">已經超過 ${REMIND_DAYS} 天沒有匯出或備份。<button class="btn" type="button" data-go="v-io">去匯出與備份</button></div>`);
  }
  $('notices').innerHTML = out.join('');
}

// ── 畫面切換 ──
function show(id) {
  for (const v of document.querySelectorAll('.view')) v.hidden = v.id !== id;
  if (id === 'v-home') render();
  if (id === 'v-list') renderList();
  if (id === 'v-io') renderIO();
  if (id === 'v-help') renderHelp();
  window.scrollTo(0, 0);
}

// ── GPS ──
function locate() {
  return new Promise((done) => {
    if (!navigator.geolocation) { done({ pos: null, err: '這支手機不支援定位' }); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => done({ pos: { lat: p.coords.latitude, lon: p.coords.longitude, acc: Math.round(p.coords.accuracy), t: p.timestamp || Date.now() } }),
      (e) => done({ pos: null, err: e.code === 1 ? '沒有定位權限。請到 iPhone 的「設定 → 隱私權與安全性 → 定位服務」，允許 Safari 網站使用定位。' : '60 秒內沒定位，位置留空。' }),
      { enableHighAccuracy: true, timeout: GPS_TIMEOUT, maximumAge: 0 },
    );
  });
}

function showGps(viewId, gps) {
  const el = $(viewId).querySelector('.gps-text');
  el.className = 'gps-text';
  el.textContent = '位置：定位中…（不用等，可以直接按下一步）';
  gps.then(({ pos, err }) => {
    if (pos) { el.textContent = `位置：已定位，精度 ${pos.acc} 公尺`; el.classList.add('ok'); } else el.textContent = `位置：${err}`;
  });
}

// ── 選單按鈕 ──
function renderChips(root) {
  for (const f of root.querySelectorAll('.field[data-list]')) {
    const list = f.dataset.list;
    const input = f.querySelector('input');
    const box = f.querySelector('.chips');
    const opts = listOptions(state, list).slice(0, 8);
    box.innerHTML = opts.map((t) => `<button type="button" class="chip${normText(input.value) === t ? ' on' : ''}">${esc(t)}</button>`).join('');
    box.querySelectorAll('.chip').forEach((b, i) => {
      b.onclick = () => { input.value = opts[i]; renderChips(f.parentElement); };
    });
    input.oninput = () => box.querySelectorAll('.chip').forEach((b, i) => b.classList.toggle('on', normText(input.value) === opts[i]));
  }
}

function showErr(id, msg) {
  const el = $(id);
  el.textContent = msg;
  el.hidden = !msg;
}

// 流速：空白代表不填；全形數字、逗號小數點也接受
function parseFlow(v) {
  const t = normText(v).replace(',', '.');
  if (!t) return { ok: true, value: null };
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n <= 10 ? { ok: true, value: n } : { ok: false };
}

// ── 開始 ──
function beginStart() {
  const t = Date.now();
  const gps = locate();
  pending = { kind: 'start', t, gps };
  const open = openSegment(state);
  $('start-when').textContent = `時間：${fmtTime(t)}（按下的時間）${open ? `。第 ${segNo(open.id)} 段還沒結束：確定開始後，它會在這個時間自動結束，結束位置留空，因為船已經移動了。` : ''}`;
  $('in-method').value = lastValue(state, 'method');
  $('in-rig').value = lastValue(state, 'rig');
  $('in-terrain').value = lastValue(state, 'terrain');
  $('in-flow').value = '';
  showErr('start-err', '');
  renderChips($('v-start'));
  showGps('v-start', gps);
  show('v-start');
}

function confirmStart() {
  const p = pending;
  if (!p || p.kind !== 'start') return;
  const flow = parseFlow($('in-flow').value);
  if (!flow.ok) { showErr('start-err', '流速請填 0 到 10 之間的數字，例如 0.8；不知道就留空。'); return; }
  const { seg, autoEnded } = startSegment(state, {
    t: p.t, method: $('in-method').value, rig: $('in-rig').value, terrain: $('in-terrain').value, flowManual: flow.value,
  });
  pending = null;
  save();
  if (autoEnded) flash(`第 ${segNo(autoEnded.id)} 段沒有按結束，已在這次開始的時間自動結束，結束位置留空。`, 10000);
  show('v-home');
  p.gps.then(({ pos, err }) => {
    setPosition(state, { kind: 'start', id: seg.id }, pos);
    save();
    if (!pos && err) flash(`第 ${segNo(seg.id)} 段開始位置：${err}`, 10000);
    render();
    syncOcean();
  });
}

// ── 釣獲 ──
function beginCatch() {
  const t = Date.now();
  const gps = locate();
  pending = { kind: 'catch', t, gps };
  $('catch-when').textContent = `時間：${fmtTime(t)}${openSegment(state) ? '' : '。還沒開始一段，記下後會用上次的釣法、釣組、地形自動開一段。'}`;
  const opts = listOptions(state, 'species').slice(0, 12);
  $('species').innerHTML = opts.length
    ? opts.map((s) => `<button type="button" class="btn">${esc(s)}</button>`).join('')
    : '<p class="empty">還沒有魚種選單，請在下面輸入第一個魚種。</p>';
  $('species').querySelectorAll('.btn').forEach((b, i) => { b.onclick = () => doCatch(opts[i]); });
  $('in-species').value = '';
  showGps('v-catch', gps);
  show('v-catch');
}

function doCatch(species) {
  const p = pending;
  if (!p || p.kind !== 'catch' || !normText(species)) return;
  const { catch: c, autoStarted } = addCatch(state, { t: p.t, species });
  pending = null;
  save();
  flash(`記下 1 條${c.species}（${hhmm(c.t)}）`);
  if (autoStarted) flash(`還沒開始一段，已用上次的釣法、釣組、地形自動開了第 ${segNo(autoStarted.id)} 段。`, 10000);
  show('v-home');
  p.gps.then(({ pos }) => {
    setPosition(state, { kind: 'catch', id: c.id }, pos);
    if (autoStarted) setPosition(state, { kind: 'start', id: autoStarted.id }, pos);
    save();
    render();
    syncOcean();
  });
}

// ── 結束 ──
function beginEnd() {
  const open = openSegment(state);
  if (!open) return;
  const t = Date.now();
  const gps = locate();
  pending = { kind: 'end', t, gps, id: open.id };
  $('end-title').textContent = `結束第 ${segNo(open.id)} 段？`;
  $('end-when').textContent = `結束時間：${fmtTime(t)}（按下「結束這段」的時間）`;
  showGps('v-end', gps);
  show('v-end');
}

function confirmEnd() {
  const p = pending;
  if (!p || p.kind !== 'end') return;
  endSegment(state, { t: p.t });
  pending = null;
  save();
  show('v-home');
  p.gps.then(({ pos, err }) => {
    setPosition(state, { kind: 'end', id: p.id }, pos);
    save();
    if (!pos && err) flash(`第 ${segNo(p.id)} 段結束位置：${err}`, 10000);
    render();
  });
}

// ── 主畫面 ──
function tidePill(dateStr) {
  const n = tideName(dateStr);
  return `<span class="pill${n === '大潮' ? ' big' : ''}">${n}</span>農曆 ${lunarDay(dateStr)}`;
}

function seaLine(seg) {
  const o = seg.ocean.status === '已補' ? seg.ocean : null;
  const parts = [];
  const w = seg.wave ? `量 ${num(seg.wave.A, 2)} 公尺` : '';
  const mw = o && o.waveH != null ? `模型 ${num(o.waveH)} 公尺` : '';
  if (w || mw) parts.push(`浪 ${[w, mw].filter(Boolean).join('、')}`);
  const fm = seg.flowManual != null ? `手動 ${num(seg.flowManual)} 節` : '';
  const fo = o && o.curKn != null ? `模型 ${num(o.curKn)} 節${o.curDir != null ? ` 從${compass8(fromDir(o.curDir))}` : ''}` : '';
  if (fm || fo) parts.push(`流 ${[fm, fo].filter(Boolean).join('、')}`);
  if (o && o.windKn != null) parts.push(`風 ${num(o.windKn)} 節${o.windDir != null ? ` 從${compass8(o.windDir)}` : ''}`);
  return parts.join('｜');
}

function oceanText(seg) {
  const o = seg.ocean;
  if (o.status === '已補') return o.port ? `海況：已補（原地查不到，取自${o.port.name}，相距 ${o.port.distKm} 公里）` : '海況：已補';
  if (o.status === '補不到') return `海況：補不到（${o.reason}）`;
  return seg.start.pos ? '海況：待補' : '海況：等定位';
}

function renderCur() {
  const now = Date.now();
  const open = openSegment(state);
  const today = twDate(now);
  let html;
  if (open) {
    const mins = Math.floor((now - open.start.t) / 60000);
    const o = open.ocean;
    const tide = o.status === '已補' ? tideAt(o.extremes, now) : null;
    const cs = state.catches.filter((c) => c.segId === open.id);
    const bySp = {};
    for (const c of cs) bySp[c.species] = (bySp[c.species] || 0) + 1;
    const pos = open.start.pos ? `開始位置精度 ${open.start.pos.acc} 公尺` : '開始位置：定位中或沒定位';
    html = `<h2>第 ${segNo(open.id)} 段　進行中</h2>
      <p class="state">${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}　<small>從 ${hhmm(open.start.t)} 開始</small></p>
      <p class="line">${esc([open.method, open.rig, open.terrain].filter(Boolean).join('｜') || '沒填釣法、釣組、地形')}</p>
      <p class="line">${tidePill(today)}　${tide ? `現在 ${esc(tide.label)}` : '潮汐：海況補到後才算得出漲退'}</p>
      ${seaLine(open) ? `<p class="line">${esc(seaLine(open))}</p>` : ''}
      <p class="line">釣獲 ${cs.length} 條${cs.length ? `：${esc(Object.entries(bySp).map(([k, v]) => `${k} ${v}`).join('、'))}` : ''}</p>
      <p class="line muted">${esc(pos)}｜${esc(oceanText(open))}</p>`;
    $('home-btns').innerHTML = `<button class="btn primary huge" type="button" data-act="catch">釣獲</button>
      <div class="row2"><button class="btn" type="button" data-act="wave">量浪</button><button class="btn" type="button" data-act="end">結束這段</button></div>
      <button class="btn" type="button" data-act="start">開始下一段（忘了按結束時用）</button>`;
  } else {
    html = `<h2>沒有進行中的段</h2>
      <p class="line">${tidePill(today)}</p>
      <p class="line muted">到點下竿時按「開始」；漂流時，每漂一趟算一段。</p>`;
    $('home-btns').innerHTML = `<button class="btn primary huge" type="button" data-act="start">開始</button>
      <button class="btn" type="button" data-act="catch">釣獲（還沒開始也可以按）</button>`;
  }
  $('cur').innerHTML = html;
}

function segItem(g) {
  const n = state.catches.filter((c) => c.segId === g.id).length;
  const o = g.ocean.status === '已補' ? g.ocean : null;
  const tide = o ? tideAt(o.extremes, g.start.t) : null;
  const t1 = `第 ${segNo(g.id)} 段　${hhmm(g.start.t)}–${g.end ? hhmm(g.end.t) : '進行中'}　${g.method || ''}　${n} 條`;
  const t2 = [g.rig, g.terrain, tideName(twDate(g.start.t)), tide && tide.label, oceanText(g)].filter(Boolean).join('｜');
  return `<li><button type="button" data-edit="${esc(g.id)}"><div class="t1">${esc(t1)}</div><div class="t2">${esc(t2)}</div></button></li>`;
}

function renderToday() {
  const today = twDate(Date.now());
  const segs = state.segments.filter((g) => twDate(g.start.t) === today).sort((a, b) => b.start.t - a.start.t);
  const n = state.catches.filter((c) => twDate(c.t) === today).length;
  $('today-title').textContent = `今天：${segs.length} 段、${n} 條`;
  $('today').innerHTML = segs.length ? segs.map(segItem).join('') : '<li class="empty">今天還沒有紀錄。</li>';
}

function render() {
  renderNotices();
  renderCur();
  renderToday();
}

// ── 全部紀錄 ──
function renderList() {
  const segs = [...state.segments].sort((a, b) => b.start.t - a.start.t);
  if (!segs.length) { $('all').innerHTML = '<p class="empty">還沒有紀錄。</p>'; return; }
  const out = [];
  let day = null;
  for (const g of segs) {
    const d = twDate(g.start.t);
    if (d !== day) { if (day) out.push('</ul>'); out.push(`<h3 class="day">${d}　${tideName(d)}</h3><ul class="items">`); day = d; }
    out.push(segItem(g));
  }
  out.push('</ul>');
  $('all').innerHTML = out.join('');
}

// ── 修改 ──
function openEdit(id, from) {
  const g = state.segments.find((x) => x.id === id);
  if (!g) return;
  editId = id;
  backTo = from;
  const isOpen = state.openId === id;
  $('edit-title').textContent = `修改：${twDate(g.start.t)} 第 ${segNo(g.id)} 段`;
  $('ed-start').value = toInput(g.start.t);
  $('ed-end').value = g.end ? toInput(g.end.t) : '';
  $('ed-end').disabled = isOpen;
  $('ed-method').value = g.method;
  $('ed-rig').value = g.rig;
  $('ed-terrain').value = g.terrain;
  $('ed-flow').value = g.flowManual ?? '';
  const row = segmentRows(state).find((r) => r.id === id);
  const col = (label) => SEG_COLUMNS.find((c) => c.label === label).get(row);
  const info = [
    isOpen ? '這一段還在進行中，結束時間要按主畫面的「結束這段」。' : '',
    `潮汐：${row.tideName}，農曆 ${row.lunar}${row.tideLabel ? `，開始時 ${row.tideLabel}` : ''}`,
    oceanText(g),
    seaLine(g) || '',
    g.wave ? `量浪：起伏 ${num(g.wave.A, 2)} 公尺${g.wave.Hmed != null ? `（中間值 ${num(g.wave.Hmed, 2)}）` : ''}、週期 ${num(g.wave.T)} 秒、晃動 ${num(g.wave.R)} 度、品質${g.wave.quality}` : '量浪：沒量',
    row.drift ? `漂流：${row.drift.distM} 公尺、${row.drift.speedKn} 節${row.drift.bearing == null ? '（移動距離比定位誤差小，不算方向）' : `、從${col('漂流方向（來向）')}來`}` : '',
    `開始位置：${g.start.pos ? `${g.start.pos.lat.toFixed(5)}, ${g.start.pos.lon.toFixed(5)}（精度 ${g.start.pos.acc} 公尺）` : '沒有'}`,
    `結束位置：${g.end && g.end.pos ? `${g.end.pos.lat.toFixed(5)}, ${g.end.pos.lon.toFixed(5)}（精度 ${g.end.pos.acc} 公尺）` : '沒有'}`,
    g.autoStart ? '這一段是按「釣獲」時自動開始的。' : '',
    g.autoEnd ? '這一段沒有按結束，在下一段開始時自動結束。' : '',
  ].filter(Boolean);
  $('ed-info').innerHTML = info.map((s) => `<p>${esc(s)}</p>`).join('');
  const cs = state.catches.filter((c) => c.segId === id).sort((a, b) => a.t - b.t);
  $('ed-catches').innerHTML = cs.length ? cs.map((c) => `<div class="catch-row" data-cid="${esc(c.id)}">
      <div class="field"><label>魚種</label><input class="c-sp" value="${esc(c.species)}" autocomplete="off"></div>
      <div class="field"><label>時間</label><input class="c-t" type="datetime-local" value="${toInput(c.t)}"></div>
      <button class="btn danger c-del" type="button">刪除</button></div>`).join('') : '<p class="empty">這一段沒有釣獲。</p>';
  $('ed-catches').querySelectorAll('.c-del').forEach((b) => {
    b.onclick = () => {
      const cid = b.closest('.catch-row').dataset.cid;
      if (!confirm('刪除這一筆釣獲？刪除後不能復原。')) return;
      deleteCatch(state, cid);
      save();
      openEdit(id, from);
    };
  });
  showErr('edit-err', '');
  renderChips($('v-edit'));
  show('v-edit');
}

function saveEdit() {
  const g = state.segments.find((x) => x.id === editId);
  if (!g) return;
  const flow = parseFlow($('ed-flow').value);
  if (!flow.ok) { showErr('edit-err', '流速請填 0 到 10 之間的數字，或留空。'); return; }
  const startT = fromInput($('ed-start').value);
  if (startT == null) { showErr('edit-err', '開始時間不能空白。'); return; }
  const patch = { startT, method: $('ed-method').value, rig: $('ed-rig').value, terrain: $('ed-terrain').value, flowManual: flow.value };
  if (state.openId !== editId && $('ed-end').value) patch.endT = fromInput($('ed-end').value);
  try { editSegment(state, editId, patch); } catch (e) { showErr('edit-err', e.message); return; }
  for (const row of $('ed-catches').querySelectorAll('.catch-row')) {
    const c = state.catches.find((x) => x.id === row.dataset.cid);
    const sp = normText(row.querySelector('.c-sp').value);
    const t = fromInput(row.querySelector('.c-t').value);
    const patchC = {};
    if (sp && sp !== c.species) patchC.species = sp;
    if (t != null && t !== c.t) patchC.t = t;
    if (Object.keys(patchC).length) editCatch(state, c.id, patchC);
  }
  save();
  flash('修改已儲存');
  syncOcean();
  show(backTo);
}

// ── 量浪 ──
let waveRun = null;
let waveSeg = null;
let sensorsOn = false;

function setRadio(name, value) {
  for (const r of document.querySelectorAll(`input[name="${name}"]`)) r.checked = r.value === String(value);
}
const checked = (name) => document.querySelector(`input[name="${name}"]:checked`).value;

function openWave() {
  const open = openSegment(state);
  if (!open) return;
  waveSeg = open.id;
  setRadio('side', state.settings.rodSide);
  setRadio('dur', state.settings.dur);
  $('wave-for').textContent = `量完自動寫進第 ${segNo(open.id)} 段。一段量好幾次時，存最後一次。`;
  $('wave-result').innerHTML = '';
  $('wave-run').hidden = true;
  $('btn-measure').hidden = false;
  $('btn-measure').disabled = !sensorsOn;
  $('btn-measure').textContent = '2. 開始量';
  show('v-wave');
}

async function onSensor() {
  $('wave-result').innerHTML = '';
  const sup = sensorSupport();
  if (!sup.secure) { waveMsg('要用 https 網址打開，才讀得到感測器。'); return; }
  if (!sup.motion) { waveMsg(NO_SENSOR); return; }
  // 權限要在按下按鈕的當下要求，前面不能有 await
  const perm = await requestSensors();
  if (perm === 'denied') { waveMsg('沒有取得動作感測器的權限。請把 APP 完全關掉再打開，按「開啟感測器」，跳出詢問時按「允許」。'); return; }
  if (perm === 'unsupported') { waveMsg(NO_SENSOR); return; }
  const first = await waitForMotion(2000);
  if (first === 'none') { waveMsg(NO_SENSOR); return; }
  if (first === 'nolinear') { waveMsg('這支手機不提供去掉重力的加速度，量不了上下起伏。'); return; }
  sensorsOn = true;
  $('btn-sensor').textContent = '感測器已開啟';
  $('btn-sensor').disabled = true;
  $('btn-measure').disabled = false;
}

function waveMsg(msg) { $('wave-result').innerHTML = `<p class="alert">${esc(msg)}</p>`; }

function onMeasure() {
  const rodSide = checked('side');
  const dur = Number(checked('dur'));
  state.settings.rodSide = rodSide;
  state.settings.dur = dur;
  save();
  $('wave-result').innerHTML = '';
  $('btn-measure').hidden = true;
  $('wave-run').hidden = false;
  waveRun = runMeasurement({
    rodSide, dur,
    onTick: ({ left, count, rate }) => {
      const s = Math.ceil(left);
      $('countdown').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      $('wave-info').textContent = `已收到 ${count} 筆，每秒 ${Math.round(rate)} 筆`;
    },
    onLock: (ok) => { $('lock-note').hidden = ok; },
    onDone: ({ result, aborted }) => {
      waveRun = null;
      $('wave-run').hidden = true;
      $('btn-measure').hidden = false;
      $('btn-measure').textContent = '再量一次';
      if (aborted) { waveMsg(`這次量測中斷：${aborted}。請再量一次。`); return; }
      if (!result.ok) { waveMsg(REASON[result.reason] || '這次量不出結果，請再量一次。'); return; }
      setWave(state, waveSeg, result, Date.now());
      save();
      $('wave-result').innerHTML = `<dl class="res">
        <dt>上下起伏</dt><dd>${num(result.A, 2)} 公尺</dd>
        <dt>中間值</dt><dd>${num(result.Hmed, 2)} 公尺</dd>
        <dt>平均</dt><dd>${num(result.Hmean, 2)} 公尺</dd>
        <dt>週期</dt><dd>${num(result.T)} 秒</dd>
        <dt>晃動角度</dt><dd>${num(result.R)} 度</dd>
        <dt>量到的浪</dt><dd>${result.waves} 道</dd>
        <dt>品質</dt><dd>${esc(result.quality)}</dd></dl>
        <p class="note">上下起伏：最高三分之一浪的平均高度（示性值），海上看這個。中間值：每道浪由小排到大取正中間。平均：所有浪的平均。在陸地上拿手機在兩個已知高度之間移動來驗證時，用中間值和捲尺比。</p>
        <p class="note">已寫進第 ${segNo(waveSeg)} 段。品質「不好」也照存，分析時可以篩掉。</p>`;
    },
  });
}

// ── 海況補資料 ──
async function syncOcean() {
  if (syncing || !navigator.onLine) return;
  const list = needsOcean(state);
  if (!list.length) return;
  syncing = true;
  lastSyncError = null;
  renderNotices();
  for (const g of list) {
    try {
      const end = g.end ? g.end.t : Math.max(g.start.t, Date.now());
      const p = await fetchOcean(g.start.pos, g.start.t, end);
      setOcean(state, g.id, p, Date.now());
      save();
    } catch (e) {
      // 網路斷掉或伺服器暫時故障：維持待補，下次再試
      lastSyncError = e.message === 'Failed to fetch' || e.name === 'TypeError' ? '連不上 Open-Meteo' : e.message;
      break;
    }
  }
  syncing = false;
  render();
  if (!$('v-io').hidden) renderIO();
}

// ── 匯出與備份 ──
const stamp = (ms) => fmtTime(ms).replace(/[-: ]/g, '').replace(/^(\d{8})(\d{4})$/, '$1-$2');

async function shareFiles(files, title) {
  if (navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files, title }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  for (const f of files) {
    const url = URL.createObjectURL(f);
    const a = document.createElement('a');
    a.href = url; a.download = f.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  return true;
}

function renderIO() {
  const waiting = state.segments.filter((g) => g.ocean.status === '待補').length;
  const failed = state.segments.filter((g) => g.ocean.status === '補不到').length;
  $('io-pending').hidden = !waiting;
  $('io-pending').textContent = `有 ${waiting} 段的海況還沒補，連上網路後再匯出，資料比較完整。現在匯出也可以，那幾段的海況欄位會是空的。`;
  $('io-last-export').textContent = state.settings.lastExport ? `上次匯出：${fmtTime(state.settings.lastExport)}` : '還沒匯出過。';
  $('io-last-backup').textContent = state.settings.lastBackup ? `上次備份：${fmtTime(state.settings.lastBackup)}` : '還沒備份過。';
  $('io-ocean').textContent = `共 ${state.segments.length} 段：待補 ${waiting} 段、補不到 ${failed} 段。${navigator.onLine ? '' : '目前沒有網路。'}${lastSyncError ? `上次沒補成：${lastSyncError}` : ''}`;
  const broken = [];
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(`${KEY}-broken-`)) broken.push(k); } } catch { /* 讀不到就不列 */ }
  $('io-broken').innerHTML = broken.map((k) => `<button class="btn" type="button" data-broken="${esc(k)}">匯出讀不懂的舊資料（${fmtTime(Number(k.split('-').pop()))}）</button>`).join('');
}

function onExport() {
  const d = stamp(Date.now());
  const files = [
    new File([toCSV(SEG_COLUMNS, segmentRows(state))], `釣況-段落-${d}.csv`, { type: 'text/csv' }),
    new File([toCSV(CATCH_COLUMNS, catchRows(state))], `釣況-釣獲-${d}.csv`, { type: 'text/csv' }),
  ];
  shareFiles(files, '釣況紀錄').then((ok) => {
    if (!ok) return;
    state.settings.lastExport = Date.now();
    save();
    renderIO();
  });
}

function onBackup() {
  const d = stamp(Date.now());
  const file = new File([serialize(state)], `釣況備份-${d}.json`, { type: 'application/json' });
  shareFiles([file], '釣況備份').then((ok) => {
    if (!ok) return;
    state.settings.lastBackup = Date.now();
    save();
    renderIO();
  });
}

async function onRestore(e) {
  const f = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!f) return;
  const r = loadState(await f.text());
  if (r.error) { alert(`${r.error}，沒有還原。`); return; }
  const a = r.state;
  if (!confirm(`備份檔有 ${a.segments.length} 段、${a.catches.length} 條釣獲。\n要用它取代手機上現在的 ${state.segments.length} 段、${state.catches.length} 條嗎？取代後不能復原。`)) return;
  state = a;
  save();
  flash('已從備份還原');
  show('v-home');
  syncOcean();
}

// ── 設定與說明 ──
async function renderHelp() {
  $('lists').innerHTML = Object.entries(LIST_NAMES).map(([k, name]) => {
    const opts = listOptions(state, k);
    return `<div class="list-block"><h3>${name}</h3><div class="chips">${opts.length
      ? opts.map((t) => `<button type="button" class="chip" data-rm="${k}" data-text="${esc(t)}">${esc(t)}<span class="x">×</span></button>`).join('')
      : '<span class="empty">還沒有</span>'}</div></div>`;
  }).join('');
  let txt = '儲存空間：瀏覽器沒有回報狀態。';
  try {
    if (navigator.storage && navigator.storage.persisted) {
      txt = (await navigator.storage.persisted()) ? '儲存空間：已標成「持久保存」，瀏覽器不會自動清掉。' : '儲存空間：還沒標成「持久保存」。從主畫面圖示開啟並定期備份。';
    }
  } catch { /* 保留預設文字 */ }
  $('help-storage').textContent = txt;
  // 版本號＝離線快取的名稱（sw.js 的 grouper-版本號），用來確認手機是不是已經換成新版
  let ver = '版本：沒有離線快取（第一次打開，或不是從主畫面開）。';
  try {
    const k = (await caches.keys()).find((x) => x.startsWith('grouper-'));
    if (k) ver = `版本：${k.slice('grouper-'.length)}`;
  } catch { /* 保留預設文字 */ }
  $('help-version').textContent = ver;
}

// ── 新版本 ──
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  let updating = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating) location.reload(); });
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
    const offer = (w) => {
      $('update').hidden = false;
      $('btn-update').onclick = () => { updating = true; w.postMessage('skipWaiting'); };
    };
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      if (!w) return;
      w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
    });
  }).catch(() => { /* 沒有 service worker 時照樣能用，只是不能離線 */ });
}

// ── 事件 ──
function bind() {
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button, [data-go]');
    if (!b) return;
    if (b.dataset.go) { show(b.dataset.go); return; }
    if (b.dataset.edit) { openEdit(b.dataset.edit, $('v-list').hidden ? 'v-home' : 'v-list'); return; }
    if (b.dataset.rm) { removeOption(state, b.dataset.rm, b.dataset.text); save(); renderHelp(); return; }
    if (b.dataset.broken) {
      let raw = '';
      try { raw = localStorage.getItem(b.dataset.broken) || ''; } catch { /* 讀不到就匯出空白 */ }
      shareFiles([new File([raw], `${b.dataset.broken}.txt`, { type: 'text/plain' })], '讀不懂的舊資料');
      return;
    }
    if ('cancel' in b.dataset) {
      if (waveRun) waveRun.cancel();
      pending = null;
      show('v-home');
      return;
    }
    if ('back' in b.dataset) { show(backTo); return; }
    const act = b.dataset.act;
    if (act === 'start') beginStart();
    else if (act === 'catch') beginCatch();
    else if (act === 'end') beginEnd();
    else if (act === 'wave') openWave();
    else if (act === 'sync') syncOcean();
  });
  $('btn-start-ok').onclick = confirmStart;
  $('btn-catch-ok').onclick = () => doCatch($('in-species').value);
  $('btn-end-ok').onclick = confirmEnd;
  $('btn-sensor').onclick = onSensor;
  $('btn-measure').onclick = onMeasure;
  $('btn-wave-cancel').onclick = () => { if (waveRun) waveRun.cancel(); };
  $('btn-edit-save').onclick = saveEdit;
  $('btn-edit-refetch').onclick = () => {
    const g = state.segments.find((x) => x.id === editId);
    if (!g || !g.start.pos) { showErr('edit-err', '這一段沒有開始位置，查不了海況。'); return; }
    editSegment(state, editId, { refetch: true });
    save();
    syncOcean().then(() => openEdit(editId, backTo));
  };
  $('btn-edit-del').onclick = () => {
    const n = state.catches.filter((c) => c.segId === editId).length;
    if (!confirm(`刪除第 ${segNo(editId)} 段${n ? `和它的 ${n} 條釣獲` : ''}？刪除後不能復原。`)) return;
    deleteSegment(state, editId);
    save();
    show(backTo === 'v-edit' ? 'v-home' : backTo);
  };
  $('btn-export').onclick = onExport;
  $('btn-backup').onclick = onBackup;
  $('btn-fetch').onclick = () => syncOcean().then(renderIO);
  $('in-restore').onchange = onRestore;
  window.addEventListener('online', () => { renderNotices(); syncOcean(); });
  window.addEventListener('offline', renderNotices);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !$('v-home').hidden) { render(); syncOcean(); }
  });
  setInterval(() => { if (!$('v-home').hidden) renderCur(); }, 15000);
}

load();
bind();
show('v-home');
registerSW();
syncOcean();
try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch { /* 不支援就算了 */ }
