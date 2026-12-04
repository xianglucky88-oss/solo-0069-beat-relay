// 确定性校验样例：两档单独取样均足够，但 200ms 的短过渡区无法按
// “修正后间隔至少保留一半”衔接 +40ms 与 -80ms 两个整毫秒修正。
export function createShortTransitionCalibrationSample() {
  const tiers = [
    {id: 'slow', index: 0, label: '低速档 96 BPM', start: 0, end: 4000, boundary: 4000, previousCorrection: 0},
    {id: 'fast', index: 1, label: '高速档 160 BPM', start: 4000, end: 8000, boundary: 4000, previousCorrection: 0},
  ];
  const transitionZones = [
    {id: 'short-switch', fromTierId: 'slow', toTierId: 'fast', start: 3900, end: 4100, marked: true},
  ];
  const windowRadius = 80;
  const laneSequence = [0, 1, 2, 3, 0, 1, 2];
  const slowTargets = [500, 1000, 1500, 2000, 2500, 3200, 3800];
  const fastTargets = [4200, 4800, 5400, 6000, 6600, 7200, 7800];
  const prompts = [
    ...slowTargets.map((at, i) => ({
      id: `slow-prompt-${i}`, tierId: 'slow', index: i, lane: laneSequence[i], at,
      windowStart: at - windowRadius, windowEnd: at + windowRadius,
    })),
    ...fastTargets.map((at, i) => ({
      id: `fast-prompt-${i}`, tierId: 'fast', index: i, lane: laneSequence[i], at,
      windowStart: at - windowRadius, windowEnd: at + windowRadius,
    })),
  ];

  const observations = [
    // 低速档五组互相支持的测量：q = 提示时刻 - 实按时刻 = +40ms。
    {id: 'slow-core-0', promptId: 'slow-prompt-0', pressId: 'slow-press-core-0', lane: 0, at: 460},
    {id: 'slow-core-1', promptId: 'slow-prompt-1', pressId: 'slow-press-core-1', lane: 1, at: 960},
    {id: 'slow-core-2', promptId: 'slow-prompt-2', pressId: 'slow-press-core-2', lane: 2, at: 1460},
    {id: 'slow-core-3', promptId: 'slow-prompt-3', pressId: 'slow-press-core-3', lane: 3, at: 1960},
    {id: 'slow-core-4', promptId: 'slow-prompt-4', pressId: 'slow-press-core-4', lane: 0, at: 2460},
    // 切档附近两条旧记录偏离共识 40ms，仍在窗口内且键位正确，属于待辨认冲突。
    {id: 'old-slow-conflict-5', promptId: 'slow-prompt-5', pressId: 'old-slow-press-5', lane: 1, at: 3120},
    {id: 'old-slow-conflict-6', promptId: 'slow-prompt-6', pressId: 'old-slow-press-6', lane: 2, at: 3720},

    // 高速档五组互相支持的测量：q = -80ms。
    {id: 'fast-core-0', promptId: 'fast-prompt-0', pressId: 'fast-press-core-0', lane: 0, at: 4280},
    {id: 'fast-core-1', promptId: 'fast-prompt-1', pressId: 'fast-press-core-1', lane: 1, at: 4880},
    {id: 'fast-core-2', promptId: 'fast-prompt-2', pressId: 'fast-press-core-2', lane: 2, at: 5480},
    {id: 'fast-core-3', promptId: 'fast-prompt-3', pressId: 'fast-press-core-3', lane: 3, at: 6080},
    {id: 'fast-core-4', promptId: 'fast-prompt-4', pressId: 'fast-press-core-4', lane: 0, at: 6680},
    // 切档附近两条旧冲突记录指向相反的 +80ms 隐含修正。
    {id: 'old-fast-conflict-5', promptId: 'fast-prompt-5', pressId: 'old-fast-press-5', lane: 1, at: 7120},
    {id: 'old-fast-conflict-6', promptId: 'fast-prompt-6', pressId: 'old-fast-press-6', lane: 2, at: 7720},
  ];

  const supplementObservations = [
    // 补录同一提示的新物理按下；旧记录不删除、不覆盖，仍可在冲突台账中辨认。
    {id: 'supplement-slow-5', promptId: 'slow-prompt-5', pressId: 'supplement-slow-press-5', lane: 1, at: 3160},
    {id: 'supplement-slow-6', promptId: 'slow-prompt-6', pressId: 'supplement-slow-press-6', lane: 2, at: 3760},
    {id: 'supplement-fast-5', promptId: 'fast-prompt-5', pressId: 'supplement-fast-press-5', lane: 1, at: 7280},
    {id: 'supplement-fast-6', promptId: 'fast-prompt-6', pressId: 'supplement-fast-press-6', lane: 2, at: 7880},
  ];

  return {
    id: 'short-transition-conflict-sample',
    title: '短切档冲突补录样例',
    tiers,
    prompts,
    transitionZones,
    observations,
    supplementObservations,
    correctionRange: {min: -160, max: 160},
    measurementError: 2,
    expectedIndependentCorrections: [40, -80],
    expectedTransitionWidth: 200,
    expectedRequiredWidth: 240,
    conflictObservationIds: [
      'old-slow-conflict-5', 'old-slow-conflict-6',
      'old-fast-conflict-5', 'old-fast-conflict-6',
    ],
  };
}

// 多个同目标数、同上次修正距离的最优方案；构造试打事件使不同修正把相邻键
// 归给不同音符，用于验证“有争议则保留原校准”。
export function createTrialDisputeSample() {
  const chart = {
    tempo: [{tick: 0, bpm: 100}],
    notes: [
      {tick: 0, lane: 0},
      {tick: 2, lane: 1},
    ],
  };
  const tiers = [
    {id: 'a', index: 0, label: 'A 档', start: 0, end: 1000, boundary: 1000, previousCorrection: 0},
    {id: 'b', index: 1, label: 'B 档', start: 1000, end: 3000, boundary: 3000, previousCorrection: 0},
  ];
  const transitionZones = [{id: 'wide', fromTierId: 'a', toTierId: 'b', start: 800, end: 1200, marked: true}];
  const prompts = [
    ...[100, 250, 400, 550, 700, 850, 950].map((at, i) => ({
      id: `a-p${i}`, tierId: 'a', index: i, lane: i % 4, at, windowStart: at - 40, windowEnd: at + 40,
    })),
    ...[1300, 1500, 1700, 1900, 2100, 2300, 2500].map((at, i) => ({
      id: `b-p${i}`, tierId: 'b', index: i, lane: i % 4, at, windowStart: at - 40, windowEnd: at + 40,
    })),
  ];
  const observations = [];
  for (let i = 0; i < 7; i++) {
    const p = prompts[i];
    observations.push({id: `a-ok-${i}`, promptId: p.id, pressId: `a-press-${i}`, lane: p.lane, at: p.at + 10});
  }
  for (let i = 0; i < 7; i++) {
    const p = prompts[7 + i];
    observations.push({id: `b-ok-${i}`, promptId: p.id, pressId: `b-press-${i}`, lane: p.lane, at: p.at - 10});
  }
  // 试打：两个物理时刻非常接近目标 0ms 与 1200ms（tick=2 @100BPM = 1200ms）。
  const trialEvents = [
    {type: 'down', lane: 0, time: 20},
    {type: 'up', lane: 0, time: 60},
    {type: 'down', lane: 1, time: 1180},
    {type: 'up', lane: 1, time: 1240},
  ];
  return {chart, tiers, prompts, observations, transitionZones, trialEvents};
}
