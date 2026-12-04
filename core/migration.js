import {grade, releaseGrace} from './windows.js';
import {newRound, applyStrike} from './round.js';
import {advance} from './advance.js';
import {lanes} from './lanes.js';

const keyName = lane => `${lanes[lane]} 键（轨道 ${lane}）`;

const SCORE_POINTS = {perfect: 100, good: 70, edge: 30, miss: 0};

export function traceKeyLifecycles(events) {
  const open = Array.from({length: 4}, () => null);
  const presses = [];
  const orphanUps = [];
  const duplicateDowns = [];
  (Array.isArray(events) ? events : []).forEach((event, index) => {
    if (!event || !Number.isInteger(event.lane) || event.lane < 0 || event.lane > 3) return;
    if (event.type === 'down') {
      if (open[event.lane]) {
        duplicateDowns.push({index, lane: event.lane, time: event.time, openDownIndex: open[event.lane].downIndex});
        return;
      }
      const press = {lane: event.lane, downIndex: index, downTime: event.time, upIndex: null, upTime: null};
      open[event.lane] = press;
      presses.push(press);
    } else if (event.type === 'up') {
      const press = open[event.lane];
      if (press) {
        press.upIndex = index;
        press.upTime = event.time;
        open[event.lane] = null;
      } else {
        orphanUps.push({index, lane: event.lane, time: event.time});
      }
    }
  });
  return {presses, orphanUps, duplicateDowns, unclosed: open.filter(Boolean).map(press => ({...press}))};
}

export function scoreJudgmentIds(chart, judgments, ids) {
  const wanted = new Set(ids);
  const counts = {perfect: 0, good: 0, edge: 0, miss: 0};
  let total = 0;
  let combo = 0;
  let best = 0;
  for (const note of chart.notes) {
    if (!wanted.has(note.id)) continue;
    const result = judgments[note.id]?.result;
    if (!Object.hasOwn(SCORE_POINTS, result)) continue;
    counts[result]++;
    total += SCORE_POINTS[result];
    if (result === 'miss') combo = 0;
    else {
      combo++;
      best = Math.max(best, combo);
    }
  }
  const count = ids.length;
  return {count, ...counts, total, accuracy: count ? total / (count * 100) : 0, best};
}

export function plainJudgment(judgment) {
  if (!judgment) return null;
  return {
    result: judgment.result ?? null,
    offsetMs: judgment.offset ?? null,
    downTimeMs: judgment.downTime ?? null,
    upTimeMs: judgment.upTime ?? null,
    downEventIndex: judgment.downEventIndex ?? null,
    upEventIndex: judgment.upEventIndex ?? null,
    tailCompletion: judgment.tailCompletion ?? null,
    missReason: judgment.missReason ?? null,
  };
}

function evaluatePreservedTrial(note, deltas) {
  if (deltas.headMs === null || deltas.headMs === undefined) {
    return {result: 'miss', headResult: null, offsetMs: null, tailOffsetMs: deltas.upMs ?? null,
      reason: 'no-migrated-down'};
  }
  const headResult = grade(deltas.headMs);
  if (note.hold > 0 && deltas.upBasis === 'long-tail' && deltas.upMs !== null && deltas.upMs !== undefined) {
    const upTime = note.end + deltas.upMs;
    const completed = upTime >= note.end - releaseGrace;
    return {
      result: completed ? headResult : 'miss',
      headResult,
      offsetMs: deltas.headMs,
      tailOffsetMs: deltas.upMs,
      tailCompleted: completed,
    };
  }
  return {
    result: headResult,
    headResult,
    offsetMs: deltas.headMs,
    tailOffsetMs: deltas.upBasis === 'short-head' ? deltas.upMs : null,
    tailCompletion: note.hold > 0 ? 'timeout' : null,
  };
}

function eventSummary(event) {
  return {
    id: event.id,
    pairId: event.pairId,
    role: event.role,
    lane: event.lane,
    timeMs: event.time,
    sourceEventIndex: event.sourceEventIndex,
    signedDeltaMs: event.signedDeltaMs,
  };
}

export function runMigratedStream(chart, events) {
  const round = newRound(chart);
  const ordered = [...events].sort((a, b) => a.time - b.time || a.sequence - b.sequence);
  ordered.forEach((event, index) => applyStrike(round, event, index));
  advance(round, Math.max(chart.end + 500, round.time));
  return round;
}

