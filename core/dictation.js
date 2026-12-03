// 四轨节奏听写：制题配置、拍格坐标、答案提取、配对判定与记录/草稿合同。
// 全部为不依赖 DOM 的纯计算，可在 Node 中直接检查。
//
// 坐标约定：谱面原生单位是 chart 的 tick。按 core/tempo.js 的时间换算
// （每 tick = 60000/(bpm*4) 毫秒），1 拍（四分音符）= 4 tick，
// 即 tick 是“四分之一拍”的细分格。听写的拍格在 tick 轴上按 cellTicks
// 等分；弱起拍数按 TICKS_PER_BEAT 换算成连续格位，弱起区与第一完整小节
// 共用同一套递增格坐标，不在小节线处归零。

import {compileChart} from './chart.js';

export const TICKS_PER_BEAT = 4;
export const BAR_BEATS = 4;
export const MAX_LISTEN = 3;
export const MAX_ANSWERS = 512;
export const RECORD_KIND = 'beat-relay-dictation-record';
export const DRAFT_KIND = 'beat-relay-dictation-draft';

// 答案拍格预设：cellTicks 为每格对应的 tick 数。
export const CELL_PRESETS = [
  {id: 'sixteenth', label: '十六分拍格（1 tick / 格）', cellTicks: 1},
  {id: 'eighth', label: '八分拍格（2 tick / 格）', cellTicks: 2},
  {id: 'quarter', label: '四分拍格（4 tick / 格）', cellTicks: 4},
];
export const UPBEAT_OPTIONS = [0, 1, 2, 3, 4];
export const LISTEN_OPTIONS = [1, 2, 3];

const snapCell = (tick, cellTicks) => Math.round(tick / cellTicks);

export function normalizeConfig(input = {}) {
  if (!input || typeof input !== 'object') throw Error('听写配置无效。');
  const upbeat = Number(input.upbeat ?? 0);
  if (!Number.isInteger(upbeat) || upbeat < 0 || upbeat > 16)
    throw Error('弱起拍数需为 0–16 的整数拍。');
  const cellTicks = Number(input.cellTicks ?? input.grid ?? 2);
  if (!Number.isInteger(cellTicks) || cellTicks < 1 || cellTicks > 32)
    throw Error('答案拍格需为 1–32 tick 每格。');
  let tracks = input.tracks ?? [0, 1, 2, 3];
  if (!Array.isArray(tracks) || !tracks.length)
    throw Error('至少选择一个参与听写的轨。');
  tracks = [...new Set(tracks.map(Number))].sort((a, b) => a - b);
  if (tracks.some(t => !Number.isInteger(t) || t < 0 || t > 3))
    throw Error('参与听写的轨只能是 0–3。');
  const maxListen = Number(input.maxListen ?? input.listens ?? MAX_LISTEN);
  if (!Number.isInteger(maxListen) || maxListen < 1 || maxListen > MAX_LISTEN)
    throw Error('试听次数最多为 3 次。');
  return {upbeat, cellTicks, tracks, maxListen};
}

// 建立连续拍格：格位 c 对应 tick = c * cellTicks。
export function buildGrid(chart, config) {
  const cfg = normalizeConfig(config);
  const notes = chart?.notes ?? [];
  if (!Array.isArray(notes) || !notes.length) throw Error('谱面没有可听写的音符。');
  const spanTick = Math.max(...notes.map(n => n.tick + (n.hold ?? 0)));
  const upbeatTick = cfg.upbeat * TICKS_PER_BEAT;
  const barTicks = BAR_BEATS * TICKS_PER_BEAT;
  // 多留一列，保证结束格坐标与点击末列都有落点。
  const cellCount = Math.max(2, Math.ceil(Math.max(spanTick, upbeatTick + barTicks) / cfg.cellTicks) + 1);
  const upbeatCells = upbeatTick / cfg.cellTicks;
  const barCells = barTicks / cfg.cellTicks;
  const barlines = [];
  for (let c = upbeatCells; c < cellCount; c += barCells) barlines.push(c);
  return {
    cellTicks: cfg.cellTicks,
    upbeat: cfg.upbeat,
    upbeatTick,
    upbeatCells,
    barTicks,
    barCells,
    barlines,
    spanTick,
    cellCount,
    cellTick: c => c * cfg.cellTicks,
    tickCell: t => t / cfg.cellTicks,
  };
}

