import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {
  solveCalibration,
  createCalibrationPrompts,
  createCalibrationTiersFromChart,
  mappingIntervalViolations,
  normalizeTiers,
  normalizeTransitionZones,
  checkIntervalRetention,
  normalizeCalibration,
  runTrialJudgment,
} from '../core/calibration.js';
import {createShortTransitionCalibrationSample} from '../core/calibration-sample.js';
import {compileChart} from '../core/chart.js';
import {demo} from '../core/demo.js';
import {replay} from '../core/replay.js';
import {takeSession} from '../web/session.js';

function checkPlacement() {
  const sample = createShortTransitionCalibrationSample();
  assert.equal(sample.prompts.length, 14);
  for (const tier of sample.tiers) {
    const list = sample.prompts.filter(p => p.tierId === tier.id);
    assert.ok(list.length >= 7, `${tier.label} 至少七个提示`);
    const sorted = [...list].sort((a, b) => a.windowStart - b.windowStart);
    for (let i = 1; i < sorted.length; i++)
      assert.ok(sorted[i - 1].windowEnd <= sorted[i].windowStart, '判定窗口不得重叠');
    for (const prompt of sorted) {
      assert.equal(prompt.lane, sample.tiers[0] === tier ? [0,1,2,3,0,1,2][prompt.index] : [0,1,2,3,0,1,2][prompt.index]);
      assert.ok(prompt.windowStart <= prompt.at && prompt.at <= prompt.windowEnd);
    }
  }
  const chartTiers = createCalibrationTiersFromChart(compileChart(demo));
  const generated = createCalibrationPrompts(chartTiers, {windowRadius: 55, promptsPerTier: 7});
  assert.equal(generated.length, chartTiers.length * 7);
  for (const tier of chartTiers) {
    const list = generated.filter(p => p.tierId === tier.id).sort((a,b) => a.windowStart-b.windowStart);
    for (let i=1;i<list.length;i++) assert.ok(list[i-1].windowEnd < list[i].windowStart);
  }
}

function checkHalfInterval() {
  const sample = createShortTransitionCalibrationSample();
  const tiers = normalizeTiers(sample.tiers);
  const zones = normalizeTransitionZones(tiers, sample.transitionZones, {autoTransition: false});
  const bad = mappingIntervalViolations(tiers, zones, sample.expectedIndependentCorrections);
  assert.equal(bad.length, 1);
  assert.equal(bad[0].width, 200);
  assert.equal(bad[0].correctionDelta, -120);
  assert.equal(bad[0].requiredWidth, 240);

  const badPlan = {tiers: tiers.map((t,i)=>({...t, correction: sample.expectedIndependentCorrections[i]})), transitionZones: zones};
  const badInterval = checkIntervalRetention(badPlan, 3900, 4100);
  assert.equal(badInterval.correctedInterval, 80);
  assert.equal(badInterval.retainsHalf, false);
  assert.equal(badInterval.ordered, true);

  const goodVector = [30, -70];
  assert.deepEqual(mappingIntervalViolations(tiers, zones, goodVector), []);
  const goodPlan = {tiers: tiers.map((t,i)=>({...t, correction: goodVector[i]})), transitionZones: zones};
  for (const [a,b] of [[3900,4100],[3950,4050],[3900,3901],[4099,4100]]) {
    const result = checkIntervalRetention(goodPlan, a, b);
    assert.ok(result.ordered, `${a}→${b} 必须保持先后`);
    assert.ok(result.retainsHalf, `${a}→${b} 间隔不得被压缩到一半以下`);
  }
  const boundary = checkIntervalRetention(goodPlan, 3900, 4100);
  assert.equal(boundary.correctedInterval, 100);
}

