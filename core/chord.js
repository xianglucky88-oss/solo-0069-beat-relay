import {chordPairWindow, grade, lateWindow} from './windows.js';

// 判断一次按键是否仍可作为某和弦音符的候选：同轨且落在普通音符同款早晚判定窗内。
function candidateFor(note, press) {
  return press.lane === note.lane && Math.abs(press.time - note.start) <= lateWindow && !press.used;
}

// 单组和弦内，按谱面先后取两键，先比先到的一键，再比后到的一键。
function orderSignature(group, notes, chosen) {
  const ids = [...group.ids].sort((a, b) => a - b);
  return ids.flatMap(id => {
    const press = chosen.get(id);
    return [press.time - notes[id].start, press.time, press.lane];
  });
}

function worseGrade(first, second) {
  const rank = {perfect: 0, good: 1, edge: 2};
  return rank[first] >= rank[second] ? first : second;
}

// 枚举一个组件（一或两组竞争和弦）在已收集候选键上的全部合规分配。
function enumerateOutcomes(component, notes, presses) {
  const optionsPerGroup = component.map(group => {
    const [firstId, secondId] = [...group.ids].sort((a, b) => a - b);
    const first = notes[firstId], second = notes[secondId];
    const outcomes = [];
    // 成组完成：两键各自有候选，物理按键不重复，且按下时刻相隔不超过 35 毫秒。
    for (const a of presses.filter(p => candidateFor(first, p))) {
      for (const b of presses.filter(p => candidateFor(second, p))) {
        if (a === b || Math.abs(a.time - b.time) > chordPairWindow) continue;
        const chosen = new Map([[firstId, a], [secondId, b]]);
        outcomes.push({group, complete: true, chosen,
          cost: Math.abs(a.time - first.start) + Math.abs(b.time - second.start),
          signature: orderSignature(group, notes, chosen)});
      }
    }
    outcomes.push({group, complete: false, chosen: new Map(), cost: 0, signature: []});
    return outcomes;
  });

  const outcomes = [];
  if (optionsPerGroup.length === 1) {
    for (const option of optionsPerGroup[0]) outcomes.push([option]);
  } else {
    for (const first of optionsPerGroup[0]) {
      for (const second of optionsPerGroup[1]) {
        const used = new Set();
        let conflict = false;
        for (const option of [first, second]) {
          for (const press of option.chosen.values()) {
            if (used.has(press)) { conflict = true; break; }
            used.add(press);
          }
          if (conflict) break;
        }
        if (!conflict) outcomes.push([first, second]);
      }
    }
  }
  return outcomes;
}

function compareOutcomes(a, b, component, notes) {
  const completedA = a.filter(option => option.complete).length;
  const completedB = b.filter(option => option.complete).length;
  if (completedA !== completedB) return completedB - completedA;
  const costA = a.reduce((sum, option) => sum + option.cost, 0);
  const costB = b.reduce((sum, option) => sum + option.cost, 0);
  if (costA !== costB) return costA - costB;
  // 仍平局时优先完成较早的和弦。
  for (let i = 0; i < component.length; i++) {
    if (a[i].complete !== b[i].complete) return a[i].complete ? -1 : 1;
  }
  // 再按和弦先后逐组比较两键的按下次序。
  for (let i = 0; i < component.length; i++) {
    const sigA = a[i].signature, sigB = b[i].signature;
    for (let k = 0; k < sigA.length; k++) {
      if (sigA[k] !== sigB[k]) return sigA[k] - sigB[k];
    }
  }
  return 0;
}

// 在整组到期时收齐候选并定标，返回每组的完成情况、定级和占用的按键。
export function resolveChordComponent(component, notes, presses) {
  const outcomes = enumerateOutcomes(component, notes, presses);
  outcomes.sort((a, b) => compareOutcomes(a, b, component, notes));
  const best = outcomes[0];
  return component.map((group, index) => {
    const option = best[index];
    if (!option.complete) return {group, complete: false, grade: 'miss', chosen: []};
    const grades = [...group.ids].map(id => grade(option.chosen.get(id).time - notes[id].start));
    return {group, complete: true, grade: worseGrade(grades[0], grades[1]),
      chosen: [...option.chosen.values()]};
  });
}

// 完整和弦定标后，余下的合规键按最早能归入的未完成组各使用一次，不再扣乱按。
export function assignLeftoverPresses(results, notes, presses) {
  const used = new Set(results.flatMap(result => result.chosen));
  const incomplete = results.filter(result => !result.complete)
    .sort((a, b) => a.group.order - b.group.order);
  for (const press of presses) {
    if (press.used || used.has(press)) continue;
    const target = incomplete.find(result => !result.chosen.includes(press) &&
      result.group.ids.some(id => candidateFor(notes[id], press)));
    if (target) {
      target.chosen.push(press);
      used.add(press);
    }
  }
}
