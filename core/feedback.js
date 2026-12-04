export const resultLabels = {perfect:'精准', good:'良好', edge:'擦边', miss:'漏拍', holding:'保持', unverifiable:'无法核验'};
export function latestJudgment(round, lane) {
  return round.chart.notes.findLast(n => n.lane === lane && round.judgments[n.id]);
}
