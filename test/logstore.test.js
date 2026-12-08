import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyState, loadState, serialize, startSegment, endSegment, addCatch, openSegment,
  setPosition, setWave, setOcean, markOceanFail, needsOcean, editSegment, deleteSegment, deleteCatch,
  listOptions, lastValue, removeOption, segmentRows, catchRows, SEG_COLUMNS, CATCH_COLUMNS, reminderDue,
  oceanText,
} from '../js/logstore.js';

const H = 3600000, MIN = 60000;
const tw = (d, hh, mm = 0) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10), hh, mm) - 8 * H;
const D = '2026-12-03';
const base = { method: '漂流', rig: '三叉 4m', terrain: '礁區邊', flowManual: 0.8 };

test('開始一段：編號是日期加序號，帶入的值記進選單', () => {
  const s = emptyState();
  const { seg } = startSegment(s, { t: tw(D, 6, 40), ...base });
  assert.equal(seg.id, '20261203-01');
  assert.equal(openSegment(s), seg);
  assert.equal(seg.ocean.status, '待補');
  assert.equal(lastValue(s, 'rig'), '三叉 4m');
  assert.deepEqual(listOptions(s, 'method'), ['漂流']);
});

test('同一天第二段是 -02；刪掉之後再開，用最大號加一', () => {
  const s = emptyState();
  startSegment(s, { t: tw(D, 6), ...base });
  endSegment(s, { t: tw(D, 6, 30) });
  const b = startSegment(s, { t: tw(D, 7), ...base }).seg;
  assert.equal(b.id, '20261203-02');
  endSegment(s, { t: tw(D, 7, 30) });
  deleteSegment(s, '20261203-01');
  assert.equal(startSegment(s, { t: tw(D, 8), ...base }).seg.id, '20261203-03');
});

test('上一段沒按結束就開始：上一段自動結束，結束位置留空', () => {
  const s = emptyState();
  const a = startSegment(s, { t: tw(D, 6), ...base }).seg;
  const r = startSegment(s, { t: tw(D, 7), ...base });
  assert.equal(r.autoEnded, a);
  assert.equal(a.end.t, tw(D, 7));
  assert.equal(a.end.pos, null);
  assert.equal(a.autoEnd, true);
  assert.equal(openSegment(s), r.seg);
});

test('沒開始就按釣獲：用上次的值自動開一段，再記這條魚', () => {
  const s = emptyState();
  startSegment(s, { t: tw(D, 6), ...base });
  endSegment(s, { t: tw(D, 6, 30) });
  const r = addCatch(s, { t: tw(D, 9), species: '紅喉' });
  assert.ok(r.autoStarted);
  assert.equal(r.autoStarted.autoStart, true);
  assert.equal(r.autoStarted.rig, '三叉 4m');
  assert.equal(r.autoStarted.start.t, tw(D, 9));
  assert.equal(r.catch.segId, r.autoStarted.id);
  assert.equal(r.catch.id, '20261203-02-1');
});

test('結束：沒有進行中的段時回傳 null', () => {
  const s = emptyState();
  assert.equal(endSegment(s, { t: tw(D, 6) }), null);
  startSegment(s, { t: tw(D, 6), ...base });
  assert.ok(endSegment(s, { t: tw(D, 7) }));
  assert.equal(openSegment(s), null);
});

test('位置：定位完成後補進紀錄；沒定位時海況標成補不到', () => {
  const s = emptyState();
  const seg = startSegment(s, { t: tw(D, 6), ...base }).seg;
  assert.equal(needsOcean(s).length, 0, '還沒有位置，不能查海況');
  setPosition(s, { kind: 'start', id: seg.id }, { lat: 25.1, lon: 121.9, acc: 8, t: tw(D, 6) + 5000 });
  assert.equal(seg.start.pos.acc, 8);
  assert.deepEqual(needsOcean(s), [seg]);
  const c = addCatch(s, { t: tw(D, 6, 20), species: '石斑' }).catch;
  setPosition(s, { kind: 'catch', id: c.id }, { lat: 25.2, lon: 121.9, acc: 5, t: tw(D, 6, 20) });
  assert.equal(c.pos.lat, 25.2);
  const seg2 = startSegment(s, { t: tw(D, 7), ...base }).seg;
  setPosition(s, { kind: 'start', id: seg2.id }, null);
  assert.equal(seg2.ocean.status, '補不到');
  assert.equal(seg2.ocean.reason, '開始時沒定位');
});