// 标准答案：只取参与听写的轨；每个源音符的起止 tick 独立吸附到拍格，
// 跨变速的长音仍按各自起止拍判（变速只影响试听的实时调度）。
export function answerKey(chart, config, grid = buildGrid(chart, config)) {
  const cfg = normalizeConfig(config);
  const wanted = new Set(cfg.tracks);
  const items = [];
  for (const n of chart.notes) {
    if (!wanted.has(n.lane)) continue;
    const hold = n.hold ?? 0;
    const s = snapCell(n.tick, cfg.cellTicks);
    const long = hold > 0;
    const e = long ? snapCell(n.tick + hold, cfg.cellTicks) : s;
    items.push({
      id: `key-${n.id}`, noteId: n.id, lane: n.lane,
      s, e, long, tick: n.tick, endTick: n.tick + hold,
    });
  }
  items.sort((a, b) => a.lane - b.lane || a.s - b.s || a.e - b.e || a.noteId - b.noteId);
  return items;
}

// 填答合同：{lane, s, e, kind?}，短键 e===s，拉结束点的长音 e>s。
export function normalizeAnswers(list) {
  if (!Array.isArray(list)) throw Error('填答需要是音符数组。');
  if (list.length > MAX_ANSWERS) throw Error(`填答最多 ${MAX_ANSWERS} 个音符。`);
  return list.map((a, index) => {
    if (!a || !Number.isInteger(a.lane) || a.lane < 0 || a.lane > 3)
      throw Error(`第 ${index + 1} 个填答的轨无效。`);
    const s = Number(a.s ?? a.startCell);
    const e = Number(a.e ?? a.endCell ?? s);
    if (!Number.isInteger(s) || s < 0 || !Number.isInteger(e) || e < 0)
      throw Error(`第 ${index + 1} 个填答的格位无效。`);
    const start = Math.min(s, e), end = Math.max(s, e);
    return {
      id: typeof a.id === 'string' || Number.isInteger(a.id) ? String(a.id) : `answer-${index}`,
      seq: Number.isInteger(a.seq) ? a.seq : index,
      lane: a.lane, s: start, e: end,
      long: end > start, kind: end > start ? 'long' : 'short',
    };
  });
}

// 单轨三阶段配对（导出供检查与复用）。
export function matchLanePairing(keys, answers) {
  return matchLane(keys, answers);
}

// 单轨三阶段配对。
// 1) 起音格相差 <= 1 才允许配对，先求最大基数匹配；
// 2) 在最大基数匹配中最小化 Σ(|起格差|+|止格差|)；
// 3) 误差相同时优先较早的标准答案序号与较早的输入顺序。
// 用最小费用最大流一次实现：边权把“起止误差和”放在高位量级，
// 低位编码双方顺序偏好；SPFA 求最短路增广，网络很小。
const COST_SCALE = 1_000_000_000;

function matchLane(keys, answers) {
  const K = keys.length, A = answers.length;
  if (!K || !A) return {pairs: [], matchedKey: new Set(), matchedAnswer: new Set()};

  const S = 0;
  const keyBase = 1;
  const answerBase = keyBase + K;
  const T = answerBase + A;
  const N = T + 1;
  const graph = Array.from({length: N}, () => []);
  const pairEdges = [];

  function addEdge(from, to, cap, cost, meta) {
    const forward = {from, to, cap, cost, meta, rev: null};
    const backward = {from: to, to: from, cap: 0, cost: -cost, meta: null, rev: forward};
    forward.rev = backward;
    graph[from].push(forward);
    graph[to].push(backward);
    return forward;
  }

  for (let i = 0; i < K; i++) addEdge(S, keyBase + i, 1, 0, {type: 'source-key', i});
  for (let j = 0; j < A; j++) addEdge(answerBase + j, T, 1, 0, {type: 'answer-sink', j});

  const tieInputBase = A + 1;
  for (let i = 0; i < K; i++) {
    for (let j = 0; j < A; j++) {
      const k = keys[i], a = answers[j];
      if (Math.abs(k.s - a.s) > 1) continue; // 起音容许相差一格
      const error = Math.abs(k.s - a.s) + Math.abs(k.e - a.e);
      // 顺序项总和远小于 COST_SCALE，保证任何 1 格误差差都压过顺序偏好。
      const tie = i * tieInputBase + j;
      const edge = addEdge(keyBase + i, answerBase + j, 1, error * COST_SCALE + tie,
        {type: 'pair', i, j, error});
      pairEdges.push(edge);
    }
  }

  // 最大流（=最多可配对起音）+ 最小费用。
  for (;;) {
    const dist = Array(N).fill(Infinity);
    const previous = Array(N).fill(null);
    const inQueue = Array(N).fill(false);
    dist[S] = 0;
    const queue = [S];
    inQueue[S] = true;
    while (queue.length) {
      const u = queue.shift();
      inQueue[u] = false;
      for (const edge of graph[u]) {
        if (edge.cap <= 0) continue;
        const candidate = dist[u] + edge.cost;
        if (candidate < dist[edge.to]) {
          dist[edge.to] = candidate;
          previous[edge.to] = {u, edge};
          if (!inQueue[edge.to]) { queue.push(edge.to); inQueue[edge.to] = true; }
        }
      }
    }
    if (dist[T] === Infinity) break;
    for (let v = T; v !== S; v = previous[v].u) {
      const {edge} = previous[v];
      edge.cap -= 1;
      edge.rev.cap += 1;
    }
  }

  const pairs = [];
  const matchedKey = new Set();
  const matchedAnswer = new Set();
  for (const edge of pairEdges) {
    if (edge.cap !== 0) continue; // 正向边容量从 1 用掉后为 0
    const {i, j, error} = edge.meta;
    const key = keys[i], answer = answers[j];
    pairs.push({key, answer, startError: Math.abs(key.s - answer.s),
      endError: Math.abs(key.e - answer.e), error});
    matchedKey.add(key.id);
    matchedAnswer.add(answer.id);
  }
  pairs.sort((a, b) => a.key.s - b.key.s || a.key.noteId - b.key.noteId);
  return {pairs, matchedKey, matchedAnswer};
}

