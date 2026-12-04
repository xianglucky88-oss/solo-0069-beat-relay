import {compileChart} from './chart.js';
import {relayWindowMs} from './relay.js';

// 验收谱面：
//   lane0、lane1 各有一条跨换手拍点的长音，起拍都归操作人 0；
//   同一拍点把两条轨同时交给操作人 1（两条轨有效区完全重叠）。
//   lane2 在换手拍点之前有一个归操作人 1 的短音，其按下与接棒是两次独立击键，
//   用来验收「短音和接棒不能共用同一次按下」。
export function relayFixture(overrides = {}) {
  const raw = {
    tempo: [{tick: 0, bpm: 120}],
    capacity: [2, 2],
    notes: [
      {tick: 0, lane: 0, hold: 16, owner: 0},
      {tick: 0, lane: 1, hold: 16, owner: 0},
      {tick: 4, lane: 2, owner: 1},
    ],
    relays: [
      {tick: 8, lane: 0, from: 0, to: 1},
      {tick: 8, lane: 1, from: 0, to: 1},
    ],
    ...overrides,
  };
  return {raw, chart: compileChart(raw)};
}

// 一支成功完成两条轨同时交接的事件时线：
//   短音用独立击键；两次接棒各用一次新的物理按下，旧主人全程按着两条轨；
//   新主人接棒后持续持有到长音尾点，两条长音尾判均为精准。
export function successEvents(chart) {
  const point = chart.relays[0].at;
  const end = chart.notes[0].end;
  const shortStart = chart.notes[2].start;
  const E = (time, lane, type, player) => ({time, lane, type, player});
  return [
    E(0, 0, 'down', 0),
    E(0, 1, 'down', 0),
    E(shortStart, 2, 'down', 1),
    E(shortStart + 18, 2, 'up', 1),
    E(point - 30, 0, 'down', 1),
    E(point - 10, 1, 'down', 1),
    E(end, 0, 'up', 0),
    E(end, 0, 'up', 1),
    E(end, 1, 'up', 0),
    E(end, 1, 'up', 1),
  ];
}

export {relayWindowMs};