test('選單：全形半形視為相同；最近用過的排前面；魚種按次數排', () => {
  const s = emptyState();
  startSegment(s, { t: tw(D, 6), ...base, rig: 'ＰＥ３ 三叉' });
  startSegment(s, { t: tw(D, 7), ...base, rig: ' PE3 三叉 ' });
  startSegment(s, { t: tw(D, 8), ...base, rig: '誘餌籠' });
  assert.deepEqual(listOptions(s, 'rig'), ['誘餌籠', 'PE3 三叉']);
  for (const [h, sp] of [[9, '石斑'], [10, '紅喉'], [11, '石斑'], [12, '赤鯮']]) addCatch(s, { t: tw(D, h), species: sp });
  assert.deepEqual(listOptions(s, 'species'), ['石斑', '赤鯮', '紅喉']);
  removeOption(s, 'species', '紅喉');
  assert.deepEqual(listOptions(s, 'species'), ['石斑', '赤鯮']);
  assert.equal(s.catches.filter((c) => c.species === '紅喉').length, 1, '刪選單不改舊紀錄');
});

// 半日潮：03:00 滿潮
const semi = (t) => Math.round(0.5 * Math.cos((2 * Math.PI * (t - tw(D, 3))) / (12.42 * H)) * 100) / 100;
const parsed = (from) => ({
  ok: true, grid: { lat: 25.2083, lon: 121.9584 }, waveH: 0.9, waveT: 7.4, swellH: 0.6, swellT: 7.1,
  curKn: 0.6, curDir: 20, windKn: 6, windDir: 50,
  series: Array.from({ length: 72 }, (_, i) => ({ t: from + i * H, h: semi(from + i * H) })),
});

test('補海況：成功後算出潮汐；匯出列有漲幾分、潮名、農曆日', () => {
  const s = emptyState();
  const seg = startSegment(s, { t: tw(D, 6), ...base }).seg;
  setPosition(s, { kind: 'start', id: seg.id }, { lat: 25.1, lon: 121.9, acc: 8, t: tw(D, 6) });
  setOcean(s, seg.id, parsed(tw('2026-12-02', 0)), tw(D, 6, 1));
  assert.equal(seg.ocean.status, '已補');
  assert.equal(needsOcean(s).length, 0);
  const row = segmentRows(s)[0];
  // 03:00 滿潮，09:13 乾潮；06:00 是退 5 分
  assert.equal(row.tideLabel, '退5分');
  assert.equal(row.tideDir, '退');
  assert.equal(row.tideName, '小潮');
  assert.equal(row.lunar, 25);
  assert.equal(row.range, 1);
  assert.equal(row.waveH, 0.9);
});

test('補海況：查不到時標成補不到，欄位留空', () => {
  const s = emptyState();
  const seg = startSegment(s, { t: tw(D, 6), ...base }).seg;
  markOceanFail(s, seg.id, 'Open-Meteo 回應 400');
  assert.equal(seg.ocean.status, '補不到');
  assert.equal(segmentRows(s)[0].waveH, null);
});

test('匯出列：釣了幾分鐘、漂流速度、釣獲數、量浪', () => {
  const s = emptyState();
  const seg = startSegment(s, { t: tw(D, 6), ...base }).seg;
  setPosition(s, { kind: 'start', id: seg.id }, { lat: 25, lon: 122, acc: 5, t: tw(D, 6) });
  addCatch(s, { t: tw(D, 6, 30), species: '石斑' });
  addCatch(s, { t: tw(D, 6, 40), species: '石斑' });
  setWave(s, seg.id, { ok: true, A: 1.2, T: 6.5, R: 4, waves: 15, quality: '好' }, tw(D, 6, 10));
  endSegment(s, { t: tw(D, 7) });
  setPosition(s, { kind: 'end', id: seg.id }, { lat: 25 + 1 / 60, lon: 122, acc: 5, t: tw(D, 7) });
  const row = segmentRows(s)[0];
  assert.equal(row.minutes, 60);
  assert.equal(row.drift.speedKn, 1);
  assert.equal(row.catchCount, 2);
  assert.equal(row.wave.A, 1.2);
  const cr = catchRows(s);
  assert.equal(cr.length, 2);
  assert.equal(cr[0].species, '石斑');
  assert.equal(cr[0].tideName, '小潮');
});

