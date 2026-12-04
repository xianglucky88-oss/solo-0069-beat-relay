import {createComparisonEvidence} from './compare.js';

// 一个可直接在界面中载入的小型教学样例：
// 包含稳定迁移、跨段长音比例对齐、歧义候选、删除/新增，以及一次速度变化造成的键序矛盾。
const oldChart = {
  tempo: [{tick: 0, bpm: 120}],
  notes: [
    {tick: 0, lane: 0},
    {tick: 2, lane: 1, hold: 2},
    {tick: 6, lane: 2, hold: 4},
    {tick: 9, lane: 0},
    {tick: 9, lane: 1, hold: 8},
    {tick: 12, lane: 3},
    {tick: 17, lane: 0},
    {tick: 21, lane: 1},
  ],
};

const oldEvents = [
  {time: 20, lane: 0, type: 'down'},
  {time: 140, lane: 0, type: 'up'},
  {time: 260, lane: 1, type: 'down'},
  {time: 480, lane: 1, type: 'up'},
  {time: 600, lane: 3, type: 'down'},
  {time: 650, lane: 3, type: 'up'},
  {time: 730, lane: 2, type: 'down'},
  {time: 1140, lane: 0, type: 'down'},
  {time: 1145, lane: 1, type: 'down'},
  {time: 1225, lane: 1, type: 'up'},
  {time: 1230, lane: 0, type: 'up'},
  {time: 1280, lane: 2, type: 'up'},
  {time: 1510, lane: 3, type: 'down'},
  {time: 1600, lane: 3, type: 'up'},
  {time: 2140, lane: 0, type: 'down'},
  {time: 2230, lane: 0, type: 'up'},
  {time: 2605, lane: 1, type: 'down'},
  {time: 2700, lane: 1, type: 'up'},
];

const newChart = {
  tempo: [{tick: 0, bpm: 220}],
  notes: [
    {tick: 1, lane: 0},
    {tick: 2, lane: 1, hold: 3},
    {tick: 6, lane: 2, hold: 6},
    {tick: 11, lane: 0},
    {tick: 11, lane: 1, hold: 8},
    {tick: 14, lane: 3},
    {tick: 18, lane: 0},
    {tick: 20, lane: 0},
    {tick: 22, lane: 3},
  ],
};

const anchors = [
  {oldTick: 0, newTick: 0, label: '开头'},
  {oldTick: 8, newTick: 10, label: '第一段落边'},
  {oldTick: 16, newTick: 18, label: '第二段落边'},
  {oldTick: 24, newTick: 26, label: '结尾'},
];

export function createCompareInput() {
  return {
    oldReplay: {version: 1, chart: oldChart, events: oldEvents.map(event => ({...event}))},
    newChart: structuredClone(newChart),
    anchors: anchors.map(anchor => ({...anchor})),
  };
}

export function createCompareEvidence() {
  return createComparisonEvidence(createCompareInput());
}
