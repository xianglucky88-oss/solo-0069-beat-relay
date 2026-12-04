import {lateWindow} from './windows.js';
import {record, recordTail} from './judgment.js';
import {settleDue} from './relay.js';

export function advance(state, time) {
  if (!Number.isFinite(time) || time < state.time) throw Error('回放时间需单调。');
  if (state.players < 2) return advanceSolo(state, time);

  // 互相制约的交接在资格关闭时统一结算。
  const {handoffs, expired} = settleDue(state, state.chart, time);
  for (const {relay, attempt} of handoffs) {
    state.relay.owners[relay.lane] = {noteId: relay.noteId, owner: relay.to};
    state.relay.consumed.add(attempt.event);
    // 头判（含起拍操作人）保持不变，仅登记交接事实，尾判稍后归实际持有人。
    state.judgments[relay.noteId].relay = {
      order: relay.order, at: attempt.time, from: relay.from, to: relay.to, player: attempt.player,
    };
  }
  // 未交接的长音在资格关闭时只造成一次断段，尾判仍按原规则归实际操作人。
  for (const relay of expired) {
    if (!state.relay.broken.has(relay.noteId)) {
      state.relay.broken.add(relay.noteId);
      state.breaks++;
      state.combo = 0;
    }
  }

  const headMisses = [];
  const tailDue = [];
  for (const note of state.chart.notes) {
    // 头判错过：起拍归属的操作人没有在晚判窗内按下。
    if (!state.judgments[note.id] && note.start + lateWindow < time) {
      headMisses.push({at: note.start + lateWindow, note, player: note.owner});
    }
    const holder = state.relay.owners[note.lane];
    // 长音到谱面尾点仍被持有且尚未结清：按原尾判规则自动结清给当前主人。
    if (holder?.noteId === note.id && note.end <= time &&
        state.judgments[note.id]?.result === 'holding') {
      tailDue.push({at: note.end, note, result: state.judgments[note.id].head.result, player: holder.owner});
      state.relay.owners[note.lane] = null;
    }
  }
  headMisses.sort((a, b) => a.at - b.at || a.note.id - b.note.id);
  for (const item of headMisses) record(state, item.note, 'miss', null, item.player);
  tailDue.sort((a, b) => a.at - b.at || a.note.id - b.note.id);
  for (const item of tailDue) recordTail(state, item.note, item.result, item.player);
  state.time = time;
}

function advanceSolo(state, time) {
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
  due.sort((a, b) => a.at - b.at || Number(a.result === 'miss') - Number(b.result === 'miss') ||
    a.note.id - b.note.id);
  for (const event of due) record(state, event.note, event.result, event.offset);
  state.time = time;
}
