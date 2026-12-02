export function idealEvents(chart) {
  return chart.notes.flatMap(n => [{type:'down', lane:n.lane, time:n.start},
    {type:'up', lane:n.lane, time:n.hold ? n.end : n.start+18}]).sort((a,b)=>a.time-b.time);
}
