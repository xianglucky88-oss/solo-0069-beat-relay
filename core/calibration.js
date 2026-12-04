import {compileChart} from './chart.js';
import {newRound, applyStrike} from './round.js';
import {advance} from './advance.js';

export const CALIBRATION_VERSION = 1;
export const MIN_SUPPORTING_MEASUREMENTS = 5;
const MAX_ENUMERATED_VECTORS = 4096;

const finite = value => typeof value === 'number' && Number.isFinite(value);
const integer = value => typeof value === 'number' && Number.isInteger(value);
const idOf = value => String(value);

function asInteger(value, name) {
  if (!integer(value)) throw new Error(`${name} 必须是整毫秒。`);
  return value;
}

export function normalizeCorrectionRange(range) {
  if (!range || !integer(range.min) || !integer(range.max) || range.min > range.max)
    throw new Error('修正范围必须是 {min,max} 整数毫秒且 min≤max。');
  return {min: range.min, max: range.max};
}

export function normalizeMeasurementError(error) {
  if (!finite(error) || error < 0) throw new Error('单次测量误差上限必须是非负毫秒数。');
  return error;
}

export function normalizeTiers(inputTiers) {
  if (!Array.isArray(inputTiers) || inputTiers.length === 0 || inputTiers.length > 16)
    throw new Error('校准场需要 1–16 个谱速档。');
  const ids = new Set();
  return inputTiers.map((tier, index) => {
    if (!tier || !finite(tier.start) || !finite(tier.end) || tier.end <= tier.start)
      throw new Error(`第 ${index + 1} 档时间范围无效。`);
    const id = tier.id === undefined || tier.id === null ? `speed-${index}` : idOf(tier.id);
    if (ids.has(id)) throw new Error(`谱速档标识重复：${id}`);
    ids.add(id);
    return {
      id,
      index,
      label: tier.label ?? `第 ${index + 1} 档`,
      start: tier.start,
      end: tier.end,
      bpm: tier.bpm ?? null,
      tick: tier.tick ?? null,
      boundary: finite(tier.boundary) ? tier.boundary : tier.end,
      previousCorrection: integer(tier.previousCorrection) ? tier.previousCorrection : 0,
    };
  });
}

export function createTransitionZones(tiers, widthMs = 240) {
  if (!finite(widthMs) || widthMs <= 0) throw new Error('过渡区宽度必须为正数。');
  return tiers.slice(0, -1).map((tier, index) => {
    const boundary = tier.boundary;
    return {
      id: `transition-${index}`,
      fromTierId: tier.id,
      toTierId: tiers[index + 1].id,
      start: boundary - widthMs / 2,
      end: boundary + widthMs / 2,
      marked: false,
    };
  });
}

export function normalizeTransitionZones(tiers, zones, options = {}) {
  const normalized = [];
  const pairIds = new Set();
  const source = Array.isArray(zones) ? zones : [];
  for (const zone of source) {
    if (!zone || !finite(zone.start) || !finite(zone.end) || zone.end <= zone.start)
      throw new Error('过渡区时间范围无效。');
    const fromIndex = tiers.findIndex(t => t.id === idOf(zone.fromTierId));
    const toIndex = tiers.findIndex(t => t.id === idOf(zone.toTierId));
    if (fromIndex < 0 || toIndex < 0 || toIndex !== fromIndex + 1)
      throw new Error('过渡区必须连接相邻谱速档。');
    const pair = `${fromIndex}:${toIndex}`;
    if (pairIds.has(pair)) throw new Error(`相邻档 ${tiers[fromIndex].label} 存在多个过渡区。`);
    pairIds.add(pair);
    normalized.push({
      id: zone.id ?? `transition-${fromIndex}`,
      fromTierId: tiers[fromIndex].id,
      toTierId: tiers[toIndex].id,
      fromIndex,
      toIndex,
      start: zone.start,
      end: zone.end,
      marked: zone.marked !== false,
    });
  }
  if (options.autoTransition !== false) {
    const defaultWidth = finite(options.defaultTransitionMs) ? options.defaultTransitionMs : 240;
    for (let i = 0; i < tiers.length - 1; i++) {
      const pair = `${i}:${i + 1}`;
      if (pairIds.has(pair)) continue;
      const boundary = tiers[i].boundary;
      normalized.push({
        id: `auto-transition-${i}`,
        fromTierId: tiers[i].id,
        toTierId: tiers[i + 1].id,
        fromIndex: i,
        toIndex: i + 1,
        start: boundary - defaultWidth / 2,
        end: boundary + defaultWidth / 2,
        marked: false,
      });
    }
  }
  normalized.sort((a, b) => a.start - b.start);
  return normalized;
}

