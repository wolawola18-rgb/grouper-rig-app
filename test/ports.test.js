// 原地查不到海況時改查的港口：清單本身、找最近的港口
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PORTS, nearestPort } from '../js/ports.js';
import { distM } from '../js/geo.js';

test('兩點距離：緯度差 1 分約 1853 公尺', () => {
  const d = distM({ lat: 25, lon: 121 }, { lat: 25 + 1 / 60, lon: 121 });
  assert.ok(Math.abs(d - 1853) < 2, String(d));
});

test('港口清單：名稱不重複，座標都在台灣、澎湖、金門、馬祖的範圍內', () => {
  assert.equal(new Set(PORTS.map((p) => p.name)).size, PORTS.length);
  assert.ok(PORTS.length >= 18);
  for (const p of PORTS) {
    assert.ok(p.lat > 21.8 && p.lat < 26.4 && p.lon > 118.2 && p.lon < 122.1, p.name);
  }
});

test('最近的港口：旗津中洲漁港 → 高雄港', () => {
  assert.equal(nearestPort({ lat: 22.5745, lon: 120.2999 }).name, '高雄港');
});

test('最近的港口：台北車站 → 臺北港，約 19 公里', () => {
  const p = nearestPort({ lat: 25.0478, lon: 121.517 });
  assert.equal(p.name, '臺北港');
  assert.ok(p.distKm >= 18 && p.distKm <= 20, String(p.distKm));
  assert.ok(Number.isInteger(p.distKm));
});

test('最近的港口：南投（內陸）→ 王功漁港，約 37 公里', () => {
  const p = nearestPort({ lat: 23.91, lon: 120.68 });
  assert.equal(p.name, '王功漁港');
  assert.ok(p.distKm >= 35 && p.distKm <= 39, String(p.distKm));
});
