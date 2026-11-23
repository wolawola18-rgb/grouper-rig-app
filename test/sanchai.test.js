import test from 'node:test';
import assert from 'node:assert/strict';
import { solveSanchai, sanchaiTable } from '../js/sanchai.js';

const P = (o) => ({ mode: 'boat', bait: 'live', bw: 3, ld: 20, lm: 'nylon', D: 50, W: 600, pe: 3, peD: 0.28, T: 6, M: 2, rph: 90,
  theta: 15, bh: 1.5, hh: 1.0, Lr: 2.1, d0: 12, rdir: 'out', ldir: 'along', ...o });

test('沒有浪＝第 9 節（含 A=0、R=0 不除以 0）', () => {
  for (const [Ll, U, h, reel] of [[4, 0.5, '2.41', '2.43'], [4, 1, '1.44', '1.61'], [1.6, 0.5, '1.62', '1.63'], [1.6, 1, '1.13', '1.27']]) {
    const r = solveSanchai(P({ U, Ll, A: 0, R: 0 }), 1);
    assert.equal(r.ok, true);
    assert.equal(r.liftH.toFixed(2), h, `${Ll}/${U}`); assert.equal(r.reel.toFixed(2), reel, `${Ll}/${U}`);
  }
});

test('有浪＝第 9 節參考值 ±0.15（起伏 1、左右搖 3 度）', () => {
  for (const [Ll, U, ref] of [[4, 0.5, 2.10], [4, 0.75, 1.35], [4, 1, 1.04], [1.6, 0.5, 1.25], [1.6, 0.75, 0.91], [1.6, 1, 0.81]]) {
    const r = solveSanchai(P({ U, Ll, A: 1, R: 3 }), 1);
    assert.ok(Math.abs(r.liftH - ref) <= 0.15, `${Ll}/${U}: ${r.liftH}`);
    assert.ok(r.reel >= r.liftH && r.stats.p10 >= 1, JSON.stringify(r.stats));
  }
});

test('流太快到不了底 → capped', () => {
  const r = solveSanchai(P({ U: 2, Ll: 4, D: 150, pe: 6, peD: 0.4, A: 1, R: 3 }), 1);
  assert.equal(r.ok, false); assert.equal(r.reason, 'capped'); assert.equal(r.lineCap, 600);
});

test('一個案例在 1 秒內算完', () => {
  const t = Date.now(); solveSanchai(P({ U: 0.75, Ll: 4, A: 1, R: 3 }), 1);
  assert.ok(Date.now() - t < 1000, `${Date.now() - t} ms`);
});

test('小表：子線 1.6、2.5、4 公尺各算一次，越長收越多', () => {
  const rows = sanchaiTable(P({ U: 0.75, A: 1, R: 3 }), 1);
  assert.deepEqual(rows.map((r) => r.Ll), [1.6, 2.5, 4]);
  assert.ok(rows.every((r) => r.result.ok));
  assert.ok(rows[0].result.reel < rows[1].result.reel && rows[1].result.reel < rows[2].result.reel);
});
