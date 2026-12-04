const points = {perfect: 100, good: 70, edge: 30, miss: 0, holding: 0};
export function score(round) {
  const counts = {perfect: 0, good: 0, edge: 0, miss: 0};
  let total = 0;
  const missedChords = new Set();
  for (const note of round.chart.notes) {
    const j = round.judgments[note.id];
    if (!j || j.result === 'holding') continue;
    total += points[j.result];
    if (j.result === 'miss' && note.chord !== undefined) {
      // 到期缺键只记一次断段：整组两键漏击合并为一个漏拍。
      if (missedChords.has(note.chord)) continue;
      missedChords.add(note.chord);
    }
    counts[j.result]++;
  }
  return {...counts, total, accuracy: total / (round.chart.notes.length * 100), best: round.best, strays: round.strays};
}
