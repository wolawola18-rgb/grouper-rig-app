import test from 'node:test';
import assert from 'node:assert/strict';
import { waveFactors, seaSeries, SEA_SEED } from '../js/sea.js';

const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

test('浪高比例符合 [V-07]', () => {
  const f = [...waveFactors(1, 100000)].sort((a, b) => b - a);
  assert.ok(Math.abs(mean(f) - 0.64) < 0.02, `平均 ${mean(f)}`);
  assert.ok(Math.abs(mean(f.slice(0, 33333)) - 1.0) < 0.02);
  assert.ok(Math.abs(mean(f.slice(0, 10000)) - 1.27) < 0.02);
  assert.ok(Math.abs(mean(f.slice(0, 1000)) - 1.67) < 0.04);
  assert.ok(f[0] <= 2);
});
test('同一個種子每次一樣', () => assert.deepEqual(waveFactors(SEA_SEED, 50), waveFactors(SEA_SEED, 50)));
test('沒有浪時 z 全為 0', () => {
  const z = seaSeries({ A: 0, R: 0, T: 6 }, { c1: 3, c2: -0.6, ch: 0.96, ps: Math.PI / 2 }, waveFactors(SEA_SEED, 210), 1200, 0.02);
  assert.equal(z.length, 60001); assert.ok(z.every((v) => v === 0));
});
test('只有起伏、因子全為 1 時 z = ch·A/2·sin(ωt)', () => {
  const z = seaSeries({ A: 1, R: 0, T: 6 }, { c1: 0, c2: 0, ch: 0.9, ps: 0 }, new Float64Array(210).fill(1), 60, 0.02);
  assert.ok(Math.abs(z[75] - 0.45) < 1e-9); // t = 1.5 秒＝四分之一週期
});
test('浪的因子不夠長時丟出錯誤', () => {
  assert.throws(() => seaSeries({ A: 1, R: 3, T: 6 }, { c1: 3, c2: -0.6, ch: 0.96, ps: Math.PI / 2 }, new Float64Array(5).fill(1), 1200, 0.02));
});
