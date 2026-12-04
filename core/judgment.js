// 判定记录：
//   短音：head 即最终判定，无 tail。
//   长音：head 记头判与起拍操作人，tail 记尾判与结清时的实际持有人，
//         relay 记录成功交接链；未结清前 result 为 holding。
export function record(state, note, result, offset = null, player = null) {
  const operator = player ?? note.owner;
  state.judgments[note.id] = {result, offset, player: operator,
    head: {result, offset, player: operator}};
  state.combo = result === 'miss' ? 0 : state.combo + 1;
  state.best = Math.max(state.best, state.combo);
}

// 长音头判命中：进入 holding，登记起拍操作人。
export function recordHoldHead(state, note, result, offset, player) {
  state.judgments[note.id] = {
    result: 'holding', offset, player,
    head: {result, offset, player}, tail: null, relay: null,
  };
}

// 长音尾判结清：头判保持不变，尾判归实际持有人。
export function recordTail(state, note, result, player) {
  const entry = state.judgments[note.id];
  entry.tail = {result, player};
  entry.result = result;
  state.combo = result === 'miss' ? 0 : state.combo + 1;
  state.best = Math.max(state.best, state.combo);
}
