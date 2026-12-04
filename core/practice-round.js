import {lateWindow, releaseGrace} from './windows.js';
import {rescueWindow, headGrade, rescueGrade, practicePoints, isHit} from './rescue.js';
import {validateBlackouts, isBlackedOut, windowFullyBlackedOut} from './blackout.js';
// 救回练习引擎。与旧模式（core/round.js）完全独立，供 version 2 回放与实时练习使用。
export function newPracticeRound(chart, blackouts = []) {
  return {
    chart,
    blackouts: validateBlackouts(blackouts),
    time: -Infinity,
    judgments: [],
    active: Array(4).fill(null),
    held: Array(4).fill(false),
    combo: 0,
    best: 0,
    strays: 0,
    hitEvents: [],
  };
}

function settle(state, note, result, offset = null) {
  state.judgments[note.id] = {result, offset};
  state.combo = result === 'miss' || result === 'unverifiable' ? 0 : state.combo + 1;
  state.best = Math.max(state.best, state.combo);
}

const cloneActive = active => (active ? {...active} : null);
const cloneBranch = branch => ({
  ...branch,
  judgments: branch.judgments.map(j => (j ? {...j} : j)),
  active: branch.active.map(cloneActive),
  held: branch.held.slice(),
  hitEvents: branch.hitEvents.slice(),
});

// 推进时钟：结算失联跨越、命中窗耗尽与长音到尾。laneScope 用于单轨回溯，只处理该轨。
export function advance(state, time, laneScope = null) {
  if (!Number.isFinite(time) || time < state.time) throw Error('回放时间需单调。');
  const due = [];
  for (const note of state.chart.notes) {
    if (laneScope !== null && note.lane !== laneScope) continue;
    const prior = state.judgments[note.id];
    if (prior && prior.result !== 'holding') continue; // 已终判的音不追改
    const active = state.active[note.lane];
    const isActive = active && active.note.id === note.id;

    // 在途长音（头部已命中）与某段失联区间相交：无法核验，整段只断一次连段。
    if (isActive) {
      const crossing = state.blackouts.find(b => b.lane === note.lane &&
        b.from < note.end && b.to > note.start);
      if (crossing) {
        due.push({at: Math.max(crossing.from, state.time === -Infinity ? crossing.from : state.time),
          note, result: 'unverifiable', offset: active.offset, drop: true});
        continue;
      }
    }

    // 未起按的音到命中窗末尾：整窗都在失联内则无法核验，否则漏拍。
    if (!isActive && note.start + lateWindow < time) {
      const result = windowFullyBlackedOut(state.blackouts, note) ? 'unverifiable' : 'miss';
      due.push({at: note.start + lateWindow, note, result, offset: null});
      continue;
    }

    if (isActive) {
      // 松开后救回期限落在本推进区间内：期限到仍未补按，立即漏拍，不再有持到尾的可能。
      if (active.openUntil !== null && active.openUntil >= state.time && active.openUntil <= time) {
        due.push({at: active.openUntil, note, result: 'miss', offset: active.offset, drop: true});
        continue;
      }
      if (note.end <= time) {
        // 能走到这里说明每个短断口都在期限内补回；按当前救回档结算。
        due.push({at: note.end, note, result: active.finalResult, offset: active.offset, drop: true});
      }
    }
  }
  due.sort((a, b) => a.at - b.at ||
    Number(b.result === 'unverifiable') - Number(a.result === 'unverifiable') ||
    Number(a.result === 'miss') - Number(b.result === 'miss') ||
    a.note.id - b.note.id);
  for (const event of due) {
    const prior = state.judgments[event.note.id];
    if (prior && prior.result !== 'holding') continue; // 已终判的音不追改，holding 待尾点结算
    if (event.drop) state.active[event.note.lane] = null;
    settle(state, event.note, event.result, event.offset);
  }
  state.time = time;
}

function rescueDeadline(active) {
  if (rescueWindow.maxRetries - active.retries <= 0) return active.lastUp;
  const gapBudget = Math.min(rescueWindow.maxGap, rescueWindow.maxTotalGap - active.totalGap);
  return active.lastUp + Math.max(0, gapBudget);
}