test('匯出欄位：每一欄都有中文名稱，取值不會出錯', () => {
  const s = emptyState();
  const seg = startSegment(s, { t: tw(D, 6), ...base }).seg;
  addCatch(s, { t: tw(D, 6, 5), species: '石斑' });
  for (const [cols, rows] of [[SEG_COLUMNS, segmentRows(s)], [CATCH_COLUMNS, catchRows(s)]]) {
    for (const c of cols) {
      assert.ok(/[一-鿿]/.test(c.label), c.label);
      assert.doesNotThrow(() => c.get(rows[0]), c.label);
    }
  }
  assert.equal(SEG_COLUMNS.find((c) => c.label === '開始時間').get(segmentRows(s)[0]), '2026-12-03 06:00');
  assert.equal(seg.ocean.status, '待補');
});

test('事後修改開始時間：標成修改過，海況改回待補重查', () => {
  const s = emptyState();
  const seg = startSegment(s, { t: tw(D, 6), ...base }).seg;
  setPosition(s, { kind: 'start', id: seg.id }, { lat: 25, lon: 122, acc: 5, t: tw(D, 6) });
  setOcean(s, seg.id, parsed(tw('2026-12-02', 0)), tw(D, 6, 1));
  editSegment(s, seg.id, { startT: tw(D, 5, 30) });
  assert.equal(seg.edited, true);
  assert.equal(seg.start.t, tw(D, 5, 30));
  assert.equal(seg.ocean.status, '待補');
  assert.throws(() => editSegment(s, seg.id, { endT: tw(D, 5) }), /結束時間/);
});

test('刪除一段會連同它的釣獲；刪除單筆釣獲', () => {
  const s = emptyState();
  const seg = startSegment(s, { t: tw(D, 6), ...base }).seg;
  const c1 = addCatch(s, { t: tw(D, 6, 5), species: '石斑' }).catch;
  addCatch(s, { t: tw(D, 6, 6), species: '石斑' });
  deleteCatch(s, c1.id);
  assert.equal(s.catches.length, 1);
  deleteSegment(s, seg.id);
  assert.equal(s.catches.length, 0);
  assert.equal(openSegment(s), null);
});

test('讀取：壞掉或版本不對的資料改用空白，並回報原因', () => {
  assert.equal(loadState(null).error, null);
  assert.match(loadState('{壞掉').error, /讀不懂/);
  assert.match(loadState(JSON.stringify({ v: 99 })).error, /版本/);
  const s = emptyState();
  startSegment(s, { t: tw(D, 6), ...base });
  const back = loadState(serialize(s));
  assert.equal(back.error, null);
  assert.equal(back.state.segments[0].id, '20261203-01');
});

test('提醒：有紀錄而且 14 天沒匯出或備份', () => {
  const s = emptyState();
  assert.equal(reminderDue(s, tw(D, 6)), false);
  startSegment(s, { t: tw(D, 6), ...base });
  assert.equal(reminderDue(s, tw(D, 7)), false, '第一筆紀錄 14 天內不提醒');
  assert.equal(reminderDue(s, tw(D, 7) + 15 * 24 * H), true);
  s.settings.lastExport = tw(D, 7) + 10 * 24 * H;
  assert.equal(reminderDue(s, tw(D, 7) + 15 * 24 * H), false);
});

test('補海況：改查港口時記下港口；匯出有「海況取自港口」和距離，沒改查時留空', () => {
  const s = emptyState();
  const a = startSegment(s, { t: tw(D, 6), ...base }).seg;
  setPosition(s, { kind: 'start', id: a.id }, { lat: 25.0478, lon: 121.517, acc: 8, t: tw(D, 6) });
  setOcean(s, a.id, { ...parsed(tw('2026-12-02', 0)), port: { name: '臺北港', distKm: 19 } }, tw(D, 6, 1));
  const b = startSegment(s, { t: tw(D, 9), ...base }).seg;
  setPosition(s, { kind: 'start', id: b.id }, { lat: 25.1, lon: 121.9, acc: 8, t: tw(D, 9) });
  setOcean(s, b.id, parsed(tw('2026-12-02', 0)), tw(D, 9, 1));
  assert.deepEqual(a.ocean.port, { name: '臺北港', distKm: 19 });
  assert.equal(b.ocean.port, null);
  const rows = segmentRows(s);
  const col = (label, r) => SEG_COLUMNS.find((c) => c.label === label).get(r);
  assert.equal(col('海況取自港口', rows[0]), '臺北港');
  assert.equal(col('開始位置到港口（公里）', rows[0]), 19);
  assert.equal(col('海況取自港口', rows[1]), null);
  assert.equal(col('開始位置到港口（公里）', rows[1]), null);
  // 存檔再讀回來，港口還在
  const back = loadState(serialize(s));
  assert.equal(back.error, null);
  assert.deepEqual(back.state.segments[0].ocean.port, { name: '臺北港', distKm: 19 });
});