function decoratePair(pair) {
  const {key: k, answer: a} = pair;
  const startError = pair.startError;
  const endError = pair.endError;
  const onsetCredit = startError === 0 ? 100 : 50; // 配对已保证起差 <= 1
  let tailState = 'none';
  let tailCredit = 0;
  if (k.long) {
    if (!a.long) {
      // 答出短音不能拿长音尾分。
      tailState = 'denied';
    } else if (endError === 0) {
      tailState = 'full'; tailCredit = 100;
    } else if (endError === 1) {
      tailState = 'near'; tailCredit = 50;
    } else {
      tailState = 'off';
    }
  } else {
    tailState = 'na'; // 标准答案是短音，没有尾音可判
  }
  const exact = startError === 0 && endError === 0 && (!k.long || a.long);
  return {...pair, onsetCredit, tailCredit, tailState, exact};
}

// 提交判定主入口。返回可 JSON 序列化的完整结果，多写/漏写均带格位可定位。
export function gradeDictation({chart, config, answers} = {}) {
  if (!chart) throw Error('缺少所听谱。');
  const cfg = normalizeConfig(config);
  const grid = buildGrid(chart, cfg);
  const keys = answerKey(chart, cfg, grid);
  const input = normalizeAnswers(answers);

  const pairs = [];
  const missing = [];
  const extras = [];
  for (let lane = 0; lane < 4; lane++) {
    const laneKeys = keys.filter(k => k.lane === lane);
    const laneAnswers = input.filter(a => a.lane === lane);
    const matched = matchLane(laneKeys, laneAnswers);
    for (const pair of matched.pairs) pairs.push(decoratePair(pair));
    for (const k of laneKeys) if (!matched.matchedKey.has(k.id)) missing.push(k);
    for (const a of laneAnswers) if (!matched.matchedAnswer.has(a.id)) extras.push(a);
  }
  pairs.sort((a, b) => a.key.lane - b.key.lane || a.key.s - b.key.s || a.key.noteId - b.key.noteId);
  missing.sort((a, b) => a.lane - b.lane || a.s - b.s || a.noteId - b.noteId);
  extras.sort((a, b) => a.lane - b.lane || a.s - b.s || a.seq - b.seq);

  const longKeyCount = keys.filter(k => k.long).length;
  const onsetEarned = pairs.reduce((sum, p) => sum + p.onsetCredit, 0);
  const tailEarned = pairs.reduce((sum, p) => sum + p.tailCredit, 0);
  const onsetMax = keys.length * 100;
  const tailMax = longKeyCount * 100;
  const scoreMax = onsetMax + tailMax;
  const total = scoreMax ? Math.round(100 * (onsetEarned + tailEarned) / scoreMax) : 0;

  const counts = {
    keys: keys.length,
    answers: input.length,
    pairs: pairs.length,
    missing: missing.length,
    extras: extras.length,
    exact: pairs.filter(p => p.exact).length,
    startTolerant: pairs.filter(p => p.startError === 1).length,
    longKeys: longKeyCount,
    tailFull: pairs.filter(p => p.tailState === 'full').length,
    tailNear: pairs.filter(p => p.tailState === 'near').length,
    tailDenied: pairs.filter(p => p.tailState === 'denied').length,
    tailOff: pairs.filter(p => p.tailState === 'off').length,
  };

  return {
    kind: 'dictation-result',
    config: cfg,
    grid: {
      cellTicks: grid.cellTicks, cellCount: grid.cellCount,
      upbeat: grid.upbeat, upbeatTick: grid.upbeatTick, upbeatCells: grid.upbeatCells,
      barTicks: grid.barTicks, barCells: grid.barCells, barlines: grid.barlines,
      spanTick: grid.spanTick,
    },
    keys,
    answers: input,
    pairs,
    missing,
    extras,
    counts,
    score: {
      total, onsetEarned, onsetMax, tailEarned, tailMax,
      recall: keys.length ? pairs.length / keys.length : 1,
      precision: input.length ? pairs.length / input.length : (keys.length ? 0 : 1),
    },
  };
}