export function createCalibrationTiersFromChart(chart, options = {}) {
  const compiled = chart?.tempo && Array.isArray(chart.notes) ? chart : compileChart(chart);
  const previous = options.previousCorrections ?? [];
  return compiled.tempo.map((segment, index) => {
    const end = index + 1 < compiled.tempo.length ? compiled.tempo[index + 1].elapsed : compiled.end;
    return {
      id: `tempo-${index}`,
      index,
      label: `${segment.bpm} BPM 档`,
      bpm: segment.bpm,
      tick: segment.tick,
      start: segment.elapsed,
      end,
      boundary: end,
      previousCorrection: integer(previous[index]) ? previous[index] : 0,
    };
  });
}

export function createCalibrationPrompts(tiers, options = {}) {
  const radius = finite(options.windowRadius) ? options.windowRadius : 60;
  const count = integer(options.promptsPerTier) ? options.promptsPerTier : 7;
  if (radius < 0 || count < 7) throw new Error('每档至少需要七个提示。');
  const laneSequence = Array.isArray(options.laneSequence) ? options.laneSequence : [0, 1, 2, 3, 0, 1, 2, 3];
  const prompts = [];
  for (const tier of tiers) {
    const sampleStart = finite(tier.sampleStart) ? tier.sampleStart : tier.start;
    const sampleEnd = finite(tier.sampleEnd) ? tier.sampleEnd : tier.end;
    const minimumStep = 2 * radius + 1;
    const available = sampleEnd - sampleStart;
    if (available < 2 * radius + (count - 1) * minimumStep)
      throw new Error(`${tier.label} 的时间不足以安排 ${count} 个互不重叠窗口。`);
    const step = Math.max(minimumStep, (available - 2 * radius) / (count - 1));
    for (let i = 0; i < count; i++) {
      const at = sampleStart + radius + i * step;
      prompts.push({
        id: options.idPrefix ? `${options.idPrefix}:${tier.id}:${i}` : `${tier.id}:prompt-${i}`,
        tierId: tier.id,
        index: i,
        lane: laneSequence[i % laneSequence.length],
        at,
        windowStart: at - radius,
        windowEnd: at + radius,
      });
    }
  }
  return prompts;
}

export function normalizePrompts(prompts, tiers) {
  if (!Array.isArray(prompts) || prompts.length < tiers.length * 7)
    throw new Error('每个谱速档至少要有七个击键提示。');
  const tierMap = new Map(tiers.map(t => [t.id, t]));
  const byTier = new Map(tiers.map(t => [t.id, []]));
  const ids = new Set();
  const normalized = prompts.map((prompt, index) => {
    if (!prompt || !tierMap.has(idOf(prompt.tierId))) throw new Error(`提示 ${index + 1} 的谱速档无效。`);
    if (!integer(prompt.lane) || prompt.lane < 0 || prompt.lane > 3) throw new Error(`提示 ${prompt.id ?? index} 的指定轨道无效。`);
    if (!finite(prompt.at) || !finite(prompt.windowStart) || !finite(prompt.windowEnd) ||
        prompt.windowStart > prompt.at || prompt.at > prompt.windowEnd || prompt.windowStart >= prompt.windowEnd)
      throw new Error(`提示 ${prompt.id ?? index} 的判定窗口无效。`);
    const id = prompt.id === undefined || prompt.id === null ? `prompt-${index}` : idOf(prompt.id);
    if (ids.has(id)) throw new Error(`提示标识重复：${id}`);
    ids.add(id);
    const normalizedPrompt = {...prompt, id, tierId: idOf(prompt.tierId)};
    byTier.get(normalizedPrompt.tierId).push(normalizedPrompt);
    return normalizedPrompt;
  });
  for (const tier of tiers) {
    const list = byTier.get(tier.id).sort((a, b) => a.windowStart - b.windowStart || a.windowEnd - b.windowEnd);
    if (list.length < 7) throw new Error(`${tier.label} 至少需要七个提示窗口。`);
    for (let i = 1; i < list.length; i++) {
      if (list[i - 1].windowEnd > list[i].windowStart)
        throw new Error(`${tier.label} 的提示判定窗口互相重叠。`);
    }
  }
  return normalized;
}

function pressKeyOf(observation) {
  if (typeof observation.pressKey === 'string' && observation.pressKey.length > 0) return observation.pressKey;
  if (observation.pressId !== undefined && observation.pressId !== null) return `press:${idOf(observation.pressId)}`;
  if (observation.key !== undefined && observation.key !== null) return `key:${idOf(observation.key)}`;
  return `fingerprint:${observation.lane}:${observation.at}`;
}

