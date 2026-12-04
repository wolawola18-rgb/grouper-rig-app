// 方向一律用「從哪裡來」（使用者 2026-12-04：北風是從北邊吹來的風，流向也一樣）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compass8, fromDir } from '../js/geo.js';
import { emptyState, startSegment, endSegment, setPosition, setOcean, segmentRows, SEG_COLUMNS } from '../js/logstore.js';

const H = 3600000;
const tw = (hh, mm = 0) => Date.UTC(2026, 11, 3, hh, mm) - 8 * H;

test('方位文字：八個方位', () => {
  assert.deepEqual([0, 44, 46, 90, 135, 180, 225, 270, 315, 359].map(compass8), ['北', '東北', '東北', '東', '東南', '南', '西南', '西', '西北', '北']);
  assert.equal(compass8(null), null);
});

test('去向轉成來向：加 180 度', () => {
  assert.equal(fromDir(20), 200);
  assert.equal(fromDir(270), 90);
  assert.equal(fromDir(null), null);
});

test('匯出：模型流向和漂流方向都是來向，風向照原樣（本來就是來向）', () => {
  const s = emptyState();
  const seg = startSegment(s, { t: tw(6), method: '漂流', rig: '三叉', terrain: '礁' }).seg;
  setPosition(s, { kind: 'start', id: seg.id }, { lat: 25, lon: 122, acc: 5, t: tw(6) });
  setOcean(s, seg.id, {
    ok: true, grid: { lat: 25, lon: 122 }, waveH: 1, waveT: 7, swellH: 0.5, swellT: 7,
    curKn: 0.6, curDir: 20, windKn: 6, windDir: 0,
    series: Array.from({ length: 72 }, (_, i) => ({ t: tw(0) - 24 * H + i * H, h: Math.sin(i / 2) })),
  }, tw(6));
  endSegment(s, { t: tw(7) });
  // 一小時往北漂 1 浬：船是從南邊漂過來
  setPosition(s, { kind: 'end', id: seg.id }, { lat: 25 + 1 / 60, lon: 122, acc: 5, t: tw(7) });
  const row = segmentRows(s)[0];
  const col = (label) => SEG_COLUMNS.find((c) => c.label === label).get(row);
  assert.equal(col('模型流向（來向，度）'), 200);
  assert.equal(col('模型流向（來向）'), '南');
  assert.equal(col('模型風向（來向，度）'), 0);
  assert.equal(col('模型風向（來向）'), '北');
  assert.equal(col('漂流方向（來向，度）'), 180);
  assert.equal(col('漂流方向（來向）'), '南');
  assert.equal(SEG_COLUMNS.some((c) => c.label.includes('去向')), false);
});
