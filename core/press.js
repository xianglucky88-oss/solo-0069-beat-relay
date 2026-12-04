import {grade} from './windows.js';
import {targetAt} from './target.js';
import {record} from './judgment.js';
export function press(state, lane, time) {
  if (state.held[lane]) return;
  state.held[lane] = true;
  const note = targetAt(state.chart.notes, state.judgments, lane, time);
  if (!note) {
    state.strays++;
    state.combo = 0;
    state.attributions.push({lane, time, noteId: null});
    return;
  }
  const offset = time - note.start;
  const result = grade(offset);
  state.attributions.push({lane, time, noteId: note.id, result, offset});
  if (note.hold) {
    state.judgments[note.id] = {result: 'holding', offset};
    state.active[lane] = {note, result, offset};
  } else record(state, note, result, offset);
}
