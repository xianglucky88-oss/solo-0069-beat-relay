import {lateWindow} from './windows.js';
import {record} from './judgment.js';
export function advance(state, time) {
  if (!Number.isFinite(time) || time < state.time) throw Error('回放时间需单调。');
  const due = [];
  for (const note of state.chart.notes) {
    if (!state.judgments[note.id] && note.start + lateWindow < time) {
      due.push({at: note.start + lateWindow, note, result: 'miss', offset: null});
    }
    const active = state.active[note.lane];
    if (active?.note === note && note.end <= time) {
      due.push({at: note.end, ...active});
      state.active[note.lane] = null;
    }
  }
  due.sort((a, b) => a.at - b.at || Number(a.result === 'miss') - Number(b.result === 'miss') || a.note.id - b.note.id);
  for (const event of due) record(state, event.note, event.result, event.offset);
  state.time = time;
}
