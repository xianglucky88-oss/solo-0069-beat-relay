import {compileChart} from './chart.js';
import {newRound, applyStrike} from './round.js';
import {advance} from './advance.js';
import {record} from './judgment.js';
import {score} from './score.js';
import {segmentChart, selectSegment} from './segment.js';

export const PRACTICE_ROUNDS = 3;
export const PRACTICE_RECORD_VERSION = 2;
export const PRACTICE_KIND = 'practice';
// 首次进入的倒数长度（局内毫秒，与速度倍率同一时间坐标）。
export const COUNTDOWN_MS = 3000;
export const PRACTICE_RATES = [1, 0.75, 0.5];

/**
 * 结清一轮选段：先让常规推进处理到期漏拍与自然结束的长音，
 * 再把终点处仍未结算的音符全部结清——
 * 延到终点的段内长音按“按住到终点”结清（保留起音判定），
 * 判定窗被本轮截断的短音在终点计为未击。
 */
export function closeSegmentRound(state, segment) {
  advance(state, segment.duration);
  for (const note of segment.notes) {
    const judgment = state.judgments[note.id];
    if (judgment && judgment.result !== 'holding') continue;
    const active = state.active[note.lane];
    if (active?.note === note) {
      record(state, note, active.result, active.offset);
      state.active[note.lane] = null;
    } else if (judgment?.result === 'holding') {
      record(state, note, 'miss', judgment.offset ?? null);
    } else {
      record(state, note, 'miss', null);
    }
  }
  state.time = Math.max(state.time, segment.duration);
}

function validEventShape(event) {
  return event && Number.isInteger(event.lane) && event.lane >= 0 && event.lane <= 3 &&
    (event.type === 'down' || event.type === 'up') && Number.isFinite(event.time);
}

/**
 * 用存储的按键重算一轮选段判分（复盘与坏轮审阅共用）。
 * 越界/乱序事件会被尽量截断到本轮时间轴并逐条登记 issues，
 * 但不会让整轮审阅失败。
 */
export function replaySegmentRound(segment, events = []) {
  const state = newRound(segmentChart(segment));
  const issues = [];
  let applied = 0;
  for (let index = 0; index < events.length; index += 1) {
    const raw = events[index];
    if (!validEventShape(raw)) {
      issues.push({code: 'bad-event', index, message: `第 ${index + 1} 个按键记录无效，已跳过。`});
      continue;
    }
    let time = raw.time;
    if (time > segment.duration + 1e-6) {
      issues.push({code: 'beyond-end', index, time: raw.time,
        message: `第 ${index + 1} 个按键越过了本轮终点（${raw.time.toFixed(0)}ms > ${segment.duration.toFixed(0)}ms）。`});
      time = segment.duration;
    }
    // 与实时会话一致：单调钳制，避免乱序时间线使整轮无法复算。
    time = Math.max(time, state.time === -Infinity ? time : state.time);
    try {
      applyStrike(state, {time, lane: raw.lane, type: raw.type});
      applied += 1;
    } catch (error) {
      issues.push({code: 'apply-failed', index, message: `第 ${index + 1} 个按键无法复算：${error.message}`});
    }
  }
  closeSegmentRound(state, segment);
  return {state, summary: score(state), issues, applied};
}

/**
 * 实时三轮练习驱动。时间 p 是连续的练习时间轴（局内毫秒）：
 * 倒数阶段 p<0；第 r 轮占据 [r*D, (r+1)*D)，D 为选段时长。
 * advanceTo 一次跨过任意多个边界时循环结清每一轮，
 * 因此一次画面停顿越过两轮也不会漏结。
 * 每轮使用全新 round 状态：上一轮的 held 物理键状态不会带入下一轮。
 */
export function createPracticeRun(segment, roundCount = PRACTICE_ROUNDS) {
  let currentIndex = 0;
  let state = newRound(segmentChart(segment));
  const eventLists = Array.from({length: roundCount}, () => []);
  const entries = [];
  let finished = false;

  function closeCurrent() {
    closeSegmentRound(state, segment);
    entries.push({
      index: currentIndex,
      events: eventLists[currentIndex],
      state,
      summary: score(state),
      breaks: state.breaks.map(b => ({...b})),
    });
    currentIndex += 1;
    if (currentIndex >= roundCount) {
      finished = true;
      return;
    }
    state = newRound(segmentChart(segment));
  }

  return {
    kind: PRACTICE_KIND,
    segment,
    roundCount,
    get currentIndex() { return currentIndex; },
    get round() { return state; },
    get finished() { return finished; },
    get entries() { return entries; },
    advanceTo(p) {
      if (finished || !Number.isFinite(p)) return;
      let guard = 0;
      while (!finished && guard <= roundCount + 1) {
        guard += 1;
        const base = currentIndex * segment.duration;
        const boundary = base + segment.duration;
        if (p < boundary) {
          const local = p - base;
          advance(state, Math.max(state.time, local));
          return;
        }
        closeCurrent();
      }
    },
    strike(lane, type, p) {
      this.advanceTo(p);
      if (finished) return null;
      const base = currentIndex * segment.duration;
      let time = p - base;
      if (!Number.isFinite(time)) return null;
      if (state.time !== -Infinity) time = Math.max(time, state.time);
      const event = {time, lane, type};
      applyStrike(state, event);
      eventLists[currentIndex].push(event);
      return event;
    },
  };
}