function checkShortTransitionSampleAndSupplements() {
  const sample = createShortTransitionCalibrationSample();
  const promptTime = new Map(sample.prompts.map(p => [p.id, p.at]));
  const coreOffsets = prefix => sample.observations
    .filter(o => o.id.startsWith(prefix))
    .map(o => promptTime.get(o.promptId) - o.at);
  assert.deepEqual(coreOffsets('slow-core-'), [40, 40, 40, 40, 40]);
  assert.deepEqual(coreOffsets('fast-core-'), [-80, -80, -80, -80, -80]);
  const base = {
    tiers: sample.tiers,
    prompts: sample.prompts,
    observations: sample.observations,
    transitionZones: sample.transitionZones,
    correctionRange: sample.correctionRange,
    measurementError: sample.measurementError,
    previousCalibration: {id: 'machine-original', corrections: [0,0]},
  };
  const first = solveCalibration(base);
  assert.equal(first.status, 'mapping-infeasible');
  assert.equal(first.effective, false);
  assert.equal(first.retainedCalibration.id, 'machine-original');
  assert.equal(first.mappingViolations[0].width, 200);
  assert.equal(first.mappingViolations[0].requiredWidth, 232);
  const centralViolations = mappingIntervalViolations(
    normalizeTiers(sample.tiers),
    normalizeTransitionZones(normalizeTiers(sample.tiers), sample.transitionZones, {autoTransition:false}),
    sample.expectedIndependentCorrections,
  );
  assert.equal(centralViolations[0].requiredWidth, sample.expectedRequiredWidth);
  const firstConflictText = JSON.stringify(first.conflicts);
  for (const id of sample.conflictObservationIds) assert.ok(firstConflictText.includes(id), `初次结果应含冲突 ${id}`);

  const supplemented = solveCalibration({
    ...base,
    observations: [...sample.observations, ...sample.supplementObservations],
  });
  assert.equal(supplemented.status, 'mapping-infeasible');
  const conflictText = JSON.stringify(supplemented.conflicts);
  for (const id of sample.conflictObservationIds)
    assert.ok(conflictText.includes(id), `补录后仍须能辨认旧冲突 ${id}`);
  for (const id of sample.supplementObservations.map(o=>o.id))
    assert.ok(!supplemented.rejectedMeasurements.some(o=>o.observationId===id), `补录测量 ${id} 应可取证`);
}

function buildTieScenario() {
  const targets = {
    slow: [500,1000,1500,2000,2500,3200,3800],
    fast: [4200,4800,5400,6000,6600,7200,7800],
  };
  const lanes = [0,1,2,3,0,1,2];
  const tiers = [
    {id:'slow',index:0,label:'低速档',start:0,end:4000,boundary:4000,previousCorrection:40},
    {id:'fast',index:1,label:'高速档',start:4000,end:8000,boundary:4000,previousCorrection:-80},
  ];
  const transitionZones = [{id:'short-switch',fromTierId:'slow',toTierId:'fast',start:3900,end:4100}];
  const prompts = [
    ...targets.slow.map((at,i)=>({id:`slow-p${i}`,tierId:'slow',index:i,lane:lanes[i],at,windowStart:at-80,windowEnd:at+80})),
    ...targets.fast.map((at,i)=>({id:`fast-p${i}`,tierId:'fast',index:i,lane:lanes[i],at,windowStart:at-80,windowEnd:at+80})),
  ];
  const observations = [
    ...targets.slow.slice(0,5).map((at,i)=>({id:`slow-q40-${i}`,promptId:`slow-p${i}`,pressId:`slow-press-${i}`,lane:lanes[i],at:at-40})),
    ...targets.fast.slice(0,5).map((at,i)=>({id:`fast-q-80-${i}`,promptId:`fast-p${i}`,pressId:`fast-press-${i}`,lane:lanes[i],at:at+80})),
  ];
  return {tiers,prompts,transitionZones,observations,correctionRange:{min:-160,max:160},measurementError:20};
}

function checkObjectiveAndLexTie() {
  const result = solveCalibration(buildTieScenario());
  assert.equal(result.status, 'accepted');
  assert.equal(result.objective.accepted, 10);
  assert.equal(result.objective.distance, 20);
  assert.equal(result.optimalVectors.length, 21);
  assert.deepEqual(result.selectedCorrections, [20,-80]);
  assert.equal(result.acceptedMeasurements.length, 10);
  for (const vector of result.optimalVectors) {
    assert.equal(vector[1], vector[0] - 100);
    assert.ok(vector[0] >= 20 && vector[0] <= 40);
  }
}

function checkConsistentTrialUsesLexSmallest() {
  const scenario = buildTieScenario();
  const trialChart = {tempo: [], end: 1030, notes: [{id:0,lane:1,start:1030,end:1030}]};
  const result = solveCalibration({
    ...scenario,
    trial: {chart: trialChart, events: [{type:'down',lane:1,time:1000},{type:'up',lane:1,time:1040}]},
  });
  assert.equal(result.status, 'accepted');
  assert.equal(result.trial.consistent, true);
  assert.deepEqual(result.selectedCorrections, [20,-80]);
}

function checkDisputedTrialRetainsOriginal() {
  const scenario = buildTieScenario();
  // 同一轨道上相隔 20ms 的两个候选目标；4000ms 位于短过渡区中点。
  const trialChart = {
    tempo: [], end: 3990,
    notes: [
      {id:0,lane:0,start:3970,end:3970},
      {id:1,lane:0,start:3990,end:3990},
    ],
  };
  const original = {id:'active-calibration', corrections:[0,0]};
  const result = solveCalibration({
    ...scenario,
    previousCalibration: original,
    trial: {chart: trialChart, events: [{type:'down',lane:0,time:4000},{type:'up',lane:0,time:4010}]},
  });
  assert.equal(result.status, 'disputed');
  assert.equal(result.effective, false);
  assert.equal(result.retainedCalibration, original);
  assert.ok(result.trial.candidateCount >= 2);
  const ids = result.dispute.disputedTiers.map(t=>t.tierId).sort();
  assert.deepEqual(ids, ['fast','slow']);
  const changed = result.dispute.changedPairs;
  assert.ok(changed.some(pair => pair.leftNote === 0 && pair.rightNote === 1 || pair.leftNote === 1 && pair.rightNote === 0));
}