export function normalizeObservations(observations, prompts) {
  if (!Array.isArray(observations)) throw new Error('校准测量必须是数组。');
  const promptMap = new Map(prompts.map(p => [p.id, p]));
  const seenObservationIds = new Set();
  return observations.map((raw, index) => {
    if (!raw) throw new Error(`第 ${index + 1} 条校准测量无效。`);
    const id = raw.id === undefined || raw.id === null ? `observation-${index}` : idOf(raw.id);
    if (seenObservationIds.has(id)) throw new Error(`校准测量标识重复：${id}`);
    seenObservationIds.add(id);
    const prompt = promptMap.get(idOf(raw.promptId));
    if (!prompt) return {id, raw, valid: false, invalidReason: 'unknown-prompt'};
    const at = finite(raw.at) ? raw.at : finite(raw.pressAt) ? raw.pressAt : raw.physicalTime;
    const lane = integer(raw.lane) ? raw.lane : prompt.lane;
    const pressKey = pressKeyOf(raw);
    const markedMispress = raw.mispress === true || raw.rejected === true || raw.accepted === false;
    let valid = true;
    let invalidReason = null;
    if (markedMispress) { valid = false; invalidReason = 'marked-mispress'; }
    else if (!integer(lane) || lane < 0 || lane > 3 || lane !== prompt.lane) { valid = false; invalidReason = 'wrong-lane'; }
    else if (!finite(at)) { valid = false; invalidReason = 'missing-time'; }
    else if (at < prompt.windowStart || at > prompt.windowEnd) { valid = false; invalidReason = 'outside-window'; }
    return {
      id,
      observationId: id,
      promptId: prompt.id,
      tierId: prompt.tierId,
      lane,
      at,
      pressKey,
      q: finite(at) ? prompt.at - at : null,
      physicalAt: finite(raw.physicalAt) ? raw.physicalAt : (finite(raw.wallTime) ? raw.wallTime : null),
      valid,
      invalidReason,
      note: raw.note ?? null,
      source: raw.source ?? null,
    };
  });
}

export function mappingIntervalViolations(tiers, zones, corrections) {
  const violations = [];
  for (const zone of zones) {
    const from = tiers[zone.fromIndex];
    const to = tiers[zone.toIndex];
    const cFrom = corrections[zone.fromIndex] ?? from.correction ?? 0;
    const cTo = corrections[zone.toIndex] ?? to.correction ?? 0;
    const width = zone.end - zone.start;
    const delta = cTo - cFrom;
    const requiredWidth = Math.max(0, -2 * delta);
    if (width + 2 * delta < 0) {
      violations.push({
        type: 'interval-retention',
        zoneId: zone.id,
        fromTierId: from.id,
        toTierId: to.id,
        width,
        correctionDelta: delta,
        requiredWidth,
        retainedSlope: 1 + delta / width,
      });
    }
  }
  return violations;
}

export function validateTimeMapping(plan) {
  const tiers = normalizeTiers(plan.tiers);
  const zones = normalizeTransitionZones(tiers, plan.transitionZones ?? [], {autoTransition: false});
  const corrections = tiers.map(t => integer(t.correction) ? t.correction : 0);
  return mappingIntervalViolations(tiers, zones, corrections);
}

export function calibrateTime(plan, time) {
  if (!finite(time)) throw new Error('待修正时间必须是有限数。');
  const tiers = plan.tiers;
  const zones = plan.transitionZones ?? [];
  for (const zone of zones) {
    if (time < zone.start || time > zone.end) continue;
    const fromIndex = zone.fromIndex ?? tiers.findIndex(t => t.id === idOf(zone.fromTierId));
    const toIndex = zone.toIndex ?? tiers.findIndex(t => t.id === idOf(zone.toTierId));
    const from = tiers[fromIndex];
    const to = tiers[toIndex];
    if (!from || !to) throw new Error('过渡区引用了不存在的谱速档。');
    const span = zone.end - zone.start;
    const u = span === 0 ? 0 : (time - zone.start) / span;
    const correction = from.correction + (to.correction - from.correction) * u;
    return time + correction;
  }
  let tier = tiers.find(t => time >= t.start && time <= t.end);
  if (!tier) tier = time < tiers[0].start ? tiers[0] : tiers[tiers.length - 1];
  return time + tier.correction;
}