/** 把已完成轮次打包成可下载、可重新打开的练习记录。 */
export function practiceRecord({chart: rawChart, segment, rate, entries, roundCount = PRACTICE_ROUNDS, savedAt = null}) {
  return {
    version: PRACTICE_RECORD_VERSION,
    kind: PRACTICE_KIND,
    format: 'beat-relay-practice',
    chart: rawChart,
    segment: {startTick: segment.startTick, endTick: segment.endTick},
    rate: PRACTICE_RATES.includes(Number(rate)) ? Number(rate) : 1,
    roundCount,
    savedAt: savedAt ?? new Date().toISOString(),
    rounds: entries.map(entry => ({
      index: entry.index,
      events: entry.events.map(event => ({...event})),
      result: {
        perfect: entry.summary.perfect,
        good: entry.summary.good,
        edge: entry.summary.edge,
        miss: entry.summary.miss,
        strays: entry.summary.strays,
        best: entry.summary.best,
        accuracy: entry.summary.accuracy,
        breaks: entry.breaks,
      },
    })),
  };
}

function structureIssues(rounds) {
  const issues = [];
  const seen = new Map();
  rounds.forEach((rd, position) => {
    const index = rd?.index;
    if (!Number.isInteger(index) || index < 0) {
      issues.push({code: 'bad-index', position, message: `第 ${position + 1} 条轮次的轮号缺失或无效。`});
      return;
    }
    if (seen.has(index)) issues.push({code: 'duplicate-index', index,
      message: `轮号 ${index + 1} 重复出现（第 ${seen.get(index) + 1}、${position + 1} 条）。`});
    else seen.set(index, position);
  });
  const indices = [...seen.keys()].sort((a, b) => a - b);
  if (indices.length) {
    const expected = Array.from({length: indices[indices.length - 1] + 1}, (_, i) => i);
    const missing = expected.filter(i => !seen.has(i));
    if (indices[0] !== 0) issues.push({code: 'not-from-zero',
      message: `轮号从第 ${indices[0] + 1} 轮开始，缺少前面的轮次。`});
    if (missing.length) issues.push({code: 'gap-index', missing,
      message: `轮号不连续，缺少：${missing.map(i => `第 ${i + 1} 轮`).join('、')}。`});
    // 练习进行中保存的已完成轮次（如只有 [0]）数量少于目标轮数，属正常部分记录，不报坏轮。
  }
  return issues;
}

/**
 * 重新打开练习记录并逐轮复算。谱面/选段本身损坏时抛错（由界面提示）；
 * 轮号不连续、按键越界等轮次级问题只登记 issues，各轮仍尽量审阅。
 */
export function reviewPractice(data) {
  if (!data || typeof data !== 'object') throw Error('练习记录无效。');
  if (data.kind !== PRACTICE_KIND && data.version !== PRACTICE_RECORD_VERSION)
    throw Error('这不是错拍接力的练习记录。');
  if (!data.chart || !Array.isArray(data.rounds)) throw Error('练习记录缺少谱面或轮次数据。');

  const chart = compileChart(data.chart);
  const segmentData = data.segment ?? {};
  const segment = selectSegment(chart, segmentData.startTick, segmentData.endTick);
  const rate = PRACTICE_RATES.includes(Number(data.rate)) ? Number(data.rate) : 1;
  const structure = structureIssues(data.rounds);

  const reviews = data.rounds.map((rd, position) => {
    const declaredIndex = Number.isInteger(rd?.index) && rd.index >= 0 ? rd.index : position;
    const roundIssues = [];
    if (!rd || typeof rd !== 'object') {
      return {position, index: declaredIndex, ok: false, issues: [{code: 'bad-round', message: '该轮数据无法读取。'}],
        replay: null, summary: null, breaks: []};
    }
    if (!Number.isInteger(rd.index) || rd.index < 0)
      roundIssues.push({code: 'bad-index', message: '该轮轮号无效。'});
    if (!Array.isArray(rd.events)) roundIssues.push({code: 'missing-events', message: '该轮缺少按键事件，按空轮复算。'});
    const replay = replaySegmentRound(segment, Array.isArray(rd.events) ? rd.events : []);
    roundIssues.push(...replay.issues);
    return {
      position,
      index: declaredIndex,
      ok: roundIssues.length === 0,
      issues: roundIssues,
      replay,
      summary: replay.summary,
      breaks: replay.state.breaks,
      state: replay.state,
      storedResult: rd.result ?? null,
    };
  });

  return {data, chart, segment, rate,
    roundCount: Number.isInteger(data.roundCount) && data.roundCount > 0 ? data.roundCount : PRACTICE_ROUNDS,
    structureIssues: structure, reviews};
}
