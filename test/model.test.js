import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/model.js';

// 第 9 節條件：50 公尺、1 台斤、AMIKA 3 號、20 號尼龍、活蝦 3 公克、沒有浪
const base = (o) => ({ mode: 'boat', bait: 'live', bw: 3, ld: 20, lm: 'nylon', D: 50, W: 600, pe: 3, peD: 0.28, h: 0.5, ...o });
const US = [0, 0.25, 0.5, 0.75, 1, 1.5];

test('鉛剛好到底的放線量＝第 9 節', () => {
  assert.deepEqual(US.map((U) => M.lineShape(base({ U })).S.toFixed(1)), ['50.0', '50.0', '50.2', '50.8', '52.5', '62.8']);
});
for (const [Ll, lift, reel] of [
  [4, ['4.90', '3.99', '2.41', '1.76', '1.44', '1.16'], ['4.90', '4.00', '2.43', '1.82', '1.61', '1.92']],
  [1.6, ['2.50', '2.29', '1.62', '1.29', '1.13', '1.01'], ['2.50', '2.29', '1.63', '1.34', '1.27', '1.66']],
]) test(`子線 ${Ll} 公尺：鉛離底與收線＝第 9 節`, () => {
  const h = US.map((U) => M.liftForBait(base({ U, Ll }), 1));
  assert.deepEqual(h.map((v) => v.toFixed(2)), lift);
  assert.deepEqual(US.map((U, i) => M.reelForLift(base({ U, Ll }), h[i]).toFixed(2)), reel);
});
test('主線線徑：AMIKA 0.280 與標準 0.285', () => {
  const a = M.lineShape(base({ U: 0.75 })), s = M.lineShape(base({ U: 0.75, peD: undefined }));
  assert.equal(a.S.toFixed(2), '50.77'); assert.equal(((a.phiTop * 180) / Math.PI).toFixed(1), '15.7');
  assert.equal(s.S.toFixed(2), '50.80'); assert.equal(((s.phiTop * 180) / Math.PI).toFixed(1), '15.9');
});
test('左右搖係數＝報告（300 號、2.1 公尺、M 1.3）', () => {
  const rc = M.rollCoef(base({ peD: undefined, U: 0.75, A: 1, T: 6, M: 1.3, R: 3, theta: 15, d0: 12, Lr: 2.1, bh: 1.5, hh: 1.0, rph: 90, rdir: 'out', ldir: 'along' }));
  assert.deepEqual([rc.c1, rc.c2, rc.ch, rc.hi, rc.lo].map((v) => v.toFixed(4)), ['3.4410', '-0.6540', '0.9616', '0.5132', '-0.5137']);
});
test('誘餌籠穩定形狀＝報告（絲柱 4 公尺、1＋2 公尺分支）', () => {
  const rig = { trunk: 4, at: [1, 2], trunkNo: 16, branchNo: 10 };
  const cg = (U, h) => M.cageShape({ U, h, ht: 0.2, lb: 0.6, wd: 2.5, wl: 3, W: 600 }, rig).hooks.map((k) => [k.x.toFixed(4), k.z.toFixed(4), k.onBottom]);
  assert.deepEqual(cg(0.75, 1), [['1.5380', '0.7623', false], ['2.5081', '0.5194', false], ['3.8805', '0.2307', false]]);
  assert.deepEqual(cg(1, 2), [['1.5769', '1.9304', false], ['2.5653', '1.7781', false], ['3.9550', '1.6023', false]]);
  assert.deepEqual(cg(0.5, 1)[2], ['3.8029', '0.0000', true]);
});
test('子線穩定形狀與浪面斜度＝報告', () => {
  const f = M.driftFree(base({ U: 0.5, Ll: 4 }), 3);
  assert.deepEqual([f.drop.toFixed(4), f.bx.toFixed(4)], ['1.5088', '3.6918']);
  assert.equal(M.waveSlope({ T: 6, D: 50, A: 1 }).toFixed(3), '3.199');
});
test('鉤數規則（使用者決定＋Claude 推論）', () => {
  assert.deepEqual([1, 1.5, 1.99, 2, 3, 3.5, 4, 5].map((t) => M.hookLayout(t).hooks), [1, 1, 1, 2, 2, 2, 3, 3]);
  assert.deepEqual(M.hookLayout(3).at, [1]); assert.deepEqual(M.hookLayout(4).at, [1, 2]); assert.deepEqual(M.hookLayout(1.5).at, []);
});
