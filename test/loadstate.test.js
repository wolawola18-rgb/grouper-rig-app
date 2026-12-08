// 讀取手機裡的資料或備份檔：內容格式不對就整份拒絕，不能讓壞資料存進手機
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, loadState, serialize, startSegment, addCatch, setPosition, setOcean } from '../js/logstore.js';

const H = 3600000;
const tw = (hh) => Date.UTC(2026, 11, 3, hh) - 8 * H;

function goodState() {
  const s = emptyState();
  const seg = startSegment(s, { t: tw(6), method: '漂流', rig: '三叉', terrain: '礁' }).seg;
  setPosition(s, { kind: 'start', id: seg.id }, { lat: 25, lon: 122, acc: 5, t: tw(6) });
  setOcean(s, seg.id, {
    ok: true, grid: { lat: 25, lon: 122 }, waveH: 1, waveT: 7, swellH: null, swellT: null, curKn: 0.5, curDir: 10, windKn: 5, windDir: 0,
    series: Array.from({ length: 72 }, (_, i) => ({ t: tw(0) - 24 * H + i * H, h: Math.round(0.5 * Math.cos(i / 2) * 100) / 100 })),
  }, tw(6));
  addCatch(s, { t: tw(7), species: '石斑' });
  return s;
}
const tamper = (fn) => { const o = JSON.parse(serialize(goodState())); fn(o); return JSON.stringify(o); };

test('正常的資料照常讀取', () => {
  const r = loadState(serialize(goodState()));
  assert.equal(r.error, null);
  assert.equal(r.state.segments.length, 1);
  assert.equal(r.state.catches.length, 1);
});

test('滿乾潮的種類只能是「滿潮」或「乾潮」（擋掉藏在備份檔裡的網頁程式碼）', () => {
  const r = loadState(tamper((o) => { o.segments[0].ocean.extremes[0].type = '<img src=x onerror=alert(1)>'; }));
  assert.match(r.error, /格式不對/);
  assert.equal(r.state.segments.length, 0);
});

test('時間不是數字、編號格式不對、魚種不是文字：整份拒絕', () => {
  for (const bad of [
    (o) => { o.segments[0].start.t = '2026-12-03'; },
    (o) => { o.segments[0].id = '<b>1</b>'; },
    (o) => { o.catches[0].species = { x: 1 }; },
    (o) => { o.catches[0].t = null; },
    (o) => { o.segments[0].ocean.status = '<x>'; },
    (o) => { o.segments[0].start.pos = { lat: 'a', lon: 122, acc: 5, t: 0 }; },
    (o) => { o.lists.rig = [{ text: 3, last: 0, count: 1 }]; },
  ]) {
    assert.match(loadState(tamper(bad)).error, /格式不對/, String(bad));
  }
});

test('海況取自港口：名稱不是文字或距離不是數字，整份拒絕', () => {
  for (const bad of [
    (o) => { o.segments[0].ocean.port = { name: { x: 1 }, distKm: 3 }; },
    (o) => { o.segments[0].ocean.port = { name: '高雄港', distKm: '3' }; },
    (o) => { o.segments[0].ocean.port = '高雄港'; },
  ]) {
    assert.match(loadState(tamper(bad)).error, /格式不對/, String(bad));
  }
  assert.equal(loadState(tamper((o) => { o.segments[0].ocean.port = { name: '高雄港', distKm: 3 }; })).error, null);
});

test('量浪中間值或平均不是數字：整份拒絕', () => {
  const withWave = (w) => (o) => { o.segments[0].wave = { A: 1, T: 6, R: 3, waves: 12, quality: '好', t: 1, ...w }; };
  assert.equal(loadState(tamper(withWave({ Hmed: 0.7, Hmean: 0.72 }))).error, null);
  assert.match(loadState(tamper(withWave({ Hmed: '0.7' }))).error, /格式不對/);
  assert.match(loadState(tamper(withWave({ Hmean: {} }))).error, /格式不對/);
});
