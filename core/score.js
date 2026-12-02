const points = {perfect: 100, good: 70, edge: 30, miss: 0, holding: 0};
export function score(round) {
  const counts = {perfect: 0, good: 0, edge: 0, miss: 0};
  let total = 0;
  for (const j of round.judgments) {
    if (!j || j.result === 'holding') continue;
    counts[j.result]++;
    total += points[j.result];
  }
  return {...counts, total, accuracy: total / (round.chart.notes.length * 100), best: round.best, strays: round.strays};
}