export function checkIntervalRetention(plan, firstTime, secondTime) {
  if (!finite(firstTime) || !finite(secondTime) || firstTime >= secondTime)
    throw new Error('需要两个不同且递增的物理时刻。');
  const correctedFirst = calibrateTime(plan, firstTime);
  const correctedSecond = calibrateTime(plan, secondTime);
  return {
    firstTime, secondTime,
    correctedFirst, correctedSecond,
    originalInterval: secondTime - firstTime,
    correctedInterval: correctedSecond - correctedFirst,
    ratio: (correctedSecond - correctedFirst) / (secondTime - firstTime),
    ordered: correctedSecond > correctedFirst,
    retainsHalf: correctedSecond - correctedFirst >= (secondTime - firstTime) / 2,
  };
}

function matchEvidence(prompts, edges, correction, error) {
  const tierPromptIds = new Set(prompts.map(p => p.id));
  const usable = edges.filter(e => tierPromptIds.has(e.promptId) && Math.abs(correction - e.q) <= error);
  const pressKeys = [...new Set(usable.map(e => e.pressKey))];
  const pressIndex = new Map(pressKeys.map((key, index) => [key, index]));
  const adjacency = prompts.map(prompt => usable
    .filter(e => e.promptId === prompt.id)
    .map(edge => ({r: pressIndex.get(edge.pressKey), edge})));
  const matchedPrompt = Array(pressKeys.length).fill(-1);
  const matchedEdge = Array(pressKeys.length).fill(null);
  function augment(promptIndex, seen) {
    for (const candidate of adjacency[promptIndex]) {
      if (seen.has(candidate.r)) continue;
      seen.add(candidate.r);
      if (matchedPrompt[candidate.r] === -1 || augment(matchedPrompt[candidate.r], seen)) {
        matchedPrompt[candidate.r] = promptIndex;
        matchedEdge[candidate.r] = candidate.edge;
        return true;
      }
    }
    return false;
  }
  for (let i = 0; i < prompts.length; i++) augment(i, new Set());
  const assignments = [];
  for (let r = 0; r < pressKeys.length; r++) {
    if (matchedPrompt[r] === -1) continue;
    const edge = matchedEdge[r];
    assignments.push({
      promptId: edge.promptId,
      tierId: edge.tierId,
      observationId: edge.id,
      pressId: edge.pressKey.replace(/^press:/, ''),
      pressKey: edge.pressKey,
      lane: edge.lane,
      physicalTime: edge.at,
      promptTime: prompts[matchedPrompt[r]].at,
      impliedCorrection: edge.q,
      correction,
      residual: edge.q - correction,
    });
  }
  return {count: assignments.length, assignments};
}

function scoreTier(tier, prompts, edges, range, error) {
  const tierPrompts = prompts.filter(p => p.tierId === tier.id);
  const tierEdges = edges.filter(e => e.tierId === tier.id && e.valid);
  const scores = new Map();
  const matches = new Map();
  for (let c = range.min; c <= range.max; c++) {
    const result = matchEvidence(tierPrompts, tierEdges, c, error);
    scores.set(c, result.count);
    matches.set(c, result);
  }
  return {scores, matches, prompts: tierPrompts, edges: tierEdges};
}

function compareOptimal(a, b) {
  if (a.accepted !== b.accepted) return b.accepted - a.accepted;
  return a.distance - b.distance;
}

function lexSmallestVector(vectors) {
  return [...vectors].sort((a, b) => {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
    return 0;
  })[0];
}

export function runTrialJudgment(chartInput, events, plan) {
  const chart = chartInput?.tempo && Array.isArray(chartInput.notes) ? chartInput : compileChart(chartInput);
  if (!Array.isArray(events)) throw new Error('试打事件必须是数组。');
  const sortedEvents = [...events].sort((a, b) => (a.time ?? a.at ?? 0) - (b.time ?? b.at ?? 0));
  const round = newRound(chart);
  const downEvents = [];
  for (const event of sortedEvents) {
    const physicalTime = finite(event.time) ? event.time : event.at;
    const judgedTime = calibrateTime(plan, physicalTime);
    const judgedEvent = {...event, time: judgedTime};
    if (event.type === 'down') downEvents.push(event);
    applyStrike(round, judgedEvent);
  }
  advance(round, Math.max(chart.end + 500, round.time));
  const attributions = round.attributions.map(( attribution, index) => {
    const event = downEvents[index] ?? null;
    return {
      eventIndex: event ? sortedEvents.indexOf(event) : index,
      lane: attribution.lane,
      physicalTime: event ? (finite(event.time) ? event.time : event.at) : attribution.time,
      judgedTime: attribution.time,
      noteId: attribution.noteId,
      result: attribution.result ?? null,
    };
  });
  const judgments = chart.notes.map(note => {
    const judgment = round.judgments[note.id];
    return judgment ? {noteId: note.id, result: judgment.result, offset: judgment.offset} : null;
  });
  const signature = JSON.stringify({
    assignments: attributions.map(a => [a.lane, a.noteId, a.result]),
    judgments: judgments.map(j => j ? [j.noteId, j.result] : null),
  });
  return {round, attributions, judgments, signature};
}

