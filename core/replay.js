import {newRound, applyStrike} from './round.js';
import {advance} from './advance.js';
import {compileChart} from './chart.js';
export function replay(data) {
  if (data?.version !== 1 || !Array.isArray(data.events) || data.events.length > 4096) throw Error('回放文件无效。');
  const chart = compileChart(data.chart);
  const round = newRound(chart);
  data.events.forEach((event, index) => {
    if (!event || !Number.isFinite(event.time) || event.time < -1000 || event.time > chart.end + 500)
      throw Error('回放按键时间超出赛段。');
    applyStrike(round, event, index);
  });
  advance(round, chart.end + 500);
  return round;
}
