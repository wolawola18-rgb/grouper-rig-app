import test from 'node:test';
import assert from 'node:assert/strict';
import { chord3, chordCage, tailRun } from '../js/tail.js';
import { driftShape, cageShape } from '../js/model.js';

const p3 = (o) => ({ bait: 'live', bw: 3, ld: 20, lm: 'nylon', D: 50, ...o });
const flat = (h) => new Float64Array(60001).fill(h); // 沒有浪：z 固定，zc＝0 時鉛離底 h

for (const [U, Ll, h] of [[0.5, 4, 1.5], [0.5, 1.6, 1.5], [1, 4, 0.5], [1, 1.6, 1.5], [0.75, 4, 2.41]])
  test(`三叉沒有浪＝穩定狀態 U${U} Ll${Ll} h${h}`, () => {
    const r = tailRun(chord3(p3({ U, Ll })), flat(h), 0, 0.02, 6);
    const st = driftShape(p3({ U, Ll, h })).baitZ;
    assert.ok(Math.abs(r.mean - st) < 0.003, `單擺 ${r.mean} 穩定 ${st}`);
  });

for (const [U, trunk, h] of [[0.75, 4, 1], [1, 4, 2], [0.75, 3, 1], [1, 1.5, 0.5]])
  test(`誘餌籠沒有浪＝穩定狀態 U${U} 絲柱${trunk} h${h}`, () => {
    const at = trunk < 2 ? [] : trunk < 4 ? [1] : [1, 2], rig = { trunk, at, trunkNo: 16, branchNo: 10 };
    const q = { U, h, ht: 0.2, lb: 0.6, wd: 2.5, wl: 3 };
    const r = tailRun(chordCage(q, rig), flat(h), 0, 0.02, 6);
    const st = cageShape(q, rig).hooks.at(-1).z;
    assert.ok(Math.abs(r.mean - st) < 0.003, `單擺 ${r.mean} 穩定 ${st}`);
  });

test('沒有浪：p10＝p1＝最低＝平均，不碰底、鉛不碰底', () => {
  const r = tailRun(chord3(p3({ U: 1, Ll: 1.6 })), flat(1.5), 0, 0.02, 6);
  assert.ok(Math.abs(r.p10 - r.mean) < 1e-3 && Math.abs(r.minAll - r.mean) < 1e-3);
  assert.equal(r.touchPerMin, 0); assert.equal(r.knock, 0);
});

test('鉛一直貼底（zc 很高）：每道浪都算碰底', () => {
  assert.equal(tailRun(chord3(p3({ U: 0.5, Ll: 1.6 })), flat(0), 5, 0.02, 6).knock, 1);
});
