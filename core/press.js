import {grade} from './windows.js';
import {targetAt} from './target.js';
import {record, recordHoldHead} from './judgment.js';
import {markDown, findRelay, registerAttempt, isRelayPress} from './relay.js';

export function press(state, lane, time, player = 0, event = null) {
  if (state.players < 2) return pressSolo(state, lane, time);

  // 同一键合已经按着这条轨：原本持续持有的键不能再送一次新击键，直接忽略。
  if (!markDown(state, player, lane, time)) return;

  // 1) 若落在某换手点有效区内，且这条长音当前仍在旧主人名下，先作为接棒候选暂定。
  //    短音与接棒不能共用同一次按下，因此命中接棒后本次按下不再参与头判。
  const relay = findRelay(state.chart, lane, time);
  const holder = state.relay.owners[lane];
  if (relay && holder?.noteId === relay.noteId &&
      holder.owner === relay.from && player === relay.to) {
    registerAttempt(state, relay, event ?? {lane, time, player});
    return;
  }

  // 2) 否则尝试命中一个归属自己的音符头；已在持有的长音不再接受新头判。
  const note = !holder
    ? targetAt(state.chart.notes, state.judgments, lane, time, player)
    : null;
  if (!note) {
    // 登记为接棒候选的按下即使交接失败，也不另算误击。
    if (!event || !isRelayPress(state, event)) {
      state.strays++;
      state.combo = 0;
    }
    return;
  }
  const offset = time - note.start;
  const result = grade(offset);
  if (note.hold) {
    recordHoldHead(state, note, result, offset, player);
    state.relay.owners[lane] = {noteId: note.id, owner: player};
  } else {
    record(state, note, result, offset, player);
  }
}

function pressSolo(state, lane, time) {
  if (state.held[lane]) return;
  state.held[lane] = true;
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
