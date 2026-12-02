import {releaseGrace} from './windows.js';
import {record} from './judgment.js';
export function release(state, lane, time) {
  state.held[lane] = false;
  const hold = state.active[lane];
  if (!hold) return;
  const result = time >= hold.note.end - releaseGrace ? hold.result : 'miss';
  record(state, hold.note, result, hold.offset);
  state.active[lane] = null;
}
