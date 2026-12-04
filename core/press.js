import {grade} from './windows.js';
import {targetAt} from './target.js';
import {record} from './judgment.js';
export function press(state, lane, time, source = null) {
  if (state.held[lane]) return {ignored: true};
  state.held[lane] = true;
  const note = targetAt(state.chart.notes, state.judgments, lane, time);
  const evidence = {downTime: time, downEventIndex: source?.index ?? null};
  if (!note) {
    state.strays++;
    state.combo = 0;
    return {stray: true};
  }
  const offset = time - note.start;
  const result = grade(offset);
  if (note.hold) {
    state.judgments[note.id] = {result: 'holding', offset, ...evidence};
    state.active[lane] = {note, result, offset, ...evidence};
  } else record(state, note, result, offset, evidence);
  return {note, result, offset};
}