function checkAdjacentSwitchOrder() {
  const sample = createShortTransitionCalibrationSample();
  const plan = normalizeCalibration({
    version: 1,
    correctionRange: sample.correctionRange,
    measurementError: sample.measurementError,
    tiers: sample.tiers.map((tier, i) => ({...tier, correction: [30, -70][i]})),
    transitionZones: sample.transitionZones,
  });
  // 两条物理按键按时间先后落在短过渡区内；映射后间隔恰为原间隔一半且不反转。
  const trialChart = {tempo: [], end: 3990, notes: [
    {id: 0, lane: 1, start: 3970, end: 3970},
    {id: 1, lane: 0, start: 3990, end: 3990},
  ]};
  const events = [
    {type: 'down', lane: 1, time: 3980},
    {type: 'up', lane: 1, time: 3990},
    {type: 'down', lane: 0, time: 4020},
    {type: 'up', lane: 0, time: 4030},
  ];
  const trial = runTrialJudgment(trialChart, events, plan);
  assert.deepEqual(trial.attributions.map(a => a.noteId), [0, 1]);
  assert.equal(trial.attributions[0].judgedTime, 3970);
  assert.equal(trial.attributions[1].judgedTime, 3990);

  assert.throws(() => normalizeCalibration({
    version: 1,
    correctionRange: {min: -160, max: 160},
    measurementError: 2,
    tiers: sample.tiers.map((tier, i) => ({...tier, correction: [40, -80][i]})),
    transitionZones: [],
  }), /过渡区|跳时/);
}

function checkReplayAndSessionUseCalibration() {
  const rawChart = {tempo:[{tick:0,bpm:120}], notes:[{tick:0,lane:0},{tick:1,lane:1}]};
  const chart = compileChart(rawChart);
  const calibration = normalizeCalibration({
    version:1,
    correctionRange:{min:-100,max:100},
    measurementError:0,
    tiers:[{id:'one',index:0,start:-1000,end:2000,correction:40,previousCorrection:0}],
    transitionZones:[],
  });
  const events = [
    {time: chart.notes[0].start + 10, lane:0, type:'down', physicalAt:1001},
    {time: chart.notes[1].start + 10, lane:1, type:'down', physicalAt:1501},
  ];
  const v2 = replay({version:2,chart:rawChart,calibration,events});
  assert.equal(v2.judgments[0].offset, 50);
  assert.equal(v2.judgments[1].offset, 50);
  assert.equal(v2.judgments[0].result, 'good');
  assert.equal(v2.judgments[1].result, 'good');

  // 旧回放即使携带 calibration 字段，也必须按 v1 事件时间复算并保持原判。
  const v1 = replay({version:1,chart:rawChart,calibration,events});
  assert.equal(v1.judgments[0].offset, 10);
  assert.equal(v1.judgments[1].offset, 10);
  assert.equal(v1.judgments[0].result, 'perfect');
  assert.equal(v1.judgments[1].result, 'perfect');

  const session = takeSession(chart, 1, calibration);
  session.add('down', 0, chart.notes[0].start + 10, 12345);
  assert.equal(session.events.length, 1);
  assert.equal(session.events[0].time, chart.notes[0].start + 10);
  assert.equal(session.events[0].physicalAt, 12345);
  assert.equal(session.events[0].judgedTime, chart.notes[0].start + 50);
  assert.equal(session.round.judgments[0].offset, 50);
  session.togglePause();
  const eventCount = session.events.length;
  const roundTime = session.round.time;
  session.frame();
  session.add('down', 1, 100);
  assert.equal(session.events.length, eventCount);
  assert.equal(session.round.time, roundTime);
}

const scenarios = {
  placement: checkPlacement,
  halfInterval: checkHalfInterval,
  shortSample: checkShortTransitionSampleAndSupplements,
  objectiveLex: checkObjectiveAndLexTie,
  consistentTrial: checkConsistentTrialUsesLexSmallest,
  disputedTrial: checkDisputedTrialRetainsOriginal,
  adjacentOrder: checkAdjacentSwitchOrder,
  replaySession: checkReplayAndSessionUseCalibration,
};

export function runCalibrationCheck(keys = Object.keys(scenarios)) {
  for (const key of keys) {
    if (!Object.hasOwn(scenarios, key)) throw Error(`未知校准检查 ${key}`);
    scenarios[key]();
    console.log(`calibration/${key} 通过`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const keys = process.argv[2] ? [process.argv[2]] : Object.keys(scenarios);
  runCalibrationCheck(keys);
}
