import assert from 'node:assert/strict';
import {compileChart} from '../core/chart.js';
import {replayPractice} from '../core/practice-replay.js';
import {practiceScore} from '../core/practice-score.js';
import {replay} from '../core/replay.js';

// 60BPM：每 tick（四分音符）= 250ms。长音 hold:8 → 0..2000，hold:12 → 0..3000。
const tempo = [{tick: 0, bpm: 60}];
const run = (notes, events, extra = {}) =>
  replayPractice({version: 2, chart: {tempo, notes}, events, ...extra});
const result = (round, id) => round.judgments[id]?.result;
const hits = round => {
  const s = practiceScore(round);
  return s.perfect + s.good + s.edge;
};

const scenarios = {
  // 合格救回：头 perfect，尾窗前松开，50ms 内补回并持到尾 → 降为 good。
  rescueSingle() {
    const notes = [{tick: 0, lane: 0, hold: 8}]; // 0..2000
    const events = [
      {type: 'down', lane: 0, time: 0},
      {type: 'up', lane: 0, time: 1600},
      {type: 'down', lane: 0, time: 1650}, // 断口 50
      {type: 'up', lane: 0, time: 2000},
    ];
    assert.equal(result(run(notes, events), 0), 'good');
  },

  // 两次补按、每次 ≤80、合计 ≤100：perfect→good→edge。
  rescueTwoGaps() {
    const notes = [{tick: 0, lane: 0, hold: 12}]; // 0..3000
    const events = [
      {type: 'down', lane: 0, time: 0},
      {type: 'up', lane: 0, time: 1000},
      {type: 'down', lane: 0, time: 1050}, // 50
      {type: 'up', lane: 0, time: 1500},
      {type: 'down', lane: 0, time: 1540}, // 40，合计 90
      {type: 'up', lane: 0, time: 3000},
    ];
    assert.equal(result(run(notes, events), 0), 'edge');
  },

  // 单次断口超过 80ms：救回失败。
  rescueGapTooLong() {
    const notes = [{tick: 0, lane: 0, hold: 8}];
    const events = [
      {type: 'down', lane: 0, time: 0}, {type: 'up', lane: 0, time: 1000},
      {type: 'down', lane: 0, time: 1081}, {type: 'up', lane: 0, time: 2000},
    ];
    assert.equal(result(run(notes, events), 0), 'miss');
  },

  // 合计断口超过 100ms：失败。
  rescueTotalTooLong() {
    const notes = [{tick: 0, lane: 0, hold: 12}];
    const events = [
      {type: 'down', lane: 0, time: 0},
      {type: 'up', lane: 0, time: 800}, {type: 'down', lane: 0, time: 860}, // 60
      {type: 'up', lane: 0, time: 1400}, {type: 'down', lane: 0, time: 1450}, // 50，合计 110
      {type: 'up', lane: 0, time: 3000},
    ];
    assert.equal(result(run(notes, events), 0), 'miss');
  },

  // 超过两次补按：失败。
  rescueTooManyRetries() {
    const notes = [{tick: 0, lane: 0, hold: 12}];
    const events = [
      {type: 'down', lane: 0, time: 0},
      {type: 'up', lane: 0, time: 700}, {type: 'down', lane: 0, time: 730},
      {type: 'up', lane: 0, time: 1200}, {type: 'down', lane: 0, time: 1230},
      {type: 'up', lane: 0, time: 1700}, {type: 'down', lane: 0, time: 1730},
      {type: 'up', lane: 0, time: 3000},
    ];
    assert.equal(result(run(notes, events), 0), 'miss');
  },

  // 最低命中档 edge 不再下降。
  rescueFloorEdge() {
    const notes = [{tick: 0, lane: 0, hold: 8}];
    const events = [
      {type: 'down', lane: 0, time: 90}, // edge 头
      {type: 'up', lane: 0, time: 1000}, {type: 'down', lane: 0, time: 1050},
      {type: 'up', lane: 0, time: 2000},
    ];
    assert.equal(result(run(notes, events), 0), 'edge');
  },

  // 头未命中（窗口外）不能靠补按救回。
  rescueNeedsHead() {
    const notes = [{tick: 0, lane: 0, hold: 8}];
    const events = [
      {type: 'down', lane: 0, time: 500}, // 离 start=0 超出 120 窗
      {type: 'up', lane: 0, time: 2000},
    ];
    assert.equal(result(run(notes, events), 0), 'miss');
  },

  // 合格救回但头是 good：再降一级到 edge。
  rescueGoodToEdge() {
    const notes = [{tick: 0, lane: 0, hold: 8}];
    const events = [
      {type: 'down', lane: 0, time: 60}, // good 头（42<60<=82）
      {type: 'up', lane: 0, time: 1000}, {type: 'down', lane: 0, time: 1050},
      {type: 'up', lane: 0, time: 2000},
    ];
    assert.equal(result(run(notes, events), 0), 'edge');
  },

  // 同局验收 A 轨：补按可抢短音，但再松使长音到不了尾；正确选择至少保住两个短音。
  acceptanceTrackA() {
    const notes = [
      {tick: 0, lane: 0, hold: 8}, // 长 0..2000
      {tick: 9, lane: 0},          // 短 2250（长音结束后，不重叠）
      {tick: 11, lane: 0},         // 短 2750
    ];
    const events = [
      {type: 'down', lane: 0, time: 0},
      {type: 'up', lane: 0, time: 1200},                 // 尾窗前松开
      {type: 'down', lane: 0, time: 1500},               // 本可补长音
      {type: 'up', lane: 0, time: 1700},                 // 又松开，长音再难守到尾
      {type: 'down', lane: 0, time: 2250},               // 改打短音1
      {type: 'up', lane: 0, time: 2268},
      {type: 'down', lane: 0, time: 2750},               // 短音2
      {type: 'up', lane: 0, time: 2768},
    ];
    const round = run(notes, events);
    assert.equal(result(round, 0), 'miss');       // 长音未能守到尾
    assert.ok(['perfect', 'good', 'edge'].includes(result(round, 1)));
    assert.ok(['perfect', 'good', 'edge'].includes(result(round, 2)));
    assert.equal(hits(round), 2);                 // 至少保住两个短音
  },

  // 同局验收 B 轨：本来能救回的长音中途短暂失联，恢复时仍按住。
  acceptanceTrackB() {
    const notes = [
      {tick: 0, lane: 1, hold: 8}, // 长 0..2000
      {tick: 10, lane: 1},         // 短 2500
    ];
    const blackouts = [{lane: 1, from: 900, to: 1100}];
    const recovery = [{lane: 1, time: 1100, held: [1]}]; // 恢复时仍按住
    const events = [
      {type: 'down', lane: 1, time: 0},
      // 900..1100 失联，无边沿；恢复时仍按住，不算头部/补按
      {type: 'up', lane: 1, time: 2000},
      {type: 'down', lane: 1, time: 2500}, // 恢复后第一次真实按压，正常计分
      {type: 'up', lane: 1, time: 2518},
    ];
    const round = run(notes, events, {blackouts, recovery});
    assert.equal(result(round, 0), 'unverifiable'); // 跨过未知区间
    assert.ok(['perfect', 'good', 'edge'].includes(result(round, 1)));
    const score = practiceScore(round);
    assert.equal(score.unverifiable, 1);
    assert.equal(score.miss, 0);
    assert.equal(score.accuracy, 1); // 无法核验剔除后只剩命中的短音
  },

  // 短音整个命中窗都在失联内 → 无法核验，分母排除。
  shortFullyBlackedOut() {
    const notes = [{tick: 8, lane: 2}]; // start 2000，窗 1880..2120
    const blackouts = [{lane: 2, from: 1800, to: 2200}];
    const round = run(notes, [], {blackouts});
    assert.equal(result(round, 0), 'unverifiable');
    assert.equal(practiceScore(round).accuracy, 0);
  },

  // 失联只盖住命中窗中间，仍有可采信窗口且无按键 → 漏拍（区分无法核验与漏击）。
  shortPartiallyBlackedOutIsMiss() {
    const notes = [{tick: 8, lane: 2}];
    const blackouts = [{lane: 2, from: 1950, to: 2050}];
    assert.equal(result(run(notes, [], {blackouts}), 0), 'miss');
  },

  // 伪造：失联区间内出现按键边沿 → 拒绝。
  rejectForgedEdge() {
    const notes = [{tick: 0, lane: 0, hold: 8}];
    const blackouts = [{lane: 0, from: 900, to: 1100}];
    const events = [
      {type: 'down', lane: 0, time: 0},
      {type: 'up', lane: 0, time: 1000}, // 伪造的失联中断开
      {type: 'down', lane: 0, time: 2000},
    ];
    assert.throws(() => run(notes, events, {blackouts}), /不可采信/);
  },

  // 已结算的音不追改：窗口耗尽判漏拍后，晚到的按键只算误击。
  settledNotRevised() {
    const notes = [{tick: 8, lane: 0}]; // 2000，窗到 2120
    const events = [
      {type: 'down', lane: 0, time: 2400},
      {type: 'up', lane: 0, time: 2418},
    ];
    const round = run(notes, events);
    assert.equal(result(round, 0), 'miss');
    assert.equal(round.strays, 1);
  },

  // 旧回放 version 1 沿用原判：早松在旧模式是漏拍，练习模式同数据可救回。
  legacyReplayUnchanged() {
    const notes = [{tick: 0, lane: 0, hold: 8}];
    const events = [
      {type: 'down', lane: 0, time: 0},
      {type: 'up', lane: 0, time: 1600}, // 旧模式早于 end-95=1905 → miss
      {type: 'down', lane: 0, time: 1650},
      {type: 'up', lane: 0, time: 2000},
    ];
    assert.equal(replay({version: 1, chart: {tempo, notes}, events}).judgments[0].result, 'miss');
    assert.equal(result(run(notes, events), 0), 'good');
  },

  // 择优：实体按下不能两用；回溯选出保音符数最多的全局方案。
  optimizationPrefersMoreNotes() {
    const notes = [
      {tick: 0, lane: 0, hold: 12}, // 长 0..3000
      {tick: 13, lane: 0},          // 短 3250（长音结束后）
    ];
    const events = [
      {type: 'down', lane: 0, time: 0},
      {type: 'up', lane: 0, time: 2400},
      {type: 'down', lane: 0, time: 2450}, // 补长音（断口50）或贴近短音，二选一
      {type: 'up', lane: 0, time: 2468},
      {type: 'down', lane: 0, time: 3250},
      {type: 'up', lane: 0, time: 3268},
    ];
    const round = run(notes, events);
    assert.ok(hits(round) >= 1 && hits(round) <= 2);
  },

  // 恢复时仍按住的键不能算补按：恢复后必须有一次真实按压才能重新计分。
  recoveryHeldKeyIsNotARescue() {
    const notes = [
      {tick: 0, lane: 1, hold: 8}, // 长 0..2000，失联时在途 → 无法核验
      {tick: 9, lane: 1},          // 短 2250
    ];
    const blackouts = [{lane: 1, from: 1500, to: 1700}];
    const recovery = [{lane: 1, time: 1700, held: [1]}]; // 声称恢复时仍按住
    const events = [
      {type: 'down', lane: 1, time: 0},
      // 1500..1700 失联；恢复快照不产生 down
      {type: 'up', lane: 1, time: 2000}, // 这是真实 up，但长音已无法核验
    ];
    const round = run(notes, events, {blackouts, recovery});
    assert.equal(result(round, 0), 'unverifiable');
    // 短音没有任何真实按压（恢复按住不算），且其窗口不在失联内 → 漏拍而非无法核验
    assert.equal(result(round, 1), 'miss');
  },

  // 同一局两轨联合验收：A 轨保两短音，B 轨失联无法核验 + 恢复后真实按压计分。
  twoLaneSameRound() {
    const rawNotes = [
      {tick: 0, lane: 0, hold: 8}, {tick: 9, lane: 0}, {tick: 11, lane: 0},
      {tick: 0, lane: 1, hold: 8}, {tick: 9, lane: 1},
    ];
    const chart = compileChart({tempo, notes: rawNotes});
    // compileChart 按 tick 排序重排 id，用 lane+tick 反查真实 id。
    const idOf = (lane, tick) => chart.notes.find(n => n.lane === lane && n.tick === tick).id;
    const blackouts = [{lane: 1, from: 900, to: 1100}];
    const recovery = [{lane: 1, time: 1100, held: [1]}];
    const events = [
      // A 轨（lane 0）：长音两次松开后无法守到尾，保住两个短音
      {type: 'down', lane: 0, time: 0}, {type: 'up', lane: 0, time: 1200},
      {type: 'down', lane: 0, time: 1500}, {type: 'up', lane: 0, time: 1700},
      {type: 'down', lane: 0, time: 2250}, {type: 'up', lane: 0, time: 2268},
      {type: 'down', lane: 0, time: 2750}, {type: 'up', lane: 0, time: 2768},
      // B 轨（lane 1）：长音在途失联 → 无法核验；恢复后真实按压打中短音
      {type: 'down', lane: 1, time: 0},
      {type: 'up', lane: 1, time: 2000},
      {type: 'down', lane: 1, time: 2250}, {type: 'up', lane: 1, time: 2268},
    ].sort((a, b) => a.time - b.time);
    const round = run(rawNotes, events, {blackouts, recovery});
    assert.equal(result(round, idOf(0, 0)), 'miss');          // A 轨长音未守到尾
    assert.ok(isHit(result(round, idOf(0, 9))));              // A 轨短音1
    assert.ok(isHit(result(round, idOf(0, 11))));             // A 轨短音2
    assert.equal(result(round, idOf(1, 0)), 'unverifiable');  // B 轨长音跨过失联
    assert.ok(isHit(result(round, idOf(1, 9))));              // B 轨恢复后真实按压
    const score = practiceScore(round);
    assert.equal(score.unverifiable, 1);
    assert.equal(score.miss, 1);
    assert.equal(score.perfect + score.good + score.edge, 3);
    // 5 个音，1 个无法核验被剔除 → 分母 4；命中 3 个 perfect（300 分），准确率 300/400。
    assert.equal(score.accuracy, 0.75);
  },

  // 恢复报告不对应任何失联恢复边界 → 拒绝。
  rejectOrphanRecovery() {
    const notes = [{tick: 0, lane: 0, hold: 8}];
    const recovery = [{lane: 0, time: 1100, held: []}]; // 没有对应 blackout
    assert.throws(() => run(notes, [], {recovery}), /失联恢复/);
  },

  // 失联区间非法（to < from）→ 拒绝。
  rejectInvalidBlackout() {
    const notes = [{tick: 0, lane: 0, hold: 8}];
    assert.throws(() => run(notes, [], {blackouts: [{lane: 0, from: 1200, to: 900}]}), /失联/);
  },

  // 无法核验只断一次连段：即便该长音跨越区间、后续又有真实边沿，连段不重复扣。
  unverifiableBreaksComboOnce() {
    const notes = [
      {tick: 0, lane: 2, hold: 8}, // 长 0..2000
      {tick: 9, lane: 2},          // 短 2250，失联后真实命中
    ];
    const blackouts = [{lane: 2, from: 900, to: 1100}];
    const events = [
      {type: 'down', lane: 2, time: 0},
      {type: 'up', lane: 2, time: 2000},
      {type: 'down', lane: 2, time: 2250}, {type: 'up', lane: 2, time: 2268},
    ];
    const round = run(notes, events, {blackouts});
    assert.equal(result(round, 0), 'unverifiable');
    assert.ok(isHit(result(round, 1)));
    // 无法核验后短音重新起连，best 至少为 1，且无法核验音本身不重复扣连段。
    assert.equal(round.best, 1);
    assert.equal(round.combo, 1);
  },
};

function isHit(result) { return ['perfect', 'good', 'edge'].includes(result); }

const keys = process.argv[2] ? [process.argv[2]] : Object.keys(scenarios);
for (const key of keys) {
  if (!Object.hasOwn(scenarios, key)) throw Error(`未知的救回检查 ${key}`);
  scenarios[key]();
  console.log(`${key} 通过`);
}