test('海況文字：已補時一律寫模型格點和離開始位置的距離', () => {
  const s = emptyState();
  // 2026-12-08 使用者截圖的那一段：高雄市區，Open-Meteo 回傳的格點是 22.5417, 120.2917
  const a = startSegment(s, { t: tw(D, 6), ...base }).seg;
  setPosition(s, { kind: 'start', id: a.id }, { lat: 22.57957, lon: 120.31353, acc: 9, t: tw(D, 6) });
  setOcean(s, a.id, { ...parsed(tw('2026-12-02', 0)), grid: { lat: 22.5417, lon: 120.2917 } }, tw(D, 6, 1));
  assert.equal(oceanText(a), '海況：已補（模型格點 22.5417, 120.2917，離開始位置 4.8 公里）');
  // 改查港口時：寫港口名稱，距離一樣算開始位置到模型格點
  const b = startSegment(s, { t: tw(D, 9), ...base }).seg;
  setPosition(s, { kind: 'start', id: b.id }, { lat: 25.0478, lon: 121.517, acc: 8, t: tw(D, 9) });
  setOcean(s, b.id, { ...parsed(tw('2026-12-02', 0)), port: { name: '臺北港', distKm: 19 } }, tw(D, 9, 1));
  assert.equal(oceanText(b), '海況：已補（原地查不到，改查臺北港；模型格點 25.2083, 121.9584，離開始位置 47.9 公里）');
});

test('海況文字：待補、等定位、補不到', () => {
  const s = emptyState();
  const a = startSegment(s, { t: tw(D, 6), ...base }).seg;
  assert.equal(oceanText(a), '海況：等定位');
  setPosition(s, { kind: 'start', id: a.id }, { lat: 25.1, lon: 121.9, acc: 8, t: tw(D, 6) });
  assert.equal(oceanText(a), '海況：待補');
  markOceanFail(s, a.id, '原地和最近的港口（王功漁港）都查不到這個時間的資料');
  assert.equal(oceanText(a), '海況：補不到（原地和最近的港口（王功漁港）都查不到這個時間的資料）');
});

test('量浪：除了上下起伏（最高三分之一），也存中間值和平均，匯出各一欄', () => {
  const s = emptyState();
  const seg = startSegment(s, { t: tw(D, 6), ...base }).seg;
  setWave(s, seg.id, { ok: true, A: 0.81, Hmed: 0.723, Hmean: 0.736, T: 5.04, R: 4, waves: 22, quality: '好' }, tw(D, 6, 10));
  assert.equal(seg.wave.Hmed, 0.723);
  assert.equal(seg.wave.Hmean, 0.736);
  const row = segmentRows(s)[0];
  const col = (label) => SEG_COLUMNS.find((c) => c.label === label).get(row);
  assert.equal(col('量浪上下起伏（公尺）'), 0.81);
  assert.equal(col('量浪中間值（公尺）'), 0.72);
  assert.equal(col('量浪平均（公尺）'), 0.74);
  const back = loadState(serialize(s));
  assert.equal(back.error, null);
  assert.equal(back.state.segments[0].wave.Hmed, 0.723);
});

test('量浪：舊紀錄沒有中間值和平均，照常讀取，匯出留空', () => {
  const s = emptyState();
  const seg = startSegment(s, { t: tw(D, 6), ...base }).seg;
  seg.wave = { A: 1.2, T: 6.5, R: 4, waves: 15, quality: '好', t: tw(D, 6, 10) };
  const back = loadState(serialize(s));
  assert.equal(back.error, null);
  const row = segmentRows(back.state)[0];
  assert.equal(SEG_COLUMNS.find((c) => c.label === '量浪中間值（公尺）').get(row), null);
  assert.equal(SEG_COLUMNS.find((c) => c.label === '量浪平均（公尺）').get(row), null);
});
