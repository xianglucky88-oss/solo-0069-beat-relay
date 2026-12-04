import {releaseGrace} from './windows.js';
import {record, recordTail} from './judgment.js';
import {markUp} from './relay.js';

export function release(state, lane, time, player = 0) {
  if (state.players < 2) return releaseSolo(state, lane, time);

  markUp(state, player, lane, time);
  const holder = state.relay.owners[lane];
  // 非主人抬起只更新物理键态；只有名义主人抬起才结清长音尾判并让出轨道。
  if (!holder || holder.owner !== player) return;
  const note = state.chart.notes[holder.noteId];
  const head = state.judgments[note.id]?.head;
  const result = time >= note.end - releaseGrace ? head?.result ?? 'perfect' : 'miss';
  state.relay.owners[lane] = null;
  recordTail(state, note, result, player);
}

function releaseSolo(state, lane, time) {
  state.held[lane] = false;
  const hold = state.active[lane];
  if (!hold) return;
  const result = time >= hold.note.end - releaseGrace ? hold.result : 'miss';
  record(state, hold.note, result, hold.offset);
  state.active[lane] = null;
}