// 一次物理按下可选择的动作（含放弃命中、计为误击）。
function optionsFor(branch, lane, time) {
  const options = [{kind: 'stray'}];
  const active = branch.active[lane];
  for (const note of branch.chart.notes) {
    if (note.lane !== lane) continue;
    const isActiveNote = active && active.note.id === note.id;
    // 已结算（含 holding 之外的终判）的音不再接受按下；在途长音由 active 跟踪。
    const settled = branch.judgments[note.id] && branch.judgments[note.id].result !== 'holding';
    if (settled) continue;
    const distance = Math.abs(note.start - time);
    if (note.hold) {
      if (!active && distance <= lateWindow && time < note.end) {
        options.push({kind: 'head', note});
      } else if (isActiveNote && time < note.end &&
        !active.failed && active.retries < rescueWindow.maxRetries && active.lastUp !== null) {
        const gap = time - active.lastUp;
        if (gap <= rescueWindow.maxGap && active.totalGap + gap <= rescueWindow.maxTotalGap)
          options.push({kind: 'rescue', note});
      }
    } else if (distance <= lateWindow) {
      options.push({kind: 'short', note});
    }
  }
  return options;
}

function applyOption(branch, lane, time, option) {
  if (option.kind === 'stray') {
    branch.strays++;
    branch.combo = 0;
    return;
  }
  const note = option.note;
  if (option.kind === 'head') {
    const result = headGrade(time - note.start);
    if (note.hold) {
      branch.judgments[note.id] = {result: 'holding', offset: time - note.start};
      branch.active[lane] = {
        note, headResult: result, finalResult: result, offset: time - note.start,
        headTime: time, lastUp: null, openUntil: null, retries: 0, totalGap: 0, failed: false,
      };
    } else {
      settle(branch, note, result, time - note.start);
    }
  } else if (option.kind === 'rescue') {
    const active = branch.active[lane];
    const gap = time - active.lastUp;
    active.retries++;
    active.totalGap += gap;
    active.lastUp = null;
    active.openUntil = null;
    active.finalResult = rescueGrade(active.finalResult); // 头判降一级，最低 edge
  } else {
    settle(branch, note, headGrade(time - note.start), time - note.start);
  }
}

function doRelease(branch, lane, time) {
  const active = branch.active[lane];
  if (!active) return;
  active.lastUp = time;
  if (time >= active.note.end - releaseGrace) { // 尾点窗口内松开＝正常完成
    active.openUntil = null;
    return;
  }
  active.openUntil = rescueDeadline(active); // 超过该时刻仍未补按即失败，由 advance 纯判定
}

// 择优元组：保住音符数 → 总分 → 漏拍更少（无法核验不计漏拍）→ 较早谱音 → 较早按键。
function branchScore(branch, lane) {
  let saved = 0;
  let total = 0;
  let misses = 0;
  const hitIds = [];
  const countNote = (note, result) => {
    if (result === 'miss') misses++;
    if (!isHit(result)) return;
    saved++;
    total += practicePoints[result];
    hitIds.push(note.id);
  };
  for (const note of branch.chart.notes) {
    if (note.lane !== lane) continue; // 单轨回溯，只统计本轨
    const j = branch.judgments[note.id];
    const active = branch.active[note.lane];
    if (active && active.note.id === note.id && j && j.result === 'holding') {
      countNote(note, active.failed ? 'miss' : active.finalResult); // 在途长音按救回档计
    } else if (j && j.result !== 'holding') {
      countNote(note, j.result);
    }
  }
  hitIds.sort((a, b) => a - b);
  const pressTimes = branch.hitEvents.map(e => e.time).sort((a, b) => a - b);
  return {saved, total, misses, hitIds, pressTimes};
}

function prefer(a, b) {
  if (a.saved !== b.saved) return a.saved > b.saved;
  if (a.total !== b.total) return a.total > b.total;
  if (a.misses !== b.misses) return a.misses < b.misses;
  for (let i = 0; i < Math.min(a.hitIds.length, b.hitIds.length); i++)
    if (a.hitIds[i] !== b.hitIds[i]) return a.hitIds[i] < b.hitIds[i];
  for (let i = 0; i < Math.min(a.pressTimes.length, b.pressTimes.length); i++)
    if (a.pressTimes[i] !== b.pressTimes[i]) return a.pressTimes[i] < b.pressTimes[i];
  return false;
}

