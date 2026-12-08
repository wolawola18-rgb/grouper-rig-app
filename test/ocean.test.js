import { test } from 'node:test';
import assert from 'node:assert/strict';
import { oceanUrls, parseOcean, twTimeToMs, fetchOcean } from '../js/ocean.js';

const H = 3600000;
const tw = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13), +s.slice(14, 16)) - 8 * H;

test('台灣時間字串轉成毫秒', () => {
  assert.equal(twTimeToMs('2026-12-03T06:00'), Date.UTC(2026, 11, 2, 22, 0));
});

test('查詢網址：座標四捨五入、前後各多查一天、流速和風速用節', () => {
  const u = oceanUrls({ lat: 25.13456, lon: 121.93612 }, tw('2026-12-03T06:40'), tw('2026-12-03T23:50'));
  for (const s of [u.marine, u.wind]) {
    const q = new URL(s).searchParams;
    assert.equal(q.get('latitude'), '25.13');
    assert.equal(q.get('longitude'), '121.94');
    assert.equal(q.get('start_date'), '2026-12-02');
    assert.equal(q.get('end_date'), '2026-12-04');
    assert.equal(q.get('timezone'), 'Asia/Taipei');
    assert.equal(q.get('wind_speed_unit'), 'kn');
  }
  assert.ok(u.marine.startsWith('https://marine-api.open-meteo.com/v1/marine?'));
  assert.ok(new URL(u.marine).searchParams.get('hourly').includes('sea_level_height_msl'));
  assert.ok(u.wind.startsWith('https://api.open-meteo.com/v1/forecast?'));
});

const hours = ['2026-12-03T05:00', '2026-12-03T06:00', '2026-12-03T07:00', '2026-12-03T08:00'];
const marine = {
  latitude: 25.208336, longitude: 121.95836,
  hourly: {
    time: hours,
    wave_height: [0.8, 0.9, 1.0, 1.1], wave_period: [7, 7.4, 7.6, 7.8],
    swell_wave_height: [0.5, 0.6, 0.7, 0.8], swell_wave_period: [7, 7.1, 7.2, 7.3],
    ocean_current_velocity: [0.3, 0.6, 0.9, 1.2], ocean_current_direction: [10, 20, 30, 40],
    sea_level_height_msl: [0.1, 0.2, 0.3, 0.25],
  },
};
const wind = { hourly: { time: hours, wind_speed_10m: [5, 6, 7, 8], wind_direction_10m: [40, 50, 60, 70] } };

test('解析：取最接近的整點（06:40 → 07:00）', () => {
  const r = parseOcean(marine, wind, tw('2026-12-03T06:40'));
  assert.equal(r.ok, true);
  assert.deepEqual(
    [r.waveH, r.waveT, r.swellH, r.swellT, r.curKn, r.curDir, r.windKn, r.windDir],
    [1.0, 7.6, 0.7, 7.2, 0.9, 30, 7, 60],
  );
  assert.deepEqual(r.grid, { lat: 25.2083, lon: 121.9584 });
  assert.equal(r.series.length, 4);
  assert.equal(r.series[0].t, tw('2026-12-03T05:00'));
});

test('解析：06:20 取 06:00', () => {
  assert.equal(parseOcean(marine, wind, tw('2026-12-03T06:20')).waveH, 0.9);
});

test('解析：那個整點的值是空的，就留空，不拿別的時間頂替', () => {
  const m = structuredClone(marine);
  m.hourly.wave_height[2] = null;
  const r = parseOcean(m, wind, tw('2026-12-03T06:40'));
  assert.equal(r.waveH, null);
  assert.equal(r.ok, true);
});

test('解析：整段時間不在資料裡，或浪和海面高度全是空的，回傳 ok: false', () => {
  assert.equal(parseOcean(marine, wind, tw('2026-12-05T06:00')).ok, false);
  const m = structuredClone(marine);
  for (const k of Object.keys(m.hourly)) if (k !== 'time') m.hourly[k] = m.hourly[k].map(() => null);
  assert.equal(parseOcean(m, wind, tw('2026-12-03T06:00')).ok, false);
});

const fakeFetch = (marineRes, windRes) => async (url) => {
  const r = url.includes('marine-api') ? marineRes : windRes;
  if (r instanceof Error) throw r;
  return { ok: r.status < 400, status: r.status, json: async () => r.body };
};

test('抓資料：網路斷掉或伺服器故障（5xx）丟出錯誤，呼叫端維持待補', async () => {
  await assert.rejects(fetchOcean({ lat: 25, lon: 122 }, tw('2026-12-03T06:00'), tw('2026-12-03T07:00'), fakeFetch(new TypeError('Failed to fetch'), { status: 200, body: wind })));
  await assert.rejects(fetchOcean({ lat: 25, lon: 122 }, tw('2026-12-03T06:00'), tw('2026-12-03T07:00'), fakeFetch({ status: 503 }, { status: 200, body: wind })), /503/);
});

