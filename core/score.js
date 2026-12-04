const points = {perfect: 100, good: 70, edge: 30, miss: 0, holding: 0};

// 长音取尾判作为最终判定（接棒后归实际持有人），短音取头判。
export function finalJudgment(entry) {
  if (!entry) return null;
  if (entry.tail) return {result: entry.tail.result, player: entry.tail.player};
  return {result: entry.result, player: entry.player};
}

export function score(round) {
  const counts = {perfect: 0, good: 0, edge: 0, miss: 0};
  let total = 0;
  for (const j of round.judgments) {
    if (!j || j.result === 'holding') continue;
    const {result} = finalJudgment(j);
    counts[result]++;
    total += points[result];
  }
  return {
    ...counts,
    total,
    breaks: round.breaks ?? 0,
    accuracy: total / (round.chart.notes.length * 100),
    best: round.best,
    strays: round.strays,
    players: playerScores(round),
  };
}

// 个人责任：短音归头判操作人；长音尾判归实际持有人，头判仍登记给起拍操作人。
export function playerScores(round) {
  if (round.players < 2) return null;
  const players = [emptyPlayer(), emptyPlayer()];
  round.chart.notes.forEach((note, id) => {
    const entry = round.judgments[id];
    if (!entry || entry.result === 'holding') return;
    const {result, player} = finalJudgment(entry);
    const target = players[player ?? note.owner];
    target[result]++;
    target.total += points[result] ?? 0;
  });
  return players;
}

function emptyPlayer() {
  return {perfect: 0, good: 0, edge: 0, miss: 0, total: 0};
}