function trialDisputeDetails(evaluations, tiers, input) {
  const groups = new Map();
  for (const evaluation of evaluations) {
    if (!groups.has(evaluation.signature)) groups.set(evaluation.signature, []);
    groups.get(evaluation.signature).push(evaluation);
  }
  if (groups.size <= 1) return null;
  const groupList = [...groups.values()];
  const changedTimes = new Set();
  const changedPairs = [];
  for (let a = 0; a < groupList.length; a++) {
    for (let b = a + 1; b < groupList.length; b++) {
      const left = groupList[a][0].trial.attributions;
      const right = groupList[b][0].trial.attributions;
      const maxLength = Math.max(left.length, right.length);
      for (let i = 0; i < maxLength; i++) {
        const ln = left[i]?.noteId ?? null;
        const rn = right[i]?.noteId ?? null;
        const lr = left[i]?.result ?? null;
        const rr = right[i]?.result ?? null;
        if (ln !== rn || lr !== rr) {
          const physicalTime = left[i]?.physicalTime ?? right[i]?.physicalTime;
          if (finite(physicalTime)) changedTimes.add(physicalTime);
          changedPairs.push({index: i, physicalTime, leftNote: ln, rightNote: rn, leftResult: lr, rightResult: rr});
        }
      }
    }
  }
  const affectedTierIds = new Set();
  for (const time of changedTimes) {
    const zone = input.zones.find(z => time >= z.start && time <= z.end);
    if (zone) {
      affectedTierIds.add(tiers[zone.fromIndex].id);
      affectedTierIds.add(tiers[zone.toIndex].id);
    } else {
      const tier = tiers.find(t => time >= t.start && time <= t.end) ??
        (time < tiers[0].start ? tiers[0] : tiers[tiers.length - 1]);
      affectedTierIds.add(tier.id);
    }
  }
  const varyingIndexes = new Set();
  for (let i = 0; i < tiers.length; i++) {
    if (new Set(evaluations.map(e => e.vector[i])).size > 1) varyingIndexes.add(i);
  }
  const disputedTiers = tiers.filter((tier, index) =>
    varyingIndexes.has(index) || affectedTierIds.has(tier.id)).map(tier => ({
      tierId: tier.id,
      index: tier.index,
      label: tier.label,
      corrections: [...new Set(evaluations.map(e => e.vector[tier.index]))].sort((a, b) => a - b),
      affectedByTrial: affectedTierIds.has(tier.id),
    }));
  return {groups: groupList.map(group => ({
    signature: group[0].signature,
    vectors: group.map(item => item.vector),
  })), changedPairs, disputedTiers};
}

export function findConflictingMeasurements(input) {
  const tiers = normalizeTiers(input.tiers);
  const prompts = normalizePrompts(input.prompts, tiers);
  const observations = normalizeObservations(input.observations ?? input.measurements ?? [], prompts);
  const range = normalizeCorrectionRange(input.correctionRange ?? input.range);
  const error = normalizeMeasurementError(input.measurementError ?? input.error ?? 0);
  const edges = observations.filter(o => o.valid);
  const rejected = observations.filter(o => !o.valid).map(o => ({
    observationId: o.id, promptId: o.promptId, lane: o.lane, at: o.at, reason: o.invalidReason,
  }));
  const duplicates = new Map();
  for (const observation of observations) {
    if (!observation.pressKey) continue;
    if (!duplicates.has(observation.pressKey)) duplicates.set(observation.pressKey, []);
    duplicates.get(observation.pressKey).push(observation.id);
  }
  const duplicatePresses = [...duplicates.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([pressKey, observationIds]) => ({pressKey, observationIds}));
  const offsetConflicts = [];
  for (const tier of tiers) {
    const tierEdges = edges.filter(e => e.tierId === tier.id);
    const byPrompt = new Map();
    for (const edge of tierEdges) {
      if (!byPrompt.has(edge.promptId)) byPrompt.set(edge.promptId, []);
      byPrompt.get(edge.promptId).push(edge);
    }
    for (const [promptId, list] of byPrompt) {
      if (list.length > 1) offsetConflicts.push({
        type: 'multiple-presses-for-prompt', tierId: tier.id, promptId,
        observationIds: list.map(e => e.id), pressKeys: [...new Set(list.map(e => e.pressKey))],
      });
    }
    const qValues = tierEdges.map(e => e.q);
    for (let i = 0; i < tierEdges.length; i++) {
      for (let j = i + 1; j < tierEdges.length; j++) {
        const a = tierEdges[i];
        const b = tierEdges[j];
        if (Math.abs(a.q - b.q) > 2 * error + Number.EPSILON) {
          offsetConflicts.push({
            type: 'offset-spread-exceeds-error',
            tierId: tier.id,
            observationIds: [a.id, b.id],
            promptIds: [a.promptId, b.promptId],
            impliedCorrections: [a.q, b.q],
            spread: Math.abs(a.q - b.q),
            errorBound: error,
          });
        }
      }
    }
    if (qValues.length >= 2) {
      const minQ = Math.min(...qValues);
      const maxQ = Math.max(...qValues);
      if (maxQ - minQ > 2 * error + Number.EPSILON) {
        offsetConflicts.push({
          type: 'tier-consensus-impossible', tierId: tier.id,
          minImpliedCorrection: minQ, maxImpliedCorrection: maxQ, spread: maxQ - minQ, errorBound: error,
        });
      }
    }
  }
  return {rejected, duplicatePresses, offsetConflicts, observations, prompts, tiers};
}

