import {lateWindow} from './windows.js';
import {record, recordChord} from './judgment.js';
import {assignLeftoverPresses, resolveChordComponent} from './chord.js';

// 判定窗共用物理按键且相互交叠的和弦构成竞争组件，未交叠的和弦各自成组。
// 交叠组须等双方判定窗都结束、候选全部收齐后再统一分配。
function dueComponents(chart, judgments, time) {
  const unfinished = chart.chords.filter(group => group.ids.every(id => !judgments[id]));
  const due = unfinished.filter(group => group.windowEnd < time && unfinished.every(other => {
    if (other === group) return true;
    const sharedLane = group.lanes.some(lane => other.lanes.includes(lane));
    const overlapping = sharedLane && Math.abs(group.start - other.start) <= lateWindow * 2;
    return !overlapping || other.windowEnd < time;
  }));
  const remaining = new Set(due);
  const components = [];
  for (const group of due) {
    if (!remaining.has(group)) continue;
    const component = [group];
    remaining.delete(group);
    for (const other of [...remaining]) {
      const sharedLane = group.lanes.some(lane => other.lanes.includes(lane));
      if (sharedLane && Math.abs(group.start - other.start) <= lateWindow * 2) {
        component.push(other);
        remaining.delete(other);
      }
    }
    components.push(component);
  }
  return components;
}

// 和弦结算动作：完整时两键取较差等级各得分、连段只加一次；缺键只断一次，两键均记漏击。
function chordActions(chart, state, time) {
  const actions = [];
  for (const component of dueComponents(chart, state.judgments, time)) {
    const results = resolveChordComponent(component, chart.notes, state.chordPresses);
    assignLeftoverPresses(results, chart.notes, state.chordPresses);
    for (const result of results) {
      actions.push({at: result.group.windowEnd, chord: true, order: result.group.order,
        group: result.group, result: result.grade});
      for (const press of result.chosen) press.used = true;
    }
  }
  return actions;
}

export function advance(state, time) {
  if (!Number.isFinite(time) || time < state.time) throw Error('回放时间需单调。');
  const due = [];
  for (const note of state.chart.notes) {
    if (note.chord === undefined && !state.judgments[note.id] && note.start + lateWindow < time) {
      due.push({at: note.start + lateWindow, note, result: 'miss', offset: null});
    }
    const active = state.active[note.lane];
    if (active?.note === note && note.end <= time) {
      due.push({at: note.end, ...active});
      state.active[note.lane] = null;
    }
  }
  due.push(...chordActions(state.chart, state, time));
  // 结算时刻：普通音符沿用原规则；和弦按判定窗结束时刻进入连段，同刻按谱面先后。
  due.sort((a, b) => a.at - b.at || Number(a.result === 'miss') - Number(b.result === 'miss') ||
    Number(!!b.chord) - Number(!!a.chord) ||
    (a.order ?? a.note.id) - (b.order ?? b.note.id));
  for (const event of due) {
    if (event.chord) recordChord(state, event.group, state.chart.notes, event.result);
    else record(state, event.note, event.result, event.offset);
  }
  state.chordPresses = state.chordPresses.filter(press => !press.used);
  state.time = time;
}
