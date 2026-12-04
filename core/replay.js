import {compileChart} from './chart.js';
import {newRound, applyStrike} from './round.js';
import {advance} from './advance.js';
import {calibrateTime, normalizeCalibration} from './calibration.js';

export function replay(data) {
  if (!data || (data.version !== 1 && data.version !== 2) || !Array.isArray(data.events) || data.events.length > 4096)
    throw Error('回放文件无效。');
  const chart = compileChart(data.chart);
  const round = newRound(chart);
  // version 1 是校准功能出现前的回放：事件时间就是判定时间，必须保持原判。
  const calibration = data.version === 2 && data.calibration ? normalizeCalibration(data.calibration) : null;
  for (const event of data.events) {
    if (!event || !Number.isFinite(event.time) || event.time < -1000 || event.time > chart.end + 500)
      throw Error('回放按键时间超出赛段。');
    const judgedTime = calibration ? calibrateTime(calibration, event.time) : event.time;
    applyStrike(round, {...event, time: judgedTime});
  }
  advance(round, Math.max(chart.end + 500, round.time));
  return round;
}
