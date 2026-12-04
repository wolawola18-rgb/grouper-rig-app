// 量浪一次的流程（不碰畫面）：開始收資料、倒數、中斷偵測、結束後分析。
// 計算和 wavetest.html 同一套（wave-sensor.js、wave-analysis.js），數字一樣。
import { analyzeWaves } from './wave-analysis.js';
import { keepScreenOn, WaveRecorder } from './wave-sensor.js';

export const REASON = {
  太短: '量測不到 30 秒，請再量一次。',
  中斷: '資料中間斷掉超過 1 秒，請再量一次，量的時候不要切換 APP。',
  取樣太少: '每秒收到的資料少於 20 筆，請再量一次。',
};

// 開啟感測器後等第一筆資料：'ok'、'nolinear'（只有含重力的加速度）、'none'（沒有資料）
export function waitForMotion(ms) {
  return new Promise((done) => {
    const finish = (v) => { window.removeEventListener('devicemotion', on); clearTimeout(timer); done(v); };
    const on = (e) => {
      if (e.acceleration && e.acceleration.x != null) finish('ok');
      else if (e.accelerationIncludingGravity && e.accelerationIncludingGravity.x != null) finish('nolinear');
    };
    const timer = setTimeout(() => finish('none'), ms);
    window.addEventListener('devicemotion', on);
  });
}

// 必須在按鈕的 click 處理函式裡呼叫（螢幕常亮要在使用者按下的當下要求）。
// onTick({ left, count, rate })；onDone({ result } 或 { aborted })；onLock(有沒有拿到螢幕常亮)
export function runMeasurement({ rodSide, dur, onTick, onDone, onLock }) {
  const lockP = keepScreenOn();
  const rec = new WaveRecorder({ rodSide });
  let lock = null, timer = null, done = false;
  const onM = (e) => rec.onMotion(e);
  const onO = (e) => rec.onOrientation(e);
  const onVis = () => { if (document.visibilityState === 'hidden') { rec.abort('切到別的 APP 或螢幕關了'); finish(); } };
  const stop = () => {
    window.removeEventListener('devicemotion', onM);
    window.removeEventListener('deviceorientation', onO);
    document.removeEventListener('visibilitychange', onVis);
    clearInterval(timer);
    if (lock) lock.release();
    lock = null;
  };
  const finish = () => {
    if (done) return;
    done = true;
    stop();
    if (rec.aborted) onDone({ aborted: rec.aborted });
    else onDone({ result: analyzeWaves(rec.samples()) });
  };
  window.addEventListener('devicemotion', onM);
  window.addEventListener('deviceorientation', onO);
  document.addEventListener('visibilitychange', onVis);
  const endAt = performance.now() + dur * 1000;
  const tick = () => {
    const left = Math.max(0, (endAt - performance.now()) / 1000);
    onTick({ left, count: rec.count, rate: rec.rate });
    if (left <= 0) finish();
  };
  tick();
  timer = setInterval(tick, 250);
  lockP.then((l) => { lock = l; if (done && l) l.release(); onLock(!!l); });
  return { cancel: () => { rec.abort('你按了取消'); finish(); } };
}
