export function record(state, note, result, offset = null) {
  state.judgments[note.id] = {result, offset};
  state.combo = result === 'miss' ? 0 : state.combo + 1;
  state.best = Math.max(state.best, state.combo);
}

// 双键和弦整组结算：完整时连段只加一次，缺键只断一次。
export function recordChord(state, group, notes, result) {
  for (const id of group.ids) state.judgments[id] = {result, offset: null};
  state.combo = result === 'miss' ? 0 : state.combo + 1;
  state.best = Math.max(state.best, state.combo);
}