export function solveCalibration(input) {
  if (!input || typeof input !== 'object') throw new Error('校准输入无效。');
  const tiers = normalizeTiers(input.tiers);
  const prompts = normalizePrompts(input.prompts, tiers);
  const observations = normalizeObservations(input.observations ?? input.measurements ?? [], prompts);
  const range = normalizeCorrectionRange(input.correctionRange ?? input.range);
  const error = normalizeMeasurementError(input.measurementError ?? input.error);
  const zones = normalizeTransitionZones(tiers, input.transitionZones ?? input.transitions, {
    autoTransition: input.autoTransition,
    defaultTransitionMs: input.defaultTransitionMs,
  });
  const edges = observations.filter(o => o.valid);
  const tierData = tiers.map(tier => scoreTier(tier, prompts, edges, range, error));
  const eligible = tierData.map(data => [...data.scores.entries()]
    .filter(([, count]) => count >= MIN_SUPPORTING_MEASUREMENTS)
    .map(([c]) => c).sort((a, b) => a - b));
  const evidenceWarnings = [];
  tiers.forEach((tier, i) => {
    if (eligible[i].length === 0) {
      const bestCount = Math.max(0, ...tierData[i].scores.values());
      evidenceWarnings.push({tierId: tier.id, label: tier.label, bestSupport: bestCount, required: MIN_SUPPORTING_MEASUREMENTS});
    }
  });
  const previousCorrections = tiers.map(t => t.previousCorrection);
  const conflictReport = findConflictingMeasurements({
    tiers: input.tiers,
    prompts: input.prompts,
    observations: input.observations ?? input.measurements ?? [],
    correctionRange: range,
    measurementError: error,
  });
  const zoneByPair = new Map(zones.map(z => [`${z.fromIndex}:${z.toIndex}`, z]));
  function transitionAllowed(i, fromCorrection, toCorrection) {
    const zone = zoneByPair.get(`${i}:${i + 1}`);
    if (!zone) return fromCorrection === toCorrection;
    const width = zone.end - zone.start;
    return width + 2 * (toCorrection - fromCorrection) >= 0;
  }

  if (evidenceWarnings.length > 0) {
    return {
      status: 'insufficient-evidence',
      effective: false,
      version: CALIBRATION_VERSION,
      tiers, prompts, observations, transitionZones: zones,
      correctionRange: range, measurementError: error,
      warnings: evidenceWarnings,
      conflicts: conflictReport.offsetConflicts,
      rejectedMeasurements: conflictReport.rejected,
      duplicatePresses: conflictReport.duplicatePresses,
      retainedCalibration: input.previousCalibration ?? null,
    };
  }

  const layers = [];
  let previousStates = null;
  tiers.forEach((tier, i) => {
    const states = new Map();
    for (const correction of eligible[i]) {
      let best = null;
      const parents = [];
      if (i === 0) {
        const state = {accepted: tierData[i].scores.get(correction), distance: Math.abs(correction - previousCorrections[i])};
        best = state;
        parents.push({from: null, ...state});
      } else {
        for (const [fromCorrection, prior] of previousStates) {
          if (!transitionAllowed(i - 1, fromCorrection, correction)) continue;
          const candidate = {
            accepted: prior.accepted + tierData[i].scores.get(correction),
            distance: prior.distance + Math.abs(correction - previousCorrections[i]),
          };
          if (!best || compareOptimal(candidate, best) < 0) {
            best = candidate;
            parents.length = 0;
            parents.push({from: fromCorrection, ...candidate});
          } else if (candidate.accepted === best.accepted && candidate.distance === best.distance) {
            parents.push({from: fromCorrection, ...candidate});
          }
        }
      }
      if (best) states.set(correction, {...best, parents});
    }
    layers.push(states);
    previousStates = states;
  });

  const unconstrainedVector = tiers.map((tier, i) => {
    const candidates = eligible[i].map(c => ({c, accepted: tierData[i].scores.get(c), distance: Math.abs(c - previousCorrections[i])}));
    candidates.sort((a, b) => b.accepted - a.accepted || a.distance - b.distance || a.c - b.c);
    return candidates[0].c;
  });
  const independentViolations = mappingIntervalViolations(tiers, zones, unconstrainedVector);

  if (previousStates.size === 0) {
    return {
      status: 'mapping-infeasible',
      effective: false,
      version: CALIBRATION_VERSION,
      tiers, prompts, observations, transitionZones: zones,
      correctionRange: range, measurementError: error,
      independentOptimalCorrections: unconstrainedVector,
      mappingViolations: independentViolations,
      conflicts: conflictReport.offsetConflicts,
      rejectedMeasurements: conflictReport.rejected,
      duplicatePresses: conflictReport.duplicatePresses,
      retainedCalibration: input.previousCalibration ?? null,
      message: '各档证据充足，但标出的过渡区不足以按半间隔约束衔接两档修正。',
    };
  }

  let globalBest = null;
  const endingCorrections = [];
  for (const [correction, state] of previousStates) {
    if (!globalBest || compareOptimal(state, globalBest) < 0) {
      globalBest = state;
      endingCorrections.length = 0;
      endingCorrections.push(correction);
    } else if (state.accepted === globalBest.accepted && state.distance === globalBest.distance) {
      endingCorrections.push(correction);
    }
  }

  const vectors = [];
  function enumerate(i, correction, suffix) {
    const state = layers[i].get(correction);
    if (i === 0) {
      vectors.push([correction, ...suffix]);
      return;
    }
    for (const parent of state.parents) {
      if (vectors.length >= MAX_ENUMERATED_VECTORS) return;
      enumerate(i - 1, parent.from, [correction, ...suffix]);
    }
  }
  for (const ending of endingCorrections) {
    if (vectors.length >= MAX_ENUMERATED_VECTORS) break;
    enumerate(tiers.length - 1, ending, []);
  }
  const uniqueVectors = [...new Map(vectors.map(v => [v.join(','), v])).values()];
  const truncated = uniqueVectors.length >= MAX_ENUMERATED_VECTORS;

  const basePlan = vector => ({
    version: CALIBRATION_VERSION,
    status: 'accepted',
    correctionRange: range,
    measurementError: error,
    transitionZones: zones,
    tiers: tiers.map((tier, i) => ({...tier, correction: vector[i]})),
  });

  let trial = null;
  let dispute = null;
  if (input.trial) {
    const trialChart = input.trial.chart?.tempo && Array.isArray(input.trial.chart.notes)
      ? input.trial.chart
      : compileChart(input.trial.chart ?? input.trial.chartData);
    const trialEvents = input.trial.events ?? [];
    const evaluations = uniqueVectors.map(vector => {
      const plan = basePlan(vector);
      const trialResult = runTrialJudgment(trialChart, trialEvents, plan);
      return {vector, plan, signature: trialResult.signature, trial: trialResult};
    });
    const signatures = new Set(evaluations.map(e => e.signature));
    if (signatures.size > 1) dispute = trialDisputeDetails(evaluations, tiers, {...input, zones});
    trial = {
      run: true,
      consistent: !dispute,
      candidateCount: evaluations.length,
      evaluations: evaluations.map(e => ({vector: e.vector, signature: e.signature, attributions: e.trial.attributions, judgments: e.trial.judgments})),
    };
    if (dispute) {
      return {
        status: 'disputed',
        effective: false,
        version: CALIBRATION_VERSION,
        tiers, prompts, observations, transitionZones: zones,
        correctionRange: range, measurementError: error,
        optimalVectors: uniqueVectors,
        objective: {accepted: globalBest.accepted, distance: globalBest.distance},
        trial,
        dispute,
        truncated,
        conflicts: conflictReport.offsetConflicts,
        rejectedMeasurements: conflictReport.rejected,
        duplicatePresses: conflictReport.duplicatePresses,
        retainedCalibration: input.previousCalibration ?? null,
      };
    }
  }

  const selectedVector = lexSmallestVector(uniqueVectors);
  const plan = basePlan(selectedVector);
  const acceptedMeasurements = [];
  tiers.forEach((tier, i) => {
    const result = tierData[i].matches.get(selectedVector[i]);
    acceptedMeasurements.push(...result.assignments);
  });
  return {
    status: 'accepted',
    effective: true,
    version: CALIBRATION_VERSION,
    plan,
    selectedCorrections: selectedVector,
    optimalVectors: uniqueVectors,
    objective: {accepted: globalBest.accepted, distance: globalBest.distance},
    acceptedMeasurements,
    rejectedMeasurements: conflictReport.rejected,
    conflicts: conflictReport.offsetConflicts,
    duplicatePresses: conflictReport.duplicatePresses,
    trial,
    truncated,
    retainedCalibration: input.previousCalibration ?? null,
  };
}

