export function phraseScores(round) {
  return round.chart.phrases.map(group => ({index: group.index, count: group.ids.length,
    nailed: group.ids.filter(id => ['perfect','good'].includes(round.judgments[id]?.result)).length}));
}
