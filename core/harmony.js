// 四轨音高分配：把“实际发声重叠 ≥20ms”的异轨音对建成半音差约束，
// 按“先尽量保留旧音高，再按轨道顺序比较候选偏好”求解；可锁定某轨沿用旧音高；
// 不存在共同配法时报出参与冲突的轨道与时段。
import {pitchLadders, oldPitchIndex, minOverlapMs as defaultOverlapMs, defaultMinSemitones} from './ladder.js';
import {soundingWindow, overlapMs} from './sounding.js';

export function buildSounding(chart, rate) {
  return chart.notes.map(note => ({note, window: soundingWindow(note, rate)}));
}

// 找出所有满足重叠阈值的异轨约束（平方级，谱面上限 256 音）。
export function buildEdges(sounding, {minSemitones = defaultMinSemitones, overlapThresholdMs = defaultOverlapMs} = {}) {
  const edges = [];
  for (let i = 0; i < sounding.length; i++) {
    for (let j = i + 1; j < sounding.length; j++) {
      const a = sounding[i], b = sounding[j];
      if (a.note.lane === b.note.lane) continue;
      const overlap = overlapMs(a.window, b.window);
      if (overlap < overlapThresholdMs) continue;
      edges.push({
        laneA: a.note.lane, laneB: b.note.lane,
        noteA: a.note.id, noteB: b.note.id,
        overlapMs: overlap, minSemitones,
        start: Math.max(a.window.start, b.window.start),
        end: Math.min(a.window.end, b.window.end),
        chartStart: Math.max(a.window.chartStart, b.window.chartStart),
        chartEnd: Math.min(a.window.chartEnd, b.window.chartEnd),
      });
    }
  }
  return edges;
}

function domains(lockedLanes) {
  return pitchLadders.map((ladder, lane) =>
    lockedLanes.has(lane) ? [oldPitchIndex] : ladder.map((_, index) => index));
}

function satisfies(edge, assigned) {
  const x = assigned[edge.laneA], y = assigned[edge.laneB];
  if (x === undefined || y === undefined) return true;
  const semi = Math.abs(pitchLadders[edge.laneA][x].semi - pitchLadders[edge.laneB][y].semi);
  return semi >= edge.minSemitones;
}

// 一条边在两轨候选域的笛卡尔积下都无解，即硬性冲突。
function edgeImpossible(edge, domainsNow) {
  for (const x of domainsNow[edge.laneA]) {
    for (const y of domainsNow[edge.laneB]) {
      const semi = Math.abs(pitchLadders[edge.laneA][x].semi - pitchLadders[edge.laneB][y].semi);
      if (semi >= edge.minSemitones) return false;
    }
  }
  return true;
}

// 优化目标：先最小化放弃旧音高的轨数，再按轨序逐项最小化偏好序号。
function better(candidate, best) {
  if (!best) return true;
  const changedC = candidate.reduce((sum, pick, lane) => sum + (pick !== oldPitchIndex), 0);
  const changedB = best.reduce((sum, pick, lane) => sum + (pick !== oldPitchIndex), 0);
  if (changedC !== changedB) return changedC < changedB;
  for (let lane = 0; lane < candidate.length; lane++) {
    if (candidate[lane] !== best[lane]) return candidate[lane] < best[lane];
  }
  return false;
}

function mergeSegments(edges) {
  const groups = new Map();
  for (const edge of edges) {
    const key = `${edge.laneA}-${edge.laneB}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(edge);
  }
  const conflicts = [];
  for (const [, group] of groups) {
    const sorted = [...group].sort((a, b) => a.start - b.start);
    const merged = [];
    for (const edge of sorted) {
      const last = merged[merged.length - 1];
      if (last && edge.start <= last.end) {
        last.end = Math.max(last.end, edge.end);
        last.chartEnd = Math.max(last.chartEnd, edge.chartEnd);
        last.edges.push(edge);
      } else {
        merged.push({start: edge.start, end: edge.end, chartStart: edge.chartStart,
          chartEnd: edge.chartEnd, minSemitones: edge.minSemitones, edges: [edge]});
      }
    }
    for (const segment of merged) {
      conflicts.push({lanes: [group[0].laneA, group[0].laneB], ...segment});
    }
  }
  return conflicts.sort((a, b) => a.start - b.start || a.lanes[0] - b.lanes[0]);
}

export function solveHarmony(chart, rate, options = {}) {
  const {minSemitones = defaultMinSemitones, lockedLanes = [], overlapThresholdMs = defaultOverlapMs} = options;
  const lock = new Set(lockedLanes);
  const sounding = buildSounding(chart, rate);
  const edges = buildEdges(sounding, {minSemitones, overlapThresholdMs});
  const domainsNow = domains(lock);

  const hardEdges = edges.filter(edge => edgeImpossible(edge, domainsNow));
  if (hardEdges.length) {
    return {ok: false, rate, minSemitones, lockedLanes: [...lock], edges,
      conflicts: mergeSegments(hardEdges), sounding};
  }

  const laneCount = pitchLadders.length;
  const adjacency = Array.from({length: laneCount}, () => []);
  for (const edge of edges) {
    adjacency[edge.laneA].push(edge);
    adjacency[edge.laneB].push(edge);
  }
  const assigned = Array(laneCount).fill(undefined);
  let best = null;
  const dfs = lane => {
    if (lane === laneCount) {
      if (better(assigned, best)) best = [...assigned];
      return;
    }
    for (const pick of domainsNow[lane]) {
      assigned[lane] = pick;
      if (adjacency[lane].every(edge => satisfies(edge, assigned))) dfs(lane + 1);
    }
    assigned[lane] = undefined;
  };
  dfs(0);

  if (!best) {
    // 理论上 hardEdges 已覆盖无解情形；保留兜底，保证报冲突而非静默失败。
    return {ok: false, rate, minSemitones, lockedLanes: [...lock], edges,
      conflicts: mergeSegments(edges), sounding};
  }
  const assignments = best.map((pick, lane) => ({
    lane, pick, locked: lock.has(lane),
    keptOld: pick === oldPitchIndex,
    semi: pitchLadders[lane][pick].semi,
    hz: pitchLadders[lane][pick].hz,
  }));
  return {ok: true, rate, minSemitones, lockedLanes: [...lock], edges, assignments,
    changedLanes: assignments.filter(a => !a.keptOld).map(a => a.lane), sounding};
}
