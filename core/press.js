import {lateWindow, grade} from './windows.js';
import {targetAt} from './target.js';
import {record} from './judgment.js';

// 该轨道在此时点是否处于任一未结算和弦的判定窗内；窗内按键先收作候选，到期统一分配。
function openChord(chart, judgments, lane, time) {
  return chart.chords?.some(group => group.lanes.includes(lane) &&
    group.ids.every(id => !judgments[id]) &&
    time >= group.start - lateWindow && time <= group.windowEnd);
}

export function press(state, lane, time) {
  if (state.held[lane]) return;
  state.held[lane] = true;
  if (openChord(state.chart, state.judgments, lane, time)) {
    // 和弦按键只作候选，是否占用物理键由到期统一分配决定。
    state.chordPresses.push({lane, time, used: false});
    state.held[lane] = false;
    return;
  }
  const note = targetAt(state.chart.notes, state.judgments, lane, time);
  if (!note) {
    state.strays++;
    state.combo = 0;
    return;
  }
  const offset = time - note.start;
  const result = grade(offset);
  if (note.hold) {
    state.judgments[note.id] = {result: 'holding', offset};
    state.active[lane] = {note, result, offset};
  } else record(state, note, result, offset);
}
