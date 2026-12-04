import {newRound, applyStrike} from './round.js';
import {advance} from './advance.js';
import {compileChart} from './chart.js';

export function replay(data) {
  if (!data || ![1, 2].includes(data.version) || !Array.isArray(data.events) ||
      data.events.length > 8192) throw Error('回放文件无效。');
  const chart = compileChart(data.chart);
  // 旧版单人回放没有操作人字段，按单人局打开，保持既有判定不变。
  const players = data.version === 1 ? 1 : 2;
  const round = newRound(chart, players);
  for (let i = 1; i < data.events.length; i++) {
    if (data.events[i].time < data.events[i - 1].time) throw Error('回放时间需单调。');
  }
  for (const event of data.events) {
    if (!event || !Number.isFinite(event.time) || event.time < -1000 || event.time > chart.end + 500)
      throw Error('回放按键时间超出赛段。');
    const normalized = players > 1
      ? {time: event.time, lane: event.lane, type: event.type, player: event.player ?? 0}
      : event;
    applyStrike(round, normalized);
  }
  advance(round, chart.end + 500);
  return round;
}