test('抓資料：請求被拒絕（4xx）回傳 ok: false，標成補不到', async () => {
  const r = await fetchOcean({ lat: 25, lon: 122 }, tw('2026-12-03T06:00'), tw('2026-12-03T07:00'), fakeFetch({ status: 400, body: { error: true, reason: 'out of range' } }, { status: 200, body: wind }));
  assert.equal(r.ok, false);
  assert.match(r.reason, /400/);
});

test('抓資料：成功時海況和風都有值；風抓不到時照樣回傳海況', async () => {
  const ok = await fetchOcean({ lat: 25, lon: 122 }, tw('2026-12-03T06:00'), tw('2026-12-03T07:00'), fakeFetch({ status: 200, body: marine }, { status: 200, body: wind }));
  assert.deepEqual([ok.ok, ok.waveH, ok.windKn], [true, 0.9, 6]);
  const noWind = await fetchOcean({ lat: 25, lon: 122 }, tw('2026-12-03T06:00'), tw('2026-12-03T07:00'), fakeFetch({ status: 200, body: marine }, new TypeError('Failed to fetch')));
  assert.deepEqual([noWind.ok, noWind.windKn], [true, null]);
});

test('解析：風的資料壞掉時，海況照樣有值，風速留空', () => {
  const r = parseOcean(marine, null, tw('2026-12-03T06:00'));
  assert.equal(r.ok, true);
  assert.equal(r.windKn, null);
  assert.equal(r.waveH, 0.9);
});

// ── 原地查不到浪（人在內陸或河口）：改查最近的港口 ──
const TAIPEI = { lat: 25.0478, lon: 121.517 };
const allNull = (m, keys) => { const c = structuredClone(m); for (const k of keys) c.hourly[k] = c.hourly[k].map(() => null); return c; };
// 台北市區的實際情況：有海面高度和流，浪全是空的
const riverMarine = allNull(marine, ['wave_height', 'wave_period', 'swell_wave_height', 'swell_wave_period']);
const landMarine = allNull(marine, Object.keys(marine.hourly).filter((k) => k !== 'time'));

// 原地（緯度 25.05）回 here，其他位置（港口）回 port；風一律正常
const byPlace = (here, port, calls) => async (url) => {
  calls.push(url);
  if (!url.includes('marine-api')) return { ok: true, status: 200, json: async () => wind };
  const r = new URL(url).searchParams.get('latitude') === '25.05' ? here : port;
  if (r instanceof Error) throw r;
  return { ok: true, status: 200, json: async () => r };
};
const marineCalls = (calls) => calls.filter((u) => u.includes('marine-api'));

test('解析：hasWave 表示整段時間裡有沒有任何一小時的浪', () => {
  assert.equal(parseOcean(marine, wind, tw('2026-12-03T06:00')).hasWave, true);
  assert.equal(parseOcean(riverMarine, wind, tw('2026-12-03T06:00')).hasWave, false);
});

test('改查港口：原地浪全是空的，改查最近的港口，並記下港口名稱和距離', async () => {
  const calls = [];
  const r = await fetchOcean(TAIPEI, tw('2026-12-03T06:00'), tw('2026-12-03T07:00'), byPlace(riverMarine, marine, calls));
  assert.equal(r.ok, true);
  assert.equal(r.waveH, 0.9);
  assert.equal(r.port.name, '臺北港');
  assert.ok(r.port.distKm >= 18 && r.port.distKm <= 20);
  const m = marineCalls(calls);
  assert.equal(m.length, 2);
  const q = new URL(m[1]).searchParams;
  assert.deepEqual([q.get('latitude'), q.get('longitude')], ['25.15', '121.37']);
});

test('改查港口：原地什麼都查不到（內陸）也改查港口', async () => {
  const calls = [];
  const r = await fetchOcean(TAIPEI, tw('2026-12-03T06:00'), tw('2026-12-03T07:00'), byPlace(landMarine, marine, calls));
  assert.equal(r.ok, true);
  assert.equal(r.port.name, '臺北港');
});

test('改查港口：原地有浪就不查港口，也不記港口', async () => {
  const calls = [];
  const r = await fetchOcean(TAIPEI, tw('2026-12-03T06:00'), tw('2026-12-03T07:00'), byPlace(marine, landMarine, calls));
  assert.equal(r.ok, true);
  assert.equal(r.port, undefined);
  assert.equal(marineCalls(calls).length, 1);
});

test('改查港口：港口也查不到時標成補不到，說明寫出港口名稱', async () => {
  const r = await fetchOcean(TAIPEI, tw('2026-12-03T06:00'), tw('2026-12-03T07:00'), byPlace(landMarine, landMarine, []));
  assert.equal(r.ok, false);
  assert.match(r.reason, /臺北港/);
});

test('改查港口：查港口時網路斷掉，丟出錯誤，維持待補', async () => {
  await assert.rejects(fetchOcean(TAIPEI, tw('2026-12-03T06:00'), tw('2026-12-03T07:00'), byPlace(landMarine, new TypeError('Failed to fetch'), [])));
});