// 单轨全时序回溯，枚举每次实体按下的用途，返回最优终局。
function solveLane(chart, blackouts, lane, laneEvents) {
  const root = newPracticeRound(chart, blackouts);
  let best = null;

  function dfs(branch, index) {
    if (index === laneEvents.length) {
      advance(branch, chart.end + 500, lane);
      const score = branchScore(branch, lane);
      if (!best || prefer(score, best.score)) best = {branch, score};
      return;
    }
    const event = laneEvents[index];
    advance(branch, event.time, lane);
    if (event.type === 'tick') { // 虚拟时标：只推进时钟，无按键边沿
      dfs(branch, index + 1);
      return;
    }
    if (event.type === 'up') {
      const next = cloneBranch(branch);
      next.held[lane] = false;
      doRelease(next, lane, event.time);
      dfs(next, index + 1);
      return;
    }
    if (branch.held[lane]) { // 物理自动重复：忽略
      dfs(branch, index + 1);
      return;
    }
    for (const option of optionsFor(branch, lane, event.time)) {
      const child = cloneBranch(branch);
      child.held[lane] = true;
      applyOption(child, lane, event.time, option);
      if (option.kind !== 'stray') child.hitEvents.push(event);
      dfs(child, index + 1);
    }
  }
  dfs(root, 0);
  return best.branch;
}

// 离线整局求解：校验边沿与失联，逐轨回溯后合并并重算连段。
export function solvePractice(chart, rawEvents, blackouts) {
  const validated = validateBlackouts(blackouts);
  const byLane = new Map([0, 1, 2, 3].map(l => [l, []]));
  for (const event of rawEvents) {
    if (!event || !Number.isFinite(event.time) || !Number.isInteger(event.lane) ||
      event.lane < 0 || event.lane > 3 || (event.type !== 'down' && event.type !== 'up'))
      throw Error('回放含无效按键记录。');
    if (isBlackedOut(validated, event.lane, event.time))
      throw Error('失联区间内观察到的按键记录不可采信。');
    byLane.get(event.lane).push(event);
  }
  const state = newPracticeRound(chart, validated);
  for (const lane of [0, 1, 2, 3]) {
    // 失联区间的起止作为虚拟时标插入，保证离线回放也会在区间边界推进时钟，
    // 与浏览器每帧推进的行为一致（虚拟时标不产生任何按键边沿）。
    const laneBlackouts = validated.filter(b => b.lane === lane);
    const ticks = laneBlackouts.flatMap(b => [
      {type: 'tick', lane, time: b.from}, {type: 'tick', lane, time: b.to},
    ]);
    const laneEvents = byLane.get(lane).concat(ticks).sort((a, b) => a.time - b.time);
    const solved = solveLane(chart, laneBlackouts, lane, laneEvents);
    // 只采纳本轨音符的判定，避免空轨把别轨音判成 miss 后覆盖。
    for (const note of chart.notes) {
      if (note.lane !== lane) continue;
      const j = solved.judgments[note.id];
      if (j && j.result !== 'holding') state.judgments[note.id] = {...j};
    }
    state.strays += solved.strays;
  }
  state.combo = 0;
  state.best = 0;
  for (const note of chart.notes) {
    const j = state.judgments[note.id];
    settle(state, note, j ? j.result : 'miss', j ? j.offset : null);
  }
  state.time = chart.end + 500;
  return state;
}

const gradeValue = result => ({perfect: 3, good: 2, edge: 1}[result] ?? 0);

// 实时逐事件接口：不回溯，按固定优先级即时分配，供浏览器交互。
export function applyStrike(state, event) {
  if (!Number.isInteger(event.lane) || event.lane < 0 || event.lane > 3 || !['down', 'up'].includes(event.type))
    throw Error('回放含无效按键记录。');
  advance(state, event.time);
  if (isBlackedOut(state.blackouts, event.lane, event.time)) return;
  if (event.type === 'up') {
    state.held[event.lane] = false;
    doRelease(state, event.lane, event.time);
    return;
  }
  // 真实 down 边沿一律处理：浏览器已用 event.repeat 过滤硬件自动重复。
  // 失联恢复快照里的 held 只是状态猜测，随后真实按下必须能重新计分。
  state.held[event.lane] = true;
  const options = optionsFor(state, event.lane, event.time)
    .filter(o => o.kind !== 'stray')
    .sort((a, b) => {
      const rank = o => (o.kind === 'rescue' ? state.active[event.lane].headResult : headGrade(event.time - o.note.start));
      return gradeValue(rank(b)) - gradeValue(rank(a)) || a.note.id - b.note.id;
    });
  if (!options.length) {
    state.strays++;
    state.combo = 0;
    return;
  }
  const chosen = options[0];
  applyOption(state, event.lane, event.time, chosen);
  if (chosen.kind !== 'stray') state.hitEvents.push(event);
}