export function createCalibrationPlan(input) {
  const result = solveCalibration(input);
  if (!result.effective) throw new Error(result.message ?? '校准方案未通过约束，不能生效。');
  return result.plan;
}

export function normalizeCalibration(data) {
  if (!data || data.version !== CALIBRATION_VERSION || !Array.isArray(data.tiers))
    throw new Error('校准快照版本或结构无效。');
  const tiers = normalizeTiers(data.tiers.map(t => ({...t, correction: t.correction})));
  for (const tier of tiers) {
    const raw = data.tiers[tier.index];
    if (!integer(raw.correction)) throw new Error('校准档位修正必须是整毫秒。');
    tier.correction = raw.correction;
  }
  const range = data.correctionRange ? normalizeCorrectionRange(data.correctionRange) : {min: -10000, max: 10000};
  if (tiers.some((t, i) => t.correction < range.min || t.correction > range.max))
    throw new Error('校准修正超出允许范围。');
  const zones = normalizeTransitionZones(tiers, data.transitionZones ?? [], {autoTransition: false});
  const violations = mappingIntervalViolations(tiers, zones, tiers.map(t => t.correction));
  for (let i = 0; i < tiers.length - 1; i++) {
    const hasBlendZone = zones.some(zone => zone.fromIndex === i && zone.toIndex === i + 1);
    if (!hasBlendZone && tiers[i].correction !== tiers[i + 1].correction)
      throw new Error('校准快照在切档处缺少均匀过渡区，不能跳时。');
  }
  if (violations.length) throw new Error('校准快照不满足时间顺序或半间隔约束。');
  return {
    version: CALIBRATION_VERSION,
    status: 'accepted',
    correctionRange: range,
    measurementError: finite(data.measurementError) ? data.measurementError : 0,
    transitionZones: zones,
    tiers,
  };
}

