export function compileTempo(segments) {
  let elapsed = 0;
  return segments.map((segment, index) => {
    if (index > 0) {
      const previous = segments[index - 1];
      elapsed += (segment.tick - previous.tick) * 60000 / (previous.bpm * 4);
    }
    return {...segment, elapsed};
  });
}
export function tickTime(tempo, tick) {
  const segment = tempo.findLast(point => point.tick <= tick);
  return segment.elapsed + (tick - segment.tick) * 60000 / (segment.bpm * 4);
}