function serializeConfig(config) {
  return normalizeConfig(config);
}

// 已提交记录：带出所听谱（原始 chart）、有效试听次数、填答与弱起位置。
export function createDictationRecord({chart: rawChart, config, answers, listens = 0, result} = {}) {
  if (!rawChart) throw Error('记录缺少所听谱。');
  const cfg = serializeConfig(config);
  const filled = normalizeAnswers(answers);
  const listenCount = Number(listens);
  if (!Number.isInteger(listenCount) || listenCount < 0 || listenCount > cfg.maxListen)
    throw Error('有效试听次数无效。');
  const graded = result ?? gradeDictation({chart: compileChart(rawChart), config: cfg, answers: filled});
  return {
    kind: RECORD_KIND,
    version: 1,
    savedAt: new Date().toISOString(),
    config: cfg,
    listens: listenCount,
    chart: rawChart,
    answers: filled,
    result: graded,
  };
}

// 打开已提交记录：重新编译所听谱并复算判定，保证记录与当前规则一致。
export function parseDictationRecord(data) {
  if (!data || data.kind !== RECORD_KIND || data.version !== 1)
    throw Error('听写记录文件无效。');
  if (!data.chart || !Array.isArray(data.chart.notes)) throw Error('记录缺少所听谱。');
  const config = normalizeConfig(data.config);
  const answers = normalizeAnswers(data.answers ?? []);
  const chart = compileChart(data.chart);
  const result = gradeDictation({chart, config, answers});
  const listens = Number.isInteger(data.listens) ? data.listens : 0;
  if (listens < 0 || listens > config.maxListen) throw Error('记录的试听次数无效。');
  return {record: data, chart, config, answers, listens, result};
}

// 未提交草稿：只保存继续作答所需的谱、配置、填答与已用试听次数；
// 绝不写入判定结果或标准答案覆盖层，恢复后仍处于盲答编辑态。
export function createDictationDraft({chart: rawChart, config, answers, listens = 0} = {}) {
  if (!rawChart) throw Error('草稿缺少所听谱。');
  const cfg = normalizeConfig(config);
  const filled = normalizeAnswers(answers);
  const listenCount = Number(listens);
  if (!Number.isInteger(listenCount) || listenCount < 0 || listenCount > cfg.maxListen)
    throw Error('草稿的试听次数无效。');
  return {
    kind: DRAFT_KIND,
    version: 1,
    savedAt: new Date().toISOString(),
    config: cfg,
    listens: listenCount,
    chart: rawChart,
    answers: filled,
  };
}

export function parseDictationDraft(data) {
  if (!data || data.kind !== DRAFT_KIND || data.version !== 1)
    throw Error('听写草稿无效。');
  if (data.result || data.pairs || data.missing || data.extras)
    throw Error('草稿不应包含判定答案。');
  const config = normalizeConfig(data.config);
  const answers = normalizeAnswers(data.answers ?? []);
  const chart = compileChart(data.chart);
  const listens = Number.isInteger(data.listens) ? data.listens : 0;
  if (listens < 0 || listens > config.maxListen) throw Error('草稿的试听次数无效。');
  return {draft: data, chart, config, answers, listens};
}
