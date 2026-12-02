export function record(state, note, result, offset = null) {
  state.judgments[note.id] = {result, offset};
  state.combo = result === 'miss' ? 0 : state.combo + 1;
  state.best = Math.max(state.best, state.combo);
}
