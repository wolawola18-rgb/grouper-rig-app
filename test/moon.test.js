import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moonPhaseTime, lunarDay, tideName, TIDE_NAMES } from '../js/moon.js';

const MIN = 60000;
const near = (a, b, tolMin, msg) => assert.ok(Math.abs(a - b) <= tolMin * MIN, `${msg}：差 ${((a - b) / MIN).toFixed(1)} 分鐘`);

// 日食一定發生在新月；以下時刻是新月（合朔）的 UTC 時間
test('新月時刻：2024-04-08 北美日全食', () => {
  near(moonPhaseTime(Date.UTC(2024, 3, 8), 0), Date.UTC(2024, 3, 8, 18, 21), 10, '2024-04-08');
});
test('新月時刻：2017-08-21 美國日全食', () => {
  near(moonPhaseTime(Date.UTC(2017, 7, 21), 0), Date.UTC(2017, 7, 21, 18, 30), 10, '2017-08-21');
});
test('新月時刻：Meeus 範例 49.a（1977-02-18 03:37:42 TD）', () => {
  near(moonPhaseTime(Date.UTC(1977, 1, 18), 0), Date.UTC(1977, 1, 18, 3, 37, 42) - 48 * 1000, 3, '1977-02-18');
});

// 氣象署 30 天潮汐預報（2026-12-04 查詢）上的農曆日期
test('農曆日：和氣象署表上的一致', () => {
  const cases = [
    ['2026-12-04', 26], ['2026-12-08', 30], ['2026-12-09', 1], ['2026-12-13', 5],
    ['2026-12-23', 15], ['2027-01-03', 26],
  ];
  for (const [d, want] of cases) assert.equal(lunarDay(d), want, d);
});

test('潮名：三種之一', () => {
  for (const d of ['2026-12-04', '2026-12-09', '2026-12-16', '2026-12-23']) assert.ok(TIDE_NAMES.includes(tideName(d)), d);
});
// 氣象署 30 天潮汐預報（2026-12-04 查詢）每天的「潮差：大中小」，從 12/04 到 2027-01-03
const CWA = {
  綠島: '小中中中大大大大中中中小小小小小中中大大大大大大中中小小小小小',
  大園: '小小中中中中大大中中中中小小小小中中大大大大大大中中中小小小小',
};
for (const [name, labels] of Object.entries(CWA)) {
  test(`潮名：和氣象署${name}站對照，31 天至少 25 天相同，而且沒有大小潮對調`, () => {
    let same = 0;
    [...labels].forEach((want, i) => {
      const d = new Date(Date.UTC(2026, 11, 4 + i)).toISOString().slice(0, 10);
      const got = tideName(d)[0];
      if (got === want) same += 1;
      assert.ok(!(got === '大' && want === '小') && !(got === '小' && want === '大'), `${d}：氣象署${want}、規則${got}`);
    });
    assert.ok(same >= 25, `只有 ${same} 天相同`);
  });
}

test('潮名：新月後一天是大潮，上弦是小潮', () => {
  assert.equal(tideName('2026-12-10'), '大潮');
  assert.equal(tideName('2026-12-17'), '小潮');
});
