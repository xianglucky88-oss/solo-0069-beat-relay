import {advance} from './advance.js';
import {press} from './press.js';
import {release} from './release.js';
export function newRound(chart) {
  return {chart, time: -Infinity, judgments: [], active: Array(4).fill(null), held: Array(4).fill(false), combo: 0, best: 0, strays: 0};
}
export function applyStrike(state, event, index = null) {
  if (!Number.isInteger(event.lane) || event.lane < 0 || event.lane > 3 || !['down','up'].includes(event.type))
    throw Error('回放含无效按键记录。');
  advance(state, event.time);
  const source = index === null ? null : {index, event};
  if (event.type === 'down') press(state, event.lane, event.time, source);
  else release(state, event.lane, event.time, source);
}
