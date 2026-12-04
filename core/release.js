import {releaseGrace} from './windows.js';
import {record} from './judgment.js';
export function release(state, lane, time, source = null) {
  state.held[lane] = false;
  const hold = state.active[lane];
  if (!hold) return {ignored: true};
  const result = time >= hold.note.end - releaseGrace ? hold.result : 'miss';
  record(state, hold.note, result, hold.offset, {
    downTime: hold.downTime ?? null,
    downEventIndex: hold.downEventIndex ?? null,
    upTime: time,
    upEventIndex: source?.index ?? null,
    tailCompletion: time >= hold.note.end - releaseGrace ? 'released' : 'early-release',
  });
  state.active[lane] = null;
  return {note: hold.note, result};
}
