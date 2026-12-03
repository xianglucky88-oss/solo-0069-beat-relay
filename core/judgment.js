export function record(state, note, result, offset = null) {
  state.judgments[note.id] = {result, offset};
  state.combo = result === 'miss' ? 0 : state.combo + 1;
  state.best = Math.max(state.best, state.combo);
  if (result === 'miss' && Array.isArray(state.breaks)) {
    state.breaks.push({kind: 'miss', noteId: note.id, lane: note.lane,
      tick: Number.isInteger(note.tick) ? note.tick : null, time: note.start});
  }
}
