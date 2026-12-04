import {finalJudgment} from './score.js';
export function phraseScores(round) {
  return round.chart.phrases.map(group => ({index: group.index, count: group.ids.length,
    nailed: group.ids.filter(id => {
      const j = round.judgments[id];
      if (!j) return false;
      return ['perfect', 'good'].includes(finalJudgment(j).result);
    }).length}));
}
