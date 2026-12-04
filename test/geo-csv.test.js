import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drift, roundCoord } from '../js/geo.js';
import { toCSV } from '../js/csv.js';

const HOUR = 3600000;

test('漂流：一小時往北 1 浬，速度 1 節、方向 0 度', () => {
  const r = drift({ lat: 25, lon: 122 }, { lat: 25 + 1 / 60, lon: 122 }, HOUR);
  assert.ok(Math.abs(r.distM - 1852) < 5, `距離 ${r.distM}`);
  assert.equal(r.speedKn, 1);
  assert.equal(r.bearing, 0);
});

test('漂流：往東是 90 度，往西南約 225 度', () => {
  assert.equal(drift({ lat: 25, lon: 122 }, { lat: 25, lon: 122.01 }, HOUR).bearing, 90);
  const sw = drift({ lat: 25, lon: 122 }, { lat: 24.99, lon: 121.99 * 1 + 0.0 }, HOUR).bearing;
  assert.ok(sw > 220 && sw < 230, `方向 ${sw}`);
});

test('漂流：距離小於兩次定位精度相加時，方向留空（下錨時只是 GPS 雜訊）', () => {
  const r = drift({ lat: 25, lon: 122, acc: 8 }, { lat: 25.0001, lon: 122, acc: 8 }, HOUR); // 約 11 公尺 < 16 公尺
  assert.equal(r.bearing, null);
  assert.ok(r.distM > 0 && r.distM < 16);
  assert.equal(drift({ lat: 25, lon: 122 }, { lat: 25, lon: 122 }, HOUR).bearing, null);
  assert.equal(drift({ lat: 25, lon: 122, acc: 8 }, { lat: 25.001, lon: 122, acc: 8 }, HOUR).bearing, 0, '111 公尺遠於精度，照算');
});

test('漂流：少一個位置或時間不合理時回傳 null', () => {
  assert.equal(drift(null, { lat: 25, lon: 122 }, HOUR), null);
  assert.equal(drift({ lat: 25, lon: 122 }, null, HOUR), null);
  assert.equal(drift({ lat: 25, lon: 122 }, { lat: 25.1, lon: 122 }, 0), null);
});

test('送出去的座標四捨五入到小數第 2 位', () => {
  assert.equal(roundCoord(25.13456), 25.13);
  assert.equal(roundCoord(121.936), 121.94);
  assert.equal(roundCoord(0.004), 0);
});

test('CSV：開頭有 BOM，第一列是欄名，換行用 CRLF', () => {
  const s = toCSV([{ key: 'a', label: '魚種' }, { key: 'b', label: '數量' }], [{ a: '石斑', b: 2 }]);
  assert.ok(s.startsWith('﻿魚種,數量\r\n'));
  assert.ok(s.endsWith('石斑,2\r\n'));
});

test('CSV：逗號、引號、換行要加引號，空值留空', () => {
  const cols = [{ key: 'a', label: 'a' }, { key: 'b', label: 'b' }, { key: 'c', label: 'c' }];
  const s = toCSV(cols, [{ a: 'PE3,鉛20號', b: '他說"好"', c: null }, { a: '兩行\n文字', b: undefined, c: 0 }]);
  const lines = s.slice(1).split('\r\n');
  assert.equal(lines[1], '"PE3,鉛20號","他說""好""",');
  assert.equal(lines[2], '"兩行\n文字",,0');
});

test('CSV：欄位可以用函式取值', () => {
  const s = toCSV([{ label: '加倍', get: (r) => r.x * 2 }], [{ x: 3 }]);
  assert.ok(s.includes('\r\n6\r\n'));
});
