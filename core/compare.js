import {replay} from './replay.js';
import {compileChart} from './chart.js';
import {score} from './score.js';
import {
  normalizeAnchors,
  segmentIndexAt,
  anchorCoverage,
} from './anchors.js';
import {alignGroup} from './alignment.js';
import {buildMigration, scoreJudgmentIds, plainJudgment} from './migration.js';
import {Rational} from './rational.js';

const EVIDENCE_KIND = 'beat-relay-comparison-evidence';
const EVIDENCE_SCHEMA = 1;

function candidateView(candidate) {
  return {
    headErrorTicks: candidate.headError,
    oldRelativeTicks: candidate.oldRelative,
    newRelativeTicks: candidate.newRelative,
    tailErrorTicks: candidate.tailError,
    mappedOldTailTick: candidate.mappedOldTail,
    tailRequired: candidate.tailRequired,
    oldCrossesSegment: candidate.oldCrosses,
    newCrossesSegment: candidate.newCrosses,
    costTicks: Rational.number(candidate.cost),
    reasons: candidate.reasons,
  };
}

export function compareMigration(input) {
  if (!input || !input.oldReplay || !input.newChart)
    throw Error('对照需要旧回放和当前谱。');
  if (input.oldReplay.version !== 1 || !Array.isArray(input.oldReplay.events))
    throw Error('旧回放文件无效：需要 version: 1 和 events。');

  // 旧成绩始终通过原谱与原始事件重新重演，不能用迁移结果替代。
  const oldRound = replay(input.oldReplay);
  const oldChart = oldRound.chart;
  const newChart = compileChart(input.newChart);
  const anchors = normalizeAnchors(input.anchors);
  const coverage = anchorCoverage(anchors, oldChart, newChart);

  const segments = anchors.slice(0, -1).map((anchor, index) => ({
    index,
    label: anchor.label,
    nextLabel: anchors[index + 1].label,
    oldStart: anchor.oldTick,
    oldEnd: anchors[index + 1].oldTick,
    newStart: anchor.newTick,
    newEnd: anchors[index + 1].newTick,
  }));

  const groups = new Map();
  const unassignedOld = [];
  const unassignedNew = [];
  const noteGroupKey = (segmentIndex, lane) => `${segmentIndex}:${lane}`;

  for (const note of oldChart.notes) {
    const segmentIndex = segmentIndexAt(anchors, 'old', note.tick);
    if (segmentIndex < 0) unassignedOld.push(note);
    else {
      const key = noteGroupKey(segmentIndex, note.lane);
      if (!groups.has(key)) groups.set(key, {segmentIndex, lane: note.lane, oldNotes: [], newNotes: []});
      groups.get(key).oldNotes.push(note);
    }
  }
  for (const note of newChart.notes) {
    const segmentIndex = segmentIndexAt(anchors, 'new', note.tick);
    if (segmentIndex < 0) unassignedNew.push(note);
    else {
      const key = noteGroupKey(segmentIndex, note.lane);
      if (!groups.has(key)) groups.set(key, {segmentIndex, lane: note.lane, oldNotes: [], newNotes: []});
      groups.get(key).newNotes.push(note);
    }
  }

  const oldNoteById = new Map(oldChart.notes.map(note => [note.id, note]));
  const newNoteById = new Map(newChart.notes.map(note => [note.id, note]));
  const groupViews = [];
  const stableMatches = [];
  const ambiguousOld = new Map();
  const ambiguousNew = new Map();
  let optimalCorrespondences = 0;

  const addAmbiguity = (map, noteId, info) => {
    if (!map.has(noteId)) map.set(noteId, {noteId, candidates: []});
    map.get(noteId).candidates.push(info);
  };

  for (const segment of segments) {
    for (let lane = 0; lane < 4; lane++) {
      const group = groups.get(noteGroupKey(segment.index, lane)) ??
        {segmentIndex: segment.index, lane, oldNotes: [], newNotes: []};
      const result = alignGroup({
        segmentIndex: segment.index,
        lane,
        oldNotes: group.oldNotes,
        newNotes: group.newNotes,
        segment,
        anchors,
      });
      optimalCorrespondences += result.bestCount;

      const viableViews = result.viableEdges.map(edge => ({
        oldId: edge.oldId,
        newId: edge.newId,
        mandatory: edge.mandatory,
        ...candidateView(edge.candidate),
      }));
      groupViews.push({
        segmentIndex: segment.index,
        segmentLabel: `${segment.label} → ${segment.nextLabel}`,
        lane,
        laneKey: ['D', 'F', 'J', 'K'][lane],
        oldCount: group.oldNotes.length,
        newCount: group.newNotes.length,
        optimalCount: result.bestCount,
        optimalCostTicks: result.bestCostTicks,
        viableEdges: viableViews,
        canonicalPairs: result.canonicalEdges,
      });

      for (const edge of result.viableEdges) {
        const view = candidateView(edge.candidate);
        if (edge.mandatory) {
          stableMatches.push({
            segmentIndex: segment.index,
            lane,
            oldNote: oldNoteById.get(edge.oldId),
            newNote: newNoteById.get(edge.newId),
            candidate: edge.candidate,
          });
        } else {
          const info = {
            segmentIndex: segment.index,
            lane,
            laneKey: ['D', 'F', 'J', 'K'][lane],
            counterpartId: edge.newId,
            counterpartTick: newNoteById.get(edge.newId)?.tick ?? null,
            ...view,
          };
          addAmbiguity(ambiguousOld, edge.oldId, info);
          addAmbiguity(ambiguousNew, edge.newId, {
            ...info,
            counterpartId: edge.oldId,
            counterpartTick: oldNoteById.get(edge.oldId)?.tick ?? null,
          });
        }
      }
    }
  }

  stableMatches.sort((a, b) =>
    a.segmentIndex - b.segmentIndex ||
    a.lane - b.lane ||
    a.oldNote.tick - b.oldNote.tick ||
    a.oldNote.id - b.oldNote.id);

  const migration = buildMigration(stableMatches, {
    oldRound,
    oldEvents: input.oldReplay.events,
    newChart,
  });

  const stableOldIds = new Set(migration.pairs.map(pair => pair.oldId));
  const stableNewIds = new Set(migration.pairs.map(pair => pair.newId));
  const ambiguousOldIds = new Set(ambiguousOld.keys());
  const ambiguousNewIds = new Set(ambiguousNew.keys());

  const oldScore = score(oldRound);
  const oldStableScore = scoreJudgmentIds(oldChart, oldRound.judgments, [...stableOldIds]);
  const oldUnstableIds = oldChart.notes.map(note => note.id).filter(id => !stableOldIds.has(id));
  const oldUnstableScore = scoreJudgmentIds(oldChart, oldRound.judgments, oldUnstableIds);

  const oldNotesView = oldChart.notes.map(note => {
    let status = 'deleted';
    if (stableOldIds.has(note.id)) status = 'stable-match';
    else if (ambiguousOldIds.has(note.id)) status = 'ambiguous';
    else if (unassignedOld.includes(note)) status = 'outside-alignment';
    return {
      id: note.id,
      lane: note.lane,
      laneKey: ['D', 'F', 'J', 'K'][note.lane],
      tick: note.tick,
      hold: note.hold,
      startMs: note.start,
      endMs: note.end,
      status,
      judgment: plainJudgment(oldRound.judgments[note.id]),
    };
  });

  const newNotesView = newChart.notes.map(note => {
    let status = 'added';
    if (stableNewIds.has(note.id)) status = 'stable-match';
    else if (ambiguousNewIds.has(note.id)) status = 'ambiguous';
    else if (unassignedNew.includes(note)) status = 'outside-alignment';
    const pair = migration.pairs.find(item => item.newId === note.id);
    return {
      id: note.id,
      lane: note.lane,
      laneKey: ['D', 'F', 'J', 'K'][note.lane],
      tick: note.tick,
      hold: note.hold,
      startMs: note.start,
      endMs: note.end,
      status,
      trialJudgment: pair?.preservedTrial ?? null,
      streamJudgment: pair?.streamJudgment ?? plainJudgment(migration.streamJudgments[note.id]),
    };
  });

  const pairs = migration.pairs.map(pair => {
    const oldResult = pair.oldJudgment?.result ?? 'miss';
    const preservedResult = pair.preservedTrial?.result ?? 'miss';
    const streamResult = pair.streamJudgment?.result ?? null;
    const chartChanges = [];
    if (pair.newTick !== pair.oldTick)
      chartChanges.push({kind: 'tick-position', message: `谱面拍位 ${pair.oldTick} → ${pair.newTick}`, old: pair.oldTick, next: pair.newTick});
    if (pair.alignment.headErrorTicks > 0)
      chartChanges.push({kind: 'relative-head', message: `段内相对音头相差 ${pair.alignment.headErrorTicks} 格（允许 ≤1）`, value: pair.alignment.headErrorTicks});
    if (Math.abs(pair.newStartMs - pair.oldStartMs) > 1e-9)
      chartChanges.push({kind: 'tempo-time', message: `实时起点 ${Math.round(pair.oldStartMs)} → ${Math.round(pair.newStartMs)} ms`, oldMs: pair.oldStartMs, nextMs: pair.newStartMs, deltaMs: pair.newStartMs - pair.oldStartMs});
    if (pair.newHold !== pair.oldHold)
      chartChanges.push({kind: 'hold-length', message: `长音时值 ${pair.oldHold} → ${pair.newHold} 拍（短/长类型一致）`, old: pair.oldHold, next: pair.newHold});
    if (pair.alignment.tailErrorTicks !== null && pair.alignment.tailErrorTicks > 1e-9)
      chartChanges.push({kind: 'tail-proportion', message: `跨段尾按比例映射后误差 ${pair.alignment.tailErrorTicks.toFixed(3)} 格`, value: pair.alignment.tailErrorTicks});
    if (pair.alignment.tailRequired && pair.alignment.tailErrorTicks <= 1)
      chartChanges.push({kind: 'cross-segment-tail', message: '跨段长音尾可由尾所在段比例解释'});

    const judgmentChanges = [];
    if (oldResult !== preservedResult)
      judgmentChanges.push({kind: 'preserved-result', old: oldResult, next: preservedResult, message: `保留毫秒差试判：${oldResult} → ${preservedResult}`});
    if (streamResult && oldResult !== streamResult)
      judgmentChanges.push({kind: 'stream-result', old: oldResult, next: streamResult, message: `迁移事件流常规判定：${oldResult} → ${streamResult}`});
    if (!judgmentChanges.length)
      judgmentChanges.push({kind: 'unchanged', message: '保留带符号毫秒差后，音头/长音尾判定与旧录一致'});

    return {...pair, chartChanges, judgmentChanges};
  });

  const deletedNotes = oldNotesView.filter(note => note.status === 'deleted');
  const addedNotes = newNotesView.filter(note => note.status === 'added');
  const outsideOld = oldNotesView.filter(note => note.status === 'outside-alignment');
  const outsideNew = newNotesView.filter(note => note.status === 'outside-alignment');
  const reviewPairs = pairs.filter(pair => pair.review);

  return {
    kind: 'beat-relay-comparison-report',
    anchors,
    coverageWarnings: coverage.warnings,
    segments: groupViews,
    counts: {
      oldNotes: oldChart.notes.length,
      newNotes: newChart.notes.length,
      anchorPairs: anchors.length,
      optimalCorrespondences,
      stableCorrespondences: pairs.length,
      ambiguousOldNotes: ambiguousOld.size,
      ambiguousNewNotes: ambiguousNew.size,
      deletedNotes: deletedNotes.length,
      addedNotes: addedNotes.length,
      outsideOldNotes: outsideOld.length,
      outsideNewNotes: outsideNew.length,
      conflicts: migration.conflicts.length,
      reviewPairs: reviewPairs.length,
    },
    old: {
      score: oldScore,
      eventCount: input.oldReplay.events.length,
      strayEvents: oldRound.strays,
    },
    scoreBridge: {
      oldFullTotal: oldScore.total,
      oldStableTotal: oldStableScore.total,
      oldUnstableTotal: oldUnstableScore.total,
      preservedTrialTotal: migration.preservedScore.total,
      streamTrialScopedTotal: migration.streamScore.total,
      stableCount: pairs.length,
      preservedScore: migration.preservedScore,
      streamScore: migration.streamScore,
    },
    trialPolicy: '仅对所有最优解中归属唯一的稳定对应迁移实键；旧乱按、已删音、歧义音和无旧录新增音不计为新谱真实漏击。',
    pairs,
    ambiguities: {
      old: [...ambiguousOld.values()],
      new: [...ambiguousNew.values()],
    },
    conflicts: migration.conflicts,
    reviewPairIds: reviewPairs.map(pair => pair.id),
    keyOwnership: migration.keyOwnership,
    streamStrays: migration.streamStrays,
    oldNotes: oldNotesView,
    newNotes: newNotesView,
    deletedNotes,
    addedNotes,
    outsideOld,
    outsideNew,
    migratedEvents: migration.sortedEvents,
  };
}

