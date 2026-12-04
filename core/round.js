import {advance} from './advance.js';
import {press} from './press.js';
import {release} from './release.js';
import {newRelayState} from './relay.js';

export function newRound(chart, players = 2) {
  return {
    chart,
    players,
    time: -Infinity,
    judgments: [],
    // 单人模式沿用的四轨按住态
    active: Array(4).fill(null),
    held: Array(4).fill(false),
    // 双人接力态
    relay: players > 1 ? newRelayState() : null,
    combo: 0,
    best: 0,
    strays: 0,
    breaks: 0,
  };
}

export function applyStrike(state, event) {
  if (!Number.isInteger(event.lane) || event.lane < 0 || event.lane > 3 ||
      !['down', 'up'].includes(event.type))
    throw Error('回放含无效按键记录。');
  const player = state.players > 1 ? event.player : 0;
  if (state.players > 1 && player !== 0 && player !== 1) throw Error('回放含无效操作人。');
  advance(state, event.time);
  if (event.type === 'down') press(state, event.lane, event.time, player, event);
  else release(state, event.lane, event.time, player);
}