export function buildMigration(matches, {oldRound, oldEvents, newChart}) {
  const lifecycles = traceKeyLifecycles(oldEvents);
  const lifecycleByDown = new Map(lifecycles.presses.map(press => [press.downIndex, press]));
  const pairs = [];
  const allEvents = [];
  const conflicts = [];
  const sourceClaims = new Map();
  let sequence = 0;

  const claimSource = (sourceIndex, claim) => {
    if (sourceIndex === null || sourceIndex === undefined) return;
    const existing = sourceClaims.get(sourceIndex);
    if (existing && (existing.pairId !== claim.pairId || existing.role !== claim.role)) {
      conflicts.push({
        type: 'shared-source-event',
        severity: 'blocking',
        message: `原始事件 #${sourceIndex} 被两个键位映射声明；已保持一对一，未让一个实键服务两个音。`,
        sourceEventIndex: sourceIndex,
        claims: [existing, claim],
      });
    } else {
      sourceClaims.set(sourceIndex, claim);
    }
  };

  for (const match of matches) {
    const {oldNote, newNote, candidate, segmentIndex} = match;
    const pairId = `R${String(pairs.length + 1).padStart(3, '0')}`;
    const oldJudgment = oldRound.judgments[oldNote.id] ?? null;
    const pair = {
      id: pairId,
      segmentIndex,
      lane: oldNote.lane,
      oldId: oldNote.id,
      newId: newNote.id,
      oldTick: oldNote.tick,
      newTick: newNote.tick,
      oldHold: oldNote.hold,
      newHold: newNote.hold,
      oldStartMs: oldNote.start,
      newStartMs: newNote.start,
      oldEndMs: oldNote.end,
      newEndMs: newNote.end,
      alignment: {
        headErrorTicks: candidate.headError,
        oldRelativeTicks: candidate.oldRelative,
        newRelativeTicks: candidate.newRelative,
        tailErrorTicks: candidate.tailError,
        mappedOldTailTick: candidate.mappedOldTail,
        tailRequired: candidate.tailRequired,
        oldCrossesSegment: candidate.oldCrosses,
        newCrossesSegment: candidate.newCrosses,
        costTicks: RationalNumber(candidate.cost),
      },
      oldJudgment: plainJudgment(oldJudgment),
      deltas: {headMs: null, upMs: null, upBasis: null},
      events: [],
      preservedTrial: null,
      streamJudgment: null,
      review: false,
      reviewReasons: [],
    };

    let downIndex = Number.isInteger(oldJudgment?.downEventIndex) ? oldJudgment.downEventIndex : null;
    let downEvent = downIndex === null ? null : oldEvents[downIndex];
    if (!downEvent || downEvent.type !== 'down' || downEvent.lane !== oldNote.lane) {
      const lifecycle = lifecycles.presses.find(press =>
        press.lane === oldNote.lane && Math.abs(press.downTime - oldNote.start) < 1e-6);
      if (lifecycle) {
        downIndex = lifecycle.downIndex;
        downEvent = oldEvents[downIndex];
      }
    }

    if (downEvent && downEvent.type === 'down') {
      const headMs = downEvent.time - oldNote.start;
      pair.deltas.headMs = headMs;
      const event = {
        id: `${pairId}-down`,
        sequence: sequence++,
        time: newNote.start + headMs,
        lane: newNote.lane,
        type: 'down',
        pairId,
        role: 'head',
        sourceEventIndex: downIndex,
        signedDeltaMs: headMs,
      };
      pair.events.push(event);
      allEvents.push(event);
      claimSource(downIndex, {pairId, role: 'head', sourceEventIndex: downIndex});
    }

    const lifecycle = downIndex === null ? null : lifecycleByDown.get(downIndex) ?? null;
    let upIndex = null;
    let upEvent = null;
    if (oldNote.hold > 0) {
      if (Number.isInteger(oldJudgment?.upEventIndex)) upIndex = oldJudgment.upEventIndex;
      if (upIndex === null && lifecycle?.upIndex !== null && lifecycle?.upIndex !== undefined) upIndex = lifecycle.upIndex;
      const candidateUp = upIndex === null ? null : oldEvents[upIndex];
      if (candidateUp && candidateUp.type === 'up' && candidateUp.lane === oldNote.lane) upEvent = candidateUp;
      if (upEvent) {
        const tailMs = upEvent.time - oldNote.end;
        pair.deltas.upMs = tailMs;
        pair.deltas.upBasis = 'long-tail';
        const event = {
          id: `${pairId}-up`,
          sequence: sequence++,
          time: newNote.end + tailMs,
          lane: newNote.lane,
          type: 'up',
          pairId,
          role: 'long-tail',
          sourceEventIndex: upIndex,
          signedDeltaMs: tailMs,
        };
        pair.events.push(event);
        allEvents.push(event);
        claimSource(upIndex, {pairId, role: 'long-tail', sourceEventIndex: upIndex});
      }
    } else if (lifecycle?.upIndex !== null && lifecycle?.upIndex !== undefined) {
      upIndex = lifecycle.upIndex;
      const candidateUp = oldEvents[upIndex];
      if (candidateUp && candidateUp.type === 'up' && candidateUp.lane === oldNote.lane) {
        const liftMs = candidateUp.time - oldNote.start;
        pair.deltas.upMs = liftMs;
        pair.deltas.upBasis = 'short-head';
        const event = {
          id: `${pairId}-up`,
          sequence: sequence++,
          time: newNote.start + liftMs,
          lane: newNote.lane,
          type: 'up',
          pairId,
          role: 'short-lift',
          sourceEventIndex: upIndex,
          signedDeltaMs: liftMs,
        };
        pair.events.push(event);
        allEvents.push(event);
        claimSource(upIndex, {pairId, role: 'short-lift', sourceEventIndex: upIndex});
      }
    }

    if (pair.events.some(event => event.role === 'head') && !pair.events.some(event => event.type === 'up')) {
      pair.review = true;
      pair.reviewReasons.push('原始回放缺少可迁移的抬键记录');
      conflicts.push({
        type: 'missing-key-up',
        severity: 'review',
        message: `${pairId} 只有原始击键、没有对应抬键；新谱试判按超时结算，需人工核对。`,
        pairId,
        lane,
      });
    }

    pair.preservedTrial = evaluatePreservedTrial(newNote, pair.deltas);
    pairs.push(pair);
  }

  const markPairReview = (pairId, reason) => {
    const pair = pairs.find(item => item.id === pairId);
    if (pair && !pair.reviewReasons.includes(reason)) {
      pair.review = true;
      pair.reviewReasons.push(reason);
    }
  };

  for (let lane = 0; lane < 4; lane++) {
    const laneEvents = allEvents
      .filter(event => event.lane === lane && Number.isInteger(event.sourceEventIndex))
      .sort((a, b) => a.sourceEventIndex - b.sourceEventIndex || a.sequence - b.sequence);
    for (let i = 1; i < laneEvents.length; i++) {
      const previous = laneEvents[i - 1];
      const current = laneEvents[i];
      if (current.time < previous.time - 1e-9) {
        const conflict = {
          type: 'transformed-order-inversion',
          severity: 'review',
          message: `${keyName(lane)}的迁移实键按原证据顺序排列后，新谱时间发生倒挂（事件 #${previous.sourceEventIndex} → #${current.sourceEventIndex}）。`,
          lane,
          previousEvent: eventSummary(previous),
          currentEvent: eventSummary(current),
        };
        conflicts.push(conflict);
        markPairReview(previous.pairId, '迁移实键顺序矛盾');
        markPairReview(current.pairId, '迁移实键顺序矛盾');
      }
    }

    const timeOrdered = allEvents
      .filter(event => event.lane === lane)
      .sort((a, b) => a.time - b.time || a.sequence - b.sequence);
    let held = false;
    let openPairId = null;
    for (const event of timeOrdered) {
      if (event.type === 'down') {
        if (held) {
          conflicts.push({
            type: 'duplicate-down-while-held',
            severity: 'review',
            message: `${keyName(lane)}在另一实键尚未抬起时出现迁移击键；常规状态机将忽略后一次击键，需人工核键。`,
            lane,
            pairId: event.pairId,
            openPairId,
            event: eventSummary(event),
          });
          markPairReview(event.pairId, '同一键状态内出现第二次击键');
        }
        held = true;
        openPairId = event.pairId;
      } else {
        if (!held) {
          conflicts.push({
            type: 'orphan-up',
            severity: 'review',
            message: `${keyName(lane)}的迁移抬键在时间序上先于有效击键；已保留证据并标待核。`,
            lane,
            pairId: event.pairId,
            event: eventSummary(event),
          });
          markPairReview(event.pairId, '抬键顺序矛盾');
        }
        held = false;
        openPairId = null;
      }
    }
  }

  const sortedEvents = [...allEvents].sort((a, b) => a.time - b.time || a.sequence - b.sequence);
  const streamRound = runMigratedStream(newChart, sortedEvents);
  const stableNewIds = pairs.map(pair => pair.newId);
  const streamScore = scoreJudgmentIds(newChart, streamRound.judgments, stableNewIds);
  const streamJudgments = {};
  for (const pair of pairs) {
    streamJudgments[pair.newId] = plainJudgment(streamRound.judgments[pair.newId]);
    pair.streamJudgment = streamJudgments[pair.newId];
    if (pair.preservedTrial.result && pair.streamJudgment?.result &&
        pair.preservedTrial.result !== pair.streamJudgment.result) {
      pair.review = true;
      const reason = `对应偏移试判为${pair.preservedTrial.result}，事件流常规判定为${pair.streamJudgment.result}`;
      if (!pair.reviewReasons.includes(reason)) pair.reviewReasons.push(reason);
      conflicts.push({
        type: 'judgment-stream-divergence',
        severity: 'review',
        message: `对应 ${pair.id} 的保留偏移判定与迁移事件流常规判定不一致。`,
        pairId: pair.id,
        lane: pair.lane,
        preservedResult: pair.preservedTrial.result,
        streamResult: pair.streamJudgment.result,
      });
    }
  }

  const preservedJudgments = Object.fromEntries(pairs.map(pair => [pair.newId, pair.preservedTrial]));
  const preservedScore = scoreJudgmentIds(newChart, preservedJudgments, stableNewIds);

  return {
    lifecycles,
    pairs,
    events: allEvents,
    sortedEvents,
    keyOwnership: [...sourceClaims.entries()].map(([sourceEventIndex, claim]) => ({
      sourceEventIndex: Number(sourceEventIndex),
      ...claim,
    })),
    conflicts,
    streamScore,
    streamJudgments,
    preservedScore,
    streamStrays: streamRound.strays,
  };
}

function RationalNumber(value) {
  return value?.n !== undefined ? Number(value.n) / Number(value.d) : value;
}