export function createComparisonEvidence(input, report = compareMigration(input)) {
  return {
    kind: EVIDENCE_KIND,
    schema: EVIDENCE_SCHEMA,
    exportedAt: new Date().toISOString(),
    oldReplay: input.oldReplay,
    newChart: input.newChart,
    anchors: report.anchors,
    report,
  };
}

export function openComparisonEvidence(bundle) {
  if (!bundle || bundle.kind !== EVIDENCE_KIND || bundle.schema !== EVIDENCE_SCHEMA)
    throw Error('不是有效的「错拍接力对照证据」文件。');
  if (!bundle.oldReplay || !bundle.newChart || !Array.isArray(bundle.anchors))
    throw Error('对照证据缺少旧回放、当前谱或锚点。');
  const report = compareMigration({
    oldReplay: bundle.oldReplay,
    newChart: bundle.newChart,
    anchors: bundle.anchors,
  });
  return {bundle, report};
}

export function createMigratedReplay(report, newChart) {
  return {
    version: 1,
    chart: newChart,
    events: report.migratedEvents.map(event => ({
      time: event.time,
      lane: event.lane,
      type: event.type,
    })),
    migration: {
      kind: 'beat-relay-key-migration',
      schema: 1,
      anchors: report.anchors,
      pairIds: report.pairs.map(pair => pair.id),
      reviewPairIds: report.reviewPairIds,
      conflicts: report.conflicts,
    },
  };
}

export {EVIDENCE_KIND};