export class CalibrationField {
  constructor(config = {}) {
    this.config = config;
    this.tiers = normalizeTiers(config.tiers ?? []);
    this.transitionZones = normalizeTransitionZones(this.tiers, config.transitionZones, {
      defaultTransitionMs: config.defaultTransitionMs,
      autoTransition: config.autoTransition,
    });
    this.prompts = config.prompts ?? createCalibrationPrompts(this.tiers, config.promptOptions ?? {});
    this.prompts = normalizePrompts(this.prompts, this.tiers);
    this.observations = Array.isArray(config.observations) ? normalizeObservations(config.observations, this.prompts) : [];
    this.active = false;
    this.sequence = this.observations.length;
  }

  start() { this.active = true; return this; }
  stop() { this.active = false; return this; }

  recordPress({lane, at, physicalAt, wallTime, pressId, id, source} = {}) {
    if (!this.active) throw new Error('校准场尚未开始。');
    const observation = {
      id: id ?? `live-observation-${++this.sequence}`,
      pressId: pressId ?? `live-press-${this.sequence}`,
      promptId: this.findPromptId(lane, at),
      lane,
      at,
      physicalAt: physicalAt ?? wallTime ?? null,
      source: source ?? 'live',
    };
    const normalized = normalizeObservations([observation], this.prompts)[0];
    this.observations.push(normalized);
    return normalized;
  }

  findPromptId(lane, at) {
    const matches = this.prompts.filter(p => p.lane === lane && at >= p.windowStart && at <= p.windowEnd);
    if (matches.length !== 1) {
      if (matches.length === 0) return null;
      return matches.sort((a, b) => Math.abs(at - a.at) - Math.abs(at - b.at))[0].id;
    }
    return matches[0].id;
  }

  solve(options = {}) {
    return solveCalibration({
      tiers: this.tiers,
      prompts: this.prompts,
      observations: this.observations,
      transitionZones: this.transitionZones,
      correctionRange: options.correctionRange ?? this.config.correctionRange ?? {min: -240, max: 240},
      measurementError: options.measurementError ?? this.config.measurementError ?? 20,
      previousCalibration: options.previousCalibration ?? this.config.previousCalibration ?? null,
      trial: options.trial ?? this.config.trial ?? null,
    });
  }
}
