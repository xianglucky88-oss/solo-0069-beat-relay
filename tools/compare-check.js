import assert from 'node:assert/strict';
import {createCompareInput} from '../core/compare-demo.js';
import {
  compareMigration,
  openComparisonEvidence,
  createComparisonEvidence,
  createMigratedReplay,
} from '../core/compare.js';
import {replay} from '../core/replay.js';
import {evaluateCandidate} from '../core/alignment.js';

export function checkCompare() {
  const input = createCompareInput();
  const report = compareMigration(input);

  assert.deepEqual(report.counts, {
    oldNotes: 8,
    newNotes: 9,
    anchorPairs: 4,
    optimalCorrespondences: 7,
    stableCorrespondences: 6,
    ambiguousOldNotes: 1,
    ambiguousNewNotes: 2,
    deletedNotes: 1,
    addedNotes: 1,
    outsideOldNotes: 0,
    outsideNewNotes: 0,
    conflicts: 3,
    reviewPairs: 1,
  });

  assert.equal(report.old.score.perfect, 7);
  assert.equal(report.old.score.miss, 1);
  assert.equal(report.old.score.strays, 1);
  assert.equal(report.scoreBridge.oldFullTotal, 700);
  assert.equal(report.scoreBridge.oldStableTotal, 500);
  assert.equal(report.scoreBridge.preservedTrialTotal, 500);
  assert.equal(report.scoreBridge.streamTrialScopedTotal, 600);

  assert.deepEqual(report.pairs.map(pair => [pair.oldId, pair.newId]),
    [[0, 0], [1, 1], [2, 2], [3, 3], [4, 4], [5, 5]]);
  const crossing = report.pairs.find(pair => pair.id === 'R003');
  assert.equal(crossing.alignment.tailRequired, true);
  assert.ok(Math.abs(crossing.alignment.tailErrorTicks) < 1e-9);
  const conflictPair = report.pairs.find(pair => pair.id === 'R005');
  assert.equal(conflictPair.review, true);
  assert.equal(conflictPair.deltas.headMs, 20);
  assert.equal(conflictPair.deltas.upMs, -900);
  assert.ok(Math.abs(conflictPair.events[1].time - (19 * 60000 / (220 * 4) - 900)) < 1e-9);
  assert.equal(conflictPair.preservedTrial.result, 'miss');
  assert.equal(conflictPair.streamJudgment.result, 'perfect');

  assert.deepEqual(report.ambiguities.old.map(item => item.noteId), [6]);
  assert.deepEqual(report.ambiguities.new.map(item => item.noteId).sort((a, b) => a - b), [6, 7]);
  assert.deepEqual(report.deletedNotes.map(note => note.id), [7]);
  assert.deepEqual(report.addedNotes.map(note => note.id), [8]);
  assert.ok(report.conflicts.some(c => c.type === 'transformed-order-inversion'));
  assert.ok(report.conflicts.some(c => c.type === 'orphan-up'));
  assert.ok(report.conflicts.some(c => c.type === 'judgment-stream-divergence'));
  assert.equal(new Set(report.keyOwnership.map(claim => claim.sourceEventIndex)).size, report.keyOwnership.length);
  assert.ok(report.keyOwnership.every(claim => claim.pairId && claim.role));

  // 报告必须能直接 JSON 序列化并作为证据重开。
  const serialized = JSON.stringify(createComparisonEvidence(input, report));
  const bundle = JSON.parse(serialized);
  const reopened = openComparisonEvidence(bundle).report;
  assert.deepEqual(reopened.counts, report.counts);
  assert.deepEqual(reopened.pairs.map(pair => pair.id), report.pairs.map(pair => pair.id));

  // 导出的迁移回放仍可走既有回放判定；未覆盖新音在完整回放中会结算，但对照报告已将其排除。
  const migratedReplay = createMigratedReplay(report, input.newChart);
  const migratedRound = replay(migratedReplay);
  assert.equal(migratedRound.chart.notes.length, 9);
  assert.equal(migratedReplay.events.length, 12);
  assert.ok(migratedReplay.events.every((event, index) => index === 0 || event.time >= migratedReplay.events[index - 1].time));

  // 同数量下必须选择头尾总误差更小的唯一最优边，并迁移该唯一归属。
  const cheapInput = {
    oldReplay: {
      version: 1,
      chart: {tempo: [{tick: 0, bpm: 120}], notes: [{tick: 0, lane: 0}]},
      events: [
        {time: 0, lane: 0, type: 'down'},
        {time: 18, lane: 0, type: 'up'},
      ],
    },
    newChart: {tempo: [{tick: 0, bpm: 120}], notes: [{tick: 0, lane: 0}, {tick: 1, lane: 0}]},
    anchors: [{oldTick: 0, newTick: 0}, {oldTick: 8, newTick: 8}],
  };
  const cheapReport = compareMigration(cheapInput);
  assert.equal(cheapReport.counts.optimalCorrespondences, 1);
  assert.equal(cheapReport.counts.stableCorrespondences, 1);
  assert.equal(cheapReport.pairs[0].newId, 0);
  assert.equal(cheapReport.addedNotes[0].id, 1);

  // 跨段尾比例误差超过 1 格时不得作为对应。
  const tailAnchors = [{oldTick: 0, newTick: 0}, {oldTick: 8, newTick: 8}, {oldTick: 16, newTick: 16}, {oldTick: 24, newTick: 24}];
  const tailSegment = {index: 1, oldStart: 8, oldEnd: 16, newStart: 8, newEnd: 16};
  const candidate = evaluateCandidate(
    {id: 0, tick: 9, lane: 0, hold: 8},
    {id: 0, tick: 9, lane: 0, hold: 10},
    tailSegment,
    tailAnchors,
  );
  assert.equal(candidate.tailRequired, true);
  assert.ok(candidate.tailError > 1);
  assert.equal(candidate.ok, false);
  assert.ok(candidate.reasons.includes('tail-error'));

  assert.throws(() => compareMigration({...input, anchors: [{oldTick: 8, newTick: 0}, {oldTick: 0, newTick: 8}]}),
    /严格成序/);
  console.log('compare 通过');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    checkCompare();
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
