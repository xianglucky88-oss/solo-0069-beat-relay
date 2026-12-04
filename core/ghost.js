export function idealEvents(chart) {
  return chart.notes.flatMap(n => [{type: 'down', lane: n.lane, time: n.start, player: n.owner},
    {type: 'up', lane: n.lane, time: n.hold ? n.end : n.start + 18, player: n.owner}])
    .sort((a, b) => a.time - b.time);
}
